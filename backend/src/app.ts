import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { corsOptions } from './config/cors.js';
import { parseTrustProxy } from './config/trustProxy.js';
import { env } from './env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestLogger } from './middleware/requestLogger.js';
import { auditRouter } from './routes/audit.js';
import { authRouter } from './routes/auth.js';
import { fundsUcRouter } from './routes/fundsUc.js';
import { healthRouter } from './routes/health.js';
import { kpisRouter } from './routes/kpis.js';
import { lookupsRouter } from './routes/lookups.js';
import { momRouter } from './routes/mom.js';
import { photoFilesRouter } from './routes/photoFiles.js';
import { preMonsoonRouter } from './routes/preMonsoon.js';
import { preTenderRouter } from './routes/preTender.js';
import { preTenderFilesRouter } from './routes/preTenderFiles.js';
import { projectsRouter } from './routes/projects.js';
import { uploadsRouter } from './routes/uploads.js';
import { usersRouter } from './routes/users.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Must match the real proxy topology — see config/trustProxy.ts (S-22).
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  // First, so every request is logged — including ones rejected below.
  app.use(requestLogger);
  app.use(helmet());
  // helmet does not set this one: the API needs no browser capabilities (QA-07).
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    next();
  });
  // API answers carry personal and financial data: never let a browser or a
  // shared proxy keep them (QA-36). Set as a default only — the signed-link
  // file routes set their own `private, max-age` header, which replaces this.
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/lookups', lookupsRouter);
  app.use('/api/kpis', kpisRouter);
  app.use('/api/projects', projectsRouter);
  // Pre-Tender Dashboard (drizzle/0023) and its signed document links.
  app.use('/api/pre-tender', preTenderRouter);
  app.use('/api/pre-tender-files', preTenderFilesRouter);
  app.use('/api/mom', momRouter);
  app.use('/api/pre-monsoon', preMonsoonRouter);
  app.use('/api/funds-uc', fundsUcRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api/uploads', uploadsRouter);
  // Signed-link access to photos kept on this server (S-21).
  app.use('/api/photo-files', photoFilesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
