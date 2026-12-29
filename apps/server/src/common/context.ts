import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, canAccessAllBranches } from './auth';

/**
 * Returns the single branch a non-org-wide user is confined to, or undefined for
 * org-wide roles when no narrower branch was requested.
 * Fails closed: a branch-bound user without an assigned branch gets no access.
 */
export function scopedBranchId(user: AuthUser, requestedBranchId?: string): string {
  if (canAccessAllBranches(user.role)) {
    return requestedBranchId || '';
  }
  if (!user.branchId) {
    throw new ForbiddenException('No branch assigned to your account. Contact the organization owner.');
  }
  return user.branchId;
}

/**
 * Applies a branch filter ONLY to models that have a `branchId` column.
 * Organization-level catalogues (Product, Supplier, GroomingService,
 * GroomingPackage, ReminderTemplate) must use organizationId alone.
 */
export function withBranchScope<T extends Record<string, any>>(
  user: AuthUser,
  where: T,
  requestedBranchId?: string,
): T & { branchId?: string } {
  const branchId = scopedBranchId(user, requestedBranchId);
  return branchId ? { ...where, branchId } : where;
}

export async function resolveBranch(
  prisma: PrismaService,
  user: AuthUser,
  requestedBranchId?: string,
) {
  const boundBranch = canAccessAllBranches(user.role) ? undefined : scopedBranchId(user);
  let branchId = requestedBranchId || boundBranch || undefined;
  if (!branchId && canAccessAllBranches(user.role)) {
    const head = await prisma.branch.findFirst({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
    branchId = head?.id;
  }
  if (!branchId) throw new ForbiddenException('No branch selected. Choose a branch to continue.');
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, organizationId: user.organizationId },
  });
  if (!branch) throw new NotFoundException('Branch not found in your organization');
  if (boundBranch && branch.id !== boundBranch) {
    throw new ForbiddenException('You do not have access to this branch');
  }
  return branch;
}
