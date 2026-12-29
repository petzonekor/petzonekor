import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is required. Set it in apps/server/.env');
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: any) {
    // MFA challenge tokens are only accepted by /auth/mfa/verify, never by API guards.
    if (payload.purpose === 'mfa') {
      throw new UnauthorizedException('Complete multi-factor authentication first');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { organization: { select: { name: true } } },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('User is inactive');
    // Authoritative role, branch and organization always come from the database,
    // never from stale JWT claims. tokenVersion invalidates old sessions on
    // password change, recovery, MFA changes or role changes.
    if (payload.tv !== user.tokenVersion) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    if (user.mfaEnabled && payload.mfa !== true) {
      throw new UnauthorizedException('Multi-factor authentication is required');
    }
    return {
      userId: user.id,
      organizationId: user.organizationId,
      branchId: user.branchId,
      role: user.role,
      name: user.name,
      email: user.email,
      organizationName: user.organization.name,
      tokenVersion: user.tokenVersion,
      mfaAuthenticated: payload.mfa === true,
    };
  }
}
