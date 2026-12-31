import { Capacitor } from '@capacitor/core';

export const CURRENT_APP_VERSION = '1.1.0';
const REMOTE_VERSION_URL = 'https://myflowspace.pages.dev/version.json';

export interface RemoteVersionInfo {
  version: string;
  apkUrl: string;
  notes?: string;
}

export interface ApkUpdateProgressDetail {
  status: 'downloading' | 'installing' | 'permission' | 'error';
  progress: number;
  message?: string;
}

export function isNewerVersion(remote: string, current: string = CURRENT_APP_VERSION): boolean {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const r = parse(remote);
  const c = parse(current);
  const len = Math.max(r.length, c.length);
  for (let i = 0; i < len; i += 1) {
    const rv = r[i] ?? 0;
    const cv = c[i] ?? 0;
    if (rv > cv) return true;
    if (rv < cv) return false;
  }
  return false;
}

export async function checkForAppUpdate(): Promise<RemoteVersionInfo | null> {
  try {
    const res = await fetch(`${REMOTE_VERSION_URL}?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RemoteVersionInfo>;
    if (!data.version || !isNewerVersion(data.version, CURRENT_APP_VERSION)) {
      return null;
    }
    return {
      version: data.version,
      apkUrl:
        data.apkUrl ||
        'https://github.com/nrhqm/Flow-Workspace/releases/latest/download/FlowWorkspace.apk',
      notes: data.notes,
    };
  } catch {
    return null;
  }
}

export function triggerNativeApkUpdate(apkUrl: string): boolean {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  const bridge = (
    window as unknown as {
      FlowNative?: { downloadAndInstallApk?: (url: string) => boolean };
    }
  ).FlowNative;
  if (typeof bridge?.downloadAndInstallApk !== 'function') {
    return false;
  }
  return Boolean(bridge.downloadAndInstallApk(apkUrl));
}
