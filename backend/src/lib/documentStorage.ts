/**
 * Pre-Tender stage documents (PDF, e.g. the BOQ) kept on the application
 * server — same security model as geo-photos with PHOTO_STORAGE=local
 * (finding S-21):
 *
 *   - Validation: PDF only, recognised from the file's own leading bytes
 *     ("%PDF-"), never from the browser-supplied type or name, and at most
 *     DOCUMENT_MAX_BYTES.
 *   - Storage: DOCUMENT_STORAGE_DIR/<random-uuid>.pdf, written with "wx" so
 *     nothing is ever overwritten. The client's file name is only a label.
 *   - Access: links signed for one user, valid 30 minutes; the file route
 *     re-checks that the user is active, may view projects and, for a PD,
 *     that the project is in their division.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { env, isProduction } from '../env.js';
import { logger } from './logger.js';

const LOCAL_PREFIX = 'local:';
const STORAGE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

export const DOCUMENT_LINK_TTL_SECONDS = 30 * 60;

/** The directory in use, or null when uploads are not configured (production without the variable). */
export function documentStorageDir(): string | null {
  if (env.DOCUMENT_STORAGE_DIR) return env.DOCUMENT_STORAGE_DIR;
  if (isProduction) return null;
  return resolve(process.cwd(), 'storage', 'pre-tender-documents');
}

/** Startup check: when configured, the directory must exist (or be creatable) and be writable. */
export async function verifyDocumentStorage(): Promise<void> {
  const dir = documentStorageDir();
  if (!dir) {
    logger.warn('config.document_storage_unset', {
      message: 'DOCUMENT_STORAGE_DIR is not set; Pre-Tender document uploads are disabled.',
    });
    return;
  }
  await mkdir(dir, { recursive: true });
  await access(dir, fsConstants.R_OK | fsConstants.W_OK);
}

export function isPdf(buf: Buffer): boolean {
  return buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-';
}

export function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function storageKeyOf(ref: string): string | null {
  if (!ref.startsWith(LOCAL_PREFIX)) return null;
  const key = ref.slice(LOCAL_PREFIX.length);
  return STORAGE_KEY.test(key) ? key : null;
}

export function documentPath(key: string): string {
  const dir = documentStorageDir();
  if (!dir) throw new Error('DOCUMENT_STORAGE_DIR is not configured');
  if (!STORAGE_KEY.test(key)) throw new Error('Invalid document storage key');
  return join(dir, key);
}

/** Writes the PDF under a new random name; returns the reference to store. */
export async function saveDocument(data: Buffer): Promise<string> {
  const dir = documentStorageDir();
  if (!dir) throw new Error('DOCUMENT_STORAGE_DIR is not configured');
  const key = `${randomUUID()}.pdf`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, key), data, { flag: 'wx', mode: 0o640 });
  return `${LOCAL_PREFIX}${key}`;
}

export async function deleteDocumentFile(ref: string): Promise<void> {
  const key = storageKeyOf(ref);
  if (!key) return;
  try {
    await unlink(documentPath(key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn('documents.delete_failed', { key, errorMessage: (err as Error).message });
    }
  }
}

/** A file name safe to keep as a label: no path, no control characters, ends in .pdf. */
export function cleanDocumentName(raw: string | undefined): string {
  const base = (raw ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  let cleaned = base.replace(/[\u0000-\u001f\u007f"<>|]/g, '').trim().slice(0, 190);
  if (cleaned.length === 0) cleaned = 'document';
  if (!/\.pdf$/i.test(cleaned)) cleaned = `${cleaned}.pdf`;
  return cleaned;
}

function linkKey(): Buffer {
  return createHmac('sha256', env.JWT_ACCESS_SECRET).update('buidco/pre-tender-document-link/v1').digest();
}

function signature(documentId: number, userId: number, exp: number): Buffer {
  return createHmac('sha256', linkKey()).update(`${documentId}.${userId}.${exp}`).digest();
}

export function signDocumentLink(documentId: number, userId: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + DOCUMENT_LINK_TTL_SECONDS;
  const sig = signature(documentId, userId, exp).toString('base64url');
  return `/api/pre-tender-files/${documentId}?u=${userId}&exp=${exp}&sig=${sig}`;
}

export function verifyDocumentLink(documentId: number, userId: number, exp: number, sig: string, now = Date.now()): boolean {
  if (!Number.isInteger(exp) || exp * 1000 <= now) return false;
  const expected = signature(documentId, userId, exp);
  let given: Buffer;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}
