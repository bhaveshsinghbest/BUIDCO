/**
 * Applies the SQL files in ./drizzle that the database has not yet recorded.
 *
 * Shared by the command-line migrator (migrate.ts) and the server's startup
 * step (server.ts, MIGRATE_ON_START). Each file runs in its own transaction
 * and is recorded in `__migrations`, so a run that finds nothing new changes
 * nothing.
 *
 * Two processes (a deploy and a manual run, or two instances) cannot apply
 * the same file twice: each transaction takes a TRANSACTION-level advisory
 * lock and re-checks `__migrations` under it. Not a session-level lock — a
 * connection pooler in transaction mode (Neon's "-pooler" address,
 * PgBouncer) hands each statement to whichever server connection is free,
 * so a session lock would stay held on a pooled connection and the next
 * startup would wait for it forever. A transaction lock is released at
 * COMMIT or ROLLBACK on the same connection that took it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { connectionConfig } from './connection.js';

/** Arbitrary but fixed: identifies "BUIDCo schema migration" among advisory locks. */
const MIGRATION_LOCK_KEY = 74_201_423;

export interface MigrationResult {
  applied: string[];
  skipped: number;
}

export function migrationsDir(): string {
  // src/db or dist/db -> backend/drizzle
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle');
}

export async function runMigrations(log: (line: string) => void = () => {}): Promise<MigrationResult> {
  const dir = migrationsDir();
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const result: MigrationResult = { applied: [], skipped: 0 };
  if (files.length === 0) {
    log(`No migrations found in ${dir}`);
    return result;
  }

  // Same TLS policy as the API pool (connection.ts, finding S-10).
  const client = new pg.Client(connectionConfig());
  await client.connect();
  /** Runs `work` in one transaction holding the migration lock. */
  const locked = async <T>(work: () => Promise<T>): Promise<T> => {
    await client.query('BEGIN');
    try {
      await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
      const value = await work();
      await client.query('COMMIT');
      return value;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  };

  try {
    await locked(() =>
      client.query(`
        CREATE TABLE IF NOT EXISTS __migrations (
          id         SERIAL PRIMARY KEY,
          name       TEXT UNIQUE NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `),
    );
    const done = new Set(
      (await client.query<{ name: string }>('SELECT name FROM __migrations')).rows.map((r) => r.name),
    );

    for (const file of files) {
      if (done.has(file)) {
        result.skipped += 1;
        log(`skip  ${file} (already applied)`);
        continue;
      }
      const sqlText = readFileSync(resolve(dir, file), 'utf8');
      let outcome: 'applied' | 'skipped';
      try {
        outcome = await locked(async () => {
          // Another process may have applied it while this one waited.
          const again = await client.query('SELECT 1 FROM __migrations WHERE name = $1', [file]);
          if (again.rowCount) return 'skipped' as const;
          log(`apply ${file}`);
          await client.query(sqlText);
          await client.query('INSERT INTO __migrations (name) VALUES ($1)', [file]);
          return 'applied' as const;
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Migration ${file} failed: ${message}`);
      }
      if (outcome === 'skipped') {
        result.skipped += 1;
        log(`skip  ${file} (applied by another process)`);
      } else {
        result.applied.push(file);
        log(`  ok  ${file}`);
      }
    }
    return result;
  } finally {
    await client.end();
  }
}

/**
 * Whether the server applies pending migrations before it starts listening.
 * On in production unless MIGRATE_ON_START=off, so a deploy cannot leave new
 * code running against an old schema (which answered Projects, Funds & UC,
 * Tender and Pre-Tender with HTTP 500). Off in development unless asked for.
 */
export function shouldMigrateOnStart(e: { NODE_ENV: string; MIGRATE_ON_START?: 'on' | 'off' | undefined }): boolean {
  if (e.MIGRATE_ON_START) return e.MIGRATE_ON_START === 'on';
  return e.NODE_ENV === 'production';
}
