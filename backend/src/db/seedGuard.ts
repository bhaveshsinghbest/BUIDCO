/**
 * Safety guard for the demo / dummy-data seeders (findings S-02, S-20, S-30).
 *
 * The seeders write fictitious projects, funds, MoMs and demo accounts. On a
 * production database that would put fake records into the official project
 * register, and the demo accounts share a published password. Every seeder
 * (except seedAdmin, the first-MD bootstrap) calls assertDemoSeedingAllowed()
 * before touching the database, and it refuses when:
 *
 *   1. NODE_ENV is "production"; or
 *   2. the target database is marked as production. The DBA marks the
 *      production database once, with a setting that needs no schema change:
 *
 *        ALTER DATABASE <database_name> SET app.environment = 'production';
 *
 *      Managed services (Neon, Render, Supabase …) often refuse that command
 *      to non-superusers ("permission denied to set parameter"). There the
 *      database owner can use a comment instead, which is read the same way:
 *
 *        COMMENT ON DATABASE <database_name> IS 'app.environment=production';
 *
 *      This catches the dangerous case the first check cannot: a developer
 *      machine (NODE_ENV=development) whose DATABASE_URL points at the
 *      production server.
 *
 * The online demo environment (seedDemoEnvironment.ts) goes further and
 * writes only to a database positively marked as a demo database — see
 * assertDemoEnvironmentDatabase below — so an unmarked production database
 * is refused even when nobody remembered to mark it.
 *
 * The seeders are also excluded from the production build
 * (tsconfig.build.json), so they do not exist on a production server.
 */
import { env } from '../env.js';
import { pool } from './client.js';

const COMMENT_MARKER = /\bapp\.environment\s*=\s*([a-z_-]+)/i;

/**
 * The environment markers on the connected database, lower-cased: the
 * app.environment setting and the app.environment=… marker in the
 * database comment. Either may be absent ('').
 */
async function databaseMarkers(): Promise<{ setting: string; comment: string }> {
  const result = await pool.query<{ setting: string | null; description: string | null }>(
    `SELECT current_setting('app.environment', true) AS setting,
            shobj_description(d.oid, 'pg_database') AS description
       FROM pg_database d
      WHERE d.datname = current_database()`,
  );
  const row = result.rows[0];
  const comment = COMMENT_MARKER.exec(row?.description ?? '')?.[1] ?? '';
  return {
    setting: (row?.setting ?? '').trim().toLowerCase(),
    comment: comment.trim().toLowerCase(),
  };
}

export async function assertDemoSeedingAllowed(script: string): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error(`${script}: refusing to write demo data — NODE_ENV is production.`);
  }
  const { setting, comment } = await databaseMarkers();
  if (setting === 'production' || comment === 'production') {
    throw new Error(
      `${script}: refusing to write demo data — this database is marked app.environment = 'production'.`,
    );
  }
}

/**
 * For the online demo environment: proceed only on a database explicitly
 * marked as a demo database, by its owner, with either of:
 *
 *   ALTER DATABASE <demo_database> SET app.environment = 'demo';
 *   COMMENT ON DATABASE <demo_database> IS 'app.environment=demo';
 *
 * A production marker anywhere still wins. `writesData` adds the checks of
 * assertDemoSeedingAllowed (NODE_ENV must not be production); the
 * file-restore mode writes no rows and may run on the demo server itself.
 */
export async function assertDemoEnvironmentDatabase(
  script: string,
  opts: { writesData: boolean },
): Promise<void> {
  const { setting, comment } = await databaseMarkers();
  if (setting === 'production' || comment === 'production') {
    throw new Error(`${script}: refusing — this database is marked app.environment = 'production'.`);
  }
  if (setting !== 'demo' && comment !== 'demo') {
    throw new Error(
      `${script}: refusing — this database is not marked as a demo database. ` +
        'Run this only against a dedicated demo database, after its owner marks it once with\n' +
        "  ALTER DATABASE <demo_database> SET app.environment = 'demo';\n" +
        'or, where the service does not allow that,\n' +
        "  COMMENT ON DATABASE <demo_database> IS 'app.environment=demo';",
    );
  }
  if (opts.writesData) await assertDemoSeedingAllowed(script);
}

/**
 * Password for the demo_* accounts (S-02). Taken from the environment only,
 * never from source code: the previous fixed value was published in the
 * repository and in test files.
 */
export function demoAccountPassword(): string {
  const value = process.env.DEMO_ACCOUNT_PASSWORD;
  if (!value || value.length < 12) {
    throw new Error(
      'Set DEMO_ACCOUNT_PASSWORD (at least 12 characters) in the environment before seeding demo accounts. ' +
        'Use a value unique to this development database.',
    );
  }
  return value;
}
