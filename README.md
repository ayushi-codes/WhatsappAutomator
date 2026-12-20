# RelayDesk — Website, Desktop Engine & Android Mobile App (APK)

RelayDesk ships **two complementary experiences** from a single codebase:

1. **Website & Desktop Engine** (`Express` + `whatsapp-web.js` + `node-cron` + optional `Electron`) — full WhatsApp Web automation, live QR/phone-code pairing, WhatsApp group sync, media attachments, randomized delays, retries, and background cron scheduling.
2. **Android Mobile App (APK)** (`Capacitor` + responsive mobile bottom navigation + offline `localStorage` engine) — works **Standalone On-Device** (no server required; manages contacts, right-to-left country normalization, regional groups, templates, logs, and one-tap `wa.me` direct WhatsApp handoff) **OR** in **Connected Engine Mode** (scans the Website/Desktop QR code or accepts its URL to unlock full bulk sending, group syncing, and background schedules).

---

## Deliverable 1: Website & Desktop Engine

### Run the Website
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. Use the **Mobile & APK** tab to display a scannable pairing QR code and local Wi-Fi URLs for your phone.

### Production Web Build
```bash
npm run build
npm start
```

### Electron Desktop (Windows / macOS / Linux)
```bash
npm install --save-dev electron electron-builder
npm run build
npx electron electron/main.cjs
```
WhatsApp credentials and JSON storage are kept outside the repository in your OS user directory (`~/.relaydesk-data` for web/CLI, or `app.getPath('userData')/relaydesk-data` for Electron).

---

## Deliverable 2: Android Mobile App (APK)

### Option A: Automated Cloud APK Build (Recommended — GitHub Actions)
1. In the GitHub repo [`ayushi-codes/WhatsappAutomator`](https://github.com/ayushi-codes/WhatsappAutomator), open **Mobile & APK** inside RelayDesk and click **Copy Workflow YAML**.
2. Open [`.github/workflows/build-apk.yml`](https://github.com/ayushi-codes/WhatsappAutomator/new/main?filename=.github/workflows/build-apk.yml), paste the YAML, and commit to `main`.
3. Once the GitHub Action finishes (~3 minutes), download the compiled APK from:
   `https://github.com/ayushi-codes/WhatsappAutomator/releases/latest/download/RelayDesk-debug.apk`

### Option B: Build APK Locally
Requires **Node 22**, **Java 21**, and the **Android SDK**:
- **macOS / Linux**: `bash scripts/build-apk.sh`
- **Windows**: `scripts\build-apk.bat`
- Or via npm scripts: `npm run android:prepare && npm run android:apk`

The compiled APK is saved to `./RelayDesk-debug.apk`.

### Using the APK
- **Standalone On-Device Mode** (default when no engine URL is set): Save contacts, organize regional groups, reuse message templates, and dispatch via the one-tap **Direct WhatsApp Queue** (`wa.me` handoff). All data persists locally on the phone.
- **Connected Engine Mode**: Open **Mobile & APK → Link APK to Your Website / Desktop Engine** and enter your live Website URL or local Wi-Fi URL (or scan the pairing QR code on the website).
