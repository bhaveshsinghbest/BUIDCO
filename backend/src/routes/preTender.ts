import express, { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { env } from '../env.js';
import { actorFromReq, sessionDivisionId } from '../lib/actor.js';
import { logger } from '../lib/logger.js';
import { uploadLimiter } from '../lib/rateLimit.js';
import { requireProjectCreate, requireProjectReader, requireProjectUpdate } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { assertPdCanAccessProject } from '../services/projectsService.js';
import {
  createPreTenderProject,
  createPreTenderSchema,
  getPreTenderHistory,
  listPreTenderProjects,
  savePreTenderFields,
  savePreTenderRemarks,
  saveFieldsSchema,
  saveRemarksSchema,
  transferPreTenderStage,
  transferSchema,
  transferToTender,
  transferToTenderSchema,
  uploadBoqDocument,
  uploadQuery,
} from '../services/preTenderService.js';

/**
 * Pre-Tender Dashboard API (bhaveshTask.md; drizzle/0023).
 *
 *   GET   /projects                       active Pre-Tender projects (both tabs)
 *   POST  /projects                       New Project → DPR – Consultant Hiring
 *   POST  /transfer                       next | previous | sendBack (bulk)
 *   POST  /transfer-to-tender             TS & BOQ → Tender / NIT Published (bulk)
 *   PATCH /projects/:id/fields            stage fields (current stage only)
 *   PATCH /projects/:id/remarks           remarks
 *   POST  /projects/:id/documents         BOQ PDF (raw body, application/pdf)
 *   GET   /projects/:id/history           stage history (also for transferred projects)
 *
 * Same permission model as the Tender Dashboard: reading needs "Can view
 * projects"; every change needs "Can update projects"; New Project needs
 * "Can create projects" (+ MD/Admin, as for every project creation). MD
 * always passes. PDs reach only their own division.
 */
export const preTenderRouter = Router();

preTenderRouter.use(...requireProjectReader);

const projectIdParam = z.object({ projectId: z.string().uuid() });

const pdProjectGuard: RequestHandler = async (req, _res, next) => {
  try {
    const pdDiv = sessionDivisionId(req);
    if (pdDiv !== null) {
      const { projectId } = projectIdParam.parse(req.params);
      await assertPdCanAccessProject(projectId, pdDiv);
    }
    next();
  } catch (err) {
    next(err);
  }
};

const viewerId = (req: Request): number => actorFromReq(req).userId ?? 0;

preTenderRouter.get('/projects', async (req, res, next) => {
  try {
    res.json(await listPreTenderProjects(sessionDivisionId(req), viewerId(req)));
  } catch (err) {
    next(err);
  }
});

preTenderRouter.post('/projects', requireProjectCreate, async (req, res, next) => {
  try {
    const body = createPreTenderSchema.parse(req.body);
    res.status(201).json(await createPreTenderProject(body, actorFromReq(req), sessionDivisionId(req)));
  } catch (err) {
    next(err);
  }
});

preTenderRouter.post('/transfer', requireProjectUpdate, async (req, res, next) => {
  try {
    const body = transferSchema.parse(req.body);
    res.json(await transferPreTenderStage(body, actorFromReq(req), sessionDivisionId(req)));
  } catch (err) {
    next(err);
  }
});

preTenderRouter.post('/transfer-to-tender', requireProjectUpdate, async (req, res, next) => {
  try {
    const body = transferToTenderSchema.parse(req.body);
    res.json(await transferToTender(body, actorFromReq(req), sessionDivisionId(req)));
  } catch (err) {
    next(err);
  }
});

preTenderRouter.use('/projects/:projectId', pdProjectGuard);

preTenderRouter.get('/projects/:projectId/history', async (req, res, next) => {
  try {
    const { projectId } = projectIdParam.parse(req.params);
    res.json(await getPreTenderHistory(projectId, viewerId(req), sessionDivisionId(req)));
  } catch (err) {
    next(err);
  }
});

preTenderRouter.patch('/projects/:projectId/fields', requireProjectUpdate, async (req, res, next) => {
  try {
    const { projectId } = projectIdParam.parse(req.params);
    const body = saveFieldsSchema.parse(req.body);
    await savePreTenderFields(projectId, body, actorFromReq(req), sessionDivisionId(req));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

preTenderRouter.patch('/projects/:projectId/remarks', requireProjectUpdate, async (req, res, next) => {
  try {
    const { projectId } = projectIdParam.parse(req.params);
    const body = saveRemarksSchema.parse(req.body);
    await savePreTenderRemarks(projectId, body, actorFromReq(req), sessionDivisionId(req));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

preTenderRouter.post(
  '/projects/:projectId/documents',
  requireProjectUpdate,
  (req, _res, next) => {
    const type = (req.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/pdf') {
      next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PDF documents can be uploaded.'));
      return;
    }
    next();
  },
  express.raw({ type: 'application/pdf', limit: env.DOCUMENT_MAX_BYTES }),
  async (req, res, next) => {
    try {
      const { projectId } = projectIdParam.parse(req.params);
      const query = uploadQuery.parse(req.query);
      const actor = actorFromReq(req);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new HttpError(400, 'EMPTY_FILE', 'The uploaded file is empty.');
      }
      const rl = await uploadLimiter(`upload:${actor.userId}`);
      if (!rl.success) throw new HttpError(429, 'RATE_LIMITED', 'Upload rate limit exceeded (20/minute)');
      const doc = await uploadBoqDocument(projectId, query.fileName, req.body, actor, sessionDivisionId(req));
      logger.info('pre_tender.document_uploaded', { projectId, documentId: doc.documentId, bytes: doc.sizeBytes, userId: actor.userId });
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  },
);
