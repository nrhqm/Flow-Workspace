import { formatFileSize } from './workspaceLogic';
import { isSafeDownloadDataUrl, sanitizeFilename } from './security';

export interface ConvertedWebpResult {
  webpDataUrl: string;
  originalMimeType: string;
  originalWidth: number;
  originalHeight: number;
  sizeLabel: string;
}

/**
 * Converts an uploaded JPG/PNG image to a sharp, lightweight WebP data URL
 * while recording original dimensions and MIME type so downloads restore the original format.
 */
export async function convertImageFileToWebp(file: File): Promise<ConvertedWebpResult> {
  const originalMimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image file.'));
      el.src = objectUrl;
    });

    const originalWidth = img.naturalWidth || 800;
    const originalHeight = img.naturalHeight || 800;

    // Keep sharp preview capped at 1280px max edge so Firestore document stays compact
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(originalWidth, originalHeight));
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const webpDataUrl = canvas.toDataURL('image/webp', 0.86);
    const approxBytes = Math.round((webpDataUrl.length * 3) / 4);

    return {
      webpDataUrl,
      originalMimeType,
      originalWidth,
      originalHeight,
      sizeLabel: formatFileSize(approxBytes),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Restores a stored WebP image back to its original dimensions and format (JPG/PNG)
 * and triggers a clean browser file download.
 */
export async function downloadImageInOriginalFormat(options: {
  srcUrl: string;
  fileName: string;
  originalMimeType?: string;
  originalWidth?: number;
  originalHeight?: number;
}): Promise<void> {
  const targetMime = options.originalMimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const ext = targetMime === 'image/png' ? 'png' : 'jpg';
  const baseName = sanitizeFilename(options.fileName).replace(/\.[^.]+$/, '');
  const downloadName = `${baseName}.${ext}`;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to process image download.'));
      el.src = options.srcUrl;
    });

    const width = options.originalWidth || img.naturalWidth || 1024;
    const height = options.originalHeight || img.naturalHeight || 1024;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);
      const restoredDataUrl = canvas.toDataURL(targetMime, 0.94);
      triggerAnchorDownload(restoredDataUrl, downloadName);
      return;
    }
  } catch {
    // Fallback to direct download if image cannot be drawn to canvas
  }
  if (isSafeDownloadDataUrl(options.srcUrl) || options.srcUrl.startsWith('/') || options.srcUrl.startsWith('https://')) {
    triggerAnchorDownload(options.srcUrl, downloadName);
  }
}

export function triggerAnchorDownload(href: string, filename: string): void {
  const safeName = sanitizeFilename(filename);
  const a = document.createElement('a');
  a.href = href;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadDocumentBlob(filename: string, url: string): void {
  const safeName = sanitizeFilename(filename);
  if (isSafeDownloadDataUrl(url)) {
    triggerAnchorDownload(url, safeName);
    return;
  }
  const content = `Flow Workspace Attachment\nFile: ${safeName}\nExported: ${new Date().toISOString()}\n`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  triggerAnchorDownload(blobUrl, safeName);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}
