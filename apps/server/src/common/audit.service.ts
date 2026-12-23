import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  /**
   * Writes an immutable audit entry. Pass the active transaction client when
   * called inside an interactive transaction to preserve atomicity.
   */
  async log(
    input: {
      organizationId: string;
      branchId?: string | null;
      userId?: string | null;
      action: string;
      entity: string;
      entityId?: string | null;
      meta?: unknown;
      ip?: string;
    },
    client?: any,
  ) {
    const db = client || this.prisma;
    return db.auditLog.create({
      data: {
        organizationId: input.organizationId,
        branchId: input.branchId || null,
        userId: input.userId || null,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId || null,
        meta: input.meta ? JSON.stringify(input.meta) : null,
        ip: input.ip || null,
      },
    });
  }
}
