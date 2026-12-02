import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client.js';
import { userDivision } from '../db/schema.js';
import { documentPath, storageKeyOf, verifyDocumentLink } from '../lib/documentStorage.js';
import { logger } from '../lib/logger.js';
import { getUserById, isDemoLoginBlocked } from '../services/authService.js';
import { getDocumentFileTarget } from '../services/preTenderService.js';

/**
 * GET /api/pre-tender-files/:documentId?u=&exp=&sig=[&download=1]
 *
 * A Pre-Tender document (BOQ PDF). A plain link cannot send the bearer
 * token, so access rides on a link signed for one user that expires after 30
 * minutes (same model as /api/photo-files, finding S-21). Each request
 * re-checks that user: still active, may view projects, and for a PD that
 * the project is in one of their divisions. Every refusal is the same 404.
 */
export const preTenderFilesRouter = Router();

const params = z.object({ documentId: z.coerce.number().int().positive().max(2_147_483_647) });
const query = z.object({
  u: z.coerce.number().int().positive(),
  exp: z.coerce.number().int().positive(),
  sig: z.string().min(16).max(128),
  download: z.enum(['1']).optional(),
});

function notFound(res: import('express').Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
}

const asciiName = (name: string): string => name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

preTenderFilesRouter.get('/:documentId', async (req, res, next) => {
  try {
    const p = params.safeParse(req.params);
    const q = query.safeParse(req.query);
    if (!p.success || !q.success) return notFound(res);
    const { documentId } = p.data;
    const { u: userId, exp, sig } = q.data;
    if (!verifyDocumentLink(documentId, userId, exp, sig)) return notFound(res);

    const user = await getUserById(userId);
    if (!user || isDemoLoginBlocked(user.username)) return notFound(res);
    if (user.role !== 'MD' && !user.canViewProjects) return notFound(res);

    const target = await getDocumentFileTarget(documentId);
    const key = target ? storageKeyOf(target.storageRef) : null;
    if (!target || !key) return notFound(res);
    if (user.role === 'PD') {
      const divisions = await db
        .select({ divisionId: userDivision.divisionId })
        .from(userDivision)
        .where(eq(userDivision.userId, userId));
      if (!divisions.some((d) => d.divisionId === target.divisionId)) return notFound(res);
    }

    let path: string;
    let size: number;
    try {
      path = documentPath(key);
      size = (await stat(path)).size;
    } catch {
      logger.warn('pre_tender.document_file_missing', { documentId });
      return notFound(res);
    }
    const secondsLeft = Math.max(0, exp - Math.floor(Date.now() / 1000));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(size));
    res.setHeader(
      'Content-Disposition',
      `${q.data.download ? 'attachment' : 'inline'}; filename="${asciiName(target.fileName)}"; filename*=UTF-8''${encodeURIComponent(target.fileName)}`,
    );
    res.setHeader('Cache-Control', `private, max-age=${secondsLeft}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(path)
      .on('error', (err) => next(err))
      .pipe(res);
  } catch (err) {
    next(err);
  }
});
