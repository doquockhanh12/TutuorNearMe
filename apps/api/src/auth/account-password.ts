import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { compare as compareBcrypt } from 'bcryptjs';
import { ResourceBulkhead } from '../common/resource-bulkhead.js';

const work = new ResourceBulkhead(2, 8, 5000);
const parameters = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const prefix = '$tnm$scrypt$v1$n=131072,r=8,p=1$';
const encodedScrypt = /^([A-Za-z0-9_-]{43})\$([A-Za-z0-9_-]{86})$/;
const encodedBcrypt = /^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/;
const maximumCharacters = 1024;
const maximumBytes = 4096;

export type AccountPasswordCheck =
  | { valid: false; resetRequired: boolean }
  | { valid: true; replacementHash?: string };

export class AccountPasswordUnavailableError extends Error {
  readonly code = 'AUTH_PASSWORD_UNAVAILABLE';
  constructor(cause?: unknown) {
    super('Password verification temporarily unavailable', { cause });
    this.name = 'AccountPasswordUnavailableError';
  }
}

function validPassword(password: unknown): password is string {
  return (
    typeof password === 'string' &&
    password.length >= 1 &&
    password.length <= maximumCharacters &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
      password,
    ) &&
    Buffer.byteLength(password, 'utf8') <= maximumBytes
  );
}

async function bounded<T>(operation: () => Promise<T>): Promise<T> {
  let release: () => void;
  try {
    release = await work.acquire();
  } catch (error) {
    throw new AccountPasswordUnavailableError(error);
  }
  try {
    return await operation();
  } finally {
    release();
  }
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  const input = Buffer.from(password, 'utf8');
  return new Promise((resolve, reject) => {
    try {
      scrypt(input, salt, 64, parameters, (error, key) => {
        input.fill(0);
        if (error) reject(new AccountPasswordUnavailableError(error));
        else resolve(key);
      });
    } catch (error) {
      input.fill(0);
      reject(new AccountPasswordUnavailableError(error));
    }
  });
}

async function createRecord(password: string): Promise<string> {
  const salt = randomBytes(32);
  const key = await derive(password, salt);
  try {
    return `${prefix}${salt.toString('base64url')}$${key.toString('base64url')}`;
  } finally {
    key.fill(0);
  }
}

function parseRecord(encoded: string): { salt: Buffer; key: Buffer } | null {
  if (!encoded.startsWith(prefix)) return null;
  const match = encodedScrypt.exec(encoded.slice(prefix.length));
  if (!match) return null;
  const salt = Buffer.from(match[1], 'base64url');
  const key = Buffer.from(match[2], 'base64url');
  if (
    salt.length !== 32 ||
    key.length !== 64 ||
    salt.toString('base64url') !== match[1] ||
    key.toString('base64url') !== match[2]
  )
    return null;
  return { salt, key };
}

/** Password policy belongs to the account workflow; this boundary validates encoding and resource bounds. */
export function hashAccountPassword(password: string): Promise<string> {
  if (!validPassword(password)) throw new TypeError('Invalid password input');
  return bounded(() => createRecord(password));
}

/** Imported bcrypt is accepted only long enough to replace it with a canonical app-owned record. */
export async function verifyAccountPassword(
  password: string,
  encoded: string,
): Promise<AccountPasswordCheck> {
  if (
    !validPassword(password) ||
    typeof encoded !== 'string' ||
    encoded.length > 256
  ) {
    return { valid: false, resetRequired: false };
  }
  const legacy = encodedBcrypt.exec(encoded);
  if (legacy) {
    const cost = Number(legacy[1]);
    // bcrypt truncates at 72 UTF-8 bytes. Never authenticate a longer candidate using its prefix.
    if (cost < 4 || cost > 14 || Buffer.byteLength(password, 'utf8') > 72) {
      return { valid: false, resetRequired: true };
    }
    return bounded(async () => {
      let valid: boolean;
      try {
        valid = await compareBcrypt(password, encoded);
      } catch (error) {
        throw new AccountPasswordUnavailableError(error);
      }
      return valid
        ? { valid: true, replacementHash: await createRecord(password) }
        : { valid: false, resetRequired: false };
    });
  }
  const record = parseRecord(encoded);
  if (!record) return { valid: false, resetRequired: false };
  return bounded(async () => {
    const actual = await derive(password, record.salt);
    try {
      return {
        valid: timingSafeEqual(actual, record.key),
        resetRequired: false,
      };
    } finally {
      actual.fill(0);
      record.key.fill(0);
    }
  });
}
