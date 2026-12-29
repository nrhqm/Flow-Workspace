# Flow Workspace Push Relay (Cloudflare Worker — FCM HTTP v1)

Worker ini mengirim notifikasi **FCM Push** ke perangkat Android penerima **meskipun aplikasi sedang ditutup total (di-swipe dari Recent Apps)** tanpa memerlukan paket Firebase Blaze/Cloud Functions.

## Langkah Deploy (Sekali Saja)

1. **Unduh `google-services.json` dari Firebase Console**:
   - Buka **Firebase Console → `firm-perigee-9tpdm` → Project Settings → Your Apps → Android (`com.eightstudio.flowworkspace`)**.
   - Klik **`google-services.json`** untuk mengunduh, lalu simpan ke `FIREBASE_GOOGLE_SERVICES_JSON` (GitHub Actions secret) atau taruh di root proyek saat build lokal.
2. **Buat Service Account Key di Firebase Console**:
   - Buka **Project Settings → Service accounts → Generate new private key**, lalu simpan file `.json`-nya.
3. **Deploy Cloudflare Worker**:
   ```bash
   cd cloudflare-worker
   npm install
   npx wrangler login
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   # tempel seluruh isi file JSON Service Account
   npx wrangler secret put FIREBASE_WEB_API_KEY       # masukkan apiKey dari firebase-applet-config.json
   npx wrangler deploy
   ```
4. **Hubungkan URL Worker ke Aplikasi**:
   - Salin URL Worker hasil deploy (mis. `https://flow-workspace-push.<subdomain>.workers.dev`).
   - Tambahkan ke environment build Vite (`VITE_PUSH_WORKER_URL=https://...`) atau GitHub Actions variable `VITE_PUSH_WORKER_URL`, lalu rebuild APK & Cloudflare Pages.
