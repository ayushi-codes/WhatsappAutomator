import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  Terminal,
} from 'lucide-react';
import {
  api,
  getRemoteEngineUrl,
  isElectronEnv,
  setRemoteEngineUrl,
  setStandaloneMobileMode,
  type MobilePairingInfo,
} from '../lib/api.ts';
import { PWAInstallButton } from '../lib/usePWAInstall.tsx';

export const GITHUB_REPO_URL = 'https://github.com/ayushi-codes/WhatsappAutomator';
export const GITHUB_APK_DOWNLOAD_URL = `${GITHUB_REPO_URL}/releases/latest/download/RelayDesk-debug.apk`;
export const GITHUB_NEW_WORKFLOW_URL = `${GITHUB_REPO_URL}/new/main?filename=.github/workflows/build-apk.yml`;

export const APK_WORKFLOW_YAML = `name: Build Android APK

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-android-apk:
    runs-on: ubuntu-latest
    env:
      PUPPETEER_SKIP_DOWNLOAD: 'true'
      PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: 'true'
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'
      - name: Install dependencies & build web assets
        run: npm install --no-audit --no-fund --legacy-peer-deps && npx vite build
      - name: Generate Android project & compile APK
        run: |
          npm install --no-save --no-audit --no-fund --legacy-peer-deps @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0
          rm -rf android
          npx cap add android
          npx cap sync android
          cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon
          cp app/build/outputs/apk/debug/app-debug.apk ../RelayDesk-debug.apk
      - name: Upload APK workflow artifact
        uses: actions/upload-artifact@v4
        with:
          name: RelayDesk-debug-apk
          path: RelayDesk-debug.apk
      - name: Publish APK to GitHub Releases
        uses: softprops/action-gh-release@v2
        with:
          tag_name: latest-apk
          name: RelayDesk Android APK (Latest)
          make_latest: true
          files: RelayDesk-debug.apk
`;

interface MobileAppViewProps {
  isStandaloneMobile: boolean;
  lanAddresses: string[];
  serverPort: number;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const MobileAppView: React.FC<MobileAppViewProps> = ({
  isStandaloneMobile,
  lanAddresses,
  serverPort,
  onNotify,
}) => {
  const [pairing, setPairing] = useState<MobilePairingInfo | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState(getRemoteEngineUrl());
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedYaml, setCopiedYaml] = useState(false);

  const loadPairing = async () => {
    if (isStandaloneMobile) return;
    setLoadingQr(true);
    try {
      const info = await api.getMobilePairingInfo();
      setPairing(info);
    } catch {
      // ignore if offline
    } finally {
      setLoadingQr(false);
    }
  };

  useEffect(() => {
    void loadPairing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStandaloneMobile]);

  const activeWebsiteUrl =
    pairing?.primaryUrl ||
    (typeof window !== 'undefined' && !window.location.origin.startsWith('capacitor:')
      ? window.location.origin
      : '');

  const handleCopy = async (text: string, type: 'url' | 'yaml') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
        onNotify('success', 'Engine URL copied');
      } else {
        setCopiedYaml(true);
        setTimeout(() => setCopiedYaml(false), 2000);
        onNotify('success', 'GitHub APK workflow YAML copied');
      }
    } catch {
      onNotify('error', 'Clipboard access blocked — copy manually.');
    }
  };

  const handleConnectRemote = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remoteUrl.trim().replace(/\/+$/, '');
    if (!clean || !/^https?:\/\//i.test(clean)) {
      onNotify('error', 'Enter a valid http:// or https:// Website/Desktop URL.');
      return;
    }
    setRemoteEngineUrl(clean);
    window.location.reload();
  };

  const handleSwitchStandalone = () => {
    setStandaloneMobileMode(true);
    window.location.reload();
  };

  const handleResetDefault = () => {
    setStandaloneMobileMode(false);
    setRemoteEngineUrl('');
    window.location.reload();
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-6 sm:px-6 sm:py-8 space-y-8 pb-24 lg:pb-10">
      {/* Header Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 border border-[#1E242E] rounded-md divide-y md:divide-y-0 md:divide-x divide-[#1E242E] bg-[#0F1217]">
        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Globe className="h-4 w-4 text-emerald-400" />
              Website & Desktop Engine
            </span>
            <span className="font-mono text-[11px] text-emerald-400">
              {isStandaloneMobile ? 'Optional link' : 'Active'}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Runs the full WhatsApp Web automation engine, QR/phone pairing, group syncing, media attachments, and background cron scheduling.
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Smartphone className="h-4 w-4 text-sky-400" />
              Android Mobile App (APK)
            </span>
            <span className="font-mono text-[11px] text-sky-400">
              {isStandaloneMobile ? 'On-device mode' : 'Companion ready'}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Works standalone on your phone (on-device contacts, groups, templates & direct WhatsApp handoff) or links to your Website/Desktop engine for bulk automation.
          </p>
        </div>
      </div>

      {/* Section 1: Android APK Download & Build */}
      <section className="border-t border-[#1E242E] pt-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="text-sm font-semibold text-slate-100">
              1. Get the Android Mobile App (APK)
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              The Capacitor Android APK config is ready in this project (<code className="text-slate-300">capacitor.config.json</code>). Download the compiled APK from GitHub Releases or install instantly as a mobile web app.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton compact />
            <a
              href={GITHUB_APK_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download APK (Releases)
            </a>
          </div>
        </div>

        <div className="border-y border-[#1E242E] divide-y divide-[#181D26] text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <div className="font-medium text-slate-200">Step A · Enable automatic APK builds on GitHub</div>
              <div className="text-slate-500 mt-0.5">
                Copy the workflow YAML, paste it into <code className="text-slate-300">.github/workflows/build-apk.yml</code>, and commit once.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy(APK_WORKFLOW_YAML, 'yaml')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                {copiedYaml ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedYaml ? 'Copied YAML' : 'Copy Workflow YAML'}
              </button>
              <a
                href={GITHUB_NEW_WORKFLOW_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open GitHub Workflow
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <div className="font-medium text-slate-200">Step B · Build APK locally on your computer (optional)</div>
              <div className="font-mono text-[11px] text-slate-400 mt-1">
                npm run android:prepare &amp;&amp; npm run android:apk
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <Terminal className="h-3.5 w-3.5" />
              Requires Java 21 + Android SDK
            </span>
          </div>
        </div>
      </section>

      {/* Section 2: Pair Phone APK / Browser with Website */}
      {!isStandaloneMobile && (
        <section className="border-t border-[#1E242E] pt-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-7 space-y-3">
            <h2 className="text-sm font-semibold text-slate-100">
              2. Open Website on Phone / Link APK
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Scan this QR code with your Android camera to open the live RelayDesk website immediately, or paste the URL below inside the APK to enable live QR pairing, group sync, and scheduled bulk sending.
            </p>

            {activeWebsiteUrl && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  value={activeWebsiteUrl}
                  aria-label="Website Engine URL"
                  className="flex-1 min-w-0 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-2 font-mono text-xs text-emerald-300"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy(activeWebsiteUrl, 'url')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer shrink-0"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy
                </button>
              </div>
            )}

            {lanAddresses.length > 0 && (
              <div className="space-y-1 pt-1 text-xs">
                <span className="text-slate-500">Local Wi-Fi addresses:</span>
                <div className="flex flex-wrap gap-3 font-mono text-slate-300 tabular-nums">
                  {lanAddresses.map((ip) => (
                    <span key={ip}>
                      http://{ip}:{serverPort}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="md:col-span-5 flex flex-col items-center justify-center rounded-md border border-[#1E242E] bg-[#0F1217] p-5">
            {loadingQr ? (
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400 my-16" />
            ) : pairing?.qrDataUrl ? (
              <>
                <div className="rounded-md bg-white p-2.5">
                  <img
                    src={pairing.qrDataUrl}
                    alt="Scan to open RelayDesk on Android"
                    className="h-44 w-44 object-contain"
                  />
                </div>
                <span className="mt-3 text-[11px] text-slate-400">
                  Scan on Android to launch or pair
                </span>
              </>
            ) : (
              <div className="text-center py-10 space-y-2">
                <QrCode className="h-8 w-8 text-slate-600 mx-auto" />
                <p className="text-xs text-slate-400">QR unavailable right now.</p>
                <button
                  type="button"
                  onClick={() => void loadPairing()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Section 3: Switch Mobile Mode (Connected Engine vs On-Device Standalone) */}
      {!isElectronEnv() && (
        <section className="border-t border-[#1E242E] pt-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              {isStandaloneMobile ? '2. Link APK to Your Website / Desktop Engine' : '3. Mobile Connection Mode'}
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              {isStandaloneMobile
                ? 'You are currently running On-Device Mobile Mode (local phone storage + direct WhatsApp handoff). Enter your Website or Desktop Engine URL below to unlock automatic QR pairing, group sync, and cron scheduling.'
                : 'Test or run standalone On-Device Mobile Mode (no server needed) or connect this device to another hosted RelayDesk Website URL.'}
            </p>
          </div>

          <form onSubmit={handleConnectRemote} className="flex flex-wrap items-center gap-2.5">
            <input
              type="url"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder="https://your-relaydesk-website.run.app or http://192.168.1.25:3000"
              className="flex-1 min-w-[240px] rounded-md border border-[#1E242E] bg-[#151921] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
            >
              Connect Engine
            </button>
            {isStandaloneMobile ? (
              <button
                type="button"
                onClick={handleResetDefault}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer whitespace-nowrap"
              >
                Use Same-Origin Server
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSwitchStandalone}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer whitespace-nowrap"
              >
                Try On-Device Mode
              </button>
            )}
          </form>
        </section>
      )}
    </div>
  );
};
