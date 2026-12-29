import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import * as express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpErrorFilter } from './common/http-exception.filter';
import { RateLimiter } from './common/crypto';

function allowedOrigins(): Set<string> {
  const defaults = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4000',
    'http://127.0.0.1:4000',
    'http://localhost',
    'http://127.0.0.1',
    'capacitor://localhost',
    'ionic://localhost',
    // Electron production renderer loads file:// and sends Origin: null.
    'null',
  ];
  for (const key of ['PUBLIC_APP_URL', 'PUBLIC_API_URL', 'VITE_API_URL', 'CORS_ORIGINS']) {
    const val = process.env[key];
    if (!val) continue;
    if (key === 'CORS_ORIGINS') {
      for (const part of val.split(',')) {
        const origin = part.trim().replace(/\/+$/, '');
        if (origin) defaults.push(origin);
      }
    } else {
      try {
        defaults.push(new URL(val).origin);
      } catch {
        // Ignore malformed URLs in env.
      }
    }
  }
  return new Set(defaults);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const origins = allowedOrigins();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));

  // When Cloudflare tunnel forwards to loopback, use its verified client IP for throttling.
  app.use((req: any, _res, next) => {
    const remote = req.socket?.remoteAddress;
    const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    const cfIp = req.headers['cf-connecting-ip'];
    if (loopback && typeof cfIp === 'string' && /^[0-9a-fA-F.:]+$/.test(cfIp)) {
      // Express 5 defines req.ip as a getter-only property; shadow it on the instance.
      Object.defineProperty(req, 'ip', { value: cfIp, configurable: true, writable: true });
    }
    next();
  });

  const globalLimiter = new RateLimiter();
  app.use((req: any, res, next) => {
    if (req.method === 'OPTIONS' || req.path === '/api/health') return next();
    const check = globalLimiter.check(`api:${req.ip || 'unknown'}`, 900, 60_000);
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res.status(429).json({ statusCode: 429, message: 'Too many requests. Try again shortly.' });
      return;
    }
    next();
  });

  app.enableCors({
    origin: (origin, callback) => {
      // Non-browser clients (mobile native, curl, Electron file:// with no Origin) omit Origin.
      if (!origin || origins.has(origin)) return callback(null, true);
      // Omit Access-Control-Allow-Origin; browsers block the response without a 500 error.
      return callback(null, false);
    },
    credentials: false,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-branch-id', 'x-bootstrap-token'],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: false }),
  );
  app.useGlobalFilters(new HttpErrorFilter());

  const port = Number(process.env.PORT || 4000);
  await app.listen(port, '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(`PetZone API listening on http://localhost:${port}/api`);
}
bootstrap();
