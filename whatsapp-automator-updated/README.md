# WhatsApp Automator

A fully local WhatsApp desktop automation app built with **Electron** + **whatsapp-web.js**.

No cloud, no paid APIs. Everything runs on your machine.

---

## Features

| Feature | Details |
|---------|---------|
| **Contacts** | Add / edit / delete / bulk-delete; searchable by name, phone, tag |
| **Groups** | Create with pasted bulk numbers; inline number editing; live parse counter |
| **Templates** | Create / edit / delete message templates |
| **Schedule** | Set date+time, pick contacts / group / raw numbers, template or custom message, optional media, custom delay |
| **Send Now** | Immediate single or bulk send with same recipient options |
| **Logs** | Full filterable history (phone, status, date range) |
| **Multi-country** | Configurable default country code; accepts `+international`, `00xx`, local `0-prefix`, or bare format |
| **Auto-reconnect** | Reconnects on disconnect; guards against concurrent restarts; detects detached-frame Puppeteer errors |

---

## Requirements

- **Node.js 18+**  
- **npm** or **yarn**  
- Internet connection on first run (Chromium download via Puppeteer)

---

## Install & Run

```bash
cd whatsapp-automator
npm install          # downloads Electron + whatsapp-web.js + Chromium (~300 MB first run)
npm start
```

On first launch a QR code will appear. Scan it with WhatsApp (Linked Devices → Link a Device). Session is persisted — you won't need to scan again unless you log out.

---

## Data storage

All data is saved in JSON files inside your OS user-data folder:

| OS | Location |
|----|----------|
| Windows | `%APPDATA%\whatsapp-automator\data\` |
| macOS | `~/Library/Application Support/whatsapp-automator/data/` |
| Linux | `~/.config/whatsapp-automator/data/` |

Files: `contacts.json`, `groups.json`, `templates.json`, `scheduled.json`, `logs.json`, `settings.json`

---

## Safety defaults

- **Minimum 2 s** between sends (enforced in code)
- **Default 4–7 s** random jitter
- **3 retries** with 1.5 s / 3 s / 6 s exponential backoff
- Scheduler tick every 30 s; locks against concurrent runs
- `processing` items reset to `pending` on app restart (crash recovery)

---

## Phone number formats accepted

| Input | With CC=91 | Result |
|-------|-----------|--------|
| `+919876543210` | — | `919876543210` |
| `00919876543210` | — | `919876543210` |
| `09876543210` | 91 | `919876543210` |
| `9876543210` | 91 | `919876543210` |

---

## Architecture

```
main.js          — Electron main; IPC handlers; service wiring
preload.js       — contextBridge (secure renderer ↔ main bridge)
src/
  store.js       — JSON file CRUD for all entities
  whatsapp.js    — WAClient (LocalAuth, events, auto-reconnect)
  sender.js      — bulkSend with retry + backoff + logging
  scheduler.js   — node-cron every 30 s; processes pending queue
  phoneUtils.js  — normalizePhone, parseBulkNumbers
renderer/
  index.html     — Single-page app shell
  styles.css     — Dark theme
  app.js         — All UI logic (no framework)
```

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| QR never appears | Check firewall / VPN; ensure Chromium downloaded |
| "WhatsApp not connected" on send | Wait for QR scan or click Reconnect |
| `Error: spawn ENOENT` | Delete `.wwebjs_auth` folder in userData and re-scan |
| Puppeteer download fails | Set `PUPPETEER_SKIP_DOWNLOAD=false` and retry |
