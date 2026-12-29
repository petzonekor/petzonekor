import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { CurrentUser, Public, AuthUser, canAccessAllBranches } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import { RateLimiter } from '../common/crypto';
import { scopedBranchId } from '../common/context';
import { RecoveryService } from './recovery.service';

const PASSWORD_MIN = 8;

@Injectable()
export class AuthService {
  private loginThrottle = new RateLimiter();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
    private recovery: RecoveryService,
    private mail: MailService,
  ) {}

  private async buildSession(user: any, mfaAuthenticated: boolean) {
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
        tv: user.tokenVersion,
        mfa: mfaAuthenticated,
      },
      { expiresIn: '16h' },
    );
    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        branchId: user.branchId,
        organizationId: user.organizationId,
        mfaEnabled: user.mfaEnabled,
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

  async login(email: string, password: string, ip?: string) {
    const key = String(email || '').trim().toLowerCase();
    const ipLimit = this.loginThrottle.check(`login:ip:${ip || 'unknown'}`, 40, 15 * 60_000);
    const acctLimit = this.loginThrottle.check(`login:acct:${key}`, 12, 15 * 60_000);
    if (!ipLimit.allowed || !acctLimit.allowed) {
      throw new ForbiddenException('Too many sign-in attempts. Try again later.');
    }
    if (!key || !password) throw new UnauthorizedException('Invalid email or password');
    const user = await this.prisma.user.findUnique({
      where: { email: key },
      include: { organization: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid email or password');
    const ok = await bcrypt.compare(String(password), user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid email or password');

    if (user.mfaEnabled) {
      const mfaToken = this.jwt.sign(
        { sub: user.id, purpose: 'mfa', tv: user.tokenVersion },
        { expiresIn: '5m' },
      );
      return { mfaRequired: true, mfaToken, userId: user.id };
    }

    const session = await this.buildSession(user, false);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: user.branchId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      ip,
    });
    return session;
  }

  async verifyMfa(mfaToken: string, code: string, ip?: string) {
    let payload: any;
    try {
      payload = this.jwt.verify(String(mfaToken || ''));
    } catch {
      throw new UnauthorizedException('MFA challenge expired. Sign in again.');
    }
    if (payload?.purpose !== 'mfa') throw new UnauthorizedException('Invalid MFA challenge');
    await this.recovery.mfaVerify(payload.sub, code, ip);
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { organization: true },
    });
    if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
      throw new UnauthorizedException('Session expired. Sign in again.');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: user.branchId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      meta: { mfa: true },
      ip,
    });
    return this.buildSession(user, true);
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

  async changePassword(userId: string, oldPassword: string, newPassword: string, ip?: string) {
    if (!newPassword || String(newPassword).length < PASSWORD_MIN) {
      throw new BadRequestException(`New password must be at least ${PASSWORD_MIN} characters`);
    }
    if (oldPassword === newPassword) {
      throw new BadRequestException('New password must be different from the current password');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(String(oldPassword || ''), user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: await bcrypt.hash(String(newPassword), 10),
          tokenVersion: { increment: 1 },
        },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: user.branchId,
        userId,
        action: 'PASSWORD_CHANGED',
        entity: 'User',
        entityId: userId,
        ip,
      }, tx);
    });
    await this.mail.send({
      to: user.email,
      subject: 'PetZone ERP password changed',
      text: `Hello ${user.name},\n\nYour PetZone ERP password was changed. Existing sessions have been signed out. If this was not you, contact the server administrator immediately.`,
    });
    // No auto-login: current tokenVersion was bumped, so the client must sign in again.
    return { ok: true, message: 'Password updated. Sign in again with your new password.' };
  }
}

@Controller('auth')
export class AuthController {
  constructor(
    private auth: AuthService,
    private recovery: RecoveryService,
  ) {}

  @Public()
  @Post('login')
  login(@Body() body: { email: string; password: string }, @Req() req: any) {
    if (!body?.email || !body?.password) throw new BadRequestException('Email and password required');
    return this.auth.login(body.email, body.password, req?.ip);
  }

  @Public()
  @Post('mfa/verify')
  verifyMfa(@Body() body: { mfaToken: string; code: string }, @Req() req: any) {
    return this.auth.verifyMfa(body?.mfaToken, body?.code, req?.ip);
  }

  @Public()
  @Post('forgot-password')
  forgotPassword(@Body() body: { email: string }, @Req() req: any) {
    return this.recovery.forgotPassword(body?.email, req?.ip);
  }

  @Public()
  @Get('reset-password/validate')
  validateResetToken(@Query('token') token: string) {
    return this.recovery.validateResetToken(token);
  }

  @Public()
  @Post('reset-password')
  resetPassword(
    @Body() body: { token: string; password: string; confirmPassword: string },
    @Req() req: any,
  ) {
    return this.recovery.resetPassword(body?.token, body?.password, body?.confirmPassword, req?.ip);
  }

  @Public()
  @Post('recovery-code')
  recoverWithCode(
    @Body() body: { email: string; recoveryCode: string; password: string; confirmPassword: string },
    @Req() req: any,
  ) {
    return this.recovery.recoverWithCode(
      body?.email,
      body?.recoveryCode,
      body?.password,
      body?.confirmPassword,
      req?.ip,
    );
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }

  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: { oldPassword: string; newPassword: string },
    @Req() req: any,
  ) {
    return this.auth.changePassword(user.userId, body?.oldPassword, body?.newPassword, req?.ip);
  }

  @Post('mfa/enroll')
  mfaEnroll(
    @CurrentUser() user: AuthUser,
    @Body() body: { password: string },
  ) {
    return this.recovery.mfaEnroll(user.userId, user.organizationId, body?.password);
  }

  @Post('mfa/confirm')
  mfaConfirm(
    @CurrentUser() user: AuthUser,
    @Body() body: { code: string },
    @Req() req: any,
  ) {
    return this.recovery.mfaConfirm(user.userId, user.organizationId, body?.code, req?.ip);
  }

  @Post('mfa/disable')
  mfaDisable(
    @CurrentUser() user: AuthUser,
    @Body() body: { password: string; code: string },
    @Req() req: any,
  ) {
    return this.recovery.mfaDisable(
      user.userId,
      user.organizationId,
      body?.password,
      body?.code,
      req?.ip,
    );
  }

  @Post('recovery-codes/regenerate')
  regenerateRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body() body: { password: string; mfaCode?: string },
    @Req() req: any,
  ) {
    return this.recovery.regenerateRecoveryCodes(
      user.userId,
      user.organizationId,
      body?.password,
      body?.mfaCode,
      req?.ip,
    );
  }
}
