# Flow Workspace Push Worker

Cloudflare Worker for relaying background Android FCM push notifications without needing Firebase Blaze Cloud Functions.
Auth/Firestore remain on `firm-perigee-9tpdm`, while FCM tokens are stored in Cloudflare KV (`FCM_TOKENS`) and pushes are sent via the `flow-workspace-push` Firebase project.

## Setup (once)

```powershell
cd cloudflare-worker
npm install
npx wrangler login
npx wrangler kv namespace create FCM_TOKENS
```

Copy the returned `id` into `wrangler.toml` under `[[kv_namespaces]]`, then set secrets and deploy:

```powershell
npx wrangler secret put FIREBASE_WEB_API_KEY
Get-Content "C:\path\to\service-account.json" -Raw | npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
npx wrangler deploy
```

Set the deployed Worker URL as `VITE_PUSH_WORKER_URL` in GitHub Actions Variables (and `.env.local` for web builds).
