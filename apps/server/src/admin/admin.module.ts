import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Module,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, Roles, canAccessAllBranches } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { resolveBranch, scopedBranchId } from '../common/context';

export const STAFF_ROLES = [
  'ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'CASHIER',
  'GROOMER', 'GROOMING_STAFF', 'BOARDING_STAFF', 'VETERINARIAN', 'INVENTORY_MANAGER',
];

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  listBranches(user: AuthUser) {
    const ownBranch = scopedBranchId(user);
    return this.prisma.branch.findMany({
      where: { organizationId: user.organizationId, ...(ownBranch ? { id: ownBranch } : {}) },
      include: { _count: { select: { users: true, invoices: true } } },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
  }

  async createBranch(user: AuthUser, body: any) {
    if (!canAccessAllBranches(user.role)) {
      throw new ForbiddenException('Only the owner can create branches');
    }
    if (!body?.name?.trim()) throw new BadRequestException('Branch name is required');
    const code = (body.code || body.name.slice(0, 4)).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const dup = await this.prisma.branch.findFirst({
      where: { organizationId: user.organizationId, code },
    });
    if (dup) throw new BadRequestException(`Branch code ${code} already exists`);
    if (body.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(body.gstin)) {
      throw new BadRequestException('GSTIN format looks invalid');
    }
    const branch = await this.prisma.branch.create({
      data: {
        organizationId: user.organizationId,
        name: body.name.trim(),
        code,
        address: body.address || null,
        city: body.city || null,
        state: body.state || null,
        pincode: body.pincode || null,
        gstin: body.gstin || null,
        phone: body.phone || null,
        upiId: body.upiId || null,
        invoicePrefix: (body.invoicePrefix || code).toUpperCase(),
        isHeadOffice: false,
        timings: body.timings || null,
      },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'BRANCH_CREATE',
      entity: 'Branch',
      entityId: branch.id,
      meta: { name: branch.name, code: branch.code },
    });
    return branch;
  }

  async updateBranch(user: AuthUser, id: string, body: any) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    if (!canAccessAllBranches(user.role) && user.branchId !== id) {
      throw new ForbiddenException('You can only edit your own branch');
    }
    const allowed = ['name', 'address', 'city', 'state', 'pincode', 'gstin', 'phone', 'upiId', 'invoicePrefix', 'timings', 'isActive'];
    const data: any = {};
    for (const key of allowed) if (body[key] !== undefined) data[key] = body[key];
    if (data.gstin && data.gstin !== '' && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(data.gstin)) {
      throw new BadRequestException('GSTIN format looks invalid');
    }
    const updated = await this.prisma.branch.update({ where: { id }, data });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: id,
      userId: user.userId,
      action: 'BRANCH_UPDATE',
      entity: 'Branch',
      entityId: id,
      meta: data,
    });
    return updated;
  }

  async listUsers(user: AuthUser, branchId?: string) {
    const scopedBranch = canAccessAllBranches(user.role) ? branchId : user.branchId || undefined;
    return this.prisma.user.findMany({
      where: {
        organizationId: user.organizationId,
        ...(scopedBranch ? { branchId: scopedBranch } : {}),
      },
      select: {
        id: true, name: true, email: true, phone: true, role: true, isActive: true,
        branchId: true, lastLoginAt: true, createdAt: true,
        branch: { select: { id: true, name: true } },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  async createUser(user: AuthUser, body: any) {
    if (!body?.name?.trim() || !body?.email?.includes('@')) {
      throw new BadRequestException('Name and a valid email are required');
    }
    if (!STAFF_ROLES.includes(body.role)) throw new BadRequestException('Invalid role');
    if (body.role === 'VETERINARIAN' && !body.registrationNo) {
      // Stored as a note for now; certifications are captured in user profile notes.
    }
    if (!body.password || body.password.length < 8) {
      throw new BadRequestException('Temporary password must be at least 8 characters');
    }
    if (['ORG_OWNER', 'SUPER_ADMIN'].includes(body.role) && !canAccessAllBranches(user.role)) {
      throw new ForbiddenException('Only the organization owner can create an owner or super admin');
    }
    const email = body.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new BadRequestException('A user with this email already exists');
    }
    let branchId = body.branchId || null;
    if (!canAccessAllBranches(user.role)) branchId = user.branchId || null;
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, organizationId: user.organizationId },
      });
      if (!branch) throw new BadRequestException('Invalid branch');
    }
    const created = await this.prisma.user.create({
      data: {
        organizationId: user.organizationId,
        branchId,
        name: body.name.trim(),
        email,
        phone: body.phone || null,
        role: body.role,
        passwordHash: await bcrypt.hash(body.password, 10),
      },
      select: { id: true, name: true, email: true, role: true, branchId: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId,
      userId: user.userId,
      action: 'USER_CREATE',
      entity: 'User',
      entityId: created.id,
      meta: { role: created.role, email },
    });
    return created;
  }

  async updateUser(user: AuthUser, id: string, body: any) {
    const target = await this.prisma.user.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!target) throw new NotFoundException('User not found');
    if (['ORG_OWNER', 'SUPER_ADMIN'].includes(target.role) && !canAccessAllBranches(user.role)) {
      throw new ForbiddenException('Only the owner can modify an owner or super admin account');
    }
    if (!canAccessAllBranches(user.role) && target.branchId !== user.branchId) {
      throw new ForbiddenException('You can only manage staff in your own outlet');
    }
    if (id === user.userId && body.isActive === false) {
      throw new BadRequestException('You cannot deactivate your own account');
    }
    const data: any = {};
    for (const key of ['name', 'phone', 'role', 'isActive', 'branchId']) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    if (data.role && !STAFF_ROLES.includes(data.role)) throw new BadRequestException('Invalid role');
    if (data.role === 'ORG_OWNER' && user.role !== 'ORG_OWNER') {
      throw new ForbiddenException('Only the owner can assign the owner role');
    }
    if (!canAccessAllBranches(user.role) && data.branchId && data.branchId !== user.branchId) {
      throw new ForbiddenException('You can only assign staff to your own outlet');
    }
    if (body.password) {
      if (String(body.password).length < 8) throw new BadRequestException('Password too short');
      data.passwordHash = await bcrypt.hash(String(body.password), 10);
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data,
      select: { id: true, name: true, email: true, role: true, isActive: true, branchId: true },
    });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: updated.branchId,
      userId: user.userId,
      action: 'USER_UPDATE',
      entity: 'User',
      entityId: id,
      meta: { ...data, passwordHash: undefined },
    });
    return updated;
  }

  async getSettings(user: AuthUser) {
    const scope = canAccessAllBranches(user.role) ? {} : { branchId: user.branchId || '' };
    const [org, branches, counts] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: user.organizationId } }),
      this.prisma.branch.findMany({
        where: {
          organizationId: user.organizationId,
          ...(canAccessAllBranches(user.role) ? {} : { id: user.branchId || '' }),
        },
        include: { _count: { select: { users: true, invoices: true } } },
        orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
      }),
      Promise.all([
        this.prisma.customer.count({ where: { organizationId: user.organizationId, ...scope } }),
        this.prisma.pet.count({ where: { organizationId: user.organizationId, ...scope } }),
        this.prisma.product.count({ where: { organizationId: user.organizationId } }),
        this.prisma.invoice.count({ where: { organizationId: user.organizationId, ...scope } }),
        this.prisma.user.count({ where: { organizationId: user.organizationId, ...scope } }),
      ]),
    ]);
    const [customers, pets, products, invoices, users] = counts;
    return { organization: org, branches, counts: { customers, pets, products, invoices, users } };
  }

  async updateOrganization(user: AuthUser, body: any) {
    if (user.role !== 'ORG_OWNER' && user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only the owner can change organization settings');
    }
    const allowed = [
      'name', 'legalName', 'phone', 'email', 'address', 'city', 'state', 'pincode',
      'gstin', 'logoUrl', 'gstInclusive', 'fiscalYear',
    ];
    const data: any = {};
    for (const key of allowed) if (body[key] !== undefined) data[key] = body[key];
    if (data.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(data.gstin)) {
      throw new BadRequestException('GSTIN format looks invalid');
    }
    const updated = await this.prisma.organization.update({
      where: { id: user.organizationId },
      data,
    });
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'ORG_UPDATE',
      entity: 'Organization',
      entityId: user.organizationId,
      meta: data,
    });
    return updated;
  }

  async auditLogs(user: AuthUser, page = 1, take = 50) {
    const skip = (Math.max(page, 1) - 1) * take;
    const where = {
      organizationId: user.organizationId,
      ...(canAccessAllBranches(user.role) ? {} : { branchId: user.branchId || '' }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { user: { select: { name: true, role: true } }, branch: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { rows, total, page, take };
  }
}

@Controller('branches')
export class BranchesController {
  constructor(private admin: AdminService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.admin.listBranches(user);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.admin.createBranch(user, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateBranch(user, id, body);
  }
}

@Controller('users')
export class UsersController {
  constructor(private admin: AdminService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Headers('x-branch-id') branchId?: string) {
    return this.admin.listUsers(user, branchId);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.admin.createUser(user, body);
  }

  @Roles('ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateUser(user, id, body);
  }
}

@Controller('settings')
export class SettingsController {
  constructor(private admin: AdminService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.admin.getSettings(user);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() body: any) {
    return this.admin.updateOrganization(user, body);
  }

  @Get('audit')
  audit(@CurrentUser() user: AuthUser, @Query('page') page?: string) {
    return this.admin.auditLogs(user, Number(page) || 1, 50);
  }
}

@Injectable()
export class AdminGuardHelper {
  constructor(private prisma: PrismaService) {}
  branch(user: AuthUser, requested?: string) {
    return resolveBranch(this.prisma, user, requested);
  }
}

@Module({
  controllers: [BranchesController, UsersController, SettingsController],
  providers: [AdminService, AuditService],
  exports: [AdminService],
})
export class AdminModule {}

