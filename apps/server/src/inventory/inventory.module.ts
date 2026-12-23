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

const CATEGORIES = [
  'Dog Food', 'Cat Food', 'Puppy Food', 'Kitten Food', 'Treats', 'Toys', 'Accessories',
  'Collars & Leashes', 'Shampoos', 'Grooming Products', 'Medicines & Care', 'Pet Bedding',
  'Bird & Aquatic', 'Other',
];

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async listProducts(user: AuthUser, branchIdReq: string | undefined, search?: string, category?: string, lowOnly?: boolean) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const where: any = { organizationId: user.organizationId, isActive: true };
    if (search?.trim()) {
      where.OR = [
        { name: { contains: search.trim() } },
        { sku: { contains: search.trim() } },
        { barcode: { contains: search.trim() } },
        { brand: { contains: search.trim() } },
      ];
    }
    if (category && category !== 'all') where.category = category;
    const products = await this.prisma.product.findMany({
      where,
      include: {
        stockLevels: { where: { branchId: branch.id } },
        batches: { where: { branchId: branch.id, qty: { gt: 0 } }, orderBy: { expiryDate: 'asc' } },
      },
      orderBy: { name: 'asc' },
      take: 500,
    });
    const mapped = products.map((p) => {
      const stock = p.stockLevels[0]?.qty ?? 0;
      return {
        ...p,
        stock,
        minStock: p.stockLevels[0]?.minStock ?? p.minStock,
        stockLevels: undefined,
        batchCount: p.batches.length,
        nearestExpiry: p.batches.find((b) => b.expiryDate)?.expiryDate || null,
        lowStock: stock <= (p.stockLevels[0]?.minStock ?? p.minStock),
        batches: undefined,
      };
    });
    return lowOnly ? mapped.filter((p) => p.lowStock) : mapped;
  }

  async getProduct(user: AuthUser, id: string, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const product = await this.prisma.product.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
      include: {
        stockLevels: true,
        batches: { where: { branchId: branch.id }, orderBy: { expiryDate: 'asc' } },
        movements: {
          where: { branchId: branch.id },
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { user: { select: { name: true } } },
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return {
      ...product,
      stockLevels: product.stockLevels.map((s) => ({ ...s, branch: undefined })),
      stock: product.stockLevels.find((s) => s.branchId === branch.id)?.qty ?? 0,
    };
  }

  async createProduct(user: AuthUser, body: any, branchIdReq?: string) {
    if (!body?.name?.trim()) throw new BadRequestException('Product name is required');
    if (!body?.category) throw new BadRequestException('Category is required');
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const sku = (body.sku || this.makeSku(body.name)).toUpperCase();
    const dup = await this.prisma.product.findFirst({
      where: { organizationId: user.organizationId, sku },
    });
    if (dup) throw new BadRequestException(`SKU ${sku} already exists`);
    if (body.barcode) {
      const bdup = await this.prisma.product.findFirst({
        where: { organizationId: user.organizationId, barcode: String(body.barcode) },
      });
      if (bdup) throw new BadRequestException('Barcode is already assigned to another product');
    }
    const product = await this.prisma.product.create({
      data: {
        organizationId: user.organizationId,
        name: body.name.trim(),
        sku,
        barcode: body.barcode || null,
        category: body.category,
        brand: body.brand || null,
        purchasePrice: Number(body.purchasePrice) || 0,
        mrp: Number(body.mrp) || Number(body.sellingPrice) || 0,
        sellingPrice: Number(body.sellingPrice) || 0,
        gstRate: Number(body.gstRate ?? 18),
        hsn: body.hsn || null,
        unit: body.unit || 'pcs',
        minStock: Number(body.minStock ?? 5),
        isService: !!body.isService,
        isBulk: !!body.isBulk,
        bulkUnit: body.bulkUnit || null,
        looseUnits: Number(body.looseUnits) || 0,
      },
    });
    const opening = Number(body.openingStock) || 0;
    await this.prisma.stockLevel.create({
      data: { productId: product.id, branchId: branch.id, qty: opening, minStock: Number(body.minStock ?? 5) },
    });
    if (opening > 0) {
      const batch = await this.prisma.batch.create({
        data: {
          productId: product.id,
          branchId: branch.id,
          batchNo: body.batchNo || 'OPENING',
          expiryDate: body.expiryDate ? new Date(body.expiryDate) : null,
          qty: opening,
          purchasePrice: Number(body.purchasePrice) || 0,
          mrp: Number(body.mrp) || 0,
        },
      });
      await this.prisma.stockMovement.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          productId: product.id,
          batchId: batch.id,
          type: 'opening',
          qty: opening,
          unitCost: Number(body.purchasePrice) || 0,
          userId: user.userId,
        },
      });
    }
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: branch.id,
      userId: user.userId,
      action: 'PRODUCT_CREATE',
      entity: 'Product',
      entityId: product.id,
      meta: { name: product.name, sku, opening },
    });
    return product;
  }

  async updateProduct(user: AuthUser, id: string, body: any) {
    const product = await this.prisma.product.findFirst({
      where: withBranchScope(user, { id, organizationId: user.organizationId }),
    });
    if (!product) throw new NotFoundException('Product not found');
    const data: any = {};
    const allowed = ['name', 'barcode', 'category', 'brand', 'purchasePrice', 'mrp', 'sellingPrice', 'gstRate', 'hsn', 'unit', 'minStock', 'isActive', 'isBulk', 'bulkUnit', 'looseUnits'];
    for (const key of allowed) if (body[key] !== undefined) data[key] = body[key];
    for (const key of ['purchasePrice', 'mrp', 'sellingPrice', 'gstRate']) {
      if (data[key] !== undefined) data[key] = Number(data[key]);
    }
    if (data.minStock !== undefined) data.minStock = Number(data.minStock);
    const updated = await this.prisma.product.update({ where: { id }, data });
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'PRODUCT_UPDATE',
      entity: 'Product',
      entityId: id,
      meta: data,
    });
    return updated;
  }

  async adjustStock(user: AuthUser, productId: string, body: any, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, organizationId: user.organizationId },
    });
    if (!product) throw new NotFoundException('Product not found');
    const qty = Math.trunc(Number(body.qty));
    if (!qty) throw new BadRequestException('Adjustment quantity must be non-zero');
    const type = body.type || (qty > 0 ? 'adjustment_in' : 'adjustment_out');
    if (!['adjustment_in', 'adjustment_out', 'damage', 'expired'].includes(type)) {
      throw new BadRequestException('Invalid adjustment type');
    }
    if (qty > 0) throw new BadRequestException('Stock adjustments must reduce stock. Use purchases to add stock.');
    return this.prisma.$transaction(async (tx) => {
      const level = await tx.stockLevel.upsert({
        where: { productId_branchId: { productId, branchId: branch.id } },
        create: { productId, branchId: branch.id, qty: 0, minStock: product.minStock },
        update: {},
      });
      if (level.qty + qty < 0) throw new BadRequestException(`Only ${level.qty} units available in this branch`);
      const updated = await tx.stockLevel.update({
        where: { id: level.id },
        data: { qty: { increment: qty } },
      });
      await tx.stockMovement.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          productId,
          batchId: body.batchId || null,
          type,
          qty,
          unitCost: product.purchasePrice,
          notes: body.notes || null,
          userId: user.userId,
        },
      });
      if (body.batchId) {
        await tx.batch.update({ where: { id: body.batchId }, data: { qty: { increment: qty } } });
      } else {
        const batches = await tx.batch.findMany({
          where: { productId, branchId: branch.id, qty: { gt: 0 } },
          orderBy: { expiryDate: 'asc' },
        });
        let remaining = -qty;
        for (const b of batches) {
          if (remaining <= 0) break;
          const take = Math.min(b.qty, remaining);
          await tx.batch.update({ where: { id: b.id }, data: { qty: { decrement: take } } });
          remaining -= take;
        }
      }
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        action: 'STOCK_ADJUST',
        entity: 'Product',
        entityId: productId,
        meta: { qty, type, notes: body.notes },
      }, tx);
      return { stock: updated.qty, adjustment: qty };
    });
  }

  /**
   * Opens bulk packs into loose units. Deducts bulk bags and adds loose units,
   * linking both movements with a shared reference for reconciliation.
   */
  async convertBulk(user: AuthUser, productId: string, body: any, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const bulk = await this.prisma.product.findFirst({
      where: { id: productId, organizationId: user.organizationId },
    });
    if (!bulk) throw new NotFoundException('Product not found');
    const bagQty = Math.trunc(Number(body.bagQty));
    const unitsPerBag = Math.trunc(Number(body.unitsPerBag || bulk.looseUnits));
    if (bagQty <= 0) throw new BadRequestException('Number of bags must be greater than zero');
    if (unitsPerBag <= 0) throw new BadRequestException('Units per bag must be greater than zero');
    const looseQty = bagQty * unitsPerBag;

    let loose = body.looseProductId
      ? await this.prisma.product.findFirst({
          where: withBranchScope(user, { id: body.looseProductId, organizationId: user.organizationId }),
        })
      : await this.prisma.product.findFirst({
          where: { organizationId: user.organizationId, sku: `${bulk.sku}-L` },
        });
    if (body.looseProductId && !loose) throw new NotFoundException('Loose product not found');

    return this.prisma.$transaction(async (tx) => {
      const level = await tx.stockLevel.upsert({
        where: { productId_branchId: { productId, branchId: branch.id } },
        create: { productId, branchId: branch.id, qty: 0, minStock: bulk.minStock },
        update: {},
      });
      if (level.qty < bagQty) throw new BadRequestException(`Only ${level.qty} bags in stock`);

      if (!loose) {
        loose = await tx.product.create({
          data: {
            organizationId: user.organizationId,
            name: `${bulk.name} (Loose ${body.looseLabel || 'unit'})`,
            sku: `${bulk.sku}-L`,
            barcode: body.looseBarcode || null,
            category: bulk.category,
            brand: bulk.brand,
            purchasePrice: round2(bulk.purchasePrice / unitsPerBag),
            mrp: body.looseMrp ? Number(body.looseMrp) : round2(bulk.mrp / unitsPerBag),
            sellingPrice: body.loosePrice ? Number(body.loosePrice) : round2(bulk.sellingPrice / unitsPerBag),
            gstRate: bulk.gstRate,
            hsn: bulk.hsn,
            unit: body.looseUnit || 'unit',
            minStock: Math.max(bulk.minStock * unitsPerBag, 1),
            isBulk: false,
            looseUnits: 0,
          },
        });
      }

      await tx.stockLevel.update({ where: { id: level.id }, data: { qty: { decrement: bagQty } } });
      await tx.stockLevel.upsert({
        where: { productId_branchId: { productId: loose.id, branchId: branch.id } },
        create: { productId: loose.id, branchId: branch.id, qty: looseQty, minStock: loose.minStock },
        update: { qty: { increment: looseQty } },
      });

      // Deduct bulk bags from FIFO batches; use the same batch for the created loose batch.
      let remaining = bagQty;
      let sourceBatch: string | null = null;
      const batches = await tx.batch.findMany({
        where: { productId, branchId: branch.id, qty: { gt: 0 } },
        orderBy: { expiryDate: 'asc' },
      });
      for (const b of batches) {
        if (remaining <= 0) break;
        const take = Math.min(b.qty, remaining);
        sourceBatch = sourceBatch || b.id;
        await tx.batch.update({ where: { id: b.id }, data: { qty: { decrement: take } } });
        remaining -= take;
      }
      const looseBatch = await tx.batch.create({
        data: {
          productId: loose.id,
          branchId: branch.id,
          batchNo: `CONV-${Date.now().toString(36).toUpperCase()}`,
          expiryDate: body.expiryDate ? new Date(body.expiryDate) : null,
          qty: looseQty,
          purchasePrice: round2(bulk.purchasePrice / unitsPerBag),
          mrp: round2(bulk.mrp / unitsPerBag),
        },
      });
      const ref = `CONV-${Date.now()}`;
      await tx.stockMovement.createMany({
        data: [
          {
            organizationId: user.organizationId,
            branchId: branch.id,
            productId,
            batchId: sourceBatch,
            type: 'bulk_convert_out',
            qty: -bagQty,
            unitCost: bulk.purchasePrice,
            refType: 'conversion',
            refId: ref,
            notes: `${bagQty} bag(s) opened → ${looseQty} loose units`,
            userId: user.userId,
          },
          {
            organizationId: user.organizationId,
            branchId: branch.id,
            productId: loose.id,
            batchId: looseBatch.id,
            type: 'bulk_convert_in',
            qty: looseQty,
            unitCost: round2(bulk.purchasePrice / unitsPerBag),
            refType: 'conversion',
            refId: ref,
            notes: `Created from ${bagQty} × ${bulk.name}`,
            userId: user.userId,
          },
        ],
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: branch.id,
        userId: user.userId,
        action: 'BULK_CONVERT',
        entity: 'Product',
        entityId: productId,
        meta: { bagQty, unitsPerBag, looseQty, looseProductId: loose.id, ref },
      }, tx);
      return { bulkProductId: productId, looseProductId: loose.id, bags: bagQty, looseUnits: looseQty, ref };
    });
  }

  async stockOverview(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const levels = await this.prisma.stockLevel.findMany({
      where: { branchId: branch.id },
      include: {
        product: {
          include: { batches: { where: { branchId: branch.id, qty: { gt: 0 } }, orderBy: { expiryDate: 'asc' } } },
        },
      },
      orderBy: { qty: 'asc' },
    });
    return levels.map((l) => ({
      ...l,
      stockValue: round2(l.qty * l.product.purchasePrice),
      retailValue: round2(l.qty * l.product.sellingPrice),
      lowStock: l.qty <= l.minStock,
      nearestExpiry: l.product.batches.find((b) => b.expiryDate)?.expiryDate || null,
    }));
  }

  async expiring(user: AuthUser, branchIdReq: string | undefined, days = 45) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + days);
    const batches = await this.prisma.batch.findMany({
      where: {
        branchId: branch.id,
        qty: { gt: 0 },
        expiryDate: { not: null, lte: cutoff },
      },
      include: { product: { select: { id: true, name: true, sku: true, category: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    return batches.map((b) => ({
      ...b,
      expired: b.expiryDate ? new Date(b.expiryDate).getTime() < Date.now() : false,
      daysLeft: b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - Date.now()) / 86400000) : null,
    }));
  }

  async deadStock(user: AuthUser, branchIdReq: string | undefined, days = 60) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const levels = await this.prisma.stockLevel.findMany({
      where: { branchId: branch.id, qty: { gt: 0 } },
      include: { product: true },
    });
    const soldSince = await this.prisma.invoiceItem.findMany({
      where: {
        invoice: { branchId: branch.id, date: { gte: cutoff } },
        productId: { not: null },
      },
      select: { productId: true },
    });
    const soldSet = new Set(soldSince.map((s) => s.productId));
    return levels
      .filter((l) => !soldSet.has(l.productId))
      .map((l) => ({
        productId: l.productId,
        name: l.product.name,
        sku: l.product.sku,
        qty: l.qty,
        value: round2(l.qty * l.product.purchasePrice),
        lastMovement: l.updatedAt,
      }))
      .sort((a, b) => b.value - a.value);
  }

  async categories() {
    return CATEGORIES;
  }

  async listSuppliers(user: AuthUser) {
    return this.prisma.supplier.findMany({
      where: { organizationId: user.organizationId },
      include: { _count: { select: { purchases: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(user: AuthUser, body: any) {
    if (!body?.name?.trim()) throw new BadRequestException('Supplier name is required');
    if (body.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(body.gstin)) {
      throw new BadRequestException('GSTIN format looks invalid');
    }
    return this.prisma.supplier.create({
      data: {
        organizationId: user.organizationId,
        name: body.name.trim(),
        phone: body.phone || null,
        email: body.email || null,
        gstin: body.gstin || null,
        address: body.address || null,
      },
    });
  }

  async updateSupplier(user: AuthUser, id: string, body: any) {
    const sup = await this.prisma.supplier.findFirst({ where: withBranchScope(user, { id, organizationId: user.organizationId }) });
    if (!sup) throw new NotFoundException('Supplier not found');
    const data: any = {};
    for (const key of ['name', 'phone', 'email', 'gstin', 'address', 'isActive', 'outstanding']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    return this.prisma.supplier.update({ where: { id }, data });
  }

  makeSku(name: string) {
    const base = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
    return `${base}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }
}

@Controller('products')
export class ProductsController {
  constructor(private service: InventoryService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('low') low?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.listProducts(user, branchId, search, category, low === '1');
  }

  @Get('categories')
  categories() {
    return this.service.categories();
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('branchId') branchId?: string) {
    return this.service.getProduct(user, id, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.createProduct(user, body, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateProduct(user, id, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Post(':id/adjust')
  adjust(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.adjustStock(user, id, body, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Post(':id/convert')
  convert(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Query('branchId') branchId?: string) {
    return this.service.convertBulk(user, id, body, branchId);
  }
}

@Controller('stock')
export class StockController {
  constructor(private service: InventoryService) {}

  @Get()
  overview(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.stockOverview(user, branchId);
  }

  @Get('expiring')
  expiring(@CurrentUser() user: AuthUser, @Query('days') days?: string, @Query('branchId') branchId?: string) {
    return this.service.expiring(user, branchId, Number(days) || 45);
  }

  @Get('dead')
  dead(@CurrentUser() user: AuthUser, @Query('days') days?: string, @Query('branchId') branchId?: string) {
    return this.service.deadStock(user, branchId, Number(days) || 60);
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private service: InventoryService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.listSuppliers(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.createSupplier(user, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.updateSupplier(user, id, body);
  }
}

@Module({
  controllers: [ProductsController, StockController, SuppliersController],
  providers: [InventoryService, AuditService],
  exports: [InventoryService],
})
export class InventoryModule {}
