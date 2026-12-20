#!/usr/bin/env bash
set -euo pipefail

export PUPPETEER_SKIP_DOWNLOAD=true
export PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true

echo "==> Installing dependencies..."
npm install --no-audit --no-fund --legacy-peer-deps

echo "==> Building RelayDesk web bundle for Android..."
npx vite build

echo "==> Installing Capacitor Android packages (--no-save)..."
npm install --no-save --no-audit --no-fund --legacy-peer-deps @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0

echo "==> Preparing Android project..."
if [ ! -d "android" ]; then
  npx cap add android
fi
npx cap sync android

echo "==> Compiling debug APK via Gradle..."
cd android
chmod +x gradlew
./gradlew assembleDebug --no-daemon

cp app/build/outputs/apk/debug/app-debug.apk ../RelayDesk-debug.apk
echo "==> Done! APK saved to: ./RelayDesk-debug.apk"
