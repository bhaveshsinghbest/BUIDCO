import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrationsDir, shouldMigrateOnStart } from './runMigrations.js';

describe('shouldMigrateOnStart', () => {
  it('is on in production and off elsewhere by default', () => {
    expect(shouldMigrateOnStart({ NODE_ENV: 'production' })).toBe(true);
    expect(shouldMigrateOnStart({ NODE_ENV: 'development' })).toBe(false);
    expect(shouldMigrateOnStart({ NODE_ENV: 'test' })).toBe(false);
  });

  it('follows MIGRATE_ON_START when it is set', () => {
    expect(shouldMigrateOnStart({ NODE_ENV: 'production', MIGRATE_ON_START: 'off' })).toBe(false);
    expect(shouldMigrateOnStart({ NODE_ENV: 'development', MIGRATE_ON_START: 'on' })).toBe(true);
  });
});

describe('migrationsDir', () => {
  it('points at backend/drizzle, which holds the Pre-Tender migration', () => {
    const dir = migrationsDir();
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir)).toContain('0023_pre_tender_dashboard.sql');
  });
});
