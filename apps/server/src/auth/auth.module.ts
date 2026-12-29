import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController, AuthService } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { RecoveryService } from './recovery.service';
import { AuditService } from '../common/audit.service';
import { MailService } from '../common/mail.service';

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
  providers: [AuthService, RecoveryService, JwtStrategy, AuditService, MailService],
  controllers: [AuthController],
  exports: [AuthService, RecoveryService],
})
export class AuthModule {}
