import React, { useState } from 'react';
import { Check, Loader2, Save, Smartphone } from 'lucide-react';
import { COUNTRIES } from '../../shared/phone.ts';
import type { AppSettings } from '../../shared/types.ts';
import { getRemoteEngineUrl, isElectronEnv, setRemoteEngineUrl } from '../lib/api.ts';
import { PWAInstallButton } from '../lib/usePWAInstall.tsx';

interface SettingsViewProps {
  settings: AppSettings;
  lanAddresses: string[];
  serverPort: number;
  onOpenMobileHub?: () => void;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  lanAddresses,
  serverPort,
  onOpenMobileHub,
  onSaveSettings,
}) => {
  const [countryCode, setCountryCode] = useState(settings.defaultCountryCode);
  const [minDelaySec, setMinDelaySec] = useState(String(settings.minDelayMs / 1000));
  const [maxDelaySec, setMaxDelaySec] = useState(String(settings.maxDelayMs / 1000));
  const [maxRetries, setMaxRetries] = useState(String(settings.maxRetries));
  const [autoReconnect, setAutoReconnect] = useState(settings.autoReconnect);

  const [remoteUrl, setRemoteUrl] = useState(getRemoteEngineUrl());
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);

    const parsedMin = Math.max(2, Number(minDelaySec) || 4) * 1000;
    const parsedMax = Math.max(parsedMin, (Number(maxDelaySec) || 7) * 1000);
    const parsedRetries = Math.min(5, Math.max(1, Number(maxRetries) || 3));
    const chosenCountry = COUNTRIES.find((c) => c.dialCode === countryCode);

    setSaving(true);
    try {
      await onSaveSettings({
        defaultCountryCode: countryCode,
        defaultCountryIso: chosenCountry?.iso || settings.defaultCountryIso,
        minDelayMs: parsedMin,
        maxDelayMs: parsedMax,
        maxRetries: parsedRetries,
        autoReconnect,
      });
      setMinDelaySec(String(parsedMin / 1000));
      setMaxDelaySec(String(parsedMax / 1000));
      setMaxRetries(String(parsedRetries));
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRemoteUrl = () => {
    setRemoteEngineUrl(remoteUrl);
    window.location.reload();
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-8 divide-y divide-[#1E242E]">
      {/* Section 1: Normalization & Delivery Policy */}
      <form onSubmit={(e) => void handleSave(e)} className="pb-8 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Phone Normalization & Delivery Policy
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            All preferences persist locally in JSON. Minimum 2-second inter-message delay is enforced.
          </p>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <label className="sm:col-span-5 text-xs font-medium text-slate-300" htmlFor="set-country">
              Default Country Code
              <span className="block font-normal text-slate-500">
                Applied only when a number omits its country code
              </span>
            </label>
            <div className="sm:col-span-7">
              <select
                id="set-country"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {COUNTRIES.map((c) => (
                  <option key={`${c.iso}-${c.dialCode}`} value={c.dialCode}>
                    {c.name} (+{c.dialCode})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <span className="sm:col-span-5 text-xs font-medium text-slate-300">
              Send Delay Range & Retries
              <span className="block font-normal text-slate-500">
                Default 4–7s randomized jitter · exponential backoff
              </span>
            </span>
            <div className="sm:col-span-7 grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400" htmlFor="set-min-delay">
                  Min (sec ≥ 2)
                </label>
                <input
                  id="set-min-delay"
                  type="number"
                  min={2}
                  step={0.5}
                  value={minDelaySec}
                  onChange={(e) => setMinDelaySec(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400" htmlFor="set-max-delay">
                  Max (sec)
                </label>
                <input
                  id="set-max-delay"
                  type="number"
                  min={2}
                  step={0.5}
                  value={maxDelaySec}
                  onChange={(e) => setMaxDelaySec(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400" htmlFor="set-retries">
                  Max Retries
                </label>
                <input
                  id="set-retries"
                  type="number"
                  min={1}
                  max={5}
                  value={maxRetries}
                  onChange={(e) => setMaxRetries(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-3 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={autoReconnect}
              onChange={(e) => setAutoReconnect(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#1E242E] bg-[#151921] accent-emerald-500"
            />
            <span className="text-xs text-slate-200">
              Automatically reconnect saved WhatsApp session on launch or disconnect
            </span>
          </label>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex items-center justify-between pt-2">
          {savedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              Saved to local JSON store
            </span>
          ) : (
            <span className="text-xs text-slate-500">100% local · no cloud APIs</span>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Settings
          </button>
        </div>
      </form>

      {/* Section 2: Android PWA & Companion Bridge */}
      <div className="py-8 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-slate-400" />
              Android App & LAN Companion
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Install as an Android PWA or build an Android APK using Capacitor (`capacitor.config.json`).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenMobileHub && (
              <button
                type="button"
                onClick={onOpenMobileHub}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer whitespace-nowrap"
              >
                <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                Open Mobile & APK Hub
              </button>
            )}
            <PWAInstallButton />
          </div>
        </div>

        {lanAddresses.length > 0 && (
          <div className="rounded-md border border-[#1E242E] bg-[#101318] p-3 text-xs space-y-1">
            <p className="font-medium text-slate-300">Local Wi-Fi URLs for Android browser:</p>
            {lanAddresses.map((ip) => (
              <p key={ip} className="font-mono text-emerald-400 tabular-nums">
                http://{ip}:{serverPort}
              </p>
            ))}
          </div>
        )}

        {!isElectronEnv() && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <label className="sm:col-span-5 text-xs font-medium text-slate-300" htmlFor="remote-engine">
              Desktop Engine URL (optional)
            </label>
            <div className="sm:col-span-7 flex gap-2">
              <input
                id="remote-engine"
                type="url"
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
                placeholder="http://192.168.1.25:3847"
                className="flex-1 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveRemoteUrl}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
