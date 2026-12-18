# RelayDesk — Local WhatsApp Automation (Desktop & Android)

RelayDesk is a 100% local-first WhatsApp automation workspace powered by **Electron**, **whatsapp-web.js**, **atomic JSON storage**, and **node-cron**, with **Android PWA / Capacitor** companion support.

## Features
- **Persistent WhatsApp Login**: QR code pairing with `LocalAuth` session persistence, automatic reconnection, and concurrent-reconnect locking.
- **Contact Sync & Deduplication**: Syncs WhatsApp contacts into local JSON storage, normalizes numbers, deduplicates by normalized E.164 phone number, and preserves existing tags, notes, and manual edits.
- **Smart Phone Normalization**:
  - Configurable default country code.
  - Right-to-left country code detection (last 10 digits = national number, preceding digits = country code).
  - Preserves explicit international numbers (`+` or `00`) and applies default country code only when missing.
  - Bulk paste parser with live previews, duplicate counts, invalid number diagnostics, and inline manual country code correction.
- **Groups & Templates**: Full CRUD for groups (with modal member add/edit/remove) and reusable `{{name}}` / `{{phone}}` templates.
- **Automation Scheduler & Instant Send**: `node-cron` scheduling (one-time, daily, weekly, or custom cron expressions), media attachments, live send progress, minimum 2s delay (default 4–7s jitter), 3 retries with exponential backoff, and filterable delivery logs.
- **Cross-Platform & Clean Export**: Supports Windows, macOS, Linux (Electron), Android (PWA installable + Capacitor APK), and one-click clean ZIP export excluding `node_modules`, session credentials, and private user data.

## Quick Start (Web / Dev Server)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

## Electron Desktop (Windows / macOS / Linux)
Install Electron locally on your desktop machine (excluded from the minimal web package to avoid heavy binary downloads on servers):
```bash
npm install --save-dev electron electron-builder
npm run build
npx electron electron/main.cjs
```
WhatsApp credentials and JSON storage are stored securely inside your OS user data directory (`app.getPath('userData')/relaydesk-data`).

## Android App (PWA or Capacitor APK)
1. **Installable Android PWA**: Open the local LAN URL shown in Settings (`http://<your-desktop-ip>:3000`) on Android Chrome and tap **Install App** (or use the in-app **Install App** button).
2. **Capacitor Android APK**:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
Set your Desktop RelayDesk Engine URL inside **Settings → Android Companion Mode** to trigger and monitor jobs remotely over your local Wi-Fi network.

### Automated Cloud APK Build (GitHub Actions)
After pushing the repository to GitHub, open **Actions → New workflow → set up a workflow yourself** in your GitHub repository (`ayushi-codes/WhatsappAutomator`) and paste:

```yaml
name: Build Android APK
on:
  push:
    branches: [main, master]
  workflow_dispatch:
permissions:
  contents: write
jobs:
  build-android-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'
      - run: npm install --ignore-scripts && npx vite build
      - run: |
          npm install --no-save @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0
          rm -rf android && npx cap add android && npx cap sync android
          cd android && chmod +x gradlew && ./gradlew assembleDebug
          cp app/build/outputs/apk/debug/app-debug.apk ../RelayDesk-debug.apk
      - uses: softprops/action-gh-release@v2
        with:
          tag_name: latest-apk
          name: RelayDesk Android APK (Latest)
          make_latest: true
          files: RelayDesk-debug.apk
```
Then run the workflow once to download `RelayDesk-debug.apk` from your repository's **Releases** page.

