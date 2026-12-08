import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  if (plain.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Hash of a random value that was thrown away, at the same cost as the
 * stored hashes, so no password matches it.
 */
const PLACEHOLDER_HASH = '$2a$12$j8BZ2Xg1I55BkOoW5VRj3umayEagUqgKFHWNZLQl3swL5fPaXlKma';

/**
 * Spends the time of a real password check and always answers false. Used
 * when the username is unknown or the account inactive, so that answer is
 * not quicker than "wrong password" and response time does not reveal
 * which usernames exist (QA-34).
 */
export async function verifyPasswordForUnknownUser(plain: string): Promise<false> {
  await bcrypt.compare(plain, PLACEHOLDER_HASH);
  return false;
}
