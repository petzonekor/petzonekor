import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
  Query,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser } from '../common/auth';
import { resolveBranch } from '../common/context';
import { BillingModule, BillingService } from '../billing/billing.module';

@Injectable()
export class SyncService {
  constructor(private prisma: PrismaService, private billing: BillingService) {}

  async bootstrap(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const ownBranch = branch.id;
    const [products, customers, services, packages, kennels, staff, templates, reminders, invoices] = await Promise.all([
      this.prisma.product.findMany({
        where: { organizationId: user.organizationId, isActive: true },
        include: { stockLevels: { where: { branchId: branch.id } } },
      }),
      this.prisma.customer.findMany({
        where: { organizationId: user.organizationId, ...(ownBranch ? { branchId: ownBranch } : {}) },
        include: { pets: { where: { isActive: true, ...(ownBranch ? { branchId: ownBranch } : {}) } } },
        orderBy: { name: 'asc' },
        take: 2000,
      }),
      this.prisma.groomingService.findMany({ where: { organizationId: user.organizationId, isActive: true } }),
      this.prisma.groomingPackage.findMany({ where: { organizationId: user.organizationId, isActive: true } }),
      this.prisma.boardingKennel.findMany({ where: { organizationId: user.organizationId, branchId: branch.id, isActive: true } }),
      this.prisma.user.findMany({
        where: { organizationId: user.organizationId, isActive: true, ...(ownBranch ? { branchId: ownBranch } : {}) },
        select: { id: true, name: true, role: true, branchId: true },
      }),
      this.prisma.reminderTemplate.findMany({ where: { organizationId: user.organizationId, isActive: true } }),
      this.prisma.reminder.findMany({
        where: { organizationId: user.organizationId, branchId: branch.id, status: 'pending' },
        orderBy: { dueDate: 'asc' },
        take: 200,
      }),
      this.prisma.invoice.findMany({
        where: { organizationId: user.organizationId, branchId: branch.id },
        include: { items: true },
        orderBy: { date: 'desc' },
        take: 100,
      }),
    ]);
    const org = await this.prisma.organization.findUnique({ where: { id: user.organizationId } });
    return {
      serverTime: new Date().toISOString(),
      organization: org,
      branch,
      products: products.map((p) => ({
        ...p,
        stock: p.stockLevels.find((s) => s.branchId === branch.id)?.qty ?? 0,
        minStock: p.stockLevels.find((s) => s.branchId === branch.id)?.minStock ?? p.minStock,
        stockLevels: undefined,
      })),
      customers,
      services,
      packages,
      kennels,
      staff,
      templates,
      reminders,
      recentInvoices: invoices,
    };
  }

  /** SyncLog.clientId is globally unique, so namespace it by organization. */
  private logClientId(organizationId: string, clientId: string) {
    return `${organizationId}:${clientId}`;
  }

  private safeSyncError(e: any) {
    const raw = String(e?.message || '').slice(0, 200);
    // Never persist stack traces, file paths or SQL errors in sync logs.
    if (!raw || /[\\/]|at\s+\w+\s+\(|SELECT |INSERT |SQLITE|PRISMA/i.test(raw)) {
      return 'Server rejected the offline bill. Check the invoice details and retry.';
    }
    return raw;
  }

  async pushInvoices(user: AuthUser, body: any) {
    const invoices = Array.isArray(body?.invoices) ? body.invoices : [];
    if (!invoices.length) throw new BadRequestException('No invoices supplied');
    if (invoices.length > 50) throw new BadRequestException('Sync batches are limited to 50 invoices');
    const results: any[] = [];
    for (const payload of invoices) {
      const clientId = String(payload.clientId || payload.id || '').trim();
      if (!clientId || clientId.length > 120) {
        results.push({ clientId: null, status: 'error', error: 'Missing or invalid clientId' });
        continue;
      }
      const namespaced = this.logClientId(user.organizationId, clientId);
      const log = await this.prisma.syncLog.findUnique({
        where: { clientId_entity: { clientId: namespaced, entity: 'invoice' } },
      });
      if (log?.status === 'synced') {
        results.push({ clientId, status: 'duplicate', message: 'Already synchronized' });
        continue;
      }
      try {
        // Validate branch ownership before attempting to write the invoice.
        await resolveBranch(this.prisma, user, payload.branchId);
        const invoice: any = await this.billing.createInvoice(user, payload.branchId, { ...payload, clientId });
        const message = invoice.invoiceNo || 'Synchronized';
        await this.prisma.syncLog.upsert({
          where: { clientId_entity: { clientId: namespaced, entity: 'invoice' } },
          create: {
            organizationId: user.organizationId,
            deviceId: String(body.deviceId || 'unknown').slice(0, 80),
            clientId: namespaced,
            entity: 'invoice',
            status: 'synced',
            message,
          },
          update: { status: 'synced', message },
        });
        results.push({
          clientId,
          status: invoice.duplicate ? 'duplicate' : 'synced',
          invoiceId: invoice.id,
          invoiceNo: invoice.invoiceNo,
        });
      } catch (e: any) {
        const message = this.safeSyncError(e);
        await this.prisma.syncLog.upsert({
          where: { clientId_entity: { clientId: namespaced, entity: 'invoice' } },
          create: {
            organizationId: user.organizationId,
            deviceId: String(body.deviceId || 'unknown').slice(0, 80),
            clientId: namespaced,
            entity: 'invoice',
            status: 'failed',
            message,
          },
          update: { status: 'failed', message },
        });
        results.push({ clientId, status: 'error', error: message });
      }
    }
    return {
      results,
      synced: results.filter((r) => r.status === 'synced' || r.status === 'duplicate').length,
      failed: results.filter((r) => r.status === 'error').length,
    };
  }

  async status(user: AuthUser) {
    const logs = await this.prisma.syncLog.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const prefix = `${user.organizationId}:`;
    return {
      serverTime: new Date().toISOString(),
      pending: logs.filter((l) => l.status !== 'synced').length,
      logs: logs.map((l) => ({
        ...l,
        clientId: l.clientId.startsWith(prefix) ? l.clientId.slice(prefix.length) : l.clientId,
      })),
    };
  }

  async catalogue(user: AuthUser, branchIdReq?: string) {
    const branch = await resolveBranch(this.prisma, user, branchIdReq);
    const products = await this.prisma.product.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      include: { stockLevels: { where: { branchId: branch.id } } },
    });
    return {
      serverTime: new Date().toISOString(),
      products: products.map((p) => ({
        id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, category: p.category,
        brand: p.brand, sellingPrice: p.sellingPrice, mrp: p.mrp, purchasePrice: p.purchasePrice,
        gstRate: p.gstRate, hsn: p.hsn, unit: p.unit, isService: p.isService,
        stock: p.stockLevels[0]?.qty ?? 0,
      })),
    };
  }
}

@Controller('sync')
export class SyncController {
  constructor(private service: SyncService) {}

  @Get('bootstrap')
  bootstrap(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.bootstrap(user, branchId);
  }

  @Get('catalogue')
  catalogue(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.service.catalogue(user, branchId);
  }

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.service.status(user);
  }

  @Post('invoices')
  push(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.service.pushInvoices(user, body);
  }
}

@Module({
  imports: [BillingModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
