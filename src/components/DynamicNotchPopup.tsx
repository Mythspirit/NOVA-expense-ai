import { Mic, Send, Square, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

interface DynamicNotchPopupProps {
  expanded: boolean;
  isRecording: boolean;
  isBusy: boolean;
  levels: number[];
  liveTranscript: string;
  durationSec: number;
  wakeEnabled: boolean;
  wakeStatus: 'off' | 'listening' | 'paused' | 'unsupported' | 'blocked' | 'error';
  wakeLastHeard: string;
  wakeMicLevel: number;
  wakeError: string | null;
  latestReply: string | null;
  onExpandToggle: () => void;
  onClose: () => void;
  onStartVoice: () => void;
  onStopAndSaveVoice: () => void;
  onCancelVoice: () => void;
  onSendQuickText: (text: string) => void;
}

interface DynamicNotchPillProps {
  wakeEnabled: boolean;
  wakeStatus: 'off' | 'listening' | 'paused' | 'unsupported' | 'blocked' | 'error';
  wakeMicLevel: number;
  onExpandToggle: () => void;
}

export function DynamicNotchPill({
  wakeEnabled,
  wakeStatus,
  wakeMicLevel,
  onExpandToggle,
}: DynamicNotchPillProps) {
  const showActiveWave = wakeEnabled && wakeStatus === 'listening';

  return (
    <button
      type="button"
      onClick={onExpandToggle}
      className="glass-island-pill flex h-8 items-center gap-2 rounded-full px-3 sm:px-3.5 text-xs font-medium text-white hover:bg-black/90 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 shrink-0"
      aria-label="Open NOVA notch assistant"
    >
      <span className="theme-orb flex h-3 w-3 items-center justify-center rounded-full shrink-0" />

      <span className="font-display tracking-wide text-white whitespace-nowrap text-[11px]">
        NOVA
      </span>

      {showActiveWave ? (
        <span className="flex h-3 items-center gap-[2px]" aria-hidden="true">
          {[0.5, 0.9, 0.65, 1, 0.55].map((base, idx) => (
            <span
              key={idx}
              className="w-[2px] rounded-full bg-white transition-transform duration-75"
              style={{
                height: '11px',
                transform: `scaleY(${Math.max(0.28, Math.min(1, base * (0.35 + wakeMicLevel * 0.95)))})`,
              }}
            />
          ))}
        </span>
      ) : (
        <Mic className="h-3 w-3 text-white/75 shrink-0" />
      )}
    </button>
  );
}

export function DynamicNotchPopup({
  expanded,
  isRecording,
  isBusy,
  levels,
  liveTranscript,
  durationSec,
  wakeEnabled,
  wakeStatus,
  wakeLastHeard,
  wakeMicLevel,
  wakeError,
  latestReply,
  onClose,
  onStartVoice,
  onStopAndSaveVoice,
  onCancelVoice,
  onSendQuickText,
}: Omit<DynamicNotchPopupProps, 'onExpandToggle'> & { onExpandToggle?: () => void }) {
  const [quickInput, setQuickInput] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed || isBusy) return;
    setQuickInput('');
    onSendQuickText(trimmed);
  };

  const fmtTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  if (!expanded && !isRecording) return null;

  return (
    <div className="fixed top-[max(0.625rem,env(safe-area-inset-top))] inset-x-0 z-50 flex justify-center px-3 pointer-events-none">
      <div
        className="pointer-events-auto glass-notch w-full max-w-[calc(100vw-1.5rem)] sm:max-w-md rounded-[26px] p-4 text-white transition-all duration-200"
          role="dialog"
          aria-label="NOVA voice popup"
        >
          {/* Top header line inside notch */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="theme-orb flex h-6 w-6 shrink-0 items-center justify-center rounded-full" />
              <div className="min-w-0">
                <p className="font-display text-xs font-semibold text-white truncate">
                  {isRecording
                    ? `Listening… ${fmtTimer(durationSec)}`
                    : isBusy
                      ? 'Saving your expense…'
                      : wakeEnabled && wakeStatus === 'listening'
                        ? 'NOVA ready · Say “Hey NOVA”'
                        : 'NOVA Assistant'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={isRecording ? onCancelVoice : onClose}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white/85 hover:bg-white/25 hover:text-white transition-colors"
              aria-label="Close NOVA popup"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Live Recording / Audio Proof */}
          {isRecording ? (
            <div className="mt-3.5 space-y-3">
              <div className="glass-row flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                <div className="flex h-8 items-center gap-1" aria-hidden="true">
                  {levels.map((lvl, i) => (
                    <span
                      key={i}
                      className="w-1 rounded-full bg-white transition-transform duration-75"
                      style={{ height: '26px', transform: `scaleY(${lvl})` }}
                    />
                  ))}
                </div>
                <p className="flex-1 truncate text-xs text-white/90">
                  {liveTranscript || 'Speak your expenses clearly…'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onCancelVoice}
                  className="rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/20 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onStopAndSaveVoice}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Save now
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {/* Show live heard proof when wake-word mode is listening */}
              {wakeEnabled && wakeStatus === 'listening' && (
                <div className="flex items-center gap-2.5 text-[11px] text-white/75">
                  <span className="flex h-3 items-center gap-[2px]" aria-hidden="true">
                    {[0.4, 0.9, 0.6, 0.85].map((b, i) => (
                      <span
                        key={i}
                        className="w-[2px] rounded-full bg-white"
                        style={{
                          height: '12px',
                          transform: `scaleY(${Math.max(0.25, Math.min(1, b * (0.25 + wakeMicLevel * 1.1)))})`,
                        }}
                      />
                    ))}
                  </span>
                  <span className="truncate">
                    {wakeLastHeard ? `Heard: “${wakeLastHeard}”` : 'Mic active — speak anytime'}
                  </span>
                </div>
              )}

              {wakeError && (
                <p className="rounded-xl border border-amber-200/40 bg-amber-900/35 px-3 py-2 text-[11px] text-amber-50">
                  {wakeError}
                </p>
              )}

              {latestReply && !isBusy && (
                <p className="glass-row rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed text-white/95">
                  {latestReply}
                </p>
              )}

              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onStartVoice}
                  disabled={isBusy}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-45 transition-colors"
                  aria-label="Speak expense"
                >
                  <Mic className="h-4.5 w-4.5" />
                </button>
                <input
                  type="text"
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  disabled={isBusy}
                  placeholder="tshirt ma 100 kharcha gare…"
                  className="h-10 flex-1 min-w-0 rounded-full border border-white/25 bg-white/12 px-3.5 text-base sm:text-xs text-white placeholder:text-white/65 focus:border-white/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isBusy || !quickInput.trim()}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30 disabled:opacity-35 transition-colors"
                  aria-label="Send"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          )}
        </div>
    </div>
  );
}
