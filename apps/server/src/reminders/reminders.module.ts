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
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { resolveBranch, scopedBranchId } from '../common/context';
import { formatCurrency } from '../common/gst';

function dayKey(date: Date | string) {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

@Injectable()
export class RemindersService {
  private generating = new Set<string>();

  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Branch-bound users are confined to their outlet; org-wide users may see all branches. */
  private accessScope(user: AuthUser, requestedBranchId?: string) {
    return scopedBranchId(user, requestedBranchId);
  }

  private async findAccessible(user: AuthUser, id: string, requestedBranchId?: string) {
    const branchId = this.accessScope(user, requestedBranchId);
    return this.prisma.reminder.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
        ...(branchId ? { branchId } : {}),
      },
    });
  }

  async templates(user: AuthUser) {
    return this.prisma.reminderTemplate.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { name: 'asc' },
    });
  }

  async updateTemplate(user: AuthUser, id: string, body: any) {
    const tpl = await this.prisma.reminderTemplate.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!tpl) throw new NotFoundException('Template not found');
    if (body.body !== undefined && String(body.body).trim().length < 5) {
      throw new BadRequestException('Template message is too short');
    }
    return this.prisma.reminderTemplate.update({
      where: { id },
      data: {
        body: body.body ?? tpl.body,
        name: body.name ?? tpl.name,
        isActive: body.isActive ?? tpl.isActive,
      },
    });
  }

  async list(user: AuthUser, branchIdReq: string | undefined, status?: string, type?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    return this.prisma.reminder.findMany({
      where: {
        organizationId: user.organizationId,
        branchId: branch.id,
        ...(status && status !== 'all' ? { status } : {}),
        ...(type && type !== 'all' ? { type } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true, whatsapp: true, consentWhatsapp: true, optOut: true } },
        pet: { select: { id: true, name: true } },
      },
      orderBy: [{ dueDate: 'asc' }],
      take: 300,
    });
  }

  /** Scans source records in a single branch and creates DB-deduplicated reminders. */
  async generate(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const lockKey = `${user.organizationId}:${branch.id}`;
    if (this.generating.has(lockKey)) {
      throw new BadRequestException('Reminder generation is already running for this branch');
    }
    this.generating.add(lockKey);
    try {
      const horizon = new Date();
      horizon.setDate(horizon.getDate() + 45);
      const now = new Date();
      const created: string[] = [];

      const [vaccs, deworms, stays, invoices, meds, pets, memberships] = await Promise.all([
        this.prisma.vaccination.findMany({
          where: {
            nextDue: { gte: now, lte: horizon },
            pet: { organizationId: user.organizationId, branchId: branch.id },
          },
          include: { pet: { select: { id: true, name: true, customerId: true } } },
        }),
        this.prisma.deworming.findMany({
          where: {
            nextDue: { gte: now, lte: horizon },
            pet: { organizationId: user.organizationId, branchId: branch.id },
          },
          include: { pet: { select: { id: true, name: true, customerId: true } } },
        }),
        this.prisma.boardingStay.findMany({
          where: {
            organizationId: user.organizationId,
            branchId: branch.id,
            status: 'reserved',
            checkIn: { gte: now, lte: horizon },
          },
          include: { pet: { select: { id: true, name: true } }, customer: { select: { id: true } } },
        }),
        this.prisma.invoice.findMany({
          where: {
            organizationId: user.organizationId,
            branchId: branch.id,
            balance: { gt: 0 },
            status: { in: ['unpaid', 'partial'] },
            date: { lt: new Date(Date.now() - 10 * 86400000) },
          },
          include: { customer: { select: { id: true, name: true } } },
          take: 100,
        }),
        this.prisma.medicalRecord.findMany({
          where: { organizationId: user.organizationId, branchId: branch.id, followUpDate: { gte: now, lte: horizon } },
          include: { pet: { select: { id: true, name: true, customerId: true } } },
        }),
        this.prisma.pet.findMany({
          where: { organizationId: user.organizationId, branchId: branch.id, isActive: true, dob: { not: null } },
          include: { customer: { select: { id: true } } },
        }),
        this.prisma.customer.findMany({
          where: {
            organizationId: user.organizationId,
            branchId: branch.id,
            membershipExpiry: { gte: now, lte: horizon },
          },
        }),
      ]);

      // Deterministic, org-qualified dedupe key enforced by a unique DB index.
      // Concurrent generate calls cannot create duplicate reminders.
      const tryCreate = async (data: {
        type: string;
        dueDate: Date;
        customerId?: string | null;
        petId?: string | null;
        templateKey: string;
        notes?: string | null;
      }) => {
        const due = new Date(dayKey(data.dueDate));
        const dedupeKey = [
          user.organizationId, branch.id, data.type,
          data.customerId || '', data.petId || '', due.toISOString().slice(0, 10),
        ].join('|');
        try {
          await this.prisma.reminder.create({
            data: {
              organizationId: user.organizationId,
              branchId: branch.id,
              customerId: data.customerId || null,
              petId: data.petId || null,
              type: data.type,
              dueDate: due,
              dedupeKey,
              templateKey: data.templateKey,
              notes: data.notes || null,
            },
          });
          created.push(data.type);
        } catch (e: any) {
          if (e?.code !== 'P2002') throw e;
        }
      };

      for (const v of vaccs) {
        await tryCreate({
          type: 'vaccination_due', petId: v.pet.id, customerId: v.pet.customerId,
          dueDate: v.nextDue!, templateKey: 'vaccination_due', notes: `${v.vaccine} booster`,
        });
      }
      for (const d of deworms) {
        await tryCreate({
          type: 'deworming_due', petId: d.pet.id, customerId: d.pet.customerId,
          dueDate: d.nextDue!, templateKey: 'deworming_due', notes: d.product,
        });
      }
      for (const s of stays) {
        const due = new Date(s.checkIn);
        due.setDate(due.getDate() - 1);
        await tryCreate({ type: 'boarding_due', petId: s.pet.id, customerId: s.customerId, dueDate: due, templateKey: 'boarding_due' });
      }
      for (const i of invoices) {
        if (!i.customer) continue;
        await tryCreate({
          type: 'payment_due', customerId: i.customer.id,
          dueDate: new Date(), templateKey: 'payment_due',
          notes: `${i.invoiceNo} • ${formatCurrency(i.balance)} pending`,
        });
      }
      for (const m of meds) {
        await tryCreate({
          type: 'vet_followup', petId: m.pet.id, customerId: m.pet.customerId,
          dueDate: m.followUpDate!, templateKey: 'vet_followup', notes: m.diagnosis,
        });
      }
      const thisMonth = now.getMonth();
      for (const p of pets) {
        const dob = new Date(p.dob!);
        if (dob.getMonth() === thisMonth) {
          const due = new Date(now.getFullYear(), thisMonth, dob.getDate());
          if (due < now) due.setFullYear(now.getFullYear() + 1);
          await tryCreate({
            type: 'birthday', petId: p.id, customerId: p.customer.id,
            dueDate: due, templateKey: 'birthday', notes: `${p.name}'s birthday`,
          });
        }
      }
      for (const c of memberships) {
        await tryCreate({
          type: 'membership_expiry', customerId: c.id,
          dueDate: c.membershipExpiry!, templateKey: 'membership_expiry', notes: `${c.membership} membership`,
        });
      }

      // Food reorder: last food purchase 25–40 days ago and no newer food purchase.
      const foodItems = await this.prisma.invoiceItem.findMany({
        where: {
          invoice: { organizationId: user.organizationId, branchId: branch.id, status: { not: 'void' } },
          product: { category: { contains: 'Food' } },
        },
        include: {
          invoice: { select: { customerId: true, date: true } },
          product: { select: { name: true } },
        },
        orderBy: { invoice: { date: 'desc' } },
        take: 300,
      });
      const seenCustomers = new Set<string>();
      for (const item of foodItems) {
        const cid = item.invoice.customerId;
        if (!cid || seenCustomers.has(cid)) continue;
        seenCustomers.add(cid);
        const days = Math.floor((Date.now() - new Date(item.invoice.date).getTime()) / 86400000);
        if (days >= 25 && days <= 40) {
          const due = new Date(item.invoice.date);
          due.setDate(due.getDate() + 30);
          await tryCreate({
            type: 'food_reorder', customerId: cid, dueDate: due, templateKey: 'food_reorder',
            notes: `Last food purchase: ${item.product?.name || 'pet food'} (${days} days ago)`,
          });
        }
      }

      await this.audit.log({
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        action: 'REMINDERS_GENERATE',
        entity: 'Reminder',
        meta: { created: created.length, types: created },
      });
      return { created: created.length, types: created };
    } finally {
      this.generating.delete(lockKey);
    }
  }

  private buildMessage(template: string, ctx: Record<string, string>) {
    return template.replace(/\{(\w+)\}/g, (_, key) => ctx[key] ?? `{${key}}`);
  }

  async openWhatsApp(user: AuthUser, id: string, branchIdReq?: string) {
    const branchScope = this.accessScope(user, branchIdReq);
    const reminder = await this.prisma.reminder.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
        ...(branchScope ? { branchId: branchScope } : {}),
      },
      include: {
        customer: true,
        pet: true,
        branch: true,
        organization: true,
      },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');
    if (!reminder.customer) throw new BadRequestException('Reminder has no customer');
    if (reminder.customer.optOut || !reminder.customer.consentWhatsapp) {
      throw new BadRequestException('Customer has opted out of WhatsApp messages');
    }
    const tpl = await this.prisma.reminderTemplate.findFirst({
      where: { organizationId: user.organizationId, key: reminder.templateKey || reminder.type },
    });
    let body = tpl?.body ||
      'Hi {OwnerName}, a reminder from {ShopName}: {PetName} — {Service} due {DueDate}.';
    const balance = reminder.customer.creditBalance;
    const upi = reminder.branch.upiId
      ? `upi://pay?pa=${encodeURIComponent(reminder.branch.upiId)}&pn=${encodeURIComponent(reminder.organization.name)}&am=${balance.toFixed(2)}&cu=INR`
      : '';
    body = this.buildMessage(body, {
      OwnerName: reminder.customer.name,
      PetName: reminder.pet?.name || 'your pet',
      Service: reminder.type.replace(/_/g, ' '),
      DueDate: new Date(reminder.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      Balance: formatCurrency(balance),
      UPILink: upi,
      ShopName: reminder.organization.name,
      BranchName: reminder.branch.name,
    });
    let phone = (reminder.customer.whatsapp || reminder.customer.phone || '').replace(/\D/g, '');
    if (phone.length === 10) phone = `91${phone}`;
    if (phone.startsWith('0') && phone.length === 11) phone = `91${phone.slice(1)}`;
    if (!phone) throw new BadRequestException('Customer phone number is missing');
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(body)}`;

    await this.prisma.reminder.update({
      where: { id },
      data: {
        status: 'opened',
        sentAt: new Date(),
        sentBy: user.userId,
        message: body,
        notes: `${reminder.notes ? reminder.notes + ' • ' : ''}WhatsApp chat opened by ${user.name}. Delivery NOT confirmed.`,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: reminder.branchId,
      userId: user.userId,
      action: 'WHATSAPP_OPEN',
      entity: 'Reminder',
      entityId: id,
      meta: { phone, deliveryConfirmed: false },
    });
    return {
      url,
      message: body,
      phone,
      deliveryConfirmed: false,
      notice: 'WhatsApp chat opened. Delivery is not confirmed — ask the customer to reply or confirm manually.',
    };
  }

  async setStatus(user: AuthUser, id: string, status: string, branchIdReq?: string) {
    if (!['pending', 'done', 'skipped', 'opened'].includes(status)) {
      throw new BadRequestException('Invalid reminder status');
    }
    const reminder = await this.findAccessible(user, id, branchIdReq);
    if (!reminder) throw new NotFoundException('Reminder not found');
    return this.prisma.reminder.update({ where: { id }, data: { status } });
  }

  async activity(user: AuthUser, branchIdReq?: string) {
    const branchScope = this.accessScope(user, branchIdReq);
    return this.prisma.reminder.findMany({
      where: {
        organizationId: user.organizationId,
        ...(branchScope ? { branchId: branchScope } : {}),
        status: { in: ['opened', 'done'] },
        sentAt: { not: null },
      },
      include: {
        customer: { select: { name: true, phone: true } },
        pet: { select: { name: true } },
      },
      orderBy: { sentAt: 'desc' },
      take: 100,
    });
  }
}

@Controller('reminders')
export class RemindersController {
  constructor(private service: RemindersService) {}

  @Get('templates')
  templates(@CurrentUser() user: AuthUser) {
    return this.service.templates(user);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Patch('templates/:id')
  updateTemplate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateTemplate(user, id, body);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.list(user, branchId, status, type);
  }

  @Get('activity')
  activity(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.activity(user, branchId || headerBranchId);
  }

  @Post('generate')
  generate(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.generate(user, branchId || headerBranchId);
  }

  @Post(':id/whatsapp')
  whatsapp(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.openWhatsApp(user, id, headerBranchId);
  }

  @Post(':id/status')
  status(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: any,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.setStatus(user, id, body.status, headerBranchId);
  }
}

@Module({
  controllers: [RemindersController],
  providers: [RemindersService, AuditService],
})
export class RemindersModule {}
