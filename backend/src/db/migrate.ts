/**
 * Minimal file-based SQL migrator (command line).
 *
 * Applies every `*.sql` file in ./drizzle in lexical order, wrapping each
 * in a transaction and recording success in `__migrations`. Idempotent —
 * re-running skips migrations already recorded. The work is done by
 * runMigrations.ts, which the server also calls at startup in production
 * (MIGRATE_ON_START).
 *
 * Usage:  npm run db:migrate          (development)
 *         npm run db:migrate:prod     (built dist/, production settings)
 */
import { runMigrations } from './runMigrations.js';

runMigrations((line) => process.stdout.write(`${line}\n`))
  .then(() => {
    process.stdout.write('All migrations applied.\n');
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
