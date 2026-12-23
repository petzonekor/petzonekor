import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { CurrentUser, Public, AuthUser, canAccessAllBranches } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { scopedBranchId } from '../common/context';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: {
        organization: true,
        branch: true,
      },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid email or password');
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid email or password');

    const ownBranch = canAccessAllBranches(user.role) ? undefined : user.branchId || undefined;
    const branches = await this.prisma.branch.findMany({
      where: { organizationId: user.organizationId, isActive: true, ...(ownBranch ? { id: ownBranch } : {}) },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
    const token = this.jwt.sign(
      {
        sub: user.id,
        orgId: user.organizationId,
        branchId: user.branchId,
        role: user.role,
      },
      { expiresIn: '16h' },
    );
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: user.branchId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
    });
    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        branchId: user.branchId,
        organizationId: user.organizationId,
      },
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        state: user.organization.state,
        gstin: user.organization.gstin,
        fiscalYear: user.organization.fiscalYear,
      },
      branches,
    };
  }

  async me(user: AuthUser) {
    const ownBranch = scopedBranchId(user);
    const [dbUser, branches] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: user.userId },
        include: { organization: true, branch: true },
      }),
      this.prisma.branch.findMany({
        where: { organizationId: user.organizationId, isActive: true, ...(ownBranch ? { id: ownBranch } : {}) },
        orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
      }),
    ]);
    if (!dbUser) throw new UnauthorizedException();
    return {
      user: { ...dbUser, passwordHash: undefined },
      organization: dbUser.organization,
      branches,
    };
  }

  async changePassword(userId: string, oldPassword: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 characters');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(oldPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(newPassword, 10) },
    });
    return { ok: true };
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    if (!body?.email || !body?.password) throw new BadRequestException('Email and password required');
    return this.auth.login(body.email, body.password);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }

  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: { oldPassword: string; newPassword: string },
  ) {
    return this.auth.changePassword(user.userId, body.oldPassword, body.newPassword);
  }
}
