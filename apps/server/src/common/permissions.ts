import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUser, IS_PUBLIC_KEY, canAccessAllBranches } from './auth';

/**
 * Route-level authorization. Roles are matched from the authenticated user in
 * the database (see jwt.strategy.ts), never from client-supplied data.
 */
const OWNER = ['ORG_OWNER', 'SUPER_ADMIN'];
const MANAGEMENT = [...OWNER, 'BRANCH_MANAGER', 'ACCOUNTANT'];
const STAFF = [...MANAGEMENT, 'CASHIER', 'INVENTORY_MANAGER'];
const VET = [...OWNER, 'BRANCH_MANAGER', 'VETERINARIAN'];
const BOARDING = [...OWNER, 'BRANCH_MANAGER', 'BOARDING_STAFF'];
const GROOMING = [...OWNER, 'BRANCH_MANAGER', 'GROOMER', 'GROOMING_STAFF'];
const BILLING = [...MANAGEMENT, 'CASHIER'];
const INVENTORY = [...STAFF];
const OPERATIONS = [...STAFF];
const CUSTOMER = [
  ...STAFF, 'VETERINARIAN', 'BOARDING_STAFF', 'GROOMER', 'GROOMING_STAFF',
];

function allowedRoles(method: string, path: string): string[] | null {
  const m = method.toUpperCase();
  const p = path.replace(/^\/+/, '');

  if (p.startsWith('auth/') || p === 'health' || p === 'setup/status') return CUSTOMER;
  if (p === 'setup') return OWNER;
  if (p.startsWith('branches')) return m === 'GET' ? MANAGEMENT : ['ORG_OWNER'];
  if (p.startsWith('users')) return m === 'GET' ? MANAGEMENT : ['ORG_OWNER', 'BRANCH_MANAGER'];
  if (p.startsWith('settings/audit')) return MANAGEMENT;
  if (p.startsWith('settings')) return m === 'GET' ? MANAGEMENT : ['ORG_OWNER'];

  if (p.startsWith('pets/') && /\/(vaccinations|dewormings)$/.test(p)) return VET;
  if (p.startsWith('customers/') && /\/(loyalty|membership)$/.test(p)) return BILLING;
  if (p.startsWith('customers') || p.startsWith('pets')) return CUSTOMER;

  if (p.startsWith('vet')) return VET;
  if (p.startsWith('boarding')) return BOARDING;
  if (p.startsWith('grooming')) return GROOMING;

  if (p.startsWith('invoices')) return BILLING;
  if (p.startsWith('products') || p.startsWith('stock') || p.startsWith('suppliers') || p.startsWith('purchases') || p.startsWith('transfers')) return INVENTORY;
  if (p.startsWith('deliveries')) return [...OPERATIONS, 'DELIVERY'];
  if (p.startsWith('expenses')) return OPERATIONS;
  if (p.startsWith('reports')) return MANAGEMENT;
  if (p.startsWith('dashboard')) return STAFF;
  if (p.startsWith('reminders')) return STAFF;
  if (p.startsWith('sync/invoices')) return BILLING;
  if (p.startsWith('sync')) return CUSTOMER;
  return null;
}

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const user: AuthUser | undefined = req.user;
    if (!user) throw new ForbiddenException('Access denied');

    const rawPath: string = req.route?.path || req.originalUrl?.split('?')[0] || '';
    const path = rawPath.replace(/^\/api/, '').replace(/^\/+/, '');
    const required = allowedRoles(req.method, path);
    if (required && !required.includes(user.role)) {
      throw new ForbiddenException('Your role does not have access to this area');
    }

    const requested = req.query?.branchId || req.headers?.['x-branch-id'];
    if (requested && !canAccessAllBranches(user.role)) {
      if (!user.branchId || String(requested) !== String(user.branchId)) {
        throw new ForbiddenException('You can only access your own outlet');
      }
    }
    return true;
  }
}
