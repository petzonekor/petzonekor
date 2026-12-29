import { Injectable } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private configured() {
    return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
  }

  async send(options: { to: string; subject: string; text: string; localPreview?: string }) {
    if (!this.configured()) {
      // Never expose reset links through HTTP responses. In development only,
      // the local operator can see the link in the server console.
      if (process.env.NODE_ENV !== 'production' && options.localPreview) {
        // eslint-disable-next-line no-console
        console.log(`[PetZone local recovery preview] ${options.localPreview}`);
      }
      return { delivered: false, reason: 'SMTP not configured' };
    }
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: options.to,
        subject: options.subject,
        text: options.text,
      });
      return { delivered: true };
    } catch (e: any) {
      // eslint-disable-next-line no-console
      console.error(
        '[PetZone mail] delivery failed:',
        process.env.NODE_ENV === 'production' ? 'check SMTP configuration' : e?.message || 'unknown error',
      );
      return { delivered: false, reason: 'Mail delivery failed' };
    }
  }
}
