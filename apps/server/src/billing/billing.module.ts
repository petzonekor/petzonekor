import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles, canManage } from '../common/auth';
import { resolveBranch, scopedBranchId } from '../common/context';
import {
  amountInWords,
  calcLine,
  fiscalYear,
  round2,
  sumLines,
} from '../common/gst';

const DOC_CODES: Record<string, string> = {
  tax_invoice: 'INV',
  credit_note: 'CRN',
  debit_note: 'DBN',
};

@Injectable()
export class BillingService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private branchWhere(user: AuthUser) {
    const scope = scopedBranchId(user);
    return scope ? { branchId: scope } : {};
  }

  private async nextNumber(tx: any, branch: any, docType: string, fy: string) {
    const seq = await tx.documentSequence.upsert({
      where: { branchId_docType_fy: { branchId: branch.id, docType, fy } },
      create: {
        organizationId: branch.organizationId,
        branchId: branch.id,
        docType,
        fy,
        prefix: branch.invoicePrefix,
        nextNumber: 2,
      },
      update: { nextNumber: { increment: 1 } },
    });
    const number = seq.nextNumber - 1;
    return {
      number,
      formatted: `${seq.prefix}/${DOC_CODES[docType] || 'DOC'}/${fy}/${String(number).padStart(4, '0')}`,
    };
  }

  /**
   * Restores stock to the exact batches consumed by the original sale when
   * available, falling back to the branch stock level for legacy records.
   */
  private async restoreStock(
    tx: any,
    input: {
      organizationId: string;
      branchId: string;
      productId: string;
      qty: number;
      invoiceId: string;
      type: string;
      refType: string;
      refId: string;
      unitCost: number;
      userId: string;
    },
  ) {
    const qty = Math.ceil(input.qty);
    if (qty <= 0) return;
    const level = await tx.stockLevel.upsert({
      where: { productId_branchId: { productId: input.productId, branchId: input.branchId } },
      create: { productId: input.productId, branchId: input.branchId, qty: 0, minStock: 3 },
      update: { qty: { increment: qty } },
    });
    const saleMovements = await tx.stockMovement.findMany({
      where: {
        refType: 'invoice',
        refId: input.invoiceId,
        productId: input.productId,
        type: 'sale',
        batchId: { not: null },
      },
      orderBy: { createdAt: 'asc' },
    });
    let remaining = qty;
    let batchId: string | null = null;
    for (const m of saleMovements) {
      if (remaining <= 0) break;
      const take = Math.min(Math.abs(m.qty), remaining);
      const updated = await tx.batch.updateMany({
        where: { id: m.batchId, productId: input.productId, branchId: input.branchId },
        data: { qty: { increment: take } },
      });
      if (updated.count === 1) {
        batchId = m.batchId;
        remaining -= take;
      }
    }
    void level;
    await tx.stockMovement.create({
      data: {
        organizationId: input.organizationId,
        branchId: input.branchId,
        productId: input.productId,
        batchId,
        type: input.type,
        qty,
        unitCost: input.unitCost,
        refType: input.refType,
        refId: input.refId,
        userId: input.userId,
      },
    });
  }

  async previewNumber(user: AuthUser, branchIdReq?: string, docType = 'tax_invoice') {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const fy = fiscalYear();
    const seq = await this.prisma.documentSequence.findUnique({
      where: { branchId_docType_fy: { branchId: branch.id, docType, fy } },
    });
    const number = seq?.nextNumber ?? 1;
    return {
      invoiceNo: `${seq?.prefix || branch.invoicePrefix}/${DOC_CODES[docType] || 'DOC'}/${fy}/${String(number).padStart(4, '0')}`,
      fy,
    };
  }

  async createInvoice(user: AuthUser, branchIdReq: string | undefined, body: any) {
    if (!Array.isArray(body?.items) || !body.items.length) {
      throw new BadRequestException('Add at least one item to the bill');
    }
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const org = await this.prisma.organization.findUnique({ where: { id: user.organizationId } });
    if (!org) throw new NotFoundException('Organization not found');

    if (body.clientId) {
      const existing = await this.prisma.invoice.findUnique({
        where: { clientId: body.clientId },
        include: { items: true, payments: true, branch: true, customer: true, organization: true },
      });
      if (existing) {
        // Global unique clientId: never disclose another organization's or branch's invoice.
        if (existing.organizationId !== user.organizationId || existing.branchId !== branch.id) {
          throw new ConflictException('Duplicate offline bill identifier');
        }
        return { ...(await this.withPrintData(existing)), duplicate: true };
      }
    }

    let customer = null;
    if (body.customerId) {
      customer = await this.prisma.customer.findFirst({
        where: { id: body.customerId, organizationId: user.organizationId },
      });
      if (!customer) throw new BadRequestException('Customer not found');
    }

    const isInterState = body.isInterState !== undefined
      ? !!body.isInterState
      : !!(customer?.state && branch.state && customer.state !== branch.state);
    const inclusiveDefault = body.inclusive !== undefined ? !!body.inclusive : org.gstInclusive;
    const lines = [] as any[];
    let grossSum = 0;
    let discountSum = 0;

    for (const item of body.items) {
      let product = null;
      if (item.productId) {
        product = await this.prisma.product.findFirst({
          where: { id: item.productId, organizationId: user.organizationId },
        });
        if (!product) throw new BadRequestException('Product not found');
      }
      const qty = Number(item.qty);
      const unitPrice = Number(item.unitPrice ?? product?.sellingPrice ?? 0);
      if (!(qty > 0) || unitPrice < 0 || !Number.isFinite(qty) || !Number.isFinite(unitPrice)) {
        throw new BadRequestException('Invalid quantity or price');
      }
      const gstRate = Number(item.gstRate ?? product?.gstRate ?? 0);
      const lineDiscount = Number(item.discount) || 0;
      const inclusive = item.inclusive !== undefined ? !!item.inclusive : inclusiveDefault;
      const calc = calcLine({ qty, unitPrice, discount: lineDiscount, gstRate, inclusive, interState: isInterState });
      grossSum += calc.gross;
      discountSum += calc.discount;
      lines.push({
        product,
        description: item.description || product?.name || 'Item',
        hsn: item.hsn || product?.hsn || null,
        qty,
        unitPrice,
        discount: calc.discount,
        gstRate,
        calc,
        refType: item.refType || null,
        refId: item.refId || null,
      });
    }

    const orderDiscount = round2(Number(body.orderDiscount) || 0);
    if (orderDiscount < 0) throw new BadRequestException('Discount cannot be negative');
    const totalDiscount = round2(discountSum + orderDiscount);
    if (grossSum > 0 && totalDiscount > grossSum) {
      throw new BadRequestException('Discount cannot exceed the bill value');
    }
    // Discount authorisation: cashiers may give up to 15%; managers more.
    if (grossSum > 0 && totalDiscount / grossSum > 0.15 && !canManage(user.role) && user.role !== 'ACCOUNTANT') {
      throw new ForbiddenException(
        `Discounts above 15% need manager approval (this bill is ${((totalDiscount / grossSum) * 100).toFixed(1)}%)`,
      );
    }

    const totals = sumLines(lines.map((l) => l.calc), orderDiscount);

    const payments = Array.isArray(body.payments) ? body.payments : [];
    let paid = 0;
    for (const p of payments) {
      const amt = round2(Number(p.amount));
      if (amt < 0 || !Number.isFinite(amt)) throw new BadRequestException('Payment cannot be negative');
      if (!['cash', 'upi', 'card', 'advance', 'bank'].includes(p.method)) {
        throw new BadRequestException(`Unsupported payment method: ${p.method}`);
      }
      paid += amt;
    }
    paid = round2(paid);
    if (paid > totals.total + 0.001) {
      throw new BadRequestException(`Payments (₹${paid}) exceed the bill total (₹${totals.total})`);
    }
    const balance = round2(totals.total - paid);
    if (balance > 0 && !customer) {
      throw new BadRequestException('A customer is required for credit / partial payment bills');
    }
    const advanceUsed = round2(
      payments.filter((p: any) => p.method === 'advance').reduce((s: number, p: any) => s + Number(p.amount), 0),
    );
    if (customer && advanceUsed > customer.advanceBalance + 0.001) {
      throw new BadRequestException(`Only ₹${customer.advanceBalance} advance balance is available`);
    }

    const fy = fiscalYear(body.date || new Date());
    const saved = await this.prisma.$transaction(async (tx) => {
      const seq = await this.nextNumber(tx, branch, body.docType === 'credit_note' ? 'credit_note' : 'tax_invoice', fy);
      let invoice: any;
      try {
        invoice = await tx.invoice.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            invoiceNo: seq.formatted,
            docType: body.docType || 'tax_invoice',
            fy,
            date: body.date ? new Date(body.date) : new Date(),
            customerId: customer?.id || null,
            userId: user.userId,
            type: body.type || 'retail',
            subtotal: totals.subtotal,
            discount: totals.discount,
            taxableValue: totals.taxableValue,
            cgst: totals.cgst,
            sgst: totals.sgst,
            igst: totals.igst,
            roundOff: totals.roundOff,
            total: totals.total,
            paid,
            balance,
            status: balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
            placeOfSupply: body.placeOfSupply || customer?.state || branch.state || null,
            isInterState,
            notes: body.notes || null,
            clientId: body.clientId || null,
            items: {
              create: lines.map((l) => ({
                productId: l.product?.id || null,
                description: l.description,
                hsn: l.hsn,
                qty: l.qty,
                unitPrice: l.unitPrice,
                discount: l.discount,
                gstRate: l.gstRate,
                taxableValue: l.calc.taxableValue,
                cgst: l.calc.cgst,
                sgst: l.calc.sgst,
                igst: l.calc.igst,
                total: l.calc.total,
                refType: l.refType,
                refId: l.refId,
              })),
            },
          },
          include: { items: true },
        });
      } catch (e: any) {
        if (e?.code === 'P2002' && body.clientId) {
          throw new ConflictException('Duplicate offline bill identifier');
        }
        throw e;
      }

      // Deduct stock atomically: verify batch availability BEFORE writing any movement.
      for (const line of lines) {
        if (!line.product || line.product.isService) continue;
        const qtyNeeded = Math.ceil(line.qty);
        const level = await tx.stockLevel.upsert({
          where: { productId_branchId: { productId: line.product.id, branchId: branch.id } },
          create: { productId: line.product.id, branchId: branch.id, qty: 0, minStock: line.product.minStock },
          update: {},
        });
        const batches = await tx.batch.findMany({
          where: { productId: line.product.id, branchId: branch.id, qty: { gt: 0 } },
          orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
        });
        const batchAvailable = batches.reduce((s: number, b: any) => s + b.qty, 0);
        if (level.qty < qtyNeeded || batchAvailable < qtyNeeded) {
          throw new BadRequestException(
            `Insufficient stock for ${line.product.name}. Available: ${level.qty}, required: ${qtyNeeded}`,
          );
        }
        await tx.stockLevel.update({ where: { id: level.id }, data: { qty: { decrement: qtyNeeded } } });
        let remaining = qtyNeeded;
        for (const b of batches) {
          if (remaining <= 0) break;
          const take = Math.min(b.qty, remaining);
          await tx.batch.update({ where: { id: b.id }, data: { qty: { decrement: take } } });
          await tx.stockMovement.create({
            data: {
              organizationId: user.organizationId,
              branchId: branch.id,
              productId: line.product.id,
              batchId: b.id,
              type: 'sale',
              qty: -take,
              unitCost: line.product.purchasePrice,
              refType: 'invoice',
              refId: invoice.id,
              userId: user.userId,
            },
          });
          remaining -= take;
        }
      }

      // Advance deduction is atomic and guarded against concurrent overuse.
      if (advanceUsed > 0 && customer) {
        const res = await tx.customer.updateMany({
          where: { id: customer.id, advanceBalance: { gte: advanceUsed } },
          data: { advanceBalance: { decrement: advanceUsed } },
        });
        if (res.count !== 1) throw new BadRequestException('Insufficient advance balance');
      }

      // Payments (split tenders)
      for (const p of payments) {
        const amt = round2(Number(p.amount));
        if (amt <= 0 || p.method === 'advance') continue;
        await tx.payment.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            invoiceId: invoice.id,
            customerId: customer?.id || null,
            method: p.method,
            amount: amt,
            ref: p.ref || null,
            userId: user.userId,
            notes: p.notes || null,
          },
        });
      }

      if (customer) {
        const updates: any = {};
        if (balance > 0) updates.creditBalance = { increment: balance };
        if (Object.keys(updates).length) {
          await tx.customer.update({ where: { id: customer.id }, data: updates });
        }
        const multiplier = customer.membership === 'PLATINUM' ? 1.5 : customer.membership === 'GOLD' ? 1.25 : 1;
        const points = Math.floor(totals.total / 100 * multiplier);
        if (points > 0) {
          await tx.customer.update({ where: { id: customer.id }, data: { loyaltyPoints: { increment: points } } });
          await tx.loyaltyTransaction.create({
            data: {
              organizationId: user.organizationId,
              customerId: customer.id,
              points,
              type: 'earn',
              refType: 'invoice',
              refId: invoice.id,
              notes: `Earned on ${seq.formatted}`,
            },
          });
        }
      }

      if (body.delivery?.address && customer) {
        await tx.delivery.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            invoiceId: invoice.id,
            customerId: customer.id,
            address: body.delivery.address,
            charges: round2(Number(body.delivery.charges) || 0),
            scheduledAt: body.delivery.scheduledAt ? new Date(body.delivery.scheduledAt) : null,
            notes: body.delivery.notes || null,
          },
        });
      }

      await this.audit.log({
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        action: 'INVOICE_CREATE',
        entity: 'Invoice',
        entityId: invoice.id,
        meta: { invoiceNo: invoice.invoiceNo, total: invoice.total, paid, balance, items: lines.length },
      }, tx);
      return invoice;
    });

    return this.getInvoice(user, saved.id);
  }

  async list(user: AuthUser, branchIdReq: string | undefined, query: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, branchId: branch.id };
    if (query.from || query.to) {
      where.date = {};
      if (query.from) where.date.gte = new Date(query.from);
      if (query.to) where.date.lte = new Date(query.to + 'T23:59:59');
    }
    if (query.status) where.status = query.status;
    if (query.type) where.type = query.type;
    if (query.search) {
      where.OR = [
        { invoiceNo: { contains: query.search } },
        { customer: { name: { contains: query.search } } },
        { customer: { phone: { contains: query.search } } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          user: { select: { name: true } },
          _count: { select: { items: true, returns: true } },
        },
        orderBy: { date: 'desc' },
        skip: (Math.max(Number(query.page) || 1, 1) - 1) * (Number(query.take) || 50),
        take: Number(query.take) || 50,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { rows, total };
  }

  async getInvoice(user: AuthUser, id: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, organizationId: user.organizationId, ...this.branchWhere(user) },
      include: {
        items: { include: { product: { select: { id: true, name: true, sku: true, unit: true } } } },
        payments: true,
        customer: { include: { pets: true } },
        branch: true,
        user: { select: { name: true } },
        returns: { include: { items: true } },
        organization: true,
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return this.withPrintData(invoice);
  }

  async withPrintData(invoice: any) {
    const org = invoice.organization || (await this.prisma.organization.findUnique({ where: { id: invoice.organizationId } }));
    const upi = invoice.branch.upiId;
    const upiLink = upi
      ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(org.name)}&am=${invoice.total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoice.invoiceNo)}`
      : null;
    return {
      ...invoice,
      amountInWords: amountInWords(invoice.total),
      upiLink,
      organization: org,
    };
  }

  async addPayment(user: AuthUser, invoiceId: string, body: any) {
    const method = body?.method;
    if (!['cash', 'upi', 'card', 'advance', 'bank'].includes(method)) {
      throw new BadRequestException('Invalid payment method');
    }
    const amount = round2(Number(body?.amount));
    if (!(amount > 0) || !Number.isFinite(amount)) throw new BadRequestException('Amount must be positive');

    // All balance checks and writes are atomic inside one transaction.
    const saved = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, organizationId: user.organizationId, ...this.branchWhere(user) },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'void') throw new BadRequestException('Cannot collect payment on a void invoice');
      if (amount > round2(invoice.balance) + 0.001) {
        throw new BadRequestException(`Only ₹${invoice.balance} is pending on this invoice`);
      }
      if (method === 'advance' && invoice.customerId) {
        const res = await tx.customer.updateMany({
          where: { id: invoice.customerId, advanceBalance: { gte: amount } },
          data: { advanceBalance: { decrement: amount } },
        });
        if (res.count !== 1) throw new BadRequestException('Insufficient advance balance');
      }
      const updated = await tx.invoice.updateMany({
        where: { id: invoice.id, status: { not: 'void' }, balance: { gte: amount } },
        data: { paid: { increment: amount }, balance: { decrement: amount } },
      });
      if (updated.count !== 1) throw new ConflictException('Invoice balance changed. Please retry.');
      const balance = round2(invoice.balance - amount);
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { balance, status: balance <= 0 ? 'paid' : 'partial' },
      });
      const payment = await tx.payment.create({
        data: {
          organizationId: user.organizationId,
          branchId: invoice.branchId,
          invoiceId,
          customerId: invoice.customerId,
          method,
          amount,
          ref: body.ref || null,
          userId: user.userId,
          notes: body.notes || null,
        },
      });
      if (invoice.customerId) {
        await tx.customer.update({
          where: { id: invoice.customerId },
          data: { creditBalance: { decrement: round2(Math.min(amount, invoice.balance)) } },
        });
      }
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: invoice.branchId,
        userId: user.userId,
        action: 'PAYMENT_RECEIVE',
        entity: 'Invoice',
        entityId: invoiceId,
        meta: { amount, method },
      }, tx);
      return payment;
    });
    void saved;
    return this.getInvoice(user, invoiceId);
  }

  async createReturn(user: AuthUser, invoiceId: string, body: any) {
    if (!Array.isArray(body?.items) || !body.items.length) throw new BadRequestException('Add items to return');

    const result = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, organizationId: user.organizationId, ...this.branchWhere(user) },
        include: { items: { include: { product: { select: { isService: true, purchasePrice: true } } } } },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'void') throw new BadRequestException('Invoice is void');

      if (body.clientId) {
        const dup = await tx.salesReturn.findUnique({
          where: { clientId: body.clientId },
          include: { items: true },
        });
        if (dup) {
          if (dup.organizationId !== user.organizationId || dup.branchId !== invoice.branchId) {
            throw new ConflictException('Duplicate offline return identifier');
          }
          return { ...dup, duplicate: true };
        }
      }

      const previous = await tx.salesReturnItem.findMany({
        where: { return: { invoiceId } },
      });
      const returnedAgg = await tx.salesReturn.aggregate({
        where: { invoiceId },
        _sum: { total: true },
      });
      const prepared = [] as any[];
      let total = 0;
      let taxable = 0;
      let cgst = 0;
      let sgst = 0;
      let igst = 0;
      for (const item of body.items) {
        const line = invoice.items.find((i: any) => i.id === item.invoiceItemId);
        if (!line) throw new BadRequestException('Invalid invoice item');
        const already = previous.filter((p) => p.invoiceItemId === line.id)
          .reduce((s, p) => s + p.qty, 0);
        const qty = Number(item.qty);
        if (!(qty > 0) || !Number.isFinite(qty) || qty + already > line.qty) {
          throw new BadRequestException(`Invalid return quantity for ${line.description} (max ${line.qty - already})`);
        }
        const ratio = qty / line.qty;
        const lineTaxable = round2(line.taxableValue * ratio);
        const lineCgst = round2(line.cgst * ratio);
        const lineSgst = round2(line.sgst * ratio);
        const lineIgst = round2(line.igst * ratio);
        const lineTotal = round2(lineTaxable + lineCgst + lineSgst + lineIgst);
        prepared.push({ line, qty, lineTaxable, lineCgst, lineSgst, lineIgst, lineTotal });
        total += lineTotal;
        taxable += lineTaxable;
        cgst += lineCgst;
        sgst += lineSgst;
        igst += lineIgst;
      }
      total = round2(total);
      if (total > round2(invoice.total - (returnedAgg._sum.total || 0)) + 0.01) {
        throw new BadRequestException('Return value exceeds the invoice balance');
      }
      const fy = fiscalYear();
      const branch = await tx.branch.findFirst({
        where: { id: invoice.branchId, organizationId: user.organizationId },
      });
      if (!branch) throw new NotFoundException('Branch not found');
      const seq = await this.nextNumber(tx, branch, 'credit_note', fy);
      let ret: any;
      try {
        ret = await tx.salesReturn.create({
          data: {
            organizationId: user.organizationId,
            branchId: invoice.branchId,
            invoiceId,
            customerId: invoice.customerId,
            returnNo: seq.formatted,
            docType: body.docType || 'credit_note',
            total,
            taxableValue: round2(taxable),
            cgst: round2(cgst),
            sgst: round2(sgst),
            igst: round2(igst),
            reason: body.reason || null,
            restock: body.restock !== false,
            userId: user.userId,
            clientId: body.clientId || null,
            items: {
              create: prepared.map((p) => ({
                productId: p.line.productId,
                invoiceItemId: p.line.id,
                description: p.line.description,
                qty: p.qty,
                unitPrice: p.line.unitPrice,
                gstRate: p.line.gstRate,
                taxableValue: p.lineTaxable,
                total: p.lineTotal,
              })),
            },
          },
        });
      } catch (e: any) {
        if (e?.code === 'P2002' && body.clientId) {
          throw new ConflictException('Duplicate offline return identifier');
        }
        throw e;
      }

      if (body.restock !== false) {
        for (const p of prepared) {
          // Never restock service items into physical inventory.
          if (!p.line.productId || p.line.product?.isService) continue;
          await this.restoreStock(tx, {
            organizationId: user.organizationId,
            branchId: invoice.branchId,
            productId: p.line.productId,
            qty: p.qty,
            invoiceId,
            type: 'sales_return',
            refType: 'sales_return',
            refId: ret.id,
            unitCost: p.line.product?.purchasePrice || 0,
            userId: user.userId,
          });
        }
      }
      const applied = round2(Math.min(total, invoice.balance));
      const newBalance = round2(invoice.balance - applied);
      const invoiceUpdate = await tx.invoice.updateMany({
        where: { id: invoiceId, balance: invoice.balance },
        data: {
          balance: newBalance,
          status: newBalance <= 0 ? 'paid' : invoice.paid > 0 ? 'partial' : 'unpaid',
        },
      });
      if (invoiceUpdate.count !== 1) throw new ConflictException('Invoice changed during return. Please retry.');
      if (applied > 0 && invoice.customerId) {
        await tx.customer.update({
          where: { id: invoice.customerId },
          data: { creditBalance: { decrement: applied } },
        });
      }
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: invoice.branchId,
        userId: user.userId,
        action: 'SALES_RETURN',
        entity: 'SalesReturn',
        entityId: ret.id,
        meta: { returnNo: seq.formatted, total, restock: body.restock !== false },
      }, tx);
      return { ...ret, refundDue: round2(Math.max(total - applied, 0)) };
    });
    return result;
  }

  async voidInvoice(user: AuthUser, id: string) {
    if (!canManage(user.role)) throw new ForbiddenException('Only a manager can void an invoice');
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, organizationId: user.organizationId, ...this.branchWhere(user) },
        include: { items: { include: { product: { select: { isService: true, purchasePrice: true } } } } },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'void') return invoice;
      const returnCount = await tx.salesReturn.count({ where: { invoiceId: id } });
      if (returnCount > 0) {
        throw new BadRequestException('This invoice has credit notes. Reconcile them instead of voiding the invoice.');
      }
      const updated = await tx.invoice.updateMany({
        where: { id, status: { not: 'void' } },
        data: {
          status: 'void',
          balance: 0,
          notes: `${invoice.notes || ''}\nVOIDED by ${user.name} on ${new Date().toISOString()}`.trim(),
        },
      });
      if (updated.count !== 1) throw new ConflictException('Invoice status changed. Please retry.');
      for (const item of invoice.items) {
        if (!item.productId || item.product?.isService) continue;
        await this.restoreStock(tx, {
          organizationId: user.organizationId,
          branchId: invoice.branchId,
          productId: item.productId,
          qty: item.qty,
          invoiceId: invoice.id,
          type: 'void_restock',
          refType: 'invoice_void',
          refId: invoice.id,
          unitCost: item.product?.purchasePrice || 0,
          userId: user.userId,
        });
      }
      if (invoice.customerId && invoice.balance > 0) {
        await tx.customer.update({
          where: { id: invoice.customerId },
          data: { creditBalance: { decrement: round2(invoice.balance) } },
        });
      }
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: invoice.branchId,
        userId: user.userId,
        action: 'INVOICE_VOID',
        entity: 'Invoice',
        entityId: id,
        meta: { invoiceNo: invoice.invoiceNo, total: invoice.total },
      }, tx);
      return tx.invoice.findUnique({ where: { id } });
    });
  }

  async listParked(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    return this.prisma.parkedBill.findMany({
      where: { organizationId: user.organizationId, branchId: branch.id },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async park(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    if (!body?.label?.trim() || !body?.payload) throw new BadRequestException('Label and bill data required');
    return this.prisma.parkedBill.create({
      data: {
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        label: body.label.trim(),
        payload: typeof body.payload === 'string' ? body.payload : JSON.stringify(body.payload),
      },
    });
  }

  async deleteParked(user: AuthUser, id: string) {
    const bill = await this.prisma.parkedBill.findFirst({
      where: { id, organizationId: user.organizationId, ...this.branchWhere(user) },
    });
    if (!bill) throw new NotFoundException('Parked bill not found');
    await this.prisma.parkedBill.delete({ where: { id } });
    return { ok: true };
  }

  async customerOutstanding(user: AuthUser) {
    return this.prisma.invoice.findMany({
      where: {
        organizationId: user.organizationId,
        ...this.branchWhere(user),
        balance: { gt: 0 },
        status: { not: 'void' },
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        branch: { select: { name: true } },
      },
      orderBy: { date: 'asc' },
      take: 200,
    });
  }
}

@Controller('invoices')
export class InvoicesController {
  constructor(private service: BillingService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: any) {
    return this.service.list(user, query.branchId, query);
  }

  @Get('next-number')
  nextNumber(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.previewNumber(user, branchId);
  }

  @Get('outstanding')
  outstanding(@CurrentUser() user: AuthUser) {
    return this.service.customerOutstanding(user);
  }

  @Get('parked')
  parked(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.listParked(user, branchId);
  }

  @Post('parked')
  park(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.park(user, branchId, body);
  }

  @Post('parked/:id/delete')
  deleteParked(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteParked(user, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: any,
    @Query('branchId') branchId?: string,
    @Headers('x-branch-id') headerBranchId?: string,
  ) {
    return this.service.createInvoice(user, branchId || headerBranchId, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getInvoice(user, id);
  }

  @Post(':id/payments')
  addPayment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.addPayment(user, id, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT')
  @Post(':id/return')
  createReturn(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.createReturn(user, id, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Post(':id/void')
  voidInvoice(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.voidInvoice(user, id);
  }
}

@Module({
  controllers: [InvoicesController],
  providers: [BillingService, AuditService],
  exports: [BillingService],
})
export class BillingModule {}
