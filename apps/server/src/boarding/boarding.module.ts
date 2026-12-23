import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { resolveBranch, withBranchScope } from '../common/context';
import { BillingModule, BillingService } from '../billing/billing.module';
import { round2 } from '../common/gst';

@Injectable()
export class BoardingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private billing: BillingService,
  ) {}

  listKennels(user: AuthUser, branchIdReq?: string) {
    return resolveBranch(this.prisma, user, branchIdReq).then((branch) =>
      this.prisma.boardingKennel.findMany({
        where: { organizationId: user.organizationId, branchId: branch.id },
        include: { _count: { select: { stays: true } } },
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
      }),
    );
  }

  async createKennel(user: AuthUser, body: any, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    if (!body?.name?.trim()) throw new BadRequestException('Kennel name is required');
    return this.prisma.boardingKennel.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        name: body.name.trim(),
        type: body.type || 'kennel',
        capacity: Number(body.capacity) || 1,
        dailyRate: Number(body.dailyRate) || 0,
        notes: body.notes || null,
      },
    });
  }

  async updateKennel(user: AuthUser, id: string, body: any) {
    const k = await this.prisma.boardingKennel.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!k) throw new NotFoundException('Kennel not found');
    const data: any = {};
    for (const key of ['name', 'type', 'capacity', 'dailyRate', 'notes', 'isActive']) {
      if (body[key] !== undefined) data[key] = ['capacity', 'dailyRate'].includes(key) ? Number(body[key]) : body[key];
    }
    return this.prisma.boardingKennel.update({ where: { id }, data });
  }

  async listStays(user: AuthUser, branchIdReq: string | undefined, status?: string, from?: string, to?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, branchId: branch.id };
    if (status && status !== 'all') where.status = status;
    if (from || to) {
      where.checkIn = {};
      if (from) where.checkIn.gte = new Date(from);
      if (to) where.checkIn.lte = new Date(to + 'T23:59:59');
    }
    return this.prisma.boardingStay.findMany({
      where,
      include: {
        kennel: true,
        customer: { select: { id: true, name: true, phone: true, whatsapp: true } },
        pet: { select: { id: true, name: true, species: true, breed: true, allergies: true, medicalNotes: true, photoUrl: true } },
        careLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
      orderBy: { checkIn: 'asc' },
      take: 300,
    });
  }

  async getStay(user: AuthUser, id: string) {
    const stay = await this.prisma.boardingStay.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: {
        kennel: true,
        customer: true,
        pet: { include: { vaccinations: true } },
        careLogs: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!stay) throw new NotFoundException('Boarding stay not found');
    return stay;
  }

  private async hasOverlap(kennelId: string, checkIn: Date, checkOut: Date, excludeId?: string) {
    const overlap = await this.prisma.boardingStay.findFirst({
      where: {
        kennelId,
        status: { in: ['reserved', 'checked_in'] },
        ...(excludeId ? { id: { not: excludeId } } : {}),
        checkIn: { lt: checkOut },
        checkOut: { gt: checkIn },
      },
    });
    return overlap;
  }

  async createStay(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const [customer, pet, kennel] = await Promise.all([
      this.prisma.customer.findFirst({ where: withBranchScope(user, { id: body.customerId, organizationId: user.organizationId }) }),
      this.prisma.pet.findFirst({ where: withBranchScope(user, { id: body.petId, organizationId: user.organizationId, customerId: body.customerId }) }),
      this.prisma.boardingKennel.findFirst({ where: { id: body.kennelId, organizationId: user.organizationId, branchId: branch.id } }),
    ]);
    if (!customer) throw new BadRequestException('Customer not found');
    if (!pet) throw new BadRequestException('Pet not found for this owner');
    if (!kennel) throw new BadRequestException('Kennel not found in this branch');
    const checkIn = new Date(body.checkIn);
    const checkOut = new Date(body.checkOut);
    if (!(checkIn < checkOut)) throw new BadRequestException('Check-out must be after check-in');
    if (await this.hasOverlap(kennel.id, checkIn, checkOut)) {
      throw new BadRequestException(`${kennel.name} is already booked for part of this period. Choose another kennel or dates.`);
    }
    const stay = await this.prisma.boardingStay.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        kennelId: kennel.id,
        customerId: customer.id,
        petId: pet.id,
        checkIn,
        checkOut,
        status: 'reserved',
        dailyRate: Number(body.dailyRate ?? kennel.dailyRate),
        deposit: Number(body.deposit) || 0,
        foodPlan: body.foodPlan || null,
        medicationPlan: body.medicationPlan || null,
        specialInstructions: body.specialInstructions || null,
        emergencyContact: body.emergencyContact || pet.emergencyPhone || customer.phone,
        consent: !!body.consent,
        vaccinationVerified: !!body.vaccinationVerified,
      },
      include: { kennel: true, pet: true, customer: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'BOARDING_RESERVE',
      entity: 'BoardingStay',
      entityId: stay.id,
      meta: { pet: pet.name, kennel: kennel.name, checkIn, checkOut },
    });
    return stay;
  }

  async updateStay(user: AuthUser, id: string, body: any) {
    const stay = await this.prisma.boardingStay.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!stay) throw new NotFoundException('Boarding stay not found');
    const data: any = {};
    for (const key of ['foodPlan', 'medicationPlan', 'specialInstructions', 'emergencyContact', 'consent', 'vaccinationVerified', 'extraCharges', 'extraNotes', 'status', 'dailyRate', 'deposit']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.checkIn) data.checkIn = new Date(body.checkIn);
    if (body.checkOut) data.checkOut = new Date(body.checkOut);
    if (body.kennelId) {
      const kennel = await this.prisma.boardingKennel.findFirst({
        where: { id: body.kennelId, organizationId: user.organizationId, branchId: stay.branchId },
      });
      if (!kennel) throw new BadRequestException('Invalid kennel');
      const checkIn = data.checkIn || stay.checkIn;
      const checkOut = data.checkOut || stay.checkOut;
      if (await this.hasOverlap(kennel.id, checkIn, checkOut, id)) {
        throw new BadRequestException('Kennel is already booked for these dates');
      }
      data.kennelId = kennel.id;
    }
    return this.prisma.boardingStay.update({ where: { id }, data });
  }

  async checkIn(user: AuthUser, id: string) {
    const stay = await this.prisma.boardingStay.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: { pet: { include: { vaccinations: true } }, kennel: true, customer: true },
    });
    if (!stay) throw new NotFoundException('Boarding stay not found');
    if (stay.status === 'checked_in') return stay;
    if (!['reserved'].includes(stay.status)) throw new BadRequestException('Only reserved stays can be checked in');
    if (!stay.consent) throw new BadRequestException('Boarding consent must be signed before check-in');
    if (!stay.vaccinationVerified) {
      throw new BadRequestException('Vaccination records must be verified before check-in');
    }
    if (!stay.pet.vaccinations.length) {
      throw new BadRequestException('No vaccination records found for this pet. Record vaccinations before boarding.');
    }
    const latest = [...stay.pet.vaccinations].sort((a, b) => +new Date(b.date) - +new Date(a.date))[0];
    if (latest.nextDue && new Date(latest.nextDue) < new Date()) {
      throw new BadRequestException(
        `Vaccination "${latest.vaccine}" expired on ${new Date(latest.nextDue).toLocaleDateString('en-IN')}. Renew before check-in.`,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      if (stay.deposit > 0 && !stay.depositReceived) {
        await tx.customer.update({
          where: { id: stay.customerId },
          data: { advanceBalance: { increment: stay.deposit } },
        });
        await tx.payment.create({
          data: {
            organizationId: user.organizationId,
            branchId: stay.branchId,
            customerId: stay.customerId,
            method: 'advance',
            amount: stay.deposit,
            notes: `Boarding deposit for stay ${stay.id}`,
            userId: user.userId,
          },
        });
        await tx.boardingStay.update({ where: { id }, data: { depositReceived: true } });
      }
      const updated = await tx.boardingStay.update({
        where: { id },
        data: { status: 'checked_in' },
        include: { kennel: true, pet: true, customer: true },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: stay.branchId,
        userId: user.userId,
        action: 'BOARDING_CHECKIN',
        entity: 'BoardingStay',
        entityId: id,
        meta: { pet: stay.pet.name, kennel: stay.kennel.name },
      }, tx);
      return updated;
    });
  }

  async checkOut(user: AuthUser, id: string, body: any) {
    const stay = await this.prisma.boardingStay.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: { kennel: true, pet: true, customer: true },
    });
    if (!stay) throw new NotFoundException('Boarding stay not found');
    if (stay.status !== 'checked_in') throw new BadRequestException('Only checked-in stays can be checked out');
    const checkOut = body.checkOut ? new Date(body.checkOut) : new Date();
    const days = Math.max(1, Math.ceil((checkOut.getTime() - new Date(stay.checkIn).getTime()) / 86400000));
    const boardingTotal = round2(days * stay.dailyRate);
    const extras = round2(Number(body.extraCharges ?? stay.extraCharges) || 0);
    const items: any[] = [{
      description: `Boarding — ${stay.kennel.name} (${days} night${days > 1 ? 's' : ''})`,
      qty: days,
      unitPrice: stay.dailyRate,
      gstRate: 0,
      hsn: '9963',
      refType: 'boarding',
      refId: stay.id,
    }];
    if (extras > 0) {
      items.push({
        description: body.extraNotes || 'Boarding extras (food, medication, grooming)',
        qty: 1,
        unitPrice: extras,
        gstRate: Number(body.extraGst ?? 18),
        hsn: '9997',
        refType: 'boarding_extra',
        refId: stay.id,
      });
    }
    const payments = [...(body.payments || [])];
    if (stay.deposit > 0) {
      const depositToApply = round2(Number(body.depositApplied ?? stay.deposit));
      if (depositToApply > 0) {
        payments.push({ method: 'advance', amount: depositToApply, notes: 'Boarding deposit applied' });
      }
    }
    const invoice = await this.billing.createInvoice(user, stay.branchId, {
      customerId: stay.customerId,
      type: 'boarding',
      items,
      payments,
      notes: `Boarding ${new Date(stay.checkIn).toLocaleDateString('en-IN')} – ${checkOut.toLocaleDateString('en-IN')} • ${stay.pet.name}`,
    });
    const updated = await this.prisma.boardingStay.update({
      where: { id },
      data: {
        status: 'checked_out',
        checkOut,
        invoiceId: invoice.id,
        extraCharges: extras,
        extraNotes: body.extraNotes || stay.extraNotes,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: stay.branchId,
      userId: user.userId,
      action: 'BOARDING_CHECKOUT',
      entity: 'BoardingStay',
      entityId: id,
      meta: { days, boardingTotal, extras, invoiceNo: invoice.invoiceNo },
    });
    return { stay: updated, invoice, days, boardingTotal };
  }

  async addCareLog(user: AuthUser, stayId: string, body: any) {
    const stay = await this.prisma.boardingStay.findFirst({
      where: withBranchScope(user, { id: stayId, organizationId: user.organizationId }),
    });
    if (!stay) throw new NotFoundException('Stay not found');
    if (stay.status !== 'checked_in') throw new BadRequestException('Care logs can only be added to checked-in pets');
    if (!body?.type) throw new BadRequestException('Care log type is required');
    return this.prisma.boardingCareLog.create({
      data: {
        stayId,
        petId: stay.petId,
        type: body.type,
        notes: body.notes || null,
        photoUrl: body.photoUrl || null,
        userId: user.userId,
      },
    });
  }

  async occupancy(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const now = new Date();
    const [kennels, active, upcoming] = await Promise.all([
      this.prisma.boardingKennel.findMany({ where: { organizationId: user.organizationId, branchId: branch.id, isActive: true } }),
      this.prisma.boardingStay.findMany({
        where: {
          organizationId: user.organizationId,
          branchId: branch.id,
          status: 'checked_in',
        },
        include: { pet: { select: { name: true } }, customer: { select: { name: true, phone: true } }, kennel: true },
      }),
      this.prisma.boardingStay.findMany({
        where: {
          organizationId: user.organizationId,
          branchId: branch.id,
          status: 'reserved',
          checkIn: { gte: now },
        },
        include: { pet: { select: { name: true } }, customer: { select: { name: true } } },
        orderBy: { checkIn: 'asc' },
        take: 20,
      }),
    ]);
    const capacity = kennels.reduce((s, k) => s + k.capacity, 0);
    return { capacity, occupied: active.length, occupancyPct: capacity ? Math.round((active.length / capacity) * 100) : 0, active, upcoming, kennels };
  }
}

@Controller('boarding')
export class BoardingController {
  constructor(private service: BoardingService) {}

  @Get('kennels')
  kennels(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.listKennels(user, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'BOARDING_STAFF')
  @Post('kennels')
  createKennel(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createKennel(user, body, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'BOARDING_STAFF')
  @Patch('kennels/:id')
  updateKennel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateKennel(user, id, body);
  }

  @Get('stays')
  stays(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.listStays(user, branchId, status, from, to);
  }

  @Get('occupancy')
  occupancy(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.occupancy(user, branchId);
  }

  @Get('stays/:id')
  stay(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getStay(user, id);
  }

  @Post('stays')
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createStay(user, branchId, body);
  }

  @Patch('stays/:id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateStay(user, id, body);
  }

  @Post('stays/:id/check-in')
  checkIn(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.checkIn(user, id);
  }

  @Post('stays/:id/check-out')
  checkOut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.checkOut(user, id, body);
  }

  @Post('stays/:id/care-logs')
  careLog(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.addCareLog(user, id, body);
  }
}

@Module({
  imports: [BillingModule],
  controllers: [BoardingController],
  providers: [BoardingService, AuditService],
  exports: [BoardingService],
})
export class BoardingModule {}
