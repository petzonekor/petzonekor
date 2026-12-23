import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { ageFromDob } from '../common/gst';
import { resolveBranch, scopedBranchId } from '../common/context';

const MEMBERSHIPS = ['NONE', 'SILVER', 'GOLD', 'PLATINUM'];

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(user: AuthUser, search?: string, page = 1, take = 50, requestedBranchId?: string) {
    const branchId = scopedBranchId(user, requestedBranchId);
    const where: any = { organizationId: user.organizationId, ...(branchId ? { branchId } : {}) };
    if (search?.trim()) {
      where.OR = [
        { name: { contains: search.trim() } },
        { phone: { contains: search.trim() } },
        { pets: { some: { name: { contains: search.trim() } } } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        include: {
          pets: { select: { id: true, name: true, species: true, breed: true } },
          _count: { select: { invoices: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (Math.max(page, 1) - 1) * take,
        take,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return { rows, total, page, take };
  }

  async get(user: AuthUser, id: string, requestedBranchId?: string) {
    const branchId = scopedBranchId(user, requestedBranchId);
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId: user.organizationId, ...(branchId ? { branchId } : {}) },
      include: {
        pets: true,
        invoices: { orderBy: { date: 'desc' }, take: 30 },
        packageBuys: { include: { package: true }, orderBy: { purchasedAt: 'desc' } },
        loyalty: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const stats = await this.prisma.invoice.aggregate({
      where: { customerId: id, status: { not: 'void' } },
      _sum: { total: true, balance: true },
      _count: true,
    });
    return {
      ...customer,
      stats: {
        lifetimeValue: stats._sum.total || 0,
        outstanding: stats._sum.balance || 0,
        invoices: stats._count,
      },
      pets: customer.pets.map((p) => ({ ...p, age: ageFromDob(p.dob) })),
    };
  }

  async create(user: AuthUser, body: any, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    if (!body?.name?.trim()) throw new BadRequestException('Customer name is required');
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (phone.length < 10) throw new BadRequestException('A valid 10-digit phone number is required');
    const existing = await this.prisma.customer.findFirst({
      where: { organizationId: user.organizationId, phone },
    });
    if (existing) throw new BadRequestException(`A customer with this phone already exists: ${existing.name}`);
    const customer = await this.prisma.customer.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        name: body.name.trim(),
        phone,
        whatsapp: body.whatsapp ? String(body.whatsapp).replace(/\D/g, '') : phone,
        email: body.email || null,
        address: body.address || null,
        area: body.area || null,
        state: body.state || null,
        gstin: body.gstin ? String(body.gstin).toUpperCase() : null,
        birthday: body.birthday ? new Date(body.birthday) : null,
        notes: body.notes || null,
        membership: MEMBERSHIPS.includes(body.membership) ? body.membership : 'NONE',
        membershipExpiry: body.membershipExpiry ? new Date(body.membershipExpiry) : null,
        consentWhatsapp: body.consentWhatsapp !== false,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'CUSTOMER_CREATE',
      entity: 'Customer',
      entityId: customer.id,
      meta: { name: customer.name, phone },
    });
    return customer;
  }

  async update(user: AuthUser, id: string, body: any) {
    const existing = await this.prisma.customer.findFirst({
      where: { id, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
    });
    if (!existing) throw new NotFoundException('Customer not found');
    const phone = body.phone !== undefined ? String(body.phone).replace(/\D/g, '') : undefined;
    if (phone && phone.length < 10) throw new BadRequestException('A valid phone number is required');
    if (phone && phone !== existing.phone) {
      const dup = await this.prisma.customer.findFirst({
        where: { organizationId: user.organizationId, phone, NOT: { id } },
      });
      if (dup) throw new BadRequestException('Another customer already uses this phone');
    }
    const data: any = {};
    for (const key of ['name', 'email', 'address', 'area', 'notes', 'membership', 'consentWhatsapp', 'optOut']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.state !== undefined) data.state = body.state || null;
    if (body.gstin !== undefined) {
      data.gstin = body.gstin ? String(body.gstin).toUpperCase() : null;
      if (data.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(data.gstin)) {
        throw new BadRequestException('Customer GSTIN format looks invalid');
      }
    }
    if (phone) { data.phone = phone; data.whatsapp = body.whatsapp ? String(body.whatsapp).replace(/\D/g, '') : phone; }
    else if (body.whatsapp !== undefined) data.whatsapp = String(body.whatsapp).replace(/\D/g, '');
    if (body.birthday !== undefined) data.birthday = body.birthday ? new Date(body.birthday) : null;
    if (body.membershipExpiry !== undefined) data.membershipExpiry = body.membershipExpiry ? new Date(body.membershipExpiry) : null;
    if (data.membership && !MEMBERSHIPS.includes(data.membership)) throw new BadRequestException('Invalid membership tier');
    const updated = await this.prisma.customer.update({ where: { id }, data });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: user.branchId,
      userId: user.userId,
      action: 'CUSTOMER_UPDATE',
      entity: 'Customer',
      entityId: id,
      meta: data,
    });
    return updated;
  }

  async adjustLoyalty(user: AuthUser, id: string, body: { points: number; type?: string; notes?: string }) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const points = Math.trunc(Number(body.points));
    if (!points) throw new BadRequestException('Points must be non-zero');
    if (points < 0 && customer.loyaltyPoints + points < 0) {
      throw new BadRequestException('Customer does not have enough loyalty points');
    }
    const type = body.type || (points > 0 ? 'adjust_credit' : 'adjust_debit');
    const [txn, updated] = await this.prisma.$transaction([
      this.prisma.loyaltyTransaction.create({
        data: {
          organizationId: user.organizationId,
          customerId: id,
          points,
          type,
          notes: body.notes || null,
        },
      }),
      this.prisma.customer.update({
        where: { id },
        data: { loyaltyPoints: { increment: points } },
      }),
    ]);
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'LOYALTY_ADJUST',
      entity: 'Customer',
      entityId: id,
      meta: { points, type },
    });
    return { transaction: txn, customer: updated };
  }

  async setMembership(user: AuthUser, id: string, body: { membership: string; expiry?: string }) {
    if (!MEMBERSHIPS.includes(body.membership)) throw new BadRequestException('Invalid tier');
    const owned = await this.prisma.customer.findFirst({
      where: { id, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
    });
    if (!owned) throw new NotFoundException('Customer not found');
    const customer = await this.prisma.customer.update({
      where: { id },
      data: {
        membership: body.membership,
        membershipExpiry: body.expiry ? new Date(body.expiry) : null,
      },
    });
    return customer;
  }

  async listPets(user: AuthUser, search?: string, requestedBranchId?: string) {
    const branchId = scopedBranchId(user, requestedBranchId);
    const where: any = {
      organizationId: user.organizationId,
      isActive: true,
      ...(branchId ? { branchId } : {}),
    };
    if (search?.trim()) {
      where.OR = [
        { name: { contains: search.trim() } },
        { customer: { name: { contains: search.trim() } } },
        { customer: { phone: { contains: search.trim() } } },
      ];
    }
    const pets = await this.prisma.pet.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        _count: { select: { vaccinations: true, medical: true, appointments: true, stays: true } },
      },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return pets.map((p) => ({ ...p, age: ageFromDob(p.dob) }));
  }

  async getPet(user: AuthUser, id: string) {
    const pet = await this.prisma.pet.findFirst({
      where: { id, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
      include: {
        customer: true,
        vaccinations: { orderBy: { date: 'desc' } },
        dewormings: { orderBy: { date: 'desc' } },
        medical: { orderBy: { visitDate: 'desc' }, include: { vet: { select: { name: true } } } },
        appointments: { include: { service: true, groomer: { select: { name: true } } }, orderBy: { date: 'desc' }, take: 20 },
        stays: { include: { kennel: true }, orderBy: { checkIn: 'desc' }, take: 20 },
        vetAppts: { include: { vet: { select: { name: true } } }, orderBy: { date: 'desc' }, take: 20 },
        packageBuys: { include: { package: true }, orderBy: { purchasedAt: 'desc' } },
      },
    });
    if (!pet) throw new NotFoundException('Pet not found');
    return { ...pet, age: ageFromDob(pet.dob), timeline: await this.petTimeline(user, id) };
  }

  async petTimeline(user: AuthUser, petId: string) {
    const pet = await this.prisma.pet.findFirst({
      where: { id: petId, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
    });
    if (!pet) throw new NotFoundException('Pet not found');
    const events: any[] = [];
    const customer = await this.prisma.customer.findUnique({ where: { id: pet.customerId } });

    const [invoices, payments, groom, stays, vet, reminders, vaccs, deworms, medical] = await Promise.all([
      this.prisma.invoice.findMany({ where: { customerId: pet.customerId }, orderBy: { date: 'desc' }, take: 30 }),
      this.prisma.payment.findMany({ where: { customerId: pet.customerId }, orderBy: { date: 'desc' }, take: 30 }),
      this.prisma.groomingAppointment.findMany({ where: { petId, organizationId: user.organizationId }, include: { service: true }, orderBy: { date: 'desc' }, take: 30 }),
      this.prisma.boardingStay.findMany({ where: { petId, organizationId: user.organizationId }, include: { kennel: true }, orderBy: { checkIn: 'desc' }, take: 30 }),
      this.prisma.vetAppointment.findMany({ where: { petId, organizationId: user.organizationId }, orderBy: { date: 'desc' }, take: 30 }),
      this.prisma.reminder.findMany({ where: { petId, organizationId: user.organizationId }, orderBy: { dueDate: 'desc' }, take: 30 }),
      this.prisma.vaccination.findMany({ where: { petId }, orderBy: { date: 'desc' }, take: 10 }),
      this.prisma.deworming.findMany({ where: { petId }, orderBy: { date: 'desc' }, take: 10 }),
      this.prisma.medicalRecord.findMany({ where: { petId }, orderBy: { visitDate: 'desc' }, take: 20 }),
    ]);

    for (const i of invoices) events.push({ id: `inv-${i.id}`, date: i.date, type: 'invoice', title: `${i.type} bill ${i.invoiceNo}`, amount: i.total, status: i.status, refId: i.id });
    for (const p of payments) events.push({ id: `pay-${p.id}`, date: p.date, type: 'payment', title: `Payment received (${p.method.toUpperCase()})`, amount: p.amount, status: 'paid', refId: p.id });
    for (const g of groom) events.push({ id: `gr-${g.id}`, date: g.date, type: 'grooming', title: `Grooming: ${g.service.name}`, amount: g.price, status: g.status, refId: g.id });
    for (const s of stays) events.push({ id: `st-${s.id}`, date: s.checkIn, type: 'boarding', title: `Boarding: ${s.kennel.name}`, amount: s.dailyRate, status: s.status, refId: s.id });
    for (const v of vet) events.push({ id: `vet-${v.id}`, date: v.date, type: 'veterinary', title: `${v.type} visit`, status: v.status, refId: v.id });
    for (const m of medical) events.push({ id: `med-${m.id}`, date: m.visitDate, type: 'medical', title: m.diagnosis ? `Diagnosis: ${m.diagnosis}` : `Clinical record (${m.type})`, refId: m.id });
    for (const r of reminders) events.push({ id: `rem-${r.id}`, date: r.dueDate, type: 'reminder', title: `${r.type.replace(/_/g, ' ')} reminder`, status: r.status, refId: r.id });
    for (const v of vaccs) events.push({ id: `vac-${v.id}`, date: v.date, type: 'vaccination', title: `Vaccination: ${v.vaccine}`, status: 'done', refId: v.id });
    for (const d of deworms) events.push({ id: `dw-${d.id}`, date: d.date, type: 'deworming', title: `Deworming: ${d.product}`, status: 'done', refId: d.id });

    return {
      pet: { id: pet.id, name: (await this.prisma.pet.findUnique({ where: { id: petId }, select: { name: true } }))?.name },
      customer,
      events: events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 120),
    };
  }

  async createPet(user: AuthUser, body: any) {
    if (!body?.name?.trim()) throw new BadRequestException('Pet name is required');
    if (!body?.customerId) throw new BadRequestException('Owner is required');
    const customer = await this.prisma.customer.findFirst({
      where: { id: body.customerId, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) },
    });
    if (!customer) throw new NotFoundException('Owner not found');
    return this.prisma.pet.create({
      data: {
        organizationId: user.organizationId,
        branchId: customer.branchId,
        customerId: body.customerId,
        name: body.name.trim(),
        species: body.species || 'Dog',
        breed: body.breed || null,
        gender: body.gender || null,
        dob: body.dob ? new Date(body.dob) : null,
        weightKg: body.weightKg !== undefined && body.weightKg !== '' ? Number(body.weightKg) : null,
        temperament: body.temperament || null,
        allergies: body.allergies || null,
        medicalNotes: body.medicalNotes || null,
        microchip: body.microchip || null,
        photoUrl: body.photoUrl || null,
        emergencyContact: body.emergencyContact || null,
        emergencyPhone: body.emergencyPhone || null,
        vetName: body.vetName || null,
        vetPhone: body.vetPhone || null,
      },
    });
  }

  async updatePet(user: AuthUser, id: string, body: any) {
    const pet = await this.prisma.pet.findFirst({ where: { id, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) } });
    if (!pet) throw new NotFoundException('Pet not found');
    const data: any = {};
    for (const key of ['name', 'species', 'breed', 'gender', 'temperament', 'allergies', 'medicalNotes', 'microchip', 'photoUrl', 'emergencyContact', 'emergencyPhone', 'vetName', 'vetPhone']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.dob !== undefined) data.dob = body.dob ? new Date(body.dob) : null;
    if (body.weightKg !== undefined) data.weightKg = body.weightKg === '' || body.weightKg === null ? null : Number(body.weightKg);
    if (body.isActive !== undefined) data.isActive = !!body.isActive;
    const updated = await this.prisma.pet.update({ where: { id }, data });
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'PET_UPDATE',
      entity: 'Pet',
      entityId: id,
      meta: data,
    });
    return updated;
  }

  async addVaccination(user: AuthUser, petId: string, body: any) {
    const pet = await this.prisma.pet.findFirst({ where: { id: petId, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) } });
    if (!pet) throw new NotFoundException('Pet not found');
    if (!body?.vaccine) throw new BadRequestException('Vaccine name is required');
    if (!body?.date) throw new BadRequestException('Vaccination date is required');
    const row = await this.prisma.vaccination.create({
      data: {
        petId,
        vaccine: body.vaccine,
        date: new Date(body.date),
        nextDue: body.nextDue ? new Date(body.nextDue) : null,
        batchNo: body.batchNo || null,
        vetName: body.vetName || null,
        certificateNo: body.certificateNo || null,
        notes: body.notes || null,
      },
    });
    if (row.nextDue) {
      await this.prisma.reminder.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId || (await this.prisma.branch.findFirst({ where: { organizationId: user.organizationId } })).id,
          customerId: pet.customerId,
          petId,
          type: 'vaccination_due',
          dueDate: row.nextDue,
          templateKey: 'vaccination_due',
          notes: `${body.vaccine} booster due`,
        },
      });
    }
    await this.audit.log({ organizationId: user.organizationId, userId: user.userId, action: 'VACCINATION_ADD', entity: 'Vaccination', entityId: row.id, meta: { petId, vaccine: body.vaccine } });
    return row;
  }

  async addDeworming(user: AuthUser, petId: string, body: any) {
    const pet = await this.prisma.pet.findFirst({ where: { id: petId, organizationId: user.organizationId, ...(scopedBranchId(user) ? { branchId: scopedBranchId(user) } : {}) } });
    if (!pet) throw new NotFoundException('Pet not found');
    if (!body?.product) throw new BadRequestException('Product is required');
    const row = await this.prisma.deworming.create({
      data: {
        petId,
        product: body.product,
        date: body.date ? new Date(body.date) : new Date(),
        nextDue: body.nextDue ? new Date(body.nextDue) : null,
        notes: body.notes || null,
      },
    });
    if (row.nextDue) {
      await this.prisma.reminder.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId || (await this.prisma.branch.findFirst({ where: { organizationId: user.organizationId } })).id,
          customerId: pet.customerId,
          petId,
          type: 'deworming_due',
          dueDate: row.nextDue,
          templateKey: 'deworming_due',
          notes: `${body.product} deworming due`,
        },
      });
    }
    return row;
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private service: CustomersService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.list(user, search, Number(page) || 1, 50, branchId || headerBranchId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.create(user, body, branchId);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.get(user, id, branchId || headerBranchId);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.update(user, id, body);
  }

  @Post(':id/loyalty')
  loyalty(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.adjustLoyalty(user, id, body);
  }

  @Post(':id/membership')
  membership(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.setMembership(user, id, body);
  }
}

@Controller('pets')
export class PetsController {
  constructor(private service: CustomersService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.listPets(user, search, branchId || headerBranchId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createPet(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getPet(user, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updatePet(user, id, body);
  }

  @Get(':id/timeline')
  timeline(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.petTimeline(user, id);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'VETERINARIAN', 'CASHIER')
  @Post(':id/vaccinations')
  vaccination(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.addVaccination(user, id, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'VETERINARIAN', 'CASHIER')
  @Post(':id/dewormings')
  deworming(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.addDeworming(user, id, body);
  }
}

@Module({
  controllers: [CustomersController, PetsController],
  providers: [CustomersService, AuditService],
  exports: [CustomersService],
})
export class CustomersModule {}
