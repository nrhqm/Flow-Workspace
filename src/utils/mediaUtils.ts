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
  const originalMimeType =
    file.type === 'image/png'
      ? 'image/png'
      : file.type === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';

  // Read via FileReader.readAsDataURL to avoid Android WebView content:// blob URL races
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  if (!rawDataUrl) {
    throw new Error('Empty image data.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image file.'));
    el.src = rawDataUrl;
  });
  if (typeof img.decode === 'function') {
    await img.decode().catch(() => {});
  }

  const originalWidth = img.naturalWidth || 800;
  const originalHeight = img.naturalHeight || 800;

  // Keep small images/screenshots (<= 180 KB) untouched to preserve crispness and avoid blank canvas issues
  if (file.size <= 180 * 1024 && rawDataUrl.startsWith('data:image/')) {
    return {
      webpDataUrl: rawDataUrl,
      originalMimeType,
      originalWidth,
      originalHeight,
      sizeLabel: formatFileSize(file.size),
    };
  }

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
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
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

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (!dataUrl.startsWith('data:') || commaIdx < 0) return null;
    const header = dataUrl.slice(5, commaIdx);
    const mimeType = header.split(';')[0] || 'application/octet-stream';
    const base64 = dataUrl.slice(commaIdx + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: mimeType }), mimeType };
  } catch {
    return null;
  }
}

export function triggerAnchorDownload(href: string, filename: string): void {
  const safeName = sanitizeFilename(filename);

  // Use native Android MediaStore bridge inside APK WebView where <a download> is ignored
  const nativeBridge = (
    window as unknown as {
      FlowNative?: {
        saveDownloadFile?: (filename: string, mimeType: string, dataUrlOrBase64: string) => boolean;
      };
    }
  ).FlowNative;

  if (href.startsWith('data:') && typeof nativeBridge?.saveDownloadFile === 'function') {
    const commaIdx = href.indexOf(',');
    const mimeType =
      commaIdx > 5 ? href.slice(5, commaIdx).split(';')[0] || 'application/octet-stream' : 'application/octet-stream';
    if (nativeBridge.saveDownloadFile(safeName, mimeType, href)) {
      return;
    }
  }
  if (href.startsWith('blob:') && typeof nativeBridge?.saveDownloadFile === 'function') {
    void fetch(href)
      .then((res) => res.blob())
      .then((blob) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            nativeBridge.saveDownloadFile?.(safeName, blob.type || 'application/octet-stream', reader.result);
          }
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {});
    return;
  }

  let targetHref = href;
  let objectUrlToRevoke: string | null = null;
  if (href.startsWith('data:')) {
    const converted = dataUrlToBlob(href);
    if (converted) {
      objectUrlToRevoke = URL.createObjectURL(converted.blob);
      targetHref = objectUrlToRevoke;
    }
  }

  const a = document.createElement('a');
  a.href = targetHref;
  a.download = safeName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  if (objectUrlToRevoke) {
    setTimeout(() => URL.revokeObjectURL(objectUrlToRevoke!), 5000);
  }
}

export function downloadDocumentBlob(filename: string, url: string): void {
  const safeName = sanitizeFilename(filename);
  if (isSafeDownloadDataUrl(url) || url.startsWith('https://')) {
    triggerAnchorDownload(url, safeName);
    return;
  }
  const content = `Flow Workspace Attachment\nFile: ${safeName}\nExported: ${new Date().toISOString()}\n`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  triggerAnchorDownload(blobUrl, safeName);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}
