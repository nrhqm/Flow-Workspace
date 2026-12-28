import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const resDir = path.join(appMainDir, 'res');
const sourceResDir = path.join(rootDir, 'android-assets', 'res');

if (!fs.existsSync(appMainDir)) {
  console.error('Android project directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Copy generated brand mipmap icons (legacy, round, and adaptive foreground)
if (fs.existsSync(sourceResDir)) {
  const entries = fs.readdirSync(sourceResDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const srcSub = path.join(sourceResDir, entry.name);
    const dstSub = path.join(resDir, entry.name);
    fs.mkdirSync(dstSub, { recursive: true });
    for (const file of fs.readdirSync(srcSub)) {
      fs.copyFileSync(path.join(srcSub, file), path.join(dstSub, file));
    }
  }
}

// 2. Ensure white adaptive launcher background matching custom logo
const valuesDir = path.join(resDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.writeFileSync(
  path.join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#FFFFFF</color>
</resources>
`
);

// Ensure mipmap-anydpi-v26 adaptive icon XML points cleanly to foreground + white background
const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
fs.mkdirSync(anydpiDir, { recursive: true });
const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml);
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml);

// 3. Configure strings.xml app name
const stringsPath = path.join(valuesDir, 'strings.xml');
fs.writeFileSync(
  stringsPath,
  `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">Flow Workspace</string>
    <string name="title_activity_main">Flow Workspace</string>
    <string name="package_name">com.eightstudio.flowworkspace</string>
    <string name="custom_url_scheme">com.eightstudio.flowworkspace</string>
</resources>
`
);

// 4. Harden AndroidManifest.xml & add microphone/network permissions for Voice Notes
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />',
    '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
  ];

  for (const perm of requiredPermissions) {
    const nameMatch = perm.match(/android:name="([^"]+)"/);
    if (nameMatch && !manifest.includes(nameMatch[1])) {
      manifest = manifest.replace('</manifest>', `    ${perm}\n</manifest>`);
    }
  }

  if (!manifest.includes('android.hardware.microphone')) {
    manifest = manifest.replace(
      '</manifest>',
      `    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>`
    );
  }

  manifest = manifest
    .replace(/android:allowBackup="true"/g, 'android:allowBackup="false"')
    .replace(/android:usesCleartextTraffic="true"/g, 'android:usesCleartextTraffic="false"');

  if (!manifest.includes('android:allowBackup=')) {
    manifest = manifest.replace('<application', '<application\n        android:allowBackup="false"');
  }
  if (!manifest.includes('android:usesCleartextTraffic=')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="false"'
    );
  }

  fs.writeFileSync(manifestPath, manifest);
}

// 5. Enhance MainActivity.java for WebView microphone capture, Google Sign-In UA, and back-button handling
const mainActivityPath = path.join(
  appMainDir,
  'java',
  'com',
  'eightstudio',
  'flowworkspace',
  'MainActivity.java'
);

fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });
fs.writeFileSync(
  mainActivityPath,
  `package com.eightstudio.flowworkspace;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            String ua = settings.getUserAgentString();
            if (ua != null) {
                settings.setUserAgentString(ua.replace("; wv)", ")").replace(" wv ", " "));
            }
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null && bridge.getWebView().canGoBack()) {
                    bridge.getWebView().goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }
}
`
);

console.log('Android APK configuration, brand icons, permissions, and MainActivity applied.');
