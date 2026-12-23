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
import { round2 } from '../common/gst';

export const EXPENSE_CATEGORIES = [
  'Rent', 'Salaries', 'Utilities', 'Shop Supplies', 'Marketing', 'Vet Supplies',
  'Grooming Supplies', 'Maintenance', 'Transport', 'Pet Food Samples', 'Other',
];

@Injectable()
export class OpsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async listExpenses(user: AuthUser, branchIdReq: string | undefined, from?: string, to?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, branchId: branch.id };
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = new Date(to + 'T23:59:59');
    }
    const rows = await this.prisma.expense.findMany({
      where,
      include: { user: { select: { name: true } }, branch: { select: { name: true } } },
      orderBy: { date: 'desc' },
      take: 300,
    });
    const total = round2(rows.reduce((s, r) => s + r.amount, 0));
    return { rows, total, categories: EXPENSE_CATEGORIES };
  }

  async createExpense(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const amount = round2(Number(body.amount));
    if (!(amount > 0)) throw new BadRequestException('Expense amount must be positive');
    if (!body.category) throw new BadRequestException('Expense category is required');
    const expense = await this.prisma.expense.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        category: body.category,
        amount,
        date: body.date ? new Date(body.date) : new Date(),
        paidVia: body.paidVia || 'cash',
        notes: body.notes || null,
        ref: body.ref || null,
        userId: user.userId,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'EXPENSE_CREATE',
      entity: 'Expense',
      entityId: expense.id,
      meta: { category: expense.category, amount },
    });
    return expense;
  }

  async listDeliveries(user: AuthUser, branchIdReq?: string, status?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    return this.prisma.delivery.findMany({
      where: {
        organizationId: user.organizationId,
        branchId: branch.id,
        ...(status && status !== 'all' ? { status } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        invoice: { select: { id: true, invoiceNo: true, total: true } },
        driver: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async createDelivery(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const customer = await this.prisma.customer.findFirst({
      where: withBranchScope(user, { id: body.customerId, organizationId: user.organizationId }),
    });
    if (!customer) throw new BadRequestException('Customer not found');
    if (!body.address?.trim()) throw new BadRequestException('Delivery address is required');
    if (body.driverId) {
      const driver = await this.prisma.user.findFirst({
        where: withBranchScope(user, { id: body.driverId, organizationId: user.organizationId, isActive: true }),
      });
      if (!driver) throw new BadRequestException('Driver not found');
    }
    return this.prisma.delivery.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        invoiceId: body.invoiceId || null,
        customerId: customer.id,
        address: body.address.trim(),
        charges: round2(Number(body.charges) || 0),
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        driverId: body.driverId || null,
        notes: body.notes || null,
        status: 'pending',
      },
      include: { customer: true },
    });
  }

  async updateDelivery(user: AuthUser, id: string, body: any) {
    const delivery = await this.prisma.delivery.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!delivery) throw new NotFoundException('Delivery not found');
    const data: any = {};
    if (body.status) {
      if (!['pending', 'assigned', 'out_for_delivery', 'delivered', 'cancelled', 'returned'].includes(body.status)) {
        throw new BadRequestException('Invalid delivery status');
      }
      data.status = body.status;
      if (body.status === 'delivered') data.deliveredAt = new Date();
    }
    if (body.driverId !== undefined) data.driverId = body.driverId || null;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.scheduledAt !== undefined) data.scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
    return this.prisma.delivery.update({ where: { id }, data });
  }
}

@Controller('expenses')
export class ExpensesController {
  constructor(private service: OpsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.service.listExpenses(user, branchId, from, to);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'CASHIER')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createExpense(user, branchId, body);
  }
}

@Controller('deliveries')
export class DeliveriesController {
  constructor(private service: OpsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string, @Query('branchId') branchId?: string) {
    return this.service.listDeliveries(user, branchId, status);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createDelivery(user, branchId, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateDelivery(user, id, body);
  }
}

@Module({
  controllers: [ExpensesController, DeliveriesController],
  providers: [OpsService, AuditService],
  exports: [OpsService],
})
export class OpsModule {}
