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
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Roles, canAccessAllBranches, canManage } from '../common/auth';

@Injectable()
export class TransfersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(user: AuthUser, status?: string) {
    const where: any = { organizationId: user.organizationId };
    if (status) where.status = status;
    if (!canAccessAllBranches(user.role) && user.branchId) {
      where.OR = [{ fromBranchId: user.branchId }, { toBranchId: user.branchId }];
    }
    return this.prisma.stockTransfer.findMany({
      where,
      include: {
        fromBranch: { select: { id: true, name: true, code: true } },
        toBranch: { select: { id: true, name: true, code: true } },
        requestedBy: { select: { name: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async create(user: AuthUser, body: any) {
    if (!body?.fromBranchId || !body?.toBranchId) throw new BadRequestException('Source and destination branches are required');
    if (body.fromBranchId === body.toBranchId) throw new BadRequestException('Cannot transfer to the same branch');
    if (!Array.isArray(body.items) || !body.items.length) throw new BadRequestException('Add items to transfer');
    const branches = await this.prisma.branch.findMany({
      where: { organizationId: user.organizationId, id: { in: [body.fromBranchId, body.toBranchId] } },
    });
    if (branches.length !== 2) throw new BadRequestException('Invalid branch');
    if (!canAccessAllBranches(user.role) && user.branchId !== body.fromBranchId) {
      throw new ForbiddenException('You can only transfer stock out of your own branch');
    }
    const count = await this.prisma.stockTransfer.count({ where: { organizationId: user.organizationId } });
    const transferNo = `TRF-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const items = [] as any[];
    for (const item of body.items) {
      const product = await this.prisma.product.findFirst({
        where: { id: item.productId, organizationId: user.organizationId },
      });
      const qty = Math.trunc(Number(item.qty));
      if (!product || qty <= 0) throw new BadRequestException('Invalid transfer item');
      items.push({ productId: product.id, qty, batchId: item.batchId || null });
    }
    const transfer = await this.prisma.stockTransfer.create({
      data: {
        organizationId: user.organizationId,
        fromBranchId: body.fromBranchId,
        toBranchId: body.toBranchId,
        transferNo,
        status: 'pending_approval',
        requestedById: user.userId,
        notes: body.notes || null,
        items: { create: items },
      },
      include: { items: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: body.fromBranchId,
      userId: user.userId,
      action: 'TRANSFER_CREATE',
      entity: 'StockTransfer',
      entityId: transfer.id,
      meta: { transferNo, items: items.length },
    });
    return transfer;
  }

  async approve(user: AuthUser, id: string) {
    const transfer = await this.getOne(user, id);
    if (!canManage(user.role)) throw new ForbiddenException('Only a manager can approve transfers');
    if (transfer.status !== 'pending_approval') throw new BadRequestException('Transfer is not awaiting approval');
    const updated = await this.prisma.stockTransfer.update({
      where: { id },
      data: { status: 'approved', approvedById: user.userId },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: transfer.fromBranchId,
      userId: user.userId,
      action: 'TRANSFER_APPROVE',
      entity: 'StockTransfer',
      entityId: id,
    });
    return updated;
  }

  async dispatch(user: AuthUser, id: string) {
    const transfer = await this.getOne(user, id);
    if (transfer.status !== 'approved') throw new BadRequestException('Transfer must be approved before dispatch');
    if (!canAccessAllBranches(user.role) && user.branchId !== transfer.fromBranchId) {
      throw new ForbiddenException('Only the source branch can dispatch this transfer');
    }
    return this.prisma.$transaction(async (tx) => {
      for (const item of transfer.items) {
        const level = await tx.stockLevel.findUnique({
          where: { productId_branchId: { productId: item.productId, branchId: transfer.fromBranchId } },
        });
        if (!level || level.qty < item.qty) {
          throw new BadRequestException(`Insufficient stock for ${item.product.name} (need ${item.qty})`);
        }
        await tx.stockLevel.update({ where: { id: level.id }, data: { qty: { decrement: item.qty } } });
        let remaining = item.qty;
        if (item.batchId) {
          const b = await tx.batch.findUnique({ where: { id: item.batchId } });
          if (!b || b.qty < item.qty) throw new BadRequestException('Selected batch has insufficient stock');
          await tx.batch.update({ where: { id: item.batchId }, data: { qty: { decrement: item.qty } } });
        } else {
          const batches = await tx.batch.findMany({
            where: { productId: item.productId, branchId: transfer.fromBranchId, qty: { gt: 0 } },
            orderBy: { expiryDate: 'asc' },
          });
          for (const b of batches) {
            if (remaining <= 0) break;
            const take = Math.min(b.qty, remaining);
            await tx.batch.update({ where: { id: b.id }, data: { qty: { decrement: take } } });
            remaining -= take;
          }
        }
        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.fromBranchId,
            productId: item.productId,
            type: 'transfer_out',
            qty: -item.qty,
            refType: 'stock_transfer',
            refId: transfer.id,
            notes: `Transfer ${transfer.transferNo} to ${transfer.toBranch.name}`,
            userId: user.userId,
          },
        });
      }
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: { status: 'dispatched', dispatchedAt: new Date() },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: transfer.fromBranchId,
        userId: user.userId,
        action: 'TRANSFER_DISPATCH',
        entity: 'StockTransfer',
        entityId: id,
      }, tx);
      return updated;
    });
  }

  async receive(user: AuthUser, id: string, body: any) {
    const transfer = await this.getOne(user, id);
    if (transfer.status !== 'dispatched') throw new BadRequestException('Transfer must be dispatched before receiving');
    if (!canAccessAllBranches(user.role) && user.branchId !== transfer.toBranchId) {
      throw new ForbiddenException('Only the destination branch can receive this transfer');
    }
    return this.prisma.$transaction(async (tx) => {
      for (const item of transfer.items) {
        const requested = body?.items?.find((i: any) => i.id === item.id);
        const receivedQty = requested ? Math.trunc(Number(requested.receivedQty)) : item.qty;
        if (receivedQty < 0 || receivedQty > item.qty) throw new BadRequestException('Invalid received quantity');
        if (receivedQty === 0) continue;
        const product = await tx.product.findUnique({ where: { id: item.productId } });
        const batch = await tx.batch.create({
          data: {
            productId: item.productId,
            branchId: transfer.toBranchId,
            batchNo: `TRF-${transfer.transferNo}-${item.id.slice(-4)}`,
            qty: receivedQty,
            purchasePrice: product.purchasePrice,
            mrp: product.mrp,
          },
        });
        await tx.stockLevel.upsert({
          where: { productId_branchId: { productId: item.productId, branchId: transfer.toBranchId } },
          create: { productId: item.productId, branchId: transfer.toBranchId, qty: receivedQty, minStock: product.minStock },
          update: { qty: { increment: receivedQty } },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.toBranchId,
            productId: item.productId,
            batchId: batch.id,
            type: 'transfer_in',
            qty: receivedQty,
            unitCost: product.purchasePrice,
            refType: 'stock_transfer',
            refId: transfer.id,
            notes: `Received ${transfer.transferNo} from ${transfer.fromBranch.name}`,
            userId: user.userId,
          },
        });
        await tx.stockTransferItem.update({ where: { id: item.id }, data: { receivedQty } });
      }
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: { status: 'received', receivedAt: new Date() },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: transfer.toBranchId,
        userId: user.userId,
        action: 'TRANSFER_RECEIVE',
        entity: 'StockTransfer',
        entityId: id,
      }, tx);
      return updated;
    });
  }

  async cancel(user: AuthUser, id: string) {
    const transfer = await this.getOne(user, id);
    if (['received', 'cancelled'].includes(transfer.status)) {
      throw new BadRequestException('Transfer cannot be cancelled at this stage');
    }
    if (transfer.status === 'dispatched') {
      throw new BadRequestException('Dispatched transfers must be received or reconciled, not cancelled');
    }
    return this.prisma.stockTransfer.update({
      where: { id },
      data: { status: 'cancelled' },
    });
  }

  async getOne(user: AuthUser, id: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, organizationId: user.organizationId },
      include: {
        fromBranch: { select: { id: true, name: true } },
        toBranch: { select: { id: true, name: true } },
        items: { include: { product: { select: { id: true, name: true, sku: true } } } },
      },
    });
    if (!transfer) throw new NotFoundException('Transfer not found');
    return transfer;
  }
}

@Controller('transfers')
export class TransfersController {
  constructor(private service: TransfersService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.service.list(user, status);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getOne(user, id);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.create(user, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Post(':id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.approve(user, id);
  }

  @Post(':id/dispatch')
  dispatch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.dispatch(user, id);
  }

  @Post(':id/receive')
  receive(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.service.receive(user, id, body);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.cancel(user, id);
  }
}

@Module({
  controllers: [TransfersController],
  providers: [TransfersService, AuditService],
  exports: [TransfersService],
})
export class TransfersModule {}
