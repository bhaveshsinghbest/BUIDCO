import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_LINK_TTL_SECONDS,
  cleanDocumentName,
  isPdf,
  signDocumentLink,
  storageKeyOf,
  verifyDocumentLink,
} from './documentStorage.js';

describe('isPdf — the bytes decide', () => {
  it('accepts a PDF header and refuses anything else', () => {
    expect(isPdf(Buffer.from('%PDF-1.7\n'))).toBe(true);
    expect(isPdf(Buffer.from('<html>%PDF-'))).toBe(false);
    expect(isPdf(Buffer.from('%PDF'))).toBe(false);
    expect(isPdf(Buffer.alloc(0))).toBe(false);
  });
});

describe('document storage references', () => {
  it('accepts only server-generated names', () => {
    const key = '0f8fad5b-d9cb-469f-a165-70867728950e.pdf';
    expect(storageKeyOf(`local:${key}`)).toBe(key);
    expect(storageKeyOf(key)).toBeNull();
    expect(storageKeyOf('local:../../.env')).toBeNull();
    expect(storageKeyOf(`local:..\\${key}`)).toBeNull();
    expect(storageKeyOf('https://example.invalid/a.pdf')).toBeNull();
  });

  it('keeps only a safe display name', () => {
    expect(cleanDocumentName('C:\\temp\\x\\BOQ final.pdf')).toBe('BOQ final.pdf');
    expect(cleanDocumentName('../../a"<b>|.PDF')).toBe('ab.PDF');
    expect(cleanDocumentName('report.exe')).toBe('report.exe.pdf');
    expect(cleanDocumentName(undefined)).toBe('document.pdf');
    expect(cleanDocumentName('x'.repeat(500)).length).toBeLessThanOrEqual(194);
  });
});

describe('signed document links', () => {
  const now = 1_800_000_000_000;
  const url = new URL(signDocumentLink(7, 42, now), 'http://localhost');
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig')!;

  it('verifies for the same document and user until it expires', () => {
    expect(verifyDocumentLink(7, 42, exp, sig, now)).toBe(true);
    expect(verifyDocumentLink(7, 42, exp, sig, now + DOCUMENT_LINK_TTL_SECONDS * 1000)).toBe(false);
  });

  it('refuses another document, another user, a longer expiry or a damaged signature', () => {
    expect(verifyDocumentLink(8, 42, exp, sig, now)).toBe(false);
    expect(verifyDocumentLink(7, 43, exp, sig, now)).toBe(false);
    expect(verifyDocumentLink(7, 42, exp + 1, sig, now)).toBe(false);
    expect(verifyDocumentLink(7, 42, exp, sig.slice(0, -2), now)).toBe(false);
    expect(verifyDocumentLink(7, 42, Number.NaN, sig, now)).toBe(false);
  });
});
