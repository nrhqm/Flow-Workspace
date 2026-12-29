interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface Env {
  FCM_PROJECT_ID?: string;
  ALLOWED_ORIGINS?: string;
  FCM_TOKENS: KVNamespaceLike;
  FIREBASE_SERVICE_ACCOUNT: string; // JSON string secret via `wrangler secret put FIREBASE_SERVICE_ACCOUNT`
  FIREBASE_WEB_API_KEY: string; // Firebase Web API Key (auth project) via `wrangler secret put FIREBASE_WEB_API_KEY`
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id?: string;
}

interface RegisterTokenBody {
  action: 'register';
  token: string;
  platform?: string;
}

interface PushSendBody {
  action?: 'send';
  recipientUids: string[];
  title: string;
  body: string;
  kind?: string;
  targetView?: string;
  taskId?: string;
  taskDate?: string;
  chatId?: string;
}

type WorkerRequestBody = RegisterTokenBody | PushSendBody;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

let cachedToken: { token: string; expiresAtMs: number } | null = null;

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 60_000) {
    return cachedToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsignedJwt)
  );
  const jwt = `${unsignedJwt}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed: ${tokenRes.status}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedToken = {
    token: tokenJson.access_token,
    expiresAtMs: Date.now() + (tokenJson.expires_in || 3600) * 1000,
  };
  return tokenJson.access_token;
}

async function verifyFirebaseCaller(idToken: string, apiKey: string): Promise<string | null> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { users?: Array<{ localId?: string }> };
  return data.users?.[0]?.localId || null;
}

function buildCorsHeaders(origin: string | null, allowedRaw?: string): Record<string, string> {
  const allowed = (allowedRaw || 'https://myflowspace.pages.dev')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    origin && (allowed.includes(origin) || origin.startsWith('http://localhost'))
      ? origin
      : allowed[0] || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = buildCorsHeaders(request.headers.get('Origin'), env.ALLOWED_ORIGINS);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return new Response(JSON.stringify({ error: 'Missing Bearer token' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const callerUid = await verifyFirebaseCaller(idToken, env.FIREBASE_WEB_API_KEY);
    if (!callerUid) {
      return new Response(JSON.stringify({ error: 'Invalid Firebase session' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const body = (await request.json()) as WorkerRequestBody;

    if (body.action === 'register') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!token) {
        return new Response(JSON.stringify({ error: 'Missing token' }), {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      await env.FCM_TOKENS.put(
        `fcm:${callerUid}`,
        JSON.stringify({
          token,
          platform: body.platform || 'android',
          updatedAt: Date.now(),
        })
      );
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const recipients = Array.from(
      new Set((body.recipientUids || []).filter((uid) => typeof uid === 'string' && uid !== callerUid))
    ).slice(0, 50);

    if (recipients.length === 0 || !body.title || !body.body) {
      return new Response(JSON.stringify({ sent: 0 }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
    const fcmProjectId = env.FCM_PROJECT_ID || sa.project_id || 'flow-workspace-push';
    const accessToken = await getGoogleAccessToken(sa);

    let sent = 0;
    const errors: string[] = [];
    await Promise.all(
      recipients.map(async (uid) => {
        const storedRaw = await env.FCM_TOKENS.get(`fcm:${uid}`);
        if (!storedRaw) {
          errors.push(`no_token:${uid}`);
          return;
        }
        let fcmToken = '';
        try {
          const parsed = JSON.parse(storedRaw) as { token?: string };
          fcmToken = parsed.token || '';
        } catch {
          fcmToken = storedRaw;
        }
        if (!fcmToken) {
          errors.push(`empty_token:${uid}`);
          return;
        }

        const fcmRes = await fetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcmProjectId)}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: fcmToken,
                notification: {
                  title: body.title.slice(0, 120),
                  body: body.body.slice(0, 240),
                },
                android: {
                  priority: 'HIGH',
                  notification: {
                    channel_id: 'flow_workspace_alerts',
                    icon: 'ic_stat_flow',
                    color: '#435DF9',
                    sound: 'default',
                  },
                },
                data: {
                  kind: body.kind || '',
                  targetView: body.targetView || 'schedule',
                  taskId: body.taskId || '',
                  taskDate: body.taskDate || '',
                  chatId: body.chatId || '',
                },
              },
            }),
          }
        );
        if (fcmRes.ok) {
          sent += 1;
        } else {
          const errText = await fcmRes.text().catch(() => String(fcmRes.status));
          console.error(`FCM send failed for ${uid}: ${fcmRes.status} ${errText}`);
          let detail = errText;
          try {
            const parsed = JSON.parse(errText) as {
              error?: { message?: string; details?: Array<{ errorCode?: string }> };
            };
            const code = parsed.error?.details?.[0]?.errorCode || '';
            const msg = parsed.error?.message || '';
            detail = [code, msg].filter(Boolean).join(': ') || errText;
          } catch {
            // keep raw text
          }
          errors.push(`fcm_${fcmRes.status}:${uid}:${detail.slice(0, 180)}`);
        }
      })
    );

    return new Response(JSON.stringify({ sent, errors }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  },
};
