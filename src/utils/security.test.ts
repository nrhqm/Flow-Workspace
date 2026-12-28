import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ActionRateLimiter,
  hasBlockedExtension,
  isSafeDownloadDataUrl,
  sanitizeFilename,
  sanitizeSafeExternalUrl,
  validateAndSanitizeUpload,
  verifyMagicBytes,
} from './security.ts';

describe('Flow Workspace Security & Anti-Malware Guards', () => {
  it('blocks executable, script, macro, and SVG/HTML uploads including double-extension traps', () => {
    assert.equal(hasBlockedExtension('payload.exe'), true);
    assert.equal(hasBlockedExtension('invoice.pdf.exe'), true);
    assert.equal(hasBlockedExtension('report.xlsx.bat'), true);
    assert.equal(hasBlockedExtension('macro.xlsm'), true);
    assert.equal(hasBlockedExtension('vector.svg'), true);
    assert.equal(hasBlockedExtension('loader.apk'), true);

    assert.equal(hasBlockedExtension('Q4-Budget.xlsx'), false);
    assert.equal(hasBlockedExtension('UI-Spec.pdf'), false);
    assert.equal(hasBlockedExtension('avatar.webp'), false);
  });

  it('sanitizes path traversal and null bytes from uploaded filenames', () => {
    assert.equal(sanitizeFilename('../../etc/passwd'), '_._etc_passwd');
    assert.equal(sanitizeFilename('..\\..\\evil\x00.pdf'), '_._evil.pdf');
    assert.equal(sanitizeFilename('   '), 'attachment');
  });

  it('verifies binary magic bytes and blocks disguised executables or HTML payloads', async () => {
    const mzHeader = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    assert.equal(verifyMagicBytes(mzHeader, 'pdf', 'application/pdf').valid, false);

    const htmlDisguisedAsCsv = new TextEncoder().encode('<script>alert(1)</script>');
    assert.equal(verifyMagicBytes(htmlDisguisedAsCsv, 'csv', 'text/csv').valid, false);

    const realPdfHeader = new TextEncoder().encode('%PDF-1.7\n...');
    assert.equal(verifyMagicBytes(realPdfHeader, 'pdf', 'application/pdf').valid, true);

    const realPngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    assert.equal(verifyMagicBytes(realPngHeader, 'png', 'image/png').valid, true);

    const spoofedFile = new File([mzHeader], 'ransomware.pdf', { type: 'application/pdf' });
    const rejected = await validateAndSanitizeUpload(spoofedFile, 'document');
    assert.equal(rejected.ok, false);

    const validFile = new File([realPdfHeader], 'meeting-notes.pdf', { type: 'application/pdf' });
    const accepted = await validateAndSanitizeUpload(validFile, 'document');
    assert.equal(accepted.ok, true);
    assert.equal(accepted.detectedKind, 'pdf');
  });

  it('blocks dangerous URL schemes and permits only safe HTTP(S) and safe download data URLs', () => {
    assert.equal(sanitizeSafeExternalUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeSafeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(sanitizeSafeExternalUrl('vbscript:msgbox(1)'), '');
    assert.equal(sanitizeSafeExternalUrl('file:///etc/passwd'), '');
    assert.equal(sanitizeSafeExternalUrl('myflowspace.pages.dev'), 'https://myflowspace.pages.dev/');
    assert.equal(sanitizeSafeExternalUrl('https://flowworkspace.id/docs'), 'https://flowworkspace.id/docs');

    assert.equal(isSafeDownloadDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
    assert.equal(isSafeDownloadDataUrl('data:image/webp;base64,UklGRg=='), true);
  });

  it('enforces sliding-window rate limits against bot/flood bursts', () => {
    const limiter = new ActionRateLimiter();
    assert.equal(limiter.checkAndRecord('login', 3, 10000, 1000).allowed, true);
    assert.equal(limiter.checkAndRecord('login', 3, 10000, 2000).allowed, true);
    assert.equal(limiter.checkAndRecord('login', 3, 10000, 3000).allowed, true);
    const blocked = limiter.checkAndRecord('login', 3, 10000, 4000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterMs > 0);
    assert.equal(limiter.checkAndRecord('login', 3, 10000, 12000).allowed, true);
  });
});
