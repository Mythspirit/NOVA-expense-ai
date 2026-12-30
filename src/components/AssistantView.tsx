import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AudioLines,
  CalendarDays,
  Check,
  ChevronRight,
  Flame,
  Mic,
  Plus,
  Send,
  Square,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  type ChatMessage,
  type CurrencyCode,
  type ExpenseEntry,
  type LedgerSettings,
} from '../types/expense';
import {
  formatCompactMoney,
  formatMoney,
  formatShortDay,
  formatTime,
  formatWeekRange,
  getTodayStr,
  getWeekDays,
} from '../utils/dateAndFormat';

interface AssistantViewProps {
  activeWeekStart: string;
  messages: ChatMessage[];
  expenses: ExpenseEntry[];
  weekExpenses: ExpenseEntry[];
  settings: LedgerSettings;
  isBusy: boolean;
  isRecording: boolean;
  durationSec: number;
  levels: number[];
  liveTranscript: string;
  recorderError: string | null;
  speakingMessageId: string | null;
  wakeStatus: 'off' | 'listening' | 'paused' | 'unsupported' | 'blocked' | 'error';
  wakeError: string | null;
  onDismissRecorderError: () => void;
  onStartVoice: () => void;
  onStopAndSaveVoice: () => void;
  onCancelVoice: () => void;
  onSendText: (text: string) => Promise<void>;
  onSpeakMessage: (messageId: string, text: string, languageCode?: string) => void;
  onStopSpeaking: () => void;
  onUpdateSettings: (partial: Partial<LedgerSettings>) => void;
  onOpenAddManual: () => void;
  onOpenLedger: () => void;
  onOpenSummary: () => void;
}

const EXAMPLE_PROMPTS = [
  '1000 in cloth, 100 on momo, 50 on travel',
];

export function AssistantView({
  activeWeekStart,
  messages,
  expenses,
  weekExpenses,
  settings,
  isBusy,
  isRecording,
  durationSec,
  levels,
  liveTranscript,
  recorderError,
  speakingMessageId,
  wakeStatus,
  wakeError,
  onDismissRecorderError,
  onStartVoice,
  onStopAndSaveVoice,
  onCancelVoice,
  onSendText,
  onSpeakMessage,
  onStopSpeaking,
  onUpdateSettings,
  onOpenAddManual,
  onOpenLedger,
  onOpenSummary,
}: AssistantViewProps) {
  const [inputText, setInputText] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const todayStr = getTodayStr();
  const todayExpenses = weekExpenses.filter((e) => e.date === todayStr);
  const todaySpent = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const weekSpent = weekExpenses.reduce((sum, e) => sum + e.amount, 0);
  const currency = settings.currency as CurrencyCode;

  // Build Mon–Sun activity streak data for the 7-day check row widget
  const weekDaysStatus = useMemo(() => {
    const days = getWeekDays(activeWeekStart);
    const totals: Record<string, number> = {};
    for (const d of days) totals[d] = 0;
    for (const e of weekExpenses) {
      totals[e.date] = (totals[e.date] ?? 0) + e.amount;
    }
    return days.map((day) => ({
      day,
      label: formatShortDay(day).slice(0, 1),
      dayNum: Number(day.slice(-2)),
      amount: totals[day] ?? 0,
      hasEntry: (totals[day] ?? 0) > 0,
      isToday: day === todayStr,
    }));
  }, [activeWeekStart, weekExpenses, todayStr]);

  const loggedDaysCount = weekDaysStatus.filter((d) => d.hasEntry).length;
  const progressPct = Math.round((loggedDaysCount / 7) * 100);

  const expenseById = useMemo(() => {
    const map = new Map<string, ExpenseEntry>();
    for (const e of expenses) {
      map.set(e.id, e);
    }
    return map;
  }, [expenses]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isBusy]);

  const handleTextSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isBusy) return;
    setInputText('');
    await onSendText(trimmed);
  };

  const fmtTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const wakeSubtitle = settings.wakeWordEnabled
    ? wakeStatus === 'listening'
      ? 'Listening · Hey NOVA'
      : wakeStatus === 'blocked'
        ? 'Mic blocked'
        : wakeStatus === 'unsupported'
          ? 'Unsupported'
          : wakeStatus === 'error'
            ? 'Mic unavailable'
            : 'Paused'
    : 'Tap to enable';

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Scrollable Glass Widget Canvas */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 pt-5 pb-4">
        <div className="mx-auto max-w-2xl space-y-3.5">
          {/* 1. Top Two Compact Square-ish Glass Widget Tiles */}
          <div className="grid grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => onUpdateSettings({ wakeWordEnabled: !settings.wakeWordEnabled })}
              className={`glass-panel flex flex-col justify-between gap-4 rounded-[24px] p-4 sm:p-5 text-left transition-colors ${
                settings.wakeWordEnabled
                  ? 'ring-1 ring-white/55'
                  : 'hover:bg-white/[0.08]'
              }`}
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  settings.wakeWordEnabled
                    ? 'bg-white text-zinc-950'
                    : 'theme-icon-bubble'
                }`}
              >
                <Mic className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white truncate">
                  Voice Log
                </span>
                <span className="block text-xs text-white/60 mt-0.5 truncate">
                  {wakeSubtitle}
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenLedger}
              className="glass-panel flex flex-col justify-between gap-4 rounded-[24px] p-4 sm:p-5 text-left hover:bg-white/[0.08] transition-colors"
            >
              <span className="theme-icon-bubble flex h-10 w-10 items-center justify-center rounded-full">
                <CalendarDays className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white truncate">
                  All Weeks
                </span>
                <span className="block text-xs text-white/60 mt-0.5 font-mono tabular-nums truncate">
                  {expenses.length} {expenses.length === 1 ? 'entry' : 'entries'}
                </span>
              </span>
            </button>
          </div>

          {/* 2. Middle Wide Overview & Glowing White Progress Bar Widget */}
          <button
            type="button"
            onClick={onOpenSummary}
            className="glass-panel block w-full rounded-[24px] p-5 text-left hover:bg-white/[0.07] transition-colors"
            aria-label="Open weekly summary"
          >
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="theme-icon-bubble flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
                  <TrendingUp className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white leading-tight tabular-nums truncate">
                    {weekSpent >= 10000
                      ? formatCompactMoney(weekSpent, currency)
                      : formatMoney(weekSpent, currency)}
                  </p>
                  <p className="text-xs text-white/65 mt-0.5 truncate">
                    Spent this week · {formatMoney(todaySpent, currency)} today
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-white/50 shrink-0" />
            </div>

            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/75 font-medium">Weekly tracking</span>
                <span className="font-mono tabular-nums text-white/85">
                  {loggedDaysCount}/7 days
                </span>
              </div>
              <div className="theme-progress-track h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className="theme-progress-fill h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.max(loggedDaysCount > 0 ? 10 : 0, progressPct)}%` }}
                />
              </div>
            </div>
          </button>

          {/* 3. Wide 7-Day Activity Streak Card with Crisp White Flame Icon & Day Circles */}
          <section
            className="glass-panel rounded-[24px] p-5"
            aria-label="7-day expense activity"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  {loggedDaysCount === 0
                    ? 'Start this week’s log'
                    : `${loggedDaysCount} ${loggedDaysCount === 1 ? 'day' : 'days'} recorded`}
                </h2>
                <p className="text-xs text-white/60 mt-0.5">
                  {formatWeekRange(activeWeekStart)}
                </p>
              </div>
              <Flame
                className={`h-6 w-6 shrink-0 ${loggedDaysCount > 0 ? 'text-white fill-white' : 'text-white/40'}`}
                aria-hidden="true"
              />
            </div>

            <div className="mt-4 grid grid-cols-7 gap-1 sm:gap-2">
              {weekDaysStatus.map((d) => (
                <button
                  key={d.day}
                  type="button"
                  onClick={onOpenLedger}
                  title={`${formatShortDay(d.day)} ${d.dayNum}: ${formatMoney(d.amount, currency)}`}
                  className="flex flex-col items-center gap-1.5 group min-w-0"
                >
                  <span
                    className={`flex h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-full border text-[11px] sm:text-xs font-mono tabular-nums transition-all ${
                      d.hasEntry
                        ? 'bg-white/22 border-white/65 text-white'
                        : d.isToday
                          ? 'bg-white/10 border-white/45 text-white font-semibold'
                          : 'bg-white/[0.06] border-white/15 text-white/55 group-hover:bg-white/12'
                    }`}
                  >
                    {d.hasEntry ? <Check className="h-4 w-4 text-white" /> : d.dayNum}
                  </span>
                  <span className={`text-[10px] font-medium ${d.isToday ? 'text-white' : 'text-white/50'}`}>
                    {d.label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {wakeError && wakeStatus === 'blocked' && (
            <p className="rounded-2xl border border-amber-200/35 bg-amber-900/30 px-4 py-2.5 text-xs text-amber-50">
              {wakeError}
            </p>
          )}

          {/* 4. Recent Activity & NOVA Conversation Glass Card */}
          <section
            className="glass-panel rounded-[24px] p-5 space-y-4"
            aria-label="Recent activity and NOVA conversation"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h2 className="text-xs font-medium text-white/80">
                NOVA Assistant
              </h2>

              <div className="flex items-center gap-2 text-xs">
                <select
                  aria-label="Language"
                  value={settings.languagePreference}
                  onChange={(e) => onUpdateSettings({ languagePreference: e.target.value })}
                  className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium text-white focus:border-white/55 focus:outline-none"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.code} value={lang.code} className="bg-[#18181b] text-white">
                      {lang.code === 'auto' ? 'Auto language' : lang.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => onUpdateSettings({ speakReplies: !settings.speakReplies })}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    settings.speakReplies
                      ? 'border border-white/35 bg-white/18 text-white'
                      : 'border border-white/15 bg-white/5 text-white/65 hover:text-white'
                  }`}
                >
                  {settings.speakReplies ? (
                    <Volume2 className="h-3 w-3" />
                  ) : (
                    <VolumeX className="h-3 w-3" />
                  )}
                  Voice reply
                </button>
              </div>
            </div>

            {/* Quick tappable examples when empty */}
            {expenses.length === 0 && (
              <div className="space-y-2">
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendText(prompt)}
                    disabled={isBusy}
                    className="glass-row flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-white/14 transition-colors disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        “{prompt}”
                      </p>
                      <p className="text-[11px] text-white/55 mt-0.5">
                        Tap to try example
                      </p>
                    </div>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/14 text-white">
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Today's logged items preview */}
            {todayExpenses.length > 0 && (
              <div className="space-y-2 border-b border-white/12 pb-3.5">
                {todayExpenses.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={onOpenLedger}
                    className="glass-row flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-white/14 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">
                        {item.description}
                      </p>
                      <p className="text-[11px] text-white/60 mt-0.5 truncate">
                        {item.category} · {formatTime(item.createdAt)}
                      </p>
                    </div>
                    <span className="theme-accent-text font-mono text-sm font-semibold tabular-nums shrink-0">
                      {formatMoney(item.amount, item.currency)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Conversation Stream */}
            <div className="space-y-3.5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const recordedItems = (msg.recordedExpenseIds ?? [])
                  .map((id) => expenseById.get(id))
                  .filter((e): e is ExpenseEntry => Boolean(e));
                const isSpeaking = speakingMessageId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[84%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        isUser
                          ? 'bg-white/16 border border-white/24 text-white'
                          : msg.isError
                            ? 'border border-red-200/35 bg-red-950/50 text-red-100'
                            : 'text-white px-0.5 py-0.5'
                      }`}
                    >
                      {!isUser && !msg.isError && (
                        <p className="theme-accent-text mb-0.5 text-[11px] font-semibold font-display tracking-wide">
                          NOVA
                        </p>
                      )}
                      <p className={`whitespace-pre-wrap ${!isUser && !msg.isError ? 'text-[14.5px] leading-relaxed' : ''}`}>
                        {msg.text}
                      </p>

                      {recordedItems.length > 0 && (
                        <div className="mt-2.5 glass-row rounded-2xl p-3 space-y-1.5">
                          {recordedItems.map((exp) => (
                            <div
                              key={exp.id}
                              className="flex items-baseline justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0 truncate">
                                <span className="font-medium text-white">{exp.description}</span>
                                <span className="mx-1.5 text-white/35" aria-hidden="true">·</span>
                                <span className="text-white/65">{exp.category}</span>
                              </div>
                              <span className="theme-accent-text font-mono font-semibold tabular-nums shrink-0">
                                {formatMoney(exp.amount, exp.currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div
                      className={`mt-1 flex items-center gap-2 text-[11px] text-white/55 ${
                        isUser ? 'justify-end pr-1' : 'justify-start pl-0.5'
                      }`}
                    >
                      <span>{formatTime(msg.timestamp)}</span>
                      {msg.source === 'voice' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Voice</span>
                        </>
                      )}
                      {msg.detectedLanguage && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{msg.detectedLanguage}</span>
                        </>
                      )}
                      {!isUser && !msg.isError && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              isSpeaking
                                ? onStopSpeaking()
                                : onSpeakMessage(msg.id, msg.text, settings.voiceLanguage || settings.languagePreference)
                            }
                            className="inline-flex items-center gap-1 font-medium text-white/75 hover:text-white transition-colors"
                          >
                            {isSpeaking ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                Stop
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                Listen
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {isBusy && (
                <div className="text-sm text-white/75">
                  <span className="theme-accent-text font-display font-semibold text-[11px] block mb-0.5">
                    NOVA
                  </span>
                  Recording and saving your expenses…
                </div>
              )}
            </div>

            <div ref={endRef} />
          </section>
        </div>
      </div>

      {/* Floating Bottom Smoked Glass Capsule Dock */}
      <div className="shrink-0 px-4 sm:px-8 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-2xl space-y-2">
          {recorderError && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-200/35 bg-red-950/60 px-3.5 py-2 text-xs text-red-50 backdrop-blur-md">
              <span>{recorderError}</span>
              <button
                type="button"
                onClick={onDismissRecorderError}
                className="p-0.5 hover:bg-white/15 rounded"
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {isRecording ? (
            <div className="glass-capsule flex items-center justify-between gap-3 rounded-full px-4 py-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-7 items-center gap-0.5" aria-hidden="true">
                  {levels.map((lvl, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-white transition-transform duration-75"
                      style={{ height: '22px', transform: `scaleY(${lvl})` }}
                    />
                  ))}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white">
                    Listening… <span className="font-mono tabular-nums">{fmtTimer(durationSec)}</span>
                  </p>
                  {liveTranscript && (
                    <p className="truncate text-[11px] text-white/75">{liveTranscript}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onCancelVoice}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white hover:bg-white/20 transition-colors"
                  aria-label="Cancel recording"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onStopAndSaveVoice}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              {/* Left quick orb button */}
              <button
                type="button"
                onClick={onStartVoice}
                disabled={isBusy}
                className="glass-capsule hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-white/16 disabled:opacity-45 transition-colors"
                aria-label="Tap to talk to NOVA"
                title="Tap to talk"
              >
                <span className="theme-orb h-5 w-5 rounded-full" />
              </button>

              {/* Center glass input capsule */}
              <form
                onSubmit={handleTextSubmit}
                className="glass-capsule flex h-12 flex-1 items-center gap-2 rounded-full pl-2 pr-2 focus-within:border-white/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={onOpenAddManual}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                  aria-label="Add expense manually"
                >
                  <Plus className="h-4 w-4" />
                </button>

                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={isBusy}
                  placeholder="How can I help?"
                  className="h-full flex-1 bg-transparent text-base sm:text-sm text-white placeholder:text-white/55 focus:outline-none disabled:opacity-50"
                />

                {inputText.trim() ? (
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
                    onClick={onStartVoice}
                    disabled={isBusy}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-40 transition-colors"
                    aria-label="Speak your expenses"
                  >
                    <AudioLines className="h-5 w-5" />
                  </button>
                )}
              </form>

              {inputText && (
                <button
                  type="button"
                  onClick={() => setInputText('')}
                  className="glass-capsule flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/18 transition-colors"
                  aria-label="Clear text"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
