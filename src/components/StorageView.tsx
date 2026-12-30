import { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  HardDrive,
  Mic,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CURRENCY_OPTIONS,
  LANGUAGE_OPTIONS,
  type CurrencyCode,
  type LedgerSettings,
} from '../types/expense';
import { isDirectoryPickerSupported, isInIframe } from '../utils/localFolderStorage';

interface StorageViewProps {
  settings: LedgerSettings;
  expenseCount: number;
  summaryCount: number;
  folderName: string | null;
  folderPermission: 'connected' | 'needs-permission' | 'disconnected';
  lastSavedAt: string | null;
  savedFiles: string[];
  folderError: string | null;
  wakeStatus: 'off' | 'listening' | 'paused' | 'unsupported' | 'blocked' | 'error';
  appTheme: 'obsidian' | 'glacier';
  onChangeTheme: (theme: 'obsidian' | 'glacier') => void;
  onConnectFolder: () => Promise<void>;
  onReconnectFolder: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onDisconnectFolder: () => Promise<void>;
  onDownloadJson: () => void;
  onDownloadWeekCsv: () => void;
  onDownloadAllCsv: () => void;
  onImportJson: (file: File) => Promise<void>;
  onUpdateSettings: (partial: Partial<LedgerSettings>) => void;
  onClearAllData: () => void;
}

export function StorageView({
  settings,
  expenseCount,
  summaryCount,
  folderName,
  folderPermission,
  lastSavedAt,
  savedFiles,
  folderError,
  wakeStatus,
  appTheme,
  onChangeTheme,
  onConnectFolder,
  onReconnectFolder,
  onSyncNow,
  onDisconnectFolder,
  onDownloadJson,
  onDownloadWeekCsv,
  onDownloadAllCsv,
  onImportJson,
  onUpdateSettings,
  onClearAllData,
}: StorageViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const pickerSupported = isDirectoryPickerSupported();
  const runningInIframe = isInIframe();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    try {
      await onImportJson(file);
      setImportNotice(`Imported backup from ${file.name}.`);
    } catch (err) {
      setImportNotice(err instanceof Error ? err.message : 'Failed to import file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-8 py-4 sm:py-6">
      <div className="mx-auto max-w-4xl space-y-4 sm:space-y-6">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
            Storage & Settings
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-white/80">
            Manage local backups, hands-free listening, and your English app / Nepali voice preferences.
          </p>
        </div>

        {/* Appearance / Theme Switcher */}
        <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Appearance
            </h2>
            <p className="mt-0.5 text-xs text-white/70">
              Choose between dark smoked glass and misty glacier glass.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => onChangeTheme('obsidian')}
              className={`flex items-center gap-3 rounded-2xl p-3.5 text-left border transition-all ${
                appTheme === 'obsidian'
                  ? 'border-white/75 bg-white/14'
                  : 'border-white/18 bg-white/[0.05] hover:bg-white/[0.1]'
              }`}
            >
              <span
                className="h-9 w-9 shrink-0 rounded-full border border-white/25"
                style={{
                  background: 'linear-gradient(135deg, #27272a 0%, #09090b 65%, #3f3f46 100%)',
                }}
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white truncate">Obsidian</span>
                <span className="block text-[11px] text-white/65 truncate">Dark smoked glass</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeTheme('glacier')}
              className={`flex items-center gap-3 rounded-2xl p-3.5 text-left border transition-all ${
                appTheme === 'glacier'
                  ? 'border-white/75 bg-white/18'
                  : 'border-white/18 bg-white/[0.05] hover:bg-white/[0.1]'
              }`}
            >
              <span
                className="h-9 w-9 shrink-0 rounded-full border border-white/35"
                style={{
                  background: 'linear-gradient(135deg, #93c5fd 0%, #546c80 65%, #e0f2fe 100%)',
                }}
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white truncate">Glacier</span>
                <span className="block text-[11px] text-white/65 truncate">Misty blue glass</span>
              </span>
            </button>
          </div>
        </section>

        {/* Hands-Free Wake Word Section */}
        <section className="glass-panel rounded-[24px] p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="theme-icon-bubble flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
                <Mic className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  “NOVA wake up” hands-free mode
                </h2>
                <p className="mt-0.5 text-xs text-white/75">
                  {wakeStatus === 'listening'
                    ? 'Listening for “NOVA wake up” or “Hey NOVA” while this tab is open'
                    : wakeStatus === 'blocked'
                      ? 'Microphone permission was blocked — allow it in browser settings'
                      : wakeStatus === 'unsupported'
                        ? 'Your browser does not support continuous wake-word recognition'
                        : 'Say “NOVA wake up” to automatically start recording without tapping the mic'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.wakeWordEnabled}
              onClick={() => onUpdateSettings({ wakeWordEnabled: !settings.wakeWordEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.wakeWordEnabled ? 'bg-white' : 'bg-white/25'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow transition-transform ${
                  settings.wakeWordEnabled ? 'translate-x-5 bg-zinc-950' : 'translate-x-0 bg-white'
                }`}
              />
            </button>
          </div>

          <p className="rounded-xl border border-white/20 bg-white/[0.09] px-3.5 py-2.5 text-xs leading-relaxed text-white/80">
            Browser limitation: Web apps can only listen for “NOVA wake up” while the app tab is open. Waking up when the app is completely closed or the phone screen is locked requires a native Android or iOS app with background microphone access.
          </p>
        </section>

        {/* Local User Folder Sync */}
        <section className="glass-panel rounded-[24px] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-white">
                <FolderOpen className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  {folderName ? `Connected folder: ${folderName}` : 'Connect a local user folder'}
                </h2>
                <p className="mt-0.5 text-xs text-white/75">
                  {folderPermission === 'connected' && lastSavedAt
                    ? `Auto-sync active · Last saved ${new Date(lastSavedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`
                    : folderPermission === 'needs-permission'
                      ? 'Folder remembered — grant write access to resume automatic saving'
                      : 'Writes pocket-ledger-data.json and weekly JSON/CSV snapshots directly to your folder'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {folderPermission === 'needs-permission' && (
                <button
                  type="button"
                  onClick={onReconnectFolder}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap"
                >
                  Reconnect
                </button>
              )}
              {folderPermission === 'connected' && (
                <>
                  <button
                    type="button"
                    onClick={onSyncNow}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sync now
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnectFolder}
                    className="inline-flex h-9 items-center rounded-xl border border-white/25 px-3.5 text-xs font-medium text-white/80 hover:text-red-100 hover:border-red-300/50 transition-colors whitespace-nowrap"
                  >
                    Disconnect
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onConnectFolder}
                disabled={!pickerSupported}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                  folderPermission === 'connected'
                    ? 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
                    : 'bg-white text-zinc-950 hover:bg-zinc-200'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {folderName ? 'Change folder' : 'Choose folder'}
              </button>
            </div>
          </div>

          {!pickerSupported && (
            <p className="rounded-xl border border-amber-200/40 bg-amber-900/35 px-3.5 py-2.5 text-xs text-amber-50">
              This browser does not support direct folder access. Use Chrome or Edge for automatic syncing, or download/import JSON and CSV backups below.
            </p>
          )}

          {pickerSupported && runningInIframe && folderPermission === 'disconnected' && (
            <p className="rounded-xl border border-white/20 bg-white/[0.09] px-3.5 py-2.5 text-xs text-white/80">
              Note: Embedded previews can restrict direct folder pickers. Open the app in its own tab for live folder sync, or use the one-click JSON/CSV backup buttons below.
            </p>
          )}

          {folderError && (
            <p className="rounded-xl border border-red-200/40 bg-red-900/40 px-3.5 py-2.5 text-xs text-red-50">
              {folderError}
            </p>
          )}

          {savedFiles.length > 0 && (
            <div className="border-t border-white/15 pt-4">
              <p className="text-xs font-medium text-white/80 mb-2">Files maintained in folder</p>
              <div className="space-y-1 font-mono text-xs text-white/85">
                {savedFiles.map((file) => (
                  <div key={file} className="flex items-center gap-2">
                    <HardDrive className="h-3.5 w-3.5 text-white/65" />
                    <span>{folderName ? `${folderName}/${file}` : file}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-white/15 pt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-white/75 font-mono tabular-nums">
              {expenseCount} expenses · {summaryCount} saved summaries
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/30 bg-white/12 px-3 text-xs font-medium text-white hover:bg-white/22 transition-colors whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON
              </button>
              <button
                type="button"
                onClick={onDownloadJson}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/30 bg-white/12 px-3 text-xs font-medium text-white hover:bg-white/22 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Save JSON
              </button>
              <button
                type="button"
                onClick={onDownloadWeekCsv}
                disabled={expenseCount === 0}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/30 bg-white/12 px-3 text-xs font-medium text-white hover:bg-white/22 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Week CSV
              </button>
              <button
                type="button"
                onClick={onDownloadAllCsv}
                disabled={expenseCount === 0}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/30 bg-white/12 px-3 text-xs font-medium text-white hover:bg-white/22 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                All CSV
              </button>
            </div>
          </div>

          {importNotice && <p className="text-xs font-medium theme-accent-text">{importNotice}</p>}
        </section>

        {/* Preferences (No budget limit!) */}
        <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-white">
            Language, voice & currency
          </h2>

          <div className="grid sm:grid-cols-3 gap-4 sm:gap-5">
            <div>
              <label htmlFor="pref-currency" className="block text-xs font-medium text-white/80 mb-1.5">
                Default currency
              </label>
              <select
                id="pref-currency"
                value={settings.currency}
                onChange={(e) => onUpdateSettings({ currency: e.target.value as CurrencyCode })}
                className="w-full rounded-xl border border-white/30 bg-white/15 px-3 py-2.5 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none"
              >
                {CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code} className="bg-[#18181b] text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-lang" className="block text-xs font-medium text-white/80 mb-1.5">
                App language
              </label>
              <select
                id="pref-lang"
                value={settings.languagePreference}
                onChange={(e) => onUpdateSettings({ languagePreference: e.target.value })}
                className="w-full rounded-xl border border-white/30 bg-white/15 px-3 py-2.5 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-[#18181b] text-white">
                    {lang.code === 'auto' ? lang.label : `${lang.label}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-voice-lang" className="block text-xs font-medium text-white/80 mb-1.5">
                NOVA voice reply
              </label>
              <select
                id="pref-voice-lang"
                value={settings.voiceLanguage}
                onChange={(e) => onUpdateSettings({ voiceLanguage: e.target.value })}
                className="w-full rounded-xl border border-white/30 bg-white/15 px-3 py-2.5 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-[#18181b] text-white">
                    {lang.code === 'ne-NP'
                      ? 'Nepali (नेपाली)'
                      : lang.code === 'auto'
                        ? lang.label
                        : lang.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border-t border-white/15 pt-4">
            <p className="text-xs font-medium text-white/80 mb-2">
              How should NOVA address you?
            </p>
            <div className="grid grid-cols-2 gap-3 max-w-sm">
              <button
                type="button"
                onClick={() => onUpdateSettings({ addressAs: 'sir' })}
                className={`rounded-2xl px-4 py-2.5 text-sm font-semibold border transition-all ${
                  (settings.addressAs || 'sir') === 'sir'
                    ? 'border-white/75 bg-white text-zinc-950'
                    : 'border-white/20 bg-white/[0.06] text-white/80 hover:bg-white/[0.14]'
                }`}
              >
                Sir
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ addressAs: 'mam' })}
                className={`rounded-2xl px-4 py-2.5 text-sm font-semibold border transition-all ${
                  settings.addressAs === 'mam'
                    ? 'border-white/75 bg-white text-zinc-950'
                    : 'border-white/20 bg-white/[0.06] text-white/80 hover:bg-white/[0.14]'
                }`}
              >
                Ma&apos;am
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/15 pt-4">
            <div>
              <p className="text-sm font-medium text-white">Speak replies aloud</p>
              <p className="text-xs text-white/75">NOVA talks back when greeting you and confirming expenses</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.speakReplies}
              onClick={() => onUpdateSettings({ speakReplies: !settings.speakReplies })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.speakReplies ? 'bg-white' : 'bg-white/25'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow transition-transform ${
                  settings.speakReplies ? 'translate-x-5 bg-zinc-950' : 'translate-x-0 bg-white'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="glass-panel rounded-[24px] p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Reset local browser data</h2>
            <p className="text-xs text-white/75 mt-0.5">
              Clears recorded expenses and chat history from this browser.
            </p>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="h-9 rounded-xl border border-white/30 px-3 text-xs font-medium text-white hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClear(false);
                }}
                className="h-9 rounded-xl bg-red-500 px-3.5 text-xs font-semibold text-white hover:bg-red-400"
              >
                Confirm reset
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200/45 bg-red-900/20 px-3.5 text-xs font-medium text-red-50 hover:bg-red-500/30 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear data
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
