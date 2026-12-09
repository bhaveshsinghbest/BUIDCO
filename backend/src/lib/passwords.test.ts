import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, verifyPasswordForUnknownUser } from './passwords.js';

// bcrypt is deliberately slow; under a loaded full-suite run the default 5 s was exceeded (QA-37).
describe('passwords', { timeout: 30_000 }, () => {
  it('hashes a password to a bcrypt string', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).toMatch(/^\$2[aby]?\$/);
    expect(hash.length).toBeGreaterThanOrEqual(60);
  });

  it('verifies a correct password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects an incorrect password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('wrong password', hash)).resolves.toBe(false);
  });

  it('check for an unknown user answers false and takes as long as a real check', async () => {
    const hash = await hashPassword('correct horse battery staple');
    const time = async (f: () => Promise<boolean>): Promise<number> => {
      const t0 = performance.now();
      await expect(f()).resolves.toBe(false);
      return performance.now() - t0;
    };
    const real = await time(() => verifyPassword('wrong password', hash));
    const unknown = await time(() => verifyPasswordForUnknownUser('wrong password'));
    // Same bcrypt cost, so the same order of magnitude; an early return
    // would be well under a tenth of the real check.
    expect(unknown).toBeGreaterThan(real / 4);
  });

  it('rejects short passwords', async () => {
    await expect(hashPassword('short')).rejects.toThrow(/at least 8/);
  });
});
