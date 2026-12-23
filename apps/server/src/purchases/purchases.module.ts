import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { resolveBranch, withBranchScope } from '../common/context';
import { round2 } from '../common/gst';

@Injectable()
export class PurchasesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(user: AuthUser, branchIdReq: string | undefined, from?: string, to?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, branchId: branch.id };
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = new Date(to + 'T23:59:59');
    }
    return this.prisma.purchase.findMany({
      where,
      include: {
        supplier: { select: { id: true, name: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
        _count: { select: { returns: true } },
      },
      orderBy: { date: 'desc' },
      take: 200,
    });
  }

  async get(user: AuthUser, id: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: {
        supplier: true,
        branch: true,
        items: { include: { product: true } },
        returns: { include: { items: true } },
      },
    });
    if (!purchase) throw new NotFoundException('Purchase not found');
    return purchase;
  }

  async create(user: AuthUser, branchIdReq: string | undefined, body: any) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    if (!body?.supplierId) throw new BadRequestException('Supplier is required');
    if (!Array.isArray(body.items) || !body.items.length) throw new BadRequestException('Add at least one item');
    const supplier = await this.prisma.supplier.findFirst({
      where: withBranchScope(user, { id: body.supplierId, organizationId: user.organizationId }),
    });
    if (!supplier) throw new NotFoundException('Supplier not found');
    if (!body.invoiceNo?.trim()) throw new BadRequestException('Supplier invoice number is required');

    const prepared = [] as any[];
    let subtotal = 0;
    let gstAmount = 0;
    for (const item of body.items) {
      const product = await this.prisma.product.findFirst({
        where: { id: item.productId, organizationId: user.organizationId },
      });
      if (!product) throw new BadRequestException('Invalid product in purchase');
      const qty = Math.trunc(Number(item.qty));
      const unitCost = round2(Number(item.unitCost));
      if (qty <= 0 || unitCost <= 0) throw new BadRequestException('Quantity and cost must be positive');
      const gstRate = Number(item.gstRate ?? product.gstRate);
      const lineTaxable = round2(qty * unitCost);
      const lineGst = round2((lineTaxable * gstRate) / 100);
      subtotal += lineTaxable;
      gstAmount += lineGst;
      prepared.push({ ...item, product, qty, unitCost, gstRate, lineTaxable, lineGst, total: round2(lineTaxable + lineGst) });
    }
    const total = round2(subtotal + gstAmount);
    const paid = round2(Number(body.paid) || 0);

    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          supplierId: supplier.id,
          invoiceNo: body.invoiceNo.trim(),
          date: body.date ? new Date(body.date) : new Date(),
          subtotal: round2(subtotal),
          gstAmount: round2(gstAmount),
          total,
          paid,
          status: paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
          notes: body.notes || null,
          createdById: user.userId,
        },
      });
      for (const line of prepared) {
        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            productId: line.product.id,
            batchNo: line.batchNo || null,
            expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
            qty: line.qty,
            unitCost: line.unitCost,
            gstRate: line.gstRate,
            total: line.total,
          },
        });
        const batch = await tx.batch.create({
          data: {
            productId: line.product.id,
            branchId: branch.id,
            batchNo: line.batchNo || `PUR-${purchase.invoiceNo}`,
            expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
            qty: line.qty,
            purchasePrice: line.unitCost,
            mrp: line.mrp ? Number(line.mrp) : line.product.mrp,
            supplierId: supplier.id,
          },
        });
        await tx.stockLevel.upsert({
          where: { productId_branchId: { productId: line.product.id, branchId: branch.id } },
          create: { productId: line.product.id, branchId: branch.id, qty: line.qty, minStock: line.product.minStock },
          update: { qty: { increment: line.qty } },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            productId: line.product.id,
            batchId: batch.id,
            type: 'purchase',
            qty: line.qty,
            unitCost: line.unitCost,
            refType: 'purchase',
            refId: purchase.id,
            userId: user.userId,
          },
        });
        if (line.mrp || line.unitCost) {
          await tx.product.update({
            where: { id: line.product.id },
            data: {
              purchasePrice: line.unitCost,
              ...(line.mrp ? { mrp: Number(line.mrp) } : {}),
            },
          });
        }
      }
      if (total - paid > 0) {
        await tx.supplier.update({
          where: { id: supplier.id },
          data: { outstanding: { increment: round2(total - paid) } },
        });
      }
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        action: 'PURCHASE_CREATE',
        entity: 'Purchase',
        entityId: purchase.id,
        meta: { invoiceNo: purchase.invoiceNo, total, paid, supplier: supplier.name },
      }, tx);
      return purchase;
    });
  }

  async pay(user: AuthUser, id: string, body: any) {
    const purchase = await this.prisma.purchase.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: { supplier: true },
    });
    if (!purchase) throw new NotFoundException('Purchase not found');
    const amount = round2(Number(body.amount));
    if (amount <= 0) throw new BadRequestException('Payment amount must be positive');
    if (amount > round2(purchase.total - purchase.paid)) {
      throw new BadRequestException(`Only ₹${round2(purchase.total - purchase.paid)} is outstanding on this purchase`);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const p = await tx.purchase.update({
        where: { id },
        data: {
          paid: { increment: amount },
          status: purchase.paid + amount >= purchase.total ? 'paid' : 'partial',
        },
      });
      await tx.supplier.update({
        where: { id: purchase.supplierId },
        data: { outstanding: { decrement: amount } },
      });
      return p;
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: purchase.branchId,
      userId: user.userId,
      action: 'PURCHASE_PAYMENT',
      entity: 'Purchase',
      entityId: id,
      meta: { amount },
    });
    return updated;
  }

  async createReturn(user: AuthUser, purchaseId: string, body: any) {
    const purchase = await this.prisma.purchase.findFirst({
      where: withBranchScope(user, { id: purchaseId, organizationId: user.organizationId }),
      include: { items: true },
    });
    if (!purchase) throw new NotFoundException('Purchase not found');
    if (!Array.isArray(body.items) || !body.items.length) throw new BadRequestException('Add items to return');
    const seq = await this.prisma.purchaseReturn.count({ where: { organizationId: user.organizationId } });
    const returnNo = `PRET-${String(seq + 1).padStart(4, '0')}`;
    return this.prisma.$transaction(async (tx) => {
      let total = 0;
      const ret = await tx.purchaseReturn.create({
        data: {
          organizationId: user.organizationId,
          branchId: purchase.branchId,
          supplierId: purchase.supplierId,
          purchaseId,
          returnNo,
          reason: body.reason || null,
          userId: user.userId,
        },
      });
      for (const item of body.items) {
        const line = purchase.items.find((i) => i.id === item.purchaseItemId);
        if (!line) throw new BadRequestException('Invalid purchase item');
        const qty = Math.trunc(Number(item.qty));
        if (qty <= 0 || qty > line.qty) throw new BadRequestException('Invalid return quantity');
        const value = round2(qty * line.unitCost);
        total += value;
        await tx.purchaseReturnItem.create({
          data: {
            returnId: ret.id,
            purchaseItemId: line.id,
            productId: line.productId,
            qty,
            unitCost: line.unitCost,
            total: value,
          },
        });
        const level = await tx.stockLevel.findUnique({
          where: { productId_branchId: { productId: line.productId, branchId: purchase.branchId } },
        });
        if (!level || level.qty < qty) throw new BadRequestException('Not enough stock to return');
        await tx.stockLevel.update({ where: { id: level.id }, data: { qty: { decrement: qty } } });
        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            branchId: purchase.branchId,
            productId: line.productId,
            type: 'purchase_return',
            qty: -qty,
            unitCost: line.unitCost,
            refType: 'purchase_return',
            refId: ret.id,
            userId: user.userId,
          },
        });
      }
      const updated = await tx.purchaseReturn.update({
        where: { id: ret.id },
        data: { total: round2(total) },
      });
      await tx.supplier.update({
        where: { id: purchase.supplierId },
        data: { outstanding: { decrement: round2(total) } },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: purchase.branchId,
        userId: user.userId,
        action: 'PURCHASE_RETURN',
        entity: 'PurchaseReturn',
        entityId: ret.id,
        meta: { total, returnNo },
      }, tx);
      return updated;
    });
  }
}

@Controller('purchases')
export class PurchasesController {
  constructor(private service: PurchasesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.list(user, branchId, from, to);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER', 'ACCOUNTANT')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.create(user, branchId, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT')
  @Post(':id/pay')
  pay(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.pay(user, id, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Post(':id/return')
  createReturn(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.createReturn(user, id, body);
  }
}

@Module({
  controllers: [PurchasesController],
  providers: [PurchasesService, AuditService],
  exports: [PurchasesService],
})
export class PurchasesModule {}
