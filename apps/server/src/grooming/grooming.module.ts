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
import { AuthUser, CurrentUser, Roles, canManage } from '../common/auth';
import { resolveBranch, withBranchScope } from '../common/context';
import { BillingModule } from '../billing/billing.module';
import { BillingService } from '../billing/billing.module';

function minutes(hhmm: string): number {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

@Injectable()
export class GroomingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private billing: BillingService,
  ) {}

  listServices(user: AuthUser) {
    return this.prisma.groomingService.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { price: 'asc' },
    });
  }

  async createService(user: AuthUser, body: any) {
    if (!body?.name?.trim() || !(Number(body.price) >= 0)) {
      throw new BadRequestException('Service name and price are required');
    }
    return this.prisma.groomingService.create({
      data: {
        organizationId: user.organizationId,
        name: body.name.trim(),
        durationMin: Number(body.durationMin) || 60,
        price: Number(body.price),
        gstRate: Number(body.gstRate ?? 18),
        sac: body.sac || '9997',
        isActive: body.isActive !== false,
      },
    });
  }

  async updateService(user: AuthUser, id: string, body: any) {
    const svc = await this.prisma.groomingService.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!svc) throw new NotFoundException('Service not found');
    const data: any = {};
    for (const key of ['name', 'durationMin', 'price', 'gstRate', 'sac', 'isActive']) {
      if (body[key] !== undefined) data[key] = ['durationMin', 'price', 'gstRate'].includes(key) ? Number(body[key]) : body[key];
    }
    return this.prisma.groomingService.update({ where: { id }, data });
  }

  listPackages(user: AuthUser) {
    return this.prisma.groomingPackage.findMany({
      where: { organizationId: user.organizationId },
      include: { service: { select: { name: true } }, _count: { select: { purchases: true } } },
      orderBy: { price: 'asc' },
    });
  }

  async createPackage(user: AuthUser, body: any) {
    const sessions = Number(body.sessions);
    if (!body?.name || !(sessions > 0) || !(Number(body.price) >= 0)) {
      throw new BadRequestException('Package name, sessions and price are required');
    }
    return this.prisma.groomingPackage.create({
      data: {
        organizationId: user.organizationId,
        name: body.name,
        serviceId: body.serviceId || null,
        sessions,
        price: Number(body.price),
        validityDays: Number(body.validityDays) || 365,
      },
    });
  }

  async sellPackage(user: AuthUser, packageId: string, body: any, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const pkg = await this.prisma.groomingPackage.findFirst({
      where: withBranchScope(user, { id: packageId, organizationId: user.organizationId }),
    });
    if (!pkg) throw new NotFoundException('Package not found');
    const customer = await this.prisma.customer.findFirst({
      where: withBranchScope(user, { id: body.customerId, organizationId: user.organizationId }),
    });
    if (!customer) throw new BadRequestException('Customer is required');
    if (body.petId) {
      const pet = await this.prisma.pet.findFirst({ where: { id: body.petId, customerId: customer.id } });
      if (!pet) throw new BadRequestException('Pet does not belong to this customer');
    }
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + pkg.validityDays);
    const purchase = await this.prisma.packagePurchase.create({
      data: {
        organizationId: user.organizationId,
        customerId: customer.id,
        petId: body.petId || null,
        packageId,
        sessionsTotal: pkg.sessions,
        pricePaid: pkg.price,
        expiresAt,
      },
    });
    try {
      const invoice = await this.billing.createInvoice(user, branch.id, {
        customerId: customer.id,
        type: 'grooming',
        items: [{
          description: `${pkg.name} (${pkg.sessions} sessions)`,
          qty: 1,
          unitPrice: pkg.price,
          gstRate: 18,
          hsn: '9997',
          refType: 'grooming_package',
          refId: purchase.id,
        }],
        payments: body.payments || [],
        notes: `Prepaid grooming package — ${pkg.name}`,
      });
      return { purchase, invoice };
    } catch (e) {
      await this.prisma.packagePurchase.delete({ where: { id: purchase.id } });
      throw e;
    }
  }

  async listAppointments(user: AuthUser, branchIdReq: string | undefined, from?: string, to?: string, status?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, branchId: branch.id };
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = new Date(to + 'T23:59:59');
    }
    if (status && status !== 'all') where.status = status;
    return this.prisma.groomingAppointment.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        pet: { select: { id: true, name: true, species: true, breed: true, allergies: true, photoUrl: true } },
        service: true,
        groomer: { select: { id: true, name: true } },
        packageBuy: { include: { package: { select: { name: true } } } },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 500,
    });
  }

  async createAppointment(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const [customer, pet, service] = await Promise.all([
      this.prisma.customer.findFirst({ where: withBranchScope(user, { id: body.customerId, organizationId: user.organizationId }) }),
      this.prisma.pet.findFirst({ where: withBranchScope(user, { id: body.petId, organizationId: user.organizationId, customerId: body.customerId }) }),
      this.prisma.groomingService.findFirst({ where: { id: body.serviceId, organizationId: user.organizationId } }),
    ]);
    if (!customer) throw new BadRequestException('Customer not found');
    if (!pet) throw new BadRequestException('Pet not found for this owner');
    if (!service) throw new BadRequestException('Grooming service not found');
    if (!body.date || !body.startTime) throw new BadRequestException('Date and start time are required');
    const day = new Date(body.date);
    day.setHours(0, 0, 0, 0);
    if (body.groomerId) {
      const groomer = await this.prisma.user.findFirst({
        where: withBranchScope(user, { id: body.groomerId, organizationId: user.organizationId, isActive: true }),
      });
      if (!groomer) throw new BadRequestException('Groomer not found');
      const sameDay = await this.prisma.groomingAppointment.findMany({
        where: {
          organizationId: user.organizationId,
          groomerId: body.groomerId,
          date: { gte: day, lt: new Date(day.getTime() + 86400000) },
          status: { notIn: ['cancelled', 'no_show'] },
        },
        include: { service: true },
      });
      const start = minutes(body.startTime);
      const end = start + service.durationMin;
      for (const a of sameDay) {
        const aStart = minutes(a.startTime);
        const aEnd = aStart + a.service.durationMin;
        if (start < aEnd && end > aStart) {
          throw new BadRequestException(
            `Groomer is already booked at ${a.startTime} (${a.service.name}). Choose another slot.`,
          );
        }
      }
    }
    const appt = await this.prisma.groomingAppointment.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        customerId: customer.id,
        petId: pet.id,
        groomerId: body.groomerId || null,
        serviceId: service.id,
        date: day,
        startTime: body.startTime,
        price: Number(body.price ?? service.price),
        notes: body.notes || null,
        consent: !!body.consent,
        packageBuyId: body.packageBuyId || null,
        status: body.status || 'booked',
      },
      include: { service: true, pet: true, customer: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'GROOMING_BOOK',
      entity: 'GroomingAppointment',
      entityId: appt.id,
      meta: { pet: pet.name, service: service.name, date: body.date, startTime: body.startTime },
    });
    return appt;
  }

  async updateAppointment(user: AuthUser, id: string, body: any) {
    const appt = await this.prisma.groomingAppointment.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!appt) throw new NotFoundException('Appointment not found');
    if (body.status === 'cancelled' && !canManage(user.role) && appt.date > new Date()) {
      // staff may cancel their branch's appointment; restricted only for already completed records
    }
    const data: any = {};
    for (const key of ['status', 'notes', 'staffNotes', 'consent', 'beforePhoto', 'afterPhoto', 'feedback', 'rating', 'groomerId', 'startTime', 'price']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.date) data.date = new Date(body.date);
    if (data.price !== undefined) data.price = Number(data.price);
    const updated = await this.prisma.groomingAppointment.update({ where: { id }, data });
    if (data.status && ['cancelled', 'no_show'].includes(data.status)) {
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: appt.branchId,
        userId: user.userId,
        action: 'GROOMING_CANCEL',
        entity: 'GroomingAppointment',
        entityId: id,
        meta: { status: data.status },
      });
    }
    return updated;
  }

  async completeAppointment(user: AuthUser, id: string, body: any) {
    const appt = await this.prisma.groomingAppointment.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: { service: true, pet: true, customer: true, branch: true },
    });
    if (!appt) throw new NotFoundException('Appointment not found');
    if (appt.status === 'completed') throw new BadRequestException('Appointment is already completed');
    if (!appt.consent) throw new BadRequestException('Grooming consent must be recorded before completing the service');

    if (body.usePackage && appt.packageBuyId) {
      const pkg = await this.prisma.packagePurchase.findFirst({
        where: { id: appt.packageBuyId, organizationId: user.organizationId },
      });
      if (!pkg || pkg.status !== 'active') throw new BadRequestException('Package is not active');
      if (pkg.sessionsUsed >= pkg.sessionsTotal) throw new BadRequestException('No sessions remaining in this package');
      if (pkg.expiresAt && new Date(pkg.expiresAt) < new Date()) {
        throw new BadRequestException('Package has expired');
      }
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.packagePurchase.update({
          where: { id: pkg.id },
          data: {
            sessionsUsed: { increment: 1 },
            status: pkg.sessionsUsed + 1 >= pkg.sessionsTotal ? 'exhausted' : 'active',
          },
        });
        return tx.groomingAppointment.update({
          where: { id },
          data: {
            status: 'completed',
            staffNotes: body.staffNotes || appt.staffNotes,
            afterPhoto: body.afterPhoto || appt.afterPhoto,
            feedback: body.feedback || appt.feedback,
            rating: body.rating || appt.rating,
          },
        });
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: appt.branchId,
        userId: user.userId,
        action: 'GROOMING_COMPLETE_PACKAGE',
        entity: 'GroomingAppointment',
        entityId: id,
        meta: { packageBuyId: pkg.id },
      });
      return { appointment: updated, package: { ...pkg, sessionsUsed: pkg.sessionsUsed + 1 }, invoice: null };
    }

    const invoice = await this.billing.createInvoice(user, appt.branchId, {
      customerId: appt.customerId,
      type: 'grooming',
      items: [{
        description: `${appt.service.name} — ${appt.pet.name}`,
        qty: 1,
        unitPrice: Number(body.price ?? appt.price),
        discount: Number(body.discount) || 0,
        gstRate: appt.service.gstRate,
        hsn: appt.service.sac,
        refType: 'grooming',
        refId: appt.id,
      }],
      payments: body.payments || [],
      notes: body.notes || `Grooming: ${appt.service.name}`,
    });
    const updated = await this.prisma.groomingAppointment.update({
      where: { id },
      data: {
        status: 'completed',
        invoiceId: invoice.id,
        staffNotes: body.staffNotes || appt.staffNotes,
        afterPhoto: body.afterPhoto || appt.afterPhoto,
        feedback: body.feedback || appt.feedback,
        rating: body.rating || appt.rating,
      },
    });
    return { appointment: updated, invoice };
  }

  async availability(user: AuthUser, branchIdReq: string | undefined, date: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    const [appts, groomers, services] = await Promise.all([
      this.prisma.groomingAppointment.findMany({
        where: {
          organizationId: user.organizationId,
          branchId: branch.id,
          date: { gte: day, lt: new Date(day.getTime() + 86400000) },
          status: { notIn: ['cancelled', 'no_show'] },
        },
        include: { service: true, groomer: { select: { name: true } } },
      }),
      this.prisma.user.findMany({
        where: { organizationId: user.organizationId, role: 'GROOMER', isActive: true },
        select: { id: true, name: true },
      }),
      this.prisma.groomingService.findMany({ where: { organizationId: user.organizationId, isActive: true } }),
    ]);
    return { date, appointments: appts, groomers, services };
  }
}

@Controller('grooming')
export class GroomingController {
  constructor(private service: GroomingService) {}

  @Get('services')
  services(@CurrentUser() user: AuthUser) {
    return this.service.listServices(user);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Post('services')
  createService(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createService(user, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Patch('services/:id')
  updateService(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateService(user, id, body);
  }

  @Get('packages')
  packages(@CurrentUser() user: AuthUser) {
    return this.service.listPackages(user);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Post('packages')
  createPackage(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createPackage(user, body);
  }

  @Post('packages/:id/sell')
  sellPackage(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.sellPackage(user, id, body, branchId);
  }

  @Get('appointments')
  appointments(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.listAppointments(user, branchId, from, to, status);
  }

  @Get('availability')
  availability(@CurrentUser() user: AuthUser, @Query('date') date: string, @Query('branchId') branchId?: string) {
    return this.service.availability(user, branchId, date || new Date().toISOString().slice(0, 10));
  }

  @Post('appointments')
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createAppointment(user, branchId, body);
  }

  @Patch('appointments/:id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateAppointment(user, id, body);
  }

  @Post('appointments/:id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.completeAppointment(user, id, body);
  }
}

@Module({
  imports: [BillingModule],
  controllers: [GroomingController],
  providers: [GroomingService, AuditService],
  exports: [GroomingService],
})
export class GroomingModule {}
