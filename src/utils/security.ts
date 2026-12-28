export type UploadCategory = 'image' | 'document' | 'task_attachment' | 'proof' | 'audio';

export interface UploadValidationResult {
  ok: boolean;
  sanitizedName: string;
  detectedKind: 'image' | 'pdf' | 'excel' | 'audio' | 'unknown';
  error?: string;
}

const MAX_UPLOAD_BYTES: Record<UploadCategory, number> = {
  image: 8 * 1024 * 1024, // 8MB (compressed to compact WebP before storing)
  document: 10 * 1024 * 1024, // 10MB
  task_attachment: 10 * 1024 * 1024, // 10MB
  proof: 10 * 1024 * 1024, // 10MB
  audio: 8 * 1024 * 1024, // 8MB voice note
};

const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'dll',
  'bat',
  'cmd',
  'com',
  'scr',
  'pif',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'cjs',
  'ts',
  'wsf',
  'wsh',
  'ps1',
  'psm1',
  'psd1',
  'msi',
  'msp',
  'hta',
  'cpl',
  'jar',
  'apk',
  'aab',
  'sh',
  'bash',
  'zsh',
  'sys',
  'reg',
  'lnk',
  'iso',
  'img',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'html',
  'htm',
  'xhtml',
  'svg',
  'xml',
  'php',
  'py',
  'rb',
  'pl',
  'docm',
  'xlsm',
  'pptm',
  'dotm',
  'xltm',
]);

const ALLOWED_IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp']);
const ALLOWED_DOC_EXT = new Set(['pdf', 'xls', 'xlsx', 'csv']);
const ALLOWED_AUDIO_EXT = new Set(['webm', 'ogg', 'm4a', 'mp4']);

const SAFE_DOWNLOAD_DATA_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
];

/**
 * Strips traversal sequences, control characters, and unsafe filesystem characters from filenames.
 */
export function sanitizeFilename(rawName: string): string {
  const normalized = (rawName || 'attachment')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[/\\]/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"|?*]/g, '_')
    .trim();

  const strippedLeading = normalized.replace(/^\.+/, '');
  const safe = strippedLeading || 'attachment';
  return safe.slice(0, 120);
}

/**
 * Rejects files containing blocked executable, script, macro, or SVG/HTML extensions,
 * including double-extension spoofing traps (e.g. report.pdf.exe).
 */
export function hasBlockedExtension(filename: string): boolean {
  const segments = filename
    .toLowerCase()
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) return false;
  for (let i = 1; i < segments.length; i += 1) {
    if (BLOCKED_EXTENSIONS.has(segments[i])) {
      return true;
    }
  }
  return false;
}

function startsWithBytes(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

function matchesAscii(bytes: Uint8Array, text: string, offset = 0): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Inspects leading file bytes against known executable signatures (PE/ELF/Mach-O/shebang/HTML/SVG)
 * and verifies positive magic bytes for binary formats (JPEG, PNG, WebP, PDF, XLSX, XLS).
 */
export function verifyMagicBytes(
  headerBytes: Uint8Array,
  ext: string,
  declaredMime: string
): { valid: boolean; reason?: string } {
  // Block executable binary & script payloads regardless of extension
  if (startsWithBytes(headerBytes, [0x4d, 0x5a])) {
    return { valid: false, reason: 'Blocked executable payload signature (MZ/PE).' };
  }
  if (startsWithBytes(headerBytes, [0x7f, 0x45, 0x4c, 0x46])) {
    return { valid: false, reason: 'Blocked executable binary signature (ELF).' };
  }
  if (
    startsWithBytes(headerBytes, [0xfe, 0xed, 0xfa, 0xce]) ||
    startsWithBytes(headerBytes, [0xfe, 0xed, 0xfa, 0xcf]) ||
    startsWithBytes(headerBytes, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return { valid: false, reason: 'Blocked binary executable signature.' };
  }
  if (matchesAscii(headerBytes, '#!')) {
    return { valid: false, reason: 'Blocked script header.' };
  }

  // Decode ASCII/UTF-8 prefix to catch HTML/SVG/Script masquerading
  let asciiPrefix = '';
  for (let i = 0; i < Math.min(headerBytes.length, 64); i += 1) {
    const ch = headerBytes[i];
    if (ch === 0) continue;
    asciiPrefix += String.fromCharCode(ch).toLowerCase();
  }
  const trimmedAscii = asciiPrefix.trimStart();
  if (
    trimmedAscii.startsWith('<!doctype') ||
    trimmedAscii.startsWith('<html') ||
    trimmedAscii.startsWith('<script') ||
    trimmedAscii.startsWith('<svg') ||
    trimmedAscii.startsWith('<?xml')
  ) {
    return { valid: false, reason: 'Blocked active HTML/SVG/XML payload.' };
  }

  if (ext === 'jpg' || ext === 'jpeg') {
    if (!startsWithBytes(headerBytes, [0xff, 0xd8, 0xff])) {
      return { valid: false, reason: 'File contents do not match JPEG format.' };
    }
    return { valid: true };
  }

  if (ext === 'png') {
    if (!startsWithBytes(headerBytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { valid: false, reason: 'File contents do not match PNG format.' };
    }
    return { valid: true };
  }

  if (ext === 'webp') {
    if (!matchesAscii(headerBytes, 'RIFF', 0) || !matchesAscii(headerBytes, 'WEBP', 8)) {
      return { valid: false, reason: 'File contents do not match WebP format.' };
    }
    return { valid: true };
  }

  if (ext === 'pdf') {
    // Allow optional UTF-8 BOM or whitespace before %PDF-
    const idx = asciiPrefix.indexOf('%pdf-');
    if (idx === -1 || idx > 8) {
      return { valid: false, reason: 'File contents do not match PDF header.' };
    }
    return { valid: true };
  }

  if (ext === 'xlsx') {
    if (!startsWithBytes(headerBytes, [0x50, 0x4b, 0x03, 0x04])) {
      return { valid: false, reason: 'File contents do not match XLSX workbook format.' };
    }
    return { valid: true };
  }

  if (ext === 'xls') {
    if (!startsWithBytes(headerBytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
      return { valid: false, reason: 'File contents do not match XLS workbook format.' };
    }
    return { valid: true };
  }

  if (ext === 'csv') {
    // Reject binary/null bytes inside CSV uploads
    for (let i = 0; i < Math.min(headerBytes.length, 64); i += 1) {
      if (headerBytes[i] === 0x00) {
        return { valid: false, reason: 'CSV contains unexpected binary data.' };
      }
    }
    return { valid: true };
  }

  if (declaredMime.startsWith('audio/') && ALLOWED_AUDIO_EXT.has(ext)) {
    return { valid: true };
  }

  return { valid: false, reason: 'Unsupported file signature.' };
}

/**
 * Full anti-malware / anti-ransomware validation pipeline for browser File uploads.
 */
export async function validateAndSanitizeUpload(
  file: File,
  category: UploadCategory
): Promise<UploadValidationResult> {
  const sanitizedName = sanitizeFilename(file.name);
  const maxBytes = MAX_UPLOAD_BYTES[category];

  if (!file || file.size <= 0) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Selected file is empty.',
    };
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: `File exceeds the ${maxMb}MB security limit.`,
    };
  }

  if (hasBlockedExtension(file.name) || hasBlockedExtension(sanitizedName)) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Executable, script, macro, or active SVG/HTML files are blocked for security.',
    };
  }

  const ext = sanitizedName.split('.').pop()?.toLowerCase() || '';
  const isImage = ALLOWED_IMAGE_EXT.has(ext);
  const isDoc = ALLOWED_DOC_EXT.has(ext);
  const isAudio = ALLOWED_AUDIO_EXT.has(ext);

  if (category === 'image' && !isImage) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Only JPG, PNG, or WebP images are permitted.',
    };
  }

  if (category === 'document' && !isDoc) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Only PDF, XLS, XLSX, or CSV documents are permitted.',
    };
  }

  if ((category === 'task_attachment' || category === 'proof') && !isImage && !isDoc) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Only JPG, PNG, WebP, PDF, XLS, XLSX, or CSV files are permitted.',
    };
  }

  if (category === 'audio' && !isAudio) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: 'Only WebM, OGG, or M4A audio recordings are permitted.',
    };
  }

  const slice = file.slice(0, 64);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const magicCheck = verifyMagicBytes(bytes, ext, file.type || '');
  if (!magicCheck.valid) {
    return {
      ok: false,
      sanitizedName,
      detectedKind: 'unknown',
      error: magicCheck.reason || 'File failed security signature verification.',
    };
  }

  const detectedKind: UploadValidationResult['detectedKind'] = isImage
    ? 'image'
    : ext === 'pdf'
      ? 'pdf'
      : isDoc
        ? 'excel'
        : isAudio
          ? 'audio'
          : 'unknown';

  return {
    ok: true,
    sanitizedName,
    detectedKind,
  };
}

/**
 * Validates and normalizes user-supplied URLs, strictly permitting only HTTP(S) protocols.
 * Rejects javascript:, data:, vbscript:, file:, and malformed schemes.
 */
export function sanitizeSafeExternalUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || /[\x00-\x1f\x7f\s]/.test(trimmed.replace(/^https?:\/\//i, ''))) {
    // Allow spaces only before trim; reject embedded control chars or whitespace inside scheme/host
  }
  const clean = trimmed.replace(/[\x00-\x1f\x7f]/g, '');
  if (!clean) return '';

  // Reject explicit dangerous or non-http(s) schemes
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) && !/^https?:\/\//i.test(clean)) {
    return '';
  }

  const candidate = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (!parsed.hostname || parsed.hostname.length > 253) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Checks whether a data: URL has a safe non-executable MIME type before image/download rendering.
 */
export function isSafeDownloadDataUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:')) return true;
  if (!url.startsWith('data:')) return false;
  const header = url.slice(5, 96).toLowerCase();
  return SAFE_DOWNLOAD_DATA_MIMES.some((mime) => header.startsWith(`${mime};`) || header.startsWith(`${mime},`));
}

/**
 * In-memory sliding-window anti-bot / anti-flood rate limiter.
 */
export class ActionRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  checkAndRecord(
    key: string,
    maxActions: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): { allowed: boolean; retryAfterMs: number } {
    const prev = (this.timestamps.get(key) || []).filter((ts) => nowMs - ts < windowMs);
    if (prev.length >= maxActions) {
      const oldest = prev[0];
      const retryAfterMs = Math.max(250, windowMs - (nowMs - oldest));
      this.timestamps.set(key, prev);
      return { allowed: false, retryAfterMs };
    }
    prev.push(nowMs);
    this.timestamps.set(key, prev);
    return { allowed: true, retryAfterMs: 0 };
  }

  reset(key: string): void {
    this.timestamps.delete(key);
  }
}
