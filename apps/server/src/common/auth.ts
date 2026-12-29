import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export interface AuthUser {
  userId: string;
  organizationId: string;
  branchId?: string | null;
  role: string;
  name: string;
  email: string;
  organizationName?: string;
  tokenVersion?: number;
  mfaAuthenticated?: boolean;
}

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_data, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest();
  return req.user;
});

// Only owner/super-admin can see all outlets. Managers are limited to their own outlet.
export const ORG_WIDE_ROLES = ['ORG_OWNER', 'SUPER_ADMIN'];
export const MANAGEMENT_ROLES = ['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER'];
export const CLINICAL_ROLES = ['VETERINARIAN', 'ORG_OWNER', 'SUPER_ADMIN'];

export function canAccessAllBranches(role: string): boolean {
  return ORG_WIDE_ROLES.includes(role);
}

export function canManage(role: string): boolean {
  return MANAGEMENT_ROLES.includes(role);
}
