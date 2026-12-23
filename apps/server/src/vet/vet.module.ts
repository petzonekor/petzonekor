import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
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
export class VetService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private billing: BillingService,
  ) {}

  async listVets(user: AuthUser) {
    const vets = await this.prisma.user.findMany({
      where: { organizationId: user.organizationId, role: 'VETERINARIAN', isActive: true },
      select: { id: true, name: true, email: true, phone: true, qualification: true, clinicalRegistration: true, branchId: true, branch: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    return vets;
  }

  async listAppointments(user: AuthUser, branchIdReq: string | undefined, date?: string, status?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const day = date ? new Date(date) : new Date();
    day.setHours(0, 0, 0, 0);
    const next = new Date(day.getTime() + 86400000);
    return this.prisma.vetAppointment.findMany({
      where: {
        organizationId: user.organizationId,
        branchId: branch.id,
        date: { gte: day, lt: next },
        ...(status && status !== 'all' ? { status } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        pet: { select: { id: true, name: true, species: true, breed: true, allergies: true, weightKg: true } },
        vet: { select: { id: true, name: true } },
      },
      orderBy: [{ startTime: 'asc' }, { queueNo: 'asc' }],
    });
  }

  async createAppointment(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const [customer, pet] = await Promise.all([
      this.prisma.customer.findFirst({ where: withBranchScope(user, { id: body.customerId, organizationId: user.organizationId }) }),
      this.prisma.pet.findFirst({ where: withBranchScope(user, { id: body.petId, organizationId: user.organizationId, customerId: body.customerId }) }),
    ]);
    if (!customer) throw new BadRequestException('Customer not found');
    if (!pet) throw new BadRequestException('Pet not found for this owner');
    if (!body.date) throw new BadRequestException('Date is required');
    const day = new Date(body.date);
    day.setHours(0, 0, 0, 0);
    let queueNo: number | undefined;
    if (body.isWalkIn || !body.startTime) {
      const count = await this.prisma.vetAppointment.count({
        where: { organizationId: user.organizationId, branchId: branch.id, date: { gte: day, lt: new Date(day.getTime() + 86400000) }, isWalkIn: true },
      });
      queueNo = count + 1;
    }
    if (body.vetId) {
      const vet = await this.prisma.user.findFirst({
        where: withBranchScope(user, { id: body.vetId, organizationId: user.organizationId, role: 'VETERINARIAN' }),
      });
      if (!vet) throw new BadRequestException('Veterinarian not found');
    }
    const appt = await this.prisma.vetAppointment.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        customerId: customer.id,
        petId: pet.id,
        vetId: body.vetId || null,
        date: day,
        startTime: body.startTime || `${9 + Math.min(queueNo || 0, 8)}:00`,
        type: body.type || 'consultation',
        reason: body.reason || null,
        queueNo: queueNo || null,
        isWalkIn: !!body.isWalkIn,
        status: body.status || (body.isWalkIn ? 'waiting' : 'booked'),
      },
      include: { pet: true, customer: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'VET_APPOINTMENT_CREATE',
      entity: 'VetAppointment',
      entityId: appt.id,
      meta: { pet: pet.name, type: appt.type, walkIn: appt.isWalkIn },
    });
    return appt;
  }

  async updateAppointment(user: AuthUser, id: string, body: any) {
    const appt = await this.prisma.vetAppointment.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!appt) throw new NotFoundException('Appointment not found');
    const data: any = {};
    for (const key of ['status', 'reason', 'vetId', 'startTime']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.date) data.date = new Date(body.date);
    return this.prisma.vetAppointment.update({ where: { id }, data });
  }

  async createRecord(user: AuthUser, body: any) {
    if (user.role !== 'VETERINARIAN') {
      throw new ForbiddenException('Only an authorized veterinarian can create clinical records');
    }
    if (!body?.petId) throw new BadRequestException('Pet is required');
    const pet = await this.prisma.pet.findFirst({
      where: withBranchScope(user, { id: body.petId, organizationId: user.organizationId }),
    });
    if (!pet) throw new NotFoundException('Pet not found');
    const branch = await resolveBranch(this.prisma, user, body.branchId);
    if (!body.diagnosis && !body.chiefComplaint && !body.prescription) {
      throw new BadRequestException('Enter at least a complaint, diagnosis or prescription');
    }
    const record = await this.prisma.medicalRecord.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        petId: pet.id,
        vetId: user.userId,
        visitDate: body.visitDate ? new Date(body.visitDate) : new Date(),
        type: body.type || 'consultation',
        chiefComplaint: body.chiefComplaint || null,
        examination: body.examination || null,
        temperature: body.temperature !== undefined && body.temperature !== '' ? Number(body.temperature) : null,
        weightKg: body.weightKg !== undefined && body.weightKg !== '' ? Number(body.weightKg) : null,
        diagnosis: body.diagnosis || null,
        prescription: body.prescription || null,
        treatment: body.treatment || null,
        labReport: body.labReport || null,
        attachments: body.attachments || null,
        followUpDate: body.followUpDate ? new Date(body.followUpDate) : null,
        notes: body.notes || null,
      },
      include: { vet: { select: { name: true } } },
    });
    if (body.weightKg) {
      await this.prisma.pet.update({ where: { id: pet.id }, data: { weightKg: Number(body.weightKg) } });
    }
    if (record.followUpDate) {
      await this.prisma.reminder.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          customerId: pet.customerId,
          petId: pet.id,
          type: 'vet_followup',
          dueDate: record.followUpDate,
          templateKey: 'vet_followup',
          notes: body.diagnosis || 'Follow-up consultation',
        },
      });
    }
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'MEDICAL_RECORD_CREATE',
      entity: 'MedicalRecord',
      entityId: record.id,
      meta: { petId: pet.id, type: record.type },
    });
    return record;
  }

  async updateRecord(user: AuthUser, id: string, body: any) {
    if (user.role !== 'VETERINARIAN') {
      throw new ForbiddenException('Only an authorized veterinarian can amend clinical records');
    }
    const record = await this.prisma.medicalRecord.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!record) throw new NotFoundException('Record not found');
    if (record.vetId && record.vetId !== user.userId) {
      throw new ForbiddenException('Only the treating veterinarian can amend this record');
    }
    const allowed = ['chiefComplaint', 'examination', 'diagnosis', 'prescription', 'treatment', 'labReport', 'attachments', 'notes'];
    const data: any = {};
    for (const key of allowed) if (body[key] !== undefined) data[key] = body[key];
    if (body.temperature !== undefined) data.temperature = body.temperature === '' ? null : Number(body.temperature);
    if (body.weightKg !== undefined) data.weightKg = body.weightKg === '' ? null : Number(body.weightKg);
    if (body.followUpDate !== undefined) data.followUpDate = body.followUpDate ? new Date(body.followUpDate) : null;
    data.notes = `${record.notes || ''}\nAmended ${new Date().toISOString()} by ${user.name}`.trim();
    const updated = await this.prisma.medicalRecord.update({ where: { id }, data });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: record.branchId,
      userId: user.userId,
      action: 'MEDICAL_RECORD_AMEND',
      entity: 'MedicalRecord',
      entityId: id,
      meta: { before: record, after: data },
    });
    return updated;
  }

  async petHistory(user: AuthUser, petId: string) {
    return this.prisma.medicalRecord.findMany({
      where: { petId, organizationId: user.organizationId },
      include: { vet: { select: { name: true } }, branch: { select: { name: true } } },
      orderBy: { visitDate: 'desc' },
    });
  }

  async vitals(user: AuthUser, petId: string) {
    const rows = await this.prisma.medicalRecord.findMany({
      where: { petId, organizationId: user.organizationId, OR: [{ weightKg: { not: null } }, { temperature: { not: null } }] },
      select: { visitDate: true, weightKg: true, temperature: true, vet: { select: { name: true } } },
      orderBy: { visitDate: 'asc' },
    });
    return rows;
  }

  async completeAppointment(user: AuthUser, id: string, body: any) {
    const appt = await this.prisma.vetAppointment.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: { pet: true, customer: true, vet: true },
    });
    if (!appt) throw new NotFoundException('Appointment not found');
    if (appt.status === 'completed') throw new BadRequestException('Visit already completed');
    const fee = round2(Number(body.consultationFee) || 0);
    let invoice = null;
    if (fee > 0) {
      invoice = await this.billing.createInvoice(user, appt.branchId, {
        customerId: appt.customerId,
        type: 'veterinary',
        items: [{
          description: `Veterinary consultation — ${appt.pet.name}${appt.vet ? ` (Dr. ${appt.vet.name})` : ''}`,
          qty: 1,
          unitPrice: fee,
          gstRate: Number(body.gstRate ?? 18),
          hsn: '9997',
          refType: 'vet_appointment',
          refId: appt.id,
        }],
        payments: body.payments || [],
        notes: body.notes || appt.reason || 'Veterinary consultation',
      });
    }
    const updated = await this.prisma.vetAppointment.update({
      where: { id },
      data: { status: 'completed', invoiceId: invoice?.id || null },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: appt.branchId,
      userId: user.userId,
      action: 'VET_VISIT_COMPLETE',
      entity: 'VetAppointment',
      entityId: id,
      meta: { fee, invoiceNo: invoice?.invoiceNo },
    });
    return { appointment: updated, invoice };
  }
}

@Controller('vet')
export class VetController {
  constructor(private service: VetService) {}

  @Get('vets')
  vets(@CurrentUser() user: AuthUser) {
    return this.service.listVets(user);
  }

  @Get('appointments')
  appointments(
    @CurrentUser() user: AuthUser,
    @Query('date') date?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.listAppointments(user, branchId, date, status);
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

  @Get('pets/:petId/history')
  history(@CurrentUser() user: AuthUser, @Param('petId') petId: string) {
    return this.service.petHistory(user, petId);
  }

  @Get('pets/:petId/vitals')
  vitals(@CurrentUser() user: AuthUser, @Param('petId') petId: string) {
    return this.service.vitals(user, petId);
  }

  @Roles('VETERINARIAN')
  @Post('records')
  createRecord(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createRecord(user, body);
  }

  @Roles('VETERINARIAN')
  @Patch('records/:id')
  updateRecord(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateRecord(user, id, body);
  }
}

@Module({
  imports: [BillingModule],
  controllers: [VetController],
  providers: [VetService, AuditService],
  exports: [VetService],
})
export class VetModule {}
