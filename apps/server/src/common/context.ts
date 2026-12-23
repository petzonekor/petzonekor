import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthUser, canAccessAllBranches } from './auth';

/**
 * Resolves the active branch for a request.
 * - Head-office / accountant roles may use any branch of the organization
 *   and default to the head office.
 * - Branch-bound users are pinned to their own branch.
 */
/**
 * Returns the branch id a user is confined to, or undefined for org-wide roles.
 * Use in Prisma `where` clauses to prevent cross-outlet record access.
 */
export function scopedBranchId(user: AuthUser, requestedBranchId?: string): string | undefined {
  // Branch-bound roles are always pinned to their own outlet, even if they
  // try to pass a different branchId. Org-wide roles may optionally narrow a
  // query to a requested outlet; no request means all outlets.
  return canAccessAllBranches(user.role) ? requestedBranchId || undefined : user.branchId || undefined;
}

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
  let branchId = requestedBranchId || user.branchId || undefined;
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
  if (!canAccessAllBranches(user.role) && user.branchId && branch.id !== user.branchId) {
    throw new ForbiddenException('You do not have access to this branch');
  }
  return branch;
}
