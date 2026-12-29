import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as qrcode from 'qrcode';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';
import {
  RateLimiter,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashSecret,
  randomToken,
  safeEqual,
  verifyTotp,
} from '../common/crypto';

const GENERIC_FORGOT_RESPONSE = {
  ok: true,
  message: 'If an account matches this email, a password reset link has been sent.',
};

const PASSWORD_MIN = 8;
const RECOVERY_CODES = 8;

@Injectable()
export class RecoveryService {
  private accountThrottle = new RateLimiter();
  private ipThrottle = new RateLimiter();
  private mfaThrottle = new RateLimiter();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
    private mail: MailService,
  ) {}

  private appUrl() {
    const raw = process.env.PUBLIC_APP_URL || process.env.PUBLIC_API_URL || 'http://localhost:4000';
    return raw.replace(/\/api\/?$/, '').replace(/\/+$/, '');
  }

  private resetTtlMs() {
    const minutes = Number(process.env.RESET_TOKEN_TTL_MINUTES || 15);
    return Math.min(Math.max(minutes, 1), 60) * 60_000;
  }

  private async invalidateSessions(userId: string, client?: any) {
    const db = client || this.prisma;
    await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  }

  private async notifyOwner(
    user: { email: string; name: string },
    subject: string,
    text: string,
    localPreview?: string,
  ) {
    await this.mail.send({ to: user.email, subject, text, localPreview });
  }

  /** Generic response regardless of whether the account exists. */
  async forgotPassword(identifier: string, ip?: string) {
    const key = String(identifier || '').trim().toLowerCase();
    if (!key) return GENERIC_FORGOT_RESPONSE;
    const ipLimit = this.ipThrottle.check(`forgot:ip:${ip || 'unknown'}`, 20, 15 * 60_000);
    const acctLimit = this.accountThrottle.check(`forgot:acct:${key}`, 5, 15 * 60_000);
    if (!ipLimit.allowed || !acctLimit.allowed) return GENERIC_FORGOT_RESPONSE;

    const user = await this.prisma.user.findUnique({ where: { email: key } });
    if (!user || !user.isActive) return GENERIC_FORGOT_RESPONSE;

    const token = randomToken(32);
    const tokenHash = hashSecret(token);
    const expiresAt = new Date(Date.now() + this.resetTtlMs());
    await this.prisma.$transaction(async (tx) => {
      // Single active token per account; requesting a new one invalidates prior tokens.
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      await tx.passwordResetToken.create({
        data: {
          organizationId: user.organizationId,
          userId: user.id,
          tokenHash,
          expiresAt,
          ip: ip || null,
        },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: user.branchId,
        userId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entity: 'User',
        entityId: user.id,
        meta: { via: 'email' },
        ip,
      }, tx);
    });

    const link = `${this.appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    const text = `Hello ${user.name},\n\nUse this link to set a new password (valid for ${Math.round(this.resetTtlMs() / 60000)} minutes, single use):\n${link}\n\nIf you did not request this, ignore this message.`;
    // localPreview is emitted only in non-production when SMTP is not configured,
    // so a local operator can test recovery without a mail server.
    await this.notifyOwner(user, 'PetZone ERP password reset', text, text);
    return GENERIC_FORGOT_RESPONSE;
  }

  async validateResetToken(token: string) {
    const rec = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashSecret(String(token || '')) },
    });
    const valid = !!rec && !rec.usedAt && rec.expiresAt > new Date();
    return { valid, expiresAt: valid ? rec!.expiresAt.toISOString() : null };
  }

  async resetPassword(token: string, newPassword: string, confirmPassword: string, ip?: string) {
    if (newPassword !== confirmPassword) throw new BadRequestException('Passwords do not match');
    if (String(newPassword).length < PASSWORD_MIN) {
      throw new BadRequestException(`Password must be at least ${PASSWORD_MIN} characters`);
    }
    const tokenHash = hashSecret(String(token || ''));
    const result = await this.prisma.$transaction(async (tx) => {
      const rec = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!rec || rec.usedAt || rec.expiresAt <= new Date()) {
        throw new BadRequestException('Reset link is invalid or has expired');
      }
      // Atomic single-use consumption.
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: rec.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) throw new BadRequestException('Reset link has already been used');
      await tx.passwordResetToken.deleteMany({ where: { userId: rec.userId } });
      await tx.user.update({
        where: { id: rec.userId },
        data: {
          passwordHash: await bcrypt.hash(String(newPassword), 10),
          tokenVersion: { increment: 1 },
        },
      });
      const user = await tx.user.findUnique({ where: { id: rec.userId } });
      await this.audit.log({
        organizationId: rec.organizationId,
        branchId: user?.branchId,
        userId: rec.userId,
        action: 'PASSWORD_RESET_COMPLETED',
        entity: 'User',
        entityId: rec.userId,
        meta: { via: 'email_token' },
        ip,
      }, tx);
      return user;
    });
    if (result) {
      await this.notifyOwner(
        result,
        'PetZone ERP password changed',
        `Hello ${result.name},\n\nYour PetZone ERP password was changed via a reset link. If this was not you, contact the server administrator immediately.`,
      );
    }
    // Deliberately no token is issued: the user must sign in again.
    return { ok: true, message: 'Password updated. Sign in with your new password.' };
  }

  /** Offline recovery when the registered email is inaccessible. */
  async recoverWithCode(email: string, recoveryCode: string, newPassword: string, confirmPassword: string, ip?: string) {
    const key = String(email || '').trim().toLowerCase();
    const limit = this.accountThrottle.check(`code:acct:${key}`, 10, 15 * 60_000);
    const ipLimit = this.ipThrottle.check(`code:ip:${ip || 'unknown'}`, 20, 15 * 60_000);
    if (!limit.allowed || !ipLimit.allowed) {
      throw new ForbiddenException('Too many recovery attempts. Try again later.');
    }
    if (newPassword !== confirmPassword) throw new BadRequestException('Passwords do not match');
    if (String(newPassword).length < PASSWORD_MIN) {
      throw new BadRequestException(`Password must be at least ${PASSWORD_MIN} characters`);
    }
    const normalized = String(recoveryCode || '').trim().toUpperCase().replace(/\s+/g, '');
    const codeHash = hashSecret(normalized);
    const user = await this.prisma.user.findUnique({ where: { email: key } });
    if (!user || !user.isActive || user.role !== 'ORG_OWNER') {
      throw new BadRequestException('Invalid recovery code');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const code = await tx.recoveryCode.findUnique({ where: { codeHash } });
      if (!code || code.usedAt || code.userId !== user.id) {
        throw new BadRequestException('Invalid recovery code');
      }
      // Atomic single-use consumption prevents concurrent reuse.
      const consumed = await tx.recoveryCode.updateMany({
        where: { id: code.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) throw new BadRequestException('Invalid recovery code');
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(String(newPassword), 10),
          tokenVersion: { increment: 1 },
        },
      });
      await this.audit.log({
        organizationId: user.organizationId,
        branchId: user.branchId,
        userId: user.id,
        action: 'PASSWORD_RECOVERY_CODE_USED',
        entity: 'User',
        entityId: user.id,
        meta: { codeId: code.id },
        ip,
      }, tx);
      return user;
    });
    await this.notifyOwner(
      result,
      'PetZone ERP password recovered',
      `Hello ${result.name},\n\nYour PetZone ERP password was reset with an offline recovery code. Existing sessions have been invalidated. If this was not you, contact the server administrator immediately.`,
    );
    return { ok: true, message: 'Password updated. Sign in with your new password.' };
  }

  /** Strongly authenticated regeneration; invalidates all previous codes. */
  async regenerateRecoveryCodes(
    userId: string,
    organizationId: string,
    password: string,
    mfaCode?: string,
    ip?: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== 'ORG_OWNER') {
      throw new ForbiddenException('Only the organization owner can regenerate recovery codes');
    }
    if (!(await bcrypt.compare(String(password || ''), user.passwordHash))) {
      throw new ForbiddenException('Password verification failed');
    }
    if (user.mfaEnabled) {
      const mfa = await this.prisma.mfaEnrollment.findUnique({ where: { userId } });
      if (mfa?.enabled && !verifyTotp(decryptSecret(mfa.secretCipher), String(mfaCode || ''))) {
        throw new ForbiddenException('Authenticator code verification failed');
      }
    }
    const codes = generateRecoveryCodes(RECOVERY_CODES);
    await this.prisma.$transaction(async (tx) => {
      await tx.recoveryCode.deleteMany({ where: { userId } });
      await tx.recoveryCode.createMany({
        data: codes.map((code) => ({
          organizationId,
          userId,
          codeHash: hashSecret(code),
        })),
      });
      // Rotating tokenVersion invalidates old sessions after recovery material changes.
      await tx.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
      await this.audit.log({
        organizationId,
        branchId: user.branchId,
        userId,
        action: 'RECOVERY_CODES_REGENERATED',
        entity: 'User',
        entityId: userId,
        meta: { count: codes.length },
        ip,
      }, tx);
    });
    return { recoveryCodes: codes, message: 'Save these codes now. They are shown only once.' };
  }

  async mfaEnroll(userId: string, organizationId: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== 'ORG_OWNER') {
      throw new ForbiddenException('Only the organization owner can enroll in MFA');
    }
    if (!(await bcrypt.compare(String(password || ''), user.passwordHash))) {
      throw new ForbiddenException('Password verification failed');
    }
    if (user.mfaEnabled) throw new BadRequestException('MFA is already enabled');
    const secret = base32Encode(require('node:crypto').randomBytes(20));
    const label = encodeURIComponent(`PetZone ERP:${user.email}`);
    const issuer = encodeURIComponent('PetZone ERP');
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    const qrDataUrl = await qrcode.toDataURL(otpauthUrl);
    await this.prisma.mfaEnrollment.upsert({
      where: { userId },
      create: {
        organizationId,
        userId,
        secretCipher: encryptSecret(secret),
        enabled: false,
      },
      update: {
        secretCipher: encryptSecret(secret),
        enabled: false,
        confirmedAt: null,
      },
    });
    return { secret, otpauthUrl, qrDataUrl };
  }

  async mfaConfirm(userId: string, organizationId: string, code: string, ip?: string) {
    const limit = this.mfaThrottle.check(`mfa:confirm:${userId}`, 10, 15 * 60_000);
    if (!limit.allowed) throw new ForbiddenException('Too many attempts. Try again later.');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const enrollment = await this.prisma.mfaEnrollment.findUnique({ where: { userId } });
    if (!user || !enrollment || enrollment.enabled || user.mfaEnabled) {
      throw new BadRequestException('No pending MFA enrollment');
    }
    if (!verifyTotp(decryptSecret(enrollment.secretCipher), code)) {
      throw new BadRequestException('Invalid authenticator code');
    }
    const codes = generateRecoveryCodes(RECOVERY_CODES);
    await this.prisma.$transaction(async (tx) => {
      await tx.mfaEnrollment.update({
        where: { userId },
        data: { enabled: true, confirmedAt: new Date() },
      });
      await tx.user.update({
        where: { id: userId },
        data: { mfaEnabled: true, tokenVersion: { increment: 1 } },
      });
      await tx.recoveryCode.deleteMany({ where: { userId } });
      await tx.recoveryCode.createMany({
        data: codes.map((c) => ({ organizationId, userId, codeHash: hashSecret(c) })),
      });
      await this.audit.log({
        organizationId,
        branchId: user.branchId,
        userId,
        action: 'MFA_ENABLED',
        entity: 'User',
        entityId: userId,
        ip,
      }, tx);
    });
    // Existing sessions are invalidated; recovery codes are shown once.
    return { ok: true, recoveryCodes: codes, message: 'MFA enabled. Sign in again and save these recovery codes.' };
  }

  async mfaDisable(userId: string, organizationId: string, password: string, code: string, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const enrollment = await this.prisma.mfaEnrollment.findUnique({ where: { userId } });
    if (!user || !enrollment?.enabled) throw new BadRequestException('MFA is not enabled');
    if (!(await bcrypt.compare(String(password || ''), user.passwordHash))) {
      throw new ForbiddenException('Password verification failed');
    }
    if (!verifyTotp(decryptSecret(enrollment.secretCipher), code)) {
      throw new BadRequestException('Invalid authenticator code');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mfaEnrollment.delete({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: { mfaEnabled: false, tokenVersion: { increment: 1 } },
      });
      await this.audit.log({
        organizationId,
        branchId: user.branchId,
        userId,
        action: 'MFA_DISABLED',
        entity: 'User',
        entityId: userId,
        ip,
      }, tx);
    });
    return { ok: true, message: 'MFA disabled. Sign in again.' };
  }

  async mfaVerify(userId: string, code: string, ip?: string) {
    const limit = this.mfaThrottle.check(`mfa:verify:${userId}`, 8, 15 * 60_000);
    if (!limit.allowed) throw new ForbiddenException('Too many attempts. Try again later.');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const enrollment = await this.prisma.mfaEnrollment.findUnique({ where: { userId } });
    if (!user || !user.isActive || !enrollment?.enabled) {
      throw new UnauthorizedException('MFA is not active for this account');
    }
    if (!verifyTotp(decryptSecret(enrollment.secretCipher), code)) {
      throw new UnauthorizedException('Invalid authenticator code');
    }
    await this.audit.log({
      organizationId: user.organizationId,
      branchId: user.branchId,
      userId,
      action: 'MFA_VERIFIED',
      entity: 'User',
      entityId: userId,
      ip,
    });
    return { ok: true, userId: user.id };
  }
}
