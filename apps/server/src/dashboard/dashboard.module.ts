import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, canAccessAllBranches } from '../common/auth';
import { resolveBranch } from '../common/context';
import { round2 } from '../common/gst';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  private dayRange(date?: string) {
    const start = date ? new Date(date) : new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86400000);
    return { start, end };
  }

  async get(user: AuthUser, branchIdReq?: string, date?: string) {
    const consolidated = branchIdReq === 'all' && canAccessAllBranches(user.role);
    const branch = consolidated ? null : await resolveBranch(this.prisma, user, branchIdReq);
    const scope = consolidated
      ? { organizationId: user.organizationId }
      : { organizationId: user.organizationId, branchId: branch.id };
    const { start, end } = this.dayRange(date);
    const now = new Date();
    const in30 = new Date(now.getTime() + 30 * 86400000);
    const in45 = new Date(now.getTime() + 45 * 86400000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const [
      invoicesToday,
      paymentsToday,
      expensesToday,
      groomingToday,
      vetToday,
      staysActive,
      checkInsToday,
      checkOutsToday,
      kennels,
      vaccDue,
      dewormDue,
      outstanding,
      lowStockRows,
      expiringRows,
      recentInvoices,
      activity,
    ] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { ...scope, date: { gte: start, lt: end }, status: { not: 'void' } },
        include: { items: { include: { product: { select: { purchasePrice: true, category: true, name: true } } } } },
      }),
      this.prisma.payment.findMany({ where: { ...scope, date: { gte: start, lt: end } } }),
      this.prisma.expense.findMany({ where: { ...scope, date: { gte: start, lt: end } } }),
      this.prisma.groomingAppointment.findMany({
        where: { ...scope, date: { gte: start, lt: end }, status: { notIn: ['cancelled', 'no_show'] } },
        include: { pet: { select: { name: true } }, customer: { select: { name: true } }, service: { select: { name: true } }, groomer: { select: { name: true } } },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.vetAppointment.findMany({
        where: { ...scope, date: { gte: start, lt: end }, status: { notIn: ['cancelled'] } },
        include: { pet: { select: { name: true } }, customer: { select: { name: true } }, vet: { select: { name: true } } },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.boardingStay.count({ where: { ...scope, status: 'checked_in' } }),
      this.prisma.boardingStay.count({ where: { ...scope, checkIn: { gte: start, lt: end }, status: { in: ['reserved', 'checked_in'] } } }),
      this.prisma.boardingStay.count({ where: { ...scope, checkOut: { gte: start, lt: end }, status: 'checked_in' } }),
      this.prisma.boardingKennel.findMany({ where: { ...scope, isActive: true }, select: { capacity: true } }),
      this.prisma.vaccination.findMany({
        where: {
          pet: { organizationId: user.organizationId, ...(consolidated ? {} : { branchId: branch.id }) },
          nextDue: { gte: now, lte: in30 },
        },
        include: { pet: { select: { name: true, customer: { select: { name: true, phone: true } } } } },
        orderBy: { nextDue: 'asc' },
        take: 8,
      }),
      this.prisma.deworming.count({
        where: {
          pet: { organizationId: user.organizationId, ...(consolidated ? {} : { branchId: branch.id }) },
          nextDue: { gte: now, lte: in30 },
        },
      }),
      this.prisma.invoice.aggregate({
        where: { ...scope, balance: { gt: 0 }, status: { not: 'void' } },
        _sum: { balance: true },
        _count: true,
      }),
      this.prisma.stockLevel.findMany({
        where: { ...(consolidated ? { branch: { organizationId: user.organizationId } } : { branchId: branch.id }) },
        include: { product: { select: { id: true, name: true, sku: true } } },
        orderBy: { qty: 'asc' },
        take: 40,
      }),
      this.prisma.batch.findMany({
        where: {
          ...(consolidated ? { branch: { organizationId: user.organizationId } } : { branchId: branch.id }),
          qty: { gt: 0 },
          expiryDate: { not: null, lte: in45 },
        },
        include: { product: { select: { name: true, sku: true } } },
        orderBy: { expiryDate: 'asc' },
        take: 8,
      }),
      this.prisma.invoice.findMany({
        where: { ...scope, status: { not: 'void' } },
        include: { customer: { select: { name: true, phone: true } } },
        orderBy: { date: 'desc' },
        take: 6,
      }),
      this.prisma.reminder.findMany({
        where: { ...scope, status: { in: ['pending', 'opened'] }, dueDate: { lte: in30 } },
        orderBy: { dueDate: 'asc' },
        take: 6,
      }),
    ]);

    const grossSales = round2(invoicesToday.reduce((s, i) => s + i.total, 0));
    const netSales = round2(invoicesToday.reduce((s, i) => s + i.taxableValue, 0));
    const cash = round2(paymentsToday.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0));
    const upi = round2(paymentsToday.filter((p) => p.method === 'upi').reduce((s, p) => s + p.amount, 0));
    const card = round2(paymentsToday.filter((p) => p.method === 'card').reduce((s, p) => s + p.amount, 0));
    const advance = round2(paymentsToday.filter((p) => p.method === 'advance').reduce((s, p) => s + p.amount, 0));
    const expenses = round2(expensesToday.reduce((s, e) => s + e.amount, 0));
    let cogs = 0;
    for (const inv of invoicesToday) {
      for (const item of inv.items) {
        if (item.product) cogs += item.qty * item.product.purchasePrice;
      }
    }
    cogs = round2(cogs);
    const grossProfit = round2(netSales - cogs);
    const estimatedProfit = round2(grossProfit - expenses);

    const capacity = kennels.reduce((s, k) => s + k.capacity, 0);
    const lowStock = lowStockRows.filter((l) => l.qty <= l.minStock).slice(0, 8).map((l) => ({
      productId: l.productId, name: l.product.name, sku: l.product.sku, qty: l.qty, minStock: l.minStock,
    }));

    // Pet birthdays this month
    const pets = await this.prisma.pet.findMany({
      where: { organizationId: user.organizationId, isActive: true, dob: { not: null } },
      include: { customer: { select: { name: true, phone: true } } },
    });
    const birthdays = pets
      .filter((p) => new Date(p.dob).getMonth() === now.getMonth())
      .map((p) => ({
        id: p.id, name: p.name, dob: p.dob, customer: p.customer,
        day: new Date(p.dob).getDate(),
      }))
      .sort((a, b) => a.day - b.day)
      .slice(0, 8);

    // Food reorder prediction from 30-day sales velocity
    const foodSales = await this.prisma.invoiceItem.groupBy({
      by: ['productId'],
      where: {
        invoice: { organizationId: user.organizationId, date: { gte: new Date(now.getTime() - 30 * 86400000) }, status: { not: 'void' } },
        product: { category: { contains: 'Food' } },
        productId: { not: null },
      },
      _sum: { qty: true },
    });
    const productIds = foodSales.map((f) => f.productId).filter(Boolean) as string[];
    const levels = productIds.length
      ? await this.prisma.stockLevel.findMany({
          where: {
            productId: { in: productIds },
            ...(consolidated ? { branch: { organizationId: user.organizationId } } : { branchId: branch.id }),
          },
          include: { product: { select: { id: true, name: true, sku: true, category: true } } },
        })
      : [];
    const reorderPredictions = levels
      .map((l) => {
        const sold = Number(foodSales.find((f) => f.productId === l.productId)?._sum.qty || 0);
        const daily = sold / 30;
        const daysCover = daily > 0 ? Math.round((l.qty / daily) * 10) / 10 : null;
        return { productId: l.productId, name: l.product.name, qty: l.qty, avgDaily: round2(daily), daysCover };
      })
      .filter((p) => p.daysCover !== null && p.daysCover <= 10)
      .sort((a, b) => (a.daysCover || 0) - (b.daysCover || 0))
      .slice(0, 8);

    return {
      date: start,
      consolidated,
      branch,
      revenue: {
        total: grossSales,
        netSales,
        cash,
        upi,
        card,
        advance,
        invoiceCount: invoicesToday.length,
        pendingCreditToday: round2(invoicesToday.reduce((s, i) => s + i.balance, 0)),
        collected: round2(cash + upi + card + advance),
      },
      expenses: { today: expenses, count: expensesToday.length },
      profit: { cogs, grossProfit, estimatedProfit },
      outstanding: { amount: round2(outstanding._sum.balance || 0), invoices: outstanding._count },
      grooming: {
        total: groomingToday.length,
        completed: groomingToday.filter((g) => g.status === 'completed').length,
        upcoming: groomingToday.filter((g) => ['booked', 'confirmed', 'in_progress'].includes(g.status)),
      },
      boarding: {
        occupancy: capacity ? Math.round((staysActive / capacity) * 100) : 0,
        occupied: staysActive,
        capacity,
        checkInsToday,
        checkOutsToday,
      },
      vet: {
        total: vetToday.length,
        waiting: vetToday.filter((v) => ['waiting', 'in_consultation'].includes(v.status)).length,
        upcoming: vetToday.filter((v) => ['booked', 'confirmed'].includes(v.status)),
      },
      due: {
        vaccinations: vaccDue,
        vaccinationCount: vaccDue.length,
        dewormingCount: dewormDue,
        birthdays,
        reminders: activity,
      },
      lowStock,
      expiring: expiringRows.map((b) => ({
        id: b.id, product: b.product.name, batchNo: b.batchNo, qty: b.qty,
        expiryDate: b.expiryDate,
        daysLeft: b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - now.getTime()) / 86400000) : null,
      })),
      reorderPredictions,
      recentInvoices,
      appointments: { grooming: groomingToday.slice(0, 6), vet: vetToday.slice(0, 6) },
    };
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private service: DashboardService) {}

  @Get()
  get(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('date') date?: string,
  ) {
    return this.service.get(user, branchId, date);
  }
}

@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
