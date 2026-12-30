import { AudioLines, Mic, PictureInPicture2, Plus, Send, Square, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { type CurrencyCode, type ExpenseEntry } from '../types/expense';
import { formatMoney, formatShortDay, formatTime, getTodayStr } from '../utils/dateAndFormat';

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
  todayExpenses: ExpenseEntry[];
  currency: CurrencyCode;
  loggedDaysCount: number;
  pipActive?: boolean;
  canPopOut?: boolean;
  onTogglePopOut?: () => void;
  onClose: () => void;
  onStartVoice: () => void;
  onStopAndSaveVoice: () => void;
  onCancelVoice: () => void;
  onSendQuickText: (text: string) => void;
  onOpenAddManual?: () => void;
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
  todayExpenses,
  currency,
  loggedDaysCount,
  pipActive = false,
  canPopOut = false,
  onTogglePopOut,
  onClose,
  onStartVoice,
  onStopAndSaveVoice,
  onCancelVoice,
  onSendQuickText,
  onOpenAddManual,
}: DynamicNotchPopupProps) {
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

  const todayStr = getTodayStr();
  const weekdayLabel = formatShortDay(todayStr);
  const dayNum = Number(todayStr.slice(-2));
  const todayTotal = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const latestExpense = todayExpenses[0] ?? null;

  // Progress ring math (weekly logged days out of 7)
  const pct = Math.min(100, Math.round((loggedDaysCount / 7) * 100));
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - pct / 100);

  const primaryTitle = isRecording
    ? `Listening… ${fmtTimer(durationSec)}`
    : isBusy
      ? 'Saving expense…'
      : 'NOVA Greeting';
  const primarySubtitle = isRecording
    ? liveTranscript || 'Tell me what you spent today…'
    : latestReply || 'How was your day? Did you spend anything today?';

  const statusText = isRecording
    ? fmtTimer(durationSec)
    : wakeEnabled && wakeStatus === 'listening'
      ? 'listening'
      : isBusy
        ? 'saving'
        : 'ready';

  return (
    <div className="fixed top-[max(0.625rem,env(safe-area-inset-top))] inset-x-0 z-50 flex justify-center px-3 pointer-events-none">
      <div
        className="pointer-events-auto w-full max-w-[calc(100vw-1.5rem)] sm:max-w-[460px] space-y-2.5"
        role="dialog"
        aria-label="NOVA liquid glass notch"
      >
        {/* Top Main Liquid Glass Calendar + Greeting Card (matching reference layout) */}
        <div className="glass-notch rounded-[28px] p-3.5 sm:p-4 text-white">
          <div className="flex items-stretch gap-3.5">
            {/* Left Date + Status + Circular Ring Column */}
            <div className="flex w-[78px] sm:w-[92px] shrink-0 flex-col items-center justify-between py-1 text-center">
              <div>
                <p className="text-[11px] font-medium text-white/75 leading-tight">
                  {weekdayLabel}
                </p>
                <p className="mt-0.5 font-display text-3xl sm:text-[34px] font-semibold leading-none tracking-tight text-white tabular-nums">
                  {dayNum}
                </p>
                <p className="mt-1 text-[10px] text-white/60 truncate max-w-[82px]">
                  {statusText}
                </p>
              </div>

              <div className="relative mt-2.5 flex h-12 w-12 items-center justify-center">
                <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                  <circle
                    cx="24"
                    cy="24"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.16)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="24"
                    cy="24"
                    r={radius}
                    fill="none"
                    stroke="var(--chart-primary)"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <span className="absolute font-mono text-[11px] font-semibold tabular-nums text-white">
                  {pct}%
                </span>
              </div>
            </div>

            {/* Right Stack of 3 Rounded Glass Rows */}
            <div className="flex-1 min-w-0 space-y-2">
              {/* Row 1: NOVA Greeting / Live Transcript */}
              <div className="glass-row rounded-2xl px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-xs font-semibold text-white truncate">
                    {primaryTitle}
                  </p>
                  {isRecording && (
                    <div className="flex h-3.5 items-center gap-[2px] shrink-0" aria-hidden="true">
                      {levels.slice(0, 6).map((lvl, i) => (
                        <span
                          key={i}
                          className="w-[2px] rounded-full bg-white transition-transform duration-75"
                          style={{ height: '14px', transform: `scaleY(${lvl})` }}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-white/78 line-clamp-2">
                  {primarySubtitle}
                </p>
              </div>

              {/* Row 2: Today's Spend Summary */}
              <div className="glass-row rounded-2xl px-3.5 py-2">
                <p className="text-xs font-semibold text-white tabular-nums truncate">
                  Today · {formatMoney(todayTotal, currency)}
                </p>
                <p className="text-[11px] text-white/65 truncate">
                  {todayExpenses.length} {todayExpenses.length === 1 ? 'expense logged' : 'expenses logged'}
                </p>
              </div>

              {/* Row 3: Latest Item / Wake Word Live Proof */}
              <div className="glass-row rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {latestExpense
                      ? latestExpense.description
                      : wakeEnabled && wakeStatus === 'listening'
                        ? 'Hey NOVA active'
                        : 'Tap orb to speak'}
                  </p>
                  <p className="text-[11px] text-white/65 truncate">
                    {latestExpense
                      ? `${formatMoney(latestExpense.amount, latestExpense.currency)} · ${formatTime(latestExpense.createdAt)}`
                      : wakeLastHeard
                        ? `Heard: “${wakeLastHeard}”`
                        : 'Background mic ready in tab'}
                  </p>
                </div>

                {wakeEnabled && wakeStatus === 'listening' && (
                  <span className="flex h-3.5 items-center gap-[2px] shrink-0" aria-hidden="true">
                    {[0.4, 0.9, 0.6, 0.85].map((b, i) => (
                      <span
                        key={i}
                        className="w-[2px] rounded-full bg-white"
                        style={{
                          height: '12px',
                          transform: `scaleY(${Math.max(0.28, Math.min(1, b * (0.28 + wakeMicLevel * 1.1)))})`,
                        }}
                      />
                    ))}
                  </span>
                )}
              </div>
            </div>
          </div>

          {wakeError && (
            <p className="mt-2.5 rounded-xl border border-amber-200/35 bg-amber-900/35 px-3 py-2 text-[11px] text-amber-50">
              {wakeError}
            </p>
          )}
        </div>

        {/* Bottom Floating Liquid Glass Capsule Dock (matching reference layout) */}
        <div className="flex items-center gap-2">
          {/* Left Glowing Orb Pill */}
          <button
            type="button"
            onClick={isRecording ? onStopAndSaveVoice : onStartVoice}
            disabled={isBusy}
            aria-label={isRecording ? 'Save voice recording' : 'Start voice command'}
            title={isRecording ? 'Save now' : 'Tap to speak'}
            className="glass-capsule flex h-11 w-14 shrink-0 items-center justify-center rounded-full hover:bg-white/18 disabled:opacity-45 transition-colors"
          >
            {isRecording ? (
              <Square className="h-3.5 w-3.5 fill-white text-white" />
            ) : (
              <span className="theme-orb h-5 w-5 rounded-full" />
            )}
          </button>

          {/* Center Frosted Input Capsule */}
          <form
            onSubmit={handleSubmit}
            className="glass-capsule flex h-11 flex-1 min-w-0 items-center gap-1.5 rounded-full px-2 focus-within:border-white/50 transition-colors"
          >
            <button
              type="button"
              onClick={onOpenAddManual || onStartVoice}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white transition-colors"
              aria-label="Add expense manually"
            >
              <Plus className="h-4 w-4" />
            </button>

            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              disabled={isBusy}
              placeholder={isRecording ? 'Listening…' : 'How can I help?'}
              className="h-full flex-1 min-w-0 bg-transparent text-base sm:text-xs text-white placeholder:text-white/60 focus:outline-none disabled:opacity-50"
            />

            {quickInput.trim() ? (
              <button
                type="submit"
                disabled={isBusy}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 transition-colors"
                aria-label="Send"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={isRecording ? onStopAndSaveVoice : onStartVoice}
                disabled={isBusy}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/90 hover:bg-white/15 disabled:opacity-40 transition-colors"
                aria-label={isRecording ? 'Save recording' : 'Speak'}
              >
                <AudioLines className="h-4 w-4" />
              </button>
            )}
          </form>

          {/* Optional Float Window Button (Desktop Chrome/Edge Document PiP) */}
          {canPopOut && onTogglePopOut && (
            <button
              type="button"
              onClick={onTogglePopOut}
              title={pipActive ? 'Dock mini notch back' : 'Float mini notch above other windows'}
              aria-label={pipActive ? 'Dock mini notch back' : 'Float mini notch above other windows'}
              className={`glass-capsule flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${
                pipActive ? 'bg-white text-zinc-950' : 'text-white/85 hover:bg-white/18'
              }`}
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>
          )}

          {/* Right Circular Close Button */}
          <button
            type="button"
            onClick={isRecording ? onCancelVoice : onClose}
            className="glass-capsule flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/20 hover:text-white transition-colors"
            aria-label="Close NOVA popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
