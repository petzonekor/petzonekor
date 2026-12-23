import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController, AuthService } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { AuditService } from '../common/audit.service';

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) throw new Error('JWT_SECRET is required. Set it in apps/server/.env');

@Module({
  imports: [
    PassportModule,
    JwtModule.register({
      secret: jwtSecret,
      signOptions: { expiresIn: '16h' },
    }),
  ],
  providers: [AuthService, JwtStrategy, AuditService],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthModule {}
