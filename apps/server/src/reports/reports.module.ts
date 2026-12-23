import { BadRequestException, Controller, Get, Header, Injectable, Module, Query } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, canAccessAllBranches } from '../common/auth';
import { resolveBranch } from '../common/context';
import { round2 } from '../common/gst';

function iso(d: Date) {
  return new Date(d).toISOString().slice(0, 10);
}

function csv(rows: any[], columns: { key: string; label: string }[]) {
  const escape = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map((c) => c.label).join(','), ...rows.map((r) => columns.map((c) => escape(r[c.key])).join(','))].join('\r\n');
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  private async scope(user: AuthUser, branchIdReq?: string) {
    if (branchIdReq === 'all' && canAccessAllBranches(user.role)) {
      return { organizationId: user.organizationId };
    }
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    return { organizationId: user.organizationId, branchId: branch.id };
  }

  private range(from?: string, to?: string) {
    const start = from ? new Date(from) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    start.setHours(0, 0, 0, 0);
    const end = to ? new Date(to) : new Date();
    end.setHours(23, 59, 59, 999);
    if (start > end) throw new BadRequestException('From date must be before to date');
    return { start, end };
  }

  async sales(user: AuthUser, branchIdReq?: string, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const where = { ...(await this.scope(user, branchIdReq)), date: { gte: start, lte: end } };
    const invoices = await this.prisma.invoice.findMany({
      where: { ...where, status: { not: 'void' } },
      include: { payments: true, customer: { select: { name: true } } },
      orderBy: { date: 'asc' },
    });
    const payments = await this.prisma.payment.findMany({
      where: { ...(await this.scope(user, branchIdReq)), date: { gte: start, lte: end } },
    });
    const byDayMap = new Map<string, any>();
    for (const inv of invoices) {
      const day = iso(inv.date);
      const row = byDayMap.get(day) || { date: day, invoices: 0, gross: 0, taxable: 0, gst: 0, collected: 0, credit: 0 };
      row.invoices += 1;
      row.gross += inv.total;
      row.taxable += inv.taxableValue;
      row.gst += inv.cgst + inv.sgst + inv.igst;
      const paid = inv.payments.reduce((s, p) => s + p.amount, 0);
      row.collected += paid;
      row.credit += inv.balance;
      byDayMap.set(day, row);
    }
    const byDay = [...byDayMap.values()].map((r) => ({
      ...r, gross: round2(r.gross), taxable: round2(r.taxable), gst: round2(r.gst),
      collected: round2(r.collected), credit: round2(r.credit),
    }));
    const byType: Record<string, any> = {};
    for (const inv of invoices) {
      const t = (byType[inv.type] ||= { type: inv.type, count: 0, gross: 0, taxable: 0, gst: 0 });
      t.count += 1; t.gross += inv.total; t.taxable += inv.taxableValue; t.gst += inv.cgst + inv.sgst + inv.igst;
    }
    Object.values(byType).forEach((t: any) => {
      t.gross = round2(t.gross); t.taxable = round2(t.taxable); t.gst = round2(t.gst);
    });
    const byMethod: Record<string, number> = {};
    for (const p of payments) byMethod[p.method] = round2((byMethod[p.method] || 0) + p.amount);
    const totals = {
      invoices: invoices.length,
      gross: round2(invoices.reduce((s, i) => s + i.total, 0)),
      taxable: round2(invoices.reduce((s, i) => s + i.taxableValue, 0)),
      discount: round2(invoices.reduce((s, i) => s + i.discount, 0)),
      cgst: round2(invoices.reduce((s, i) => s + i.cgst, 0)),
      sgst: round2(invoices.reduce((s, i) => s + i.sgst, 0)),
      igst: round2(invoices.reduce((s, i) => s + i.igst, 0)),
      collected: round2(payments.reduce((s, p) => s + p.amount, 0)),
      credit: round2(invoices.reduce((s, i) => s + i.balance, 0)),
      avgBill: invoices.length ? round2(invoices.reduce((s, i) => s + i.total, 0) / invoices.length) : 0,
    };
    return { from: start, to: end, totals, byDay, byType: Object.values(byType), byMethod, invoices };
  }

  async gst(user: AuthUser, branchIdReq?: string, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const scope = await this.scope(user, branchIdReq);
    const [invoices, returns] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { ...scope, date: { gte: start, lte: end }, status: { not: 'void' } },
        include: { items: true, customer: { select: { name: true, gstin: true } } },
        orderBy: { date: 'asc' },
      }),
      this.prisma.salesReturn.findMany({
        where: { ...scope, date: { gte: start, lte: end } },
        include: { items: true },
        orderBy: { date: 'asc' },
      }),
    ]);
    const rateMap = new Map<number, any>();
    const hsnMap = new Map<string, any>();
    for (const inv of invoices) {
      for (const item of inv.items) {
        const r = rateMap.get(item.gstRate) || { rate: item.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
        r.taxable += item.taxableValue; r.cgst += item.cgst; r.sgst += item.sgst; r.igst += item.igst;
        r.total += item.cgst + item.sgst + item.igst;
        rateMap.set(item.gstRate, r);
        const h = hsnMap.get(item.hsn || '—') || { hsn: item.hsn || '—', taxable: 0, gst: 0, qty: 0 };
        h.taxable += item.taxableValue; h.gst += item.cgst + item.sgst + item.igst; h.qty += item.qty;
        hsnMap.set(item.hsn || '—', h);
      }
    }
    const roundMap = (m: Map<any, any>) => [...m.values()].map((r) => {
      const out: any = { ...r };
      for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'total', 'gst']) if (out[k] !== undefined) out[k] = round2(out[k]);
      return out;
    });
    return {
      invoices,
      creditNotes: returns,
      byRate: roundMap(rateMap).sort((a: any, b: any) => a.rate - b.rate),
      byHsn: roundMap(hsnMap).sort((a: any, b: any) => b.taxable - a.taxable),
      totals: {
        taxable: round2(invoices.reduce((s, i) => s + i.taxableValue, 0)),
        cgst: round2(invoices.reduce((s, i) => s + i.cgst, 0)),
        sgst: round2(invoices.reduce((s, i) => s + i.sgst, 0)),
        igst: round2(invoices.reduce((s, i) => s + i.igst, 0)),
        invoiceTotal: round2(invoices.reduce((s, i) => s + i.total, 0)),
        creditNotes: round2(returns.reduce((s, r) => s + r.total, 0)),
      },
    };
  }

  async pnl(user: AuthUser, branchIdReq?: string, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const scope = await this.scope(user, branchIdReq);
    const [invoices, expenses] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { ...scope, date: { gte: start, lte: end }, status: { not: 'void' } },
        include: { items: { include: { product: { select: { purchasePrice: true } } } } },
      }),
      this.prisma.expense.findMany({ where: { ...scope, date: { gte: start, lte: end } } }),
    ]);
    let cogs = 0;
    for (const inv of invoices) for (const item of inv.items) if (item.product) cogs += item.qty * item.product.purchasePrice;
    const revenue = round2(invoices.reduce((s, i) => s + i.taxableValue, 0));
    const gst = round2(invoices.reduce((s, i) => s + i.cgst + i.sgst + i.igst, 0));
    const byCategory: Record<string, number> = {};
    for (const e of expenses) byCategory[e.category] = round2((byCategory[e.category] || 0) + e.amount);
    const expenseTotal = round2(expenses.reduce((s, e) => s + e.amount, 0));
    return {
      from: start, to: end,
      revenue,
      gstCollected: gst,
      cogs: round2(cogs),
      grossProfit: round2(revenue - cogs),
      expenses: expenseTotal,
      expensesByCategory: byCategory,
      netOperatingProfit: round2(revenue - cogs - expenseTotal),
      invoiceCount: invoices.length,
    };
  }

  async stock(user: AuthUser, branchIdReq?: string) {
    const consolidated = branchIdReq === 'all' && canAccessAllBranches(user.role);
    const branch = consolidated ? null : await resolveBranch(this.prisma, user, branchIdReq);
    const where = consolidated ? { branch: { organizationId: user.organizationId } } : { branchId: branch.id };
    const [levels, expiring, batches] = await Promise.all([
      this.prisma.stockLevel.findMany({ where, include: { product: true, branch: { select: { name: true } } } }),
      this.prisma.batch.findMany({
        where: { ...where, qty: { gt: 0 }, expiryDate: { not: null, lte: new Date(Date.now() + 45 * 86400000) } },
        include: { product: { select: { name: true, sku: true } } },
        orderBy: { expiryDate: 'asc' },
      }),
      this.prisma.batch.findMany({ where: { ...where, qty: { gt: 0 } }, include: { product: { select: { name: true, category: true } } } }),
    ]);
    const byCategory: Record<string, any> = {};
    for (const l of levels) {
      const c = (byCategory[l.product.category] ||= { category: l.product.category, qty: 0, costValue: 0, retailValue: 0 });
      c.qty += l.qty; c.costValue += l.qty * l.product.purchasePrice; c.retailValue += l.qty * l.product.sellingPrice;
    }
    Object.values(byCategory).forEach((c: any) => { c.costValue = round2(c.costValue); c.retailValue = round2(c.retailValue); });
    const lowStock = levels.filter((l) => l.qty <= l.minStock).map((l) => ({
      productId: l.productId, name: l.product.name, sku: l.product.sku, qty: l.qty, minStock: l.minStock,
    }));
    const cutoff = new Date(Date.now() - 60 * 86400000);
    const sold = await this.prisma.invoiceItem.findMany({
      where: {
        invoice: {
          organizationId: user.organizationId,
          ...(canAccessAllBranches(user.role) ? {} : { branchId: user.branchId || '' }),
          date: { gte: cutoff },
          status: { not: 'void' },
        },
        productId: { not: null },
      },
      select: { productId: true },
    });
    const soldSet = new Set(sold.map((s) => s.productId));
    const deadStock = levels.filter((l) => l.qty > 0 && !soldSet.has(l.productId)).map((l) => ({
      productId: l.productId, name: l.product.name, sku: l.product.sku, qty: l.qty, value: round2(l.qty * l.product.purchasePrice),
    }));
    return {
      costValue: round2(levels.reduce((s, l) => s + l.qty * l.product.purchasePrice, 0)),
      retailValue: round2(levels.reduce((s, l) => s + l.qty * l.product.sellingPrice, 0)),
      units: levels.reduce((s, l) => s + l.qty, 0),
      byCategory: Object.values(byCategory),
      lowStock,
      expiring,
      deadStock: deadStock.sort((a, b) => b.value - a.value).slice(0, 100),
      batchCount: batches.length,
      rows: levels.map((l) => ({
        branch: l.branch.name, product: l.product.name, sku: l.product.sku, qty: l.qty,
        cost: l.product.purchasePrice, value: round2(l.qty * l.product.purchasePrice), category: l.product.category,
      })),
    };
  }

  async staff(user: AuthUser, branchIdReq?: string, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const scope = await this.scope(user, branchIdReq);
    const [invoiceAgg, groomAgg, users, vetCounts] = await Promise.all([
      this.prisma.invoice.groupBy({
        by: ['userId'],
        where: { ...scope, date: { gte: start, lte: end }, status: { not: 'void' }, userId: { not: null } },
        _sum: { total: true },
        _count: true,
      }),
      this.prisma.groomingAppointment.groupBy({
        by: ['groomerId'],
        where: { ...scope, date: { gte: start, lte: end }, status: 'completed', groomerId: { not: null } },
        _sum: { price: true },
        _count: true,
      }),
      this.prisma.user.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          ...(canAccessAllBranches(user.role) ? {} : { branchId: user.branchId || '' }),
        },
        select: { id: true, name: true, role: true, branch: { select: { name: true } } },
      }),
      this.prisma.vetAppointment.groupBy({
        by: ['vetId'],
        where: { ...scope, date: { gte: start, lte: end }, status: 'completed', vetId: { not: null } },
        _count: true,
      }),
    ]);
    return users.map((u) => {
      const inv = invoiceAgg.find((a) => a.userId === u.id);
      const groom = groomAgg.find((a) => a.groomerId === u.id);
      const vet = vetCounts.find((a) => a.vetId === u.id);
      return {
        id: u.id, name: u.name, role: u.role, branch: u.branch?.name || '—',
        invoices: inv?._count || 0, sales: round2(inv?._sum.total || 0),
        groomingSessions: groom?._count || 0, groomingRevenue: round2(groom?._sum.price || 0),
        vetVisits: vet?._count || 0,
      };
    }).sort((a, b) => b.sales - a.sales);
  }

  async branches(user: AuthUser, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const ownBranch = canAccessAllBranches(user.role) ? undefined : user.branchId || undefined;
    const branchFilter = ownBranch ? { id: ownBranch } : {};
    const scope = { organizationId: user.organizationId, ...(ownBranch ? { branchId: ownBranch } : {}) };
    const [branches, invoices, expenses, payments] = await Promise.all([
      this.prisma.branch.findMany({ where: { organizationId: user.organizationId, ...branchFilter }, orderBy: { name: 'asc' } }),
      this.prisma.invoice.findMany({
        where: { ...scope, date: { gte: start, lte: end }, status: { not: 'void' } },
        select: { branchId: true, total: true, taxableValue: true, balance: true, cgst: true, sgst: true, igst: true },
      }),
      this.prisma.expense.findMany({
        where: { ...scope, date: { gte: start, lte: end } },
        select: { branchId: true, amount: true },
      }),
      this.prisma.payment.findMany({
        where: { ...scope, date: { gte: start, lte: end } },
        select: { branchId: true, method: true, amount: true },
      }),
    ]);
    return branches.map((b) => {
      const inv = invoices.filter((i) => i.branchId === b.id);
      const exp = expenses.filter((e) => e.branchId === b.id);
      const pay = payments.filter((p) => p.branchId === b.id);
      return {
        id: b.id, name: b.name, code: b.code, gstin: b.gstin,
        invoices: inv.length,
        sales: round2(inv.reduce((s, i) => s + i.total, 0)),
        taxable: round2(inv.reduce((s, i) => s + i.taxableValue, 0)),
        gst: round2(inv.reduce((s, i) => s + i.cgst + i.sgst + i.igst, 0)),
        outstanding: round2(inv.reduce((s, i) => s + i.balance, 0)),
        expenses: round2(exp.reduce((s, e) => s + e.amount, 0)),
        cash: round2(pay.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0)),
        upi: round2(pay.filter((p) => p.method === 'upi').reduce((s, p) => s + p.amount, 0)),
      };
    });
  }

  async services(user: AuthUser, branchIdReq?: string, from?: string, to?: string) {
    const { start, end } = this.range(from, to);
    const scope = await this.scope(user, branchIdReq);
    const [grooming, boarding, vet] = await Promise.all([
      this.prisma.groomingAppointment.findMany({
        where: { ...scope, date: { gte: start, lte: end }, status: 'completed' },
        include: { service: { select: { name: true } } },
      }),
      this.prisma.boardingStay.findMany({
        where: { ...scope, checkIn: { gte: start, lte: end }, status: { in: ['checked_in', 'checked_out'] } },
        include: { kennel: { select: { name: true } } },
      }),
      this.prisma.vetAppointment.findMany({
        where: { ...scope, date: { gte: start, lte: end }, status: 'completed' },
      }),
    ]);
    return {
      grooming: {
        sessions: grooming.length,
        revenue: round2(grooming.reduce((s, g) => s + g.price, 0)),
        byService: Object.values(grooming.reduce((acc: any, g) => {
          const k = g.service.name;
          acc[k] = acc[k] || { name: k, count: 0, revenue: 0 };
          acc[k].count += 1; acc[k].revenue += g.price;
          return acc;
        }, {})),
      },
      boarding: {
        stays: boarding.length,
        revenue: round2(boarding.reduce((s, b) => {
          const days = Math.max(1, Math.ceil((new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()) / 86400000));
          return s + days * b.dailyRate + b.extraCharges;
        }, 0)),
      },
      veterinary: { visits: vet.length },
    };
  }

  async zReport(user: AuthUser, branchIdReq?: string, date?: string) {
    const { start, end } = this.dayRange(date);
    const scope = await this.scope(user, branchIdReq);
    const [payments, invoices, expenses, returns] = await Promise.all([
      this.prisma.payment.findMany({ where: { ...scope, date: { gte: start, lte: end } }, include: { user: { select: { name: true } } } }),
      this.prisma.invoice.findMany({ where: { ...scope, date: { gte: start, lte: end }, status: { not: 'void' } }, select: { type: true, total: true, paid: true, balance: true } }),
      this.prisma.expense.findMany({ where: { ...scope, date: { gte: start, lte: end } } }),
      this.prisma.salesReturn.findMany({ where: { ...scope, date: { gte: start, lte: end } } }),
    ]);
    const byMethod: Record<string, number> = {};
    for (const p of payments) byMethod[p.method] = round2((byMethod[p.method] || 0) + p.amount);
    return {
      date: start,
      byMethod,
      totalCollected: round2(payments.reduce((s, p) => s + p.amount, 0)),
      sales: round2(invoices.reduce((s, i) => s + i.total, 0)),
      credit: round2(invoices.reduce((s, i) => s + i.balance, 0)),
      expenses: round2(expenses.reduce((s, e) => s + e.amount, 0)),
      refunds: round2(returns.reduce((s, r) => s + r.total, 0)),
      invoiceCount: invoices.length,
      payments,
    };
  }

  private dayRange(date?: string) {
    const start = date ? new Date(date) : new Date();
    start.setHours(0, 0, 0, 0);
    return { start, end: new Date(start.getTime() + 86400000 - 1) };
  }

  async exportCsv(user: AuthUser, type: string, branchIdReq?: string, from?: string, to?: string) {
    if (type === 'sales') {
      const data = await this.sales(user, branchIdReq, from, to);
      return csv(data.byDay, [
        { key: 'date', label: 'Date' }, { key: 'invoices', label: 'Invoices' },
        { key: 'gross', label: 'Gross Sales' }, { key: 'taxable', label: 'Taxable Value' },
        { key: 'gst', label: 'GST' }, { key: 'collected', label: 'Collected' }, { key: 'credit', label: 'Credit' },
      ]);
    }
    if (type === 'gst') {
      const data = await this.gst(user, branchIdReq, from, to);
      return csv(data.invoices.map((i) => ({
        invoiceNo: i.invoiceNo, date: iso(i.date), customer: i.customer?.name || 'Walk-in',
        gstin: (i as any).customer?.gstin || '', taxable: i.taxableValue, cgst: i.cgst, sgst: i.sgst,
        igst: i.igst, total: i.total, status: i.status,
      })), [
        { key: 'invoiceNo', label: 'Invoice No' }, { key: 'date', label: 'Date' },
        { key: 'customer', label: 'Customer' }, { key: 'gstin', label: 'GSTIN' },
        { key: 'taxable', label: 'Taxable' }, { key: 'cgst', label: 'CGST' },
        { key: 'sgst', label: 'SGST' }, { key: 'igst', label: 'IGST' },
        { key: 'total', label: 'Total' }, { key: 'status', label: 'Status' },
      ]);
    }
    if (type === 'stock') {
      const data = await this.stock(user, branchIdReq);
      return csv(data.rows, [
        { key: 'branch', label: 'Branch' }, { key: 'product', label: 'Product' },
        { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' },
        { key: 'qty', label: 'Qty' }, { key: 'cost', label: 'Cost' }, { key: 'value', label: 'Stock Value' },
      ]);
    }
    if (type === 'staff') {
      const data = await this.staff(user, branchIdReq, from, to);
      return csv(data, [
        { key: 'name', label: 'Staff' }, { key: 'role', label: 'Role' }, { key: 'branch', label: 'Branch' },
        { key: 'invoices', label: 'Invoices' }, { key: 'sales', label: 'Sales' },
        { key: 'groomingSessions', label: 'Grooming Sessions' }, { key: 'vetVisits', label: 'Vet Visits' },
      ]);
    }
    if (type === 'expenses') {
      const branchScope = await this.scope(user, branchIdReq);
      const { start, end } = this.range(from, to);
      const rows = await this.prisma.expense.findMany({
        where: { ...branchScope, date: { gte: start, lte: end } },
        include: { branch: { select: { name: true } } },
        orderBy: { date: 'asc' },
      });
      return csv(rows.map((e) => ({ date: iso(e.date), branch: e.branch.name, category: e.category, amount: e.amount, paidVia: e.paidVia, notes: e.notes || '' })), [
        { key: 'date', label: 'Date' }, { key: 'branch', label: 'Branch' }, { key: 'category', label: 'Category' },
        { key: 'amount', label: 'Amount' }, { key: 'paidVia', label: 'Paid Via' }, { key: 'notes', label: 'Notes' },
      ]);
    }
    throw new BadRequestException('Unknown export type. Use sales, gst, stock, staff or expenses.');
  }
}

@Controller('reports')
export class ReportsController {
  constructor(private service: ReportsService) {}

  @Get('sales')
  sales(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.sales(user, branchId, from, to);
  }

  @Get('gst')
  gst(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.gst(user, branchId, from, to);
  }

  @Get('pnl')
  pnl(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.pnl(user, branchId, from, to);
  }

  @Get('stock')
  stock(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.stock(user, branchId);
  }

  @Get('staff')
  staff(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.staff(user, branchId, from, to);
  }

  @Get('branches')
  branches(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.branches(user, from, to);
  }

  @Get('services')
  services(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.services(user, branchId, from, to);
  }

  @Get('z-report')
  z(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('date') date?: string) {
    return this.service.zReport(user, branchId, date);
  }

  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="petzone-report.csv"')
  async export(
    @CurrentUser() user: AuthUser,
    @Query('type') type: string,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.exportCsv(user, type, branchId, from, to);
  }
}

@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
