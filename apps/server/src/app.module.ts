import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard, RolesGuard } from './common/guards';
import { PermissionGuard } from './common/permissions';
import { Public } from './common/auth';
import { SetupModule } from './setup/setup.module';
import { AdminModule } from './admin/admin.module';
import { CustomersModule } from './customers/customers.module';
import { InventoryModule } from './inventory/inventory.module';
import { PurchasesModule } from './purchases/purchases.module';
import { TransfersModule } from './transfers/transfers.module';
import { BillingModule } from './billing/billing.module';
import { GroomingModule } from './grooming/grooming.module';
import { BoardingModule } from './boarding/boarding.module';
import { VetModule } from './vet/vet.module';
import { RemindersModule } from './reminders/reminders.module';
import { OpsModule } from './ops/ops.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { SyncModule } from './sync/sync.module';

@Controller('health')
class HealthController {
  @Public()
  @Get()
  health() {
    return {
      ok: true,
      service: 'PetZone ERP API',
      version: '1.0.0',
      time: new Date().toISOString(),
    };
  }
}

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    SetupModule,
    AdminModule,
    CustomersModule,
    InventoryModule,
    PurchasesModule,
    TransfersModule,
    BillingModule,
    GroomingModule,
    BoardingModule,
    VetModule,
    RemindersModule,
    OpsModule,
    ReportsModule,
    DashboardModule,
    SyncModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AppModule {}
