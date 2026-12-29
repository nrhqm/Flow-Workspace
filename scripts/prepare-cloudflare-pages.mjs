import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const outDir = path.join(rootDir, 'cloudflare-pages');

if (!fs.existsSync(distDir)) {
  console.error('Missing dist directory. Run `npm run build` first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(distDir, outDir, { recursive: true, force: true });

// Remove any non-production attachment artifacts if present
const attachmentDir = path.join(outDir, 'assets', 'aistudio');
if (fs.existsSync(attachmentDir)) {
  fs.rmSync(attachmentDir, { recursive: true, force: true });
}

// Verify essential Cloudflare Pages & PWA deliverables exist
const requiredFiles = ['index.html', '_headers', 'manifest.webmanifest', 'sw.js'];
for (const file of requiredFiles) {
  if (!fs.existsSync(path.join(outDir, file))) {
    console.error(`Missing required deployment file in cloudflare-pages/: ${file}`);
    process.exit(1);
  }
}

console.log('Ready-to-deploy Cloudflare Pages folder generated at ./cloudflare-pages');
