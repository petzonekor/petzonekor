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
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { organization: { select: { name: true } } },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('User is inactive');
    return {
      userId: user.id,
      organizationId: user.organizationId,
      branchId: payload.branchId ?? user.branchId,
      role: user.role,
      name: user.name,
      email: user.email,
      organizationName: user.organization.name,
    };
  }
}
