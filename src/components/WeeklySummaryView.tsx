import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw, Square, Volume2 } from 'lucide-react';
import {
  type CurrencyCode,
  type ExpenseCategory,
  type ExpenseEntry,
  type WeeklySummary,
} from '../types/expense';
import {
  CATEGORY_COLORS,
  formatCompactMoney,
  formatDisplayDate,
  formatMoney,
  formatShortDay,
  formatWeekRange,
  getWeekDays,
} from '../utils/dateAndFormat';

interface WeeklySummaryViewProps {
  activeWeekStart: string;
  weekExpenses: ExpenseEntry[];
  currency: CurrencyCode;
  summary: WeeklySummary | null;
  allSummaries: WeeklySummary[];
  isGenerating: boolean;
  error: string | null;
  isSpeakingSummary: boolean;
  onGenerateSummary: () => Promise<void>;
  onSelectWeek: (weekStart: string) => void;
  onSpeakSummary: (text: string) => void;
  onStopSpeaking: () => void;
}

export function WeeklySummaryView({
  activeWeekStart,
  weekExpenses,
  currency,
  summary,
  allSummaries,
  isGenerating,
  error,
  isSpeakingSummary,
  onGenerateSummary,
  onSelectWeek,
  onSpeakSummary,
  onStopSpeaking,
}: WeeklySummaryViewProps) {
  const weekDays = useMemo(() => getWeekDays(activeWeekStart), [activeWeekStart]);
  const totalSpent = useMemo(
    () => weekExpenses.reduce((sum, e) => sum + e.amount, 0),
    [weekExpenses]
  );

  const dailyChartData = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const d of weekDays) totals[d] = 0;
    for (const e of weekExpenses) {
      totals[e.date] = (totals[e.date] ?? 0) + e.amount;
    }
    return weekDays.map((day) => ({
      day,
      label: formatShortDay(day),
      amount: Math.round((totals[day] ?? 0) * 100) / 100,
    }));
  }, [weekDays, weekExpenses]);

  const categoryBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of weekExpenses) {
      map[e.category] = (map[e.category] ?? 0) + e.amount;
    }
    return Object.entries(map)
      .map(([category, amount]) => ({
        category: category as ExpenseCategory,
        amount: Math.round(amount * 100) / 100,
        share: totalSpent > 0 ? (amount / totalSpent) * 100 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [weekExpenses, totalSpent]);

  const topDayEntry = useMemo(() => {
    return dailyChartData.reduce(
      (best, cur) => (cur.amount > best.amount ? cur : best),
      dailyChartData[0] ?? { day: activeWeekStart, label: '—', amount: 0 }
    );
  }, [dailyChartData, activeWeekStart]);

  const totalPotentialSavings = useMemo(() => {
    if (!summary) return 0;
    return summary.spendControlSuggestions.reduce(
      (sum, s) => sum + (s.estimatedWeeklySavings || 0),
      0
    );
  }, [summary]);

  const handleListenSummary = () => {
    if (!summary) return;
    if (isSpeakingSummary) {
      onStopSpeaking();
      return;
    }
    const tips = summary.spendControlSuggestions
      .slice(0, 3)
      .map((s) => `${s.category}: ${s.actionTip}`)
      .join('. ');
    const speechText = `${summary.headline}. ${summary.overview} ${tips ? `Suggestions to minimize spending: ${tips}.` : ''} ${summary.nextWeekFocus}`;
    onSpeakSummary(speechText);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header action row */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/15 pb-5">
          <div>
            <p className="text-xs text-white/75">{formatWeekRange(activeWeekStart)}</p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white">
              Weekly Analysis & Advice
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {summary && (
              <button
                type="button"
                onClick={handleListenSummary}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/30 bg-white/15 px-4 text-xs font-medium text-white hover:bg-white/25 transition-colors whitespace-nowrap backdrop-blur-md"
              >
                {isSpeakingSummary ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current theme-accent-text" />
                    Stop audio
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 theme-accent-text" />
                    Listen
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onGenerateSummary}
              disabled={isGenerating || weekExpenses.length === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              {isGenerating
                ? 'Analyzing…'
                : summary
                  ? 'Refresh summary'
                  : 'Analyze week'}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200/40 bg-red-900/40 px-4 py-3 text-sm text-red-50">
            {error}
          </div>
        )}

        {/* Top 4 KPI numbers (No budget limit!) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 glass-panel rounded-[24px] overflow-hidden">
          <div className="p-3.5 sm:p-5 min-w-0 border-b lg:border-b-0 border-r border-white/12">
            <p className="text-[11px] sm:text-xs text-white/75">Total spent</p>
            <p className="mt-1 font-mono text-lg sm:text-2xl font-semibold tabular-nums text-white truncate">
              {formatMoney(totalSpent, currency)}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-white/65 font-mono tabular-nums">
              {weekExpenses.length} {weekExpenses.length === 1 ? 'entry' : 'entries'}
            </p>
          </div>
          <div className="p-3.5 sm:p-5 min-w-0 border-b lg:border-b-0 lg:border-r border-white/12">
            <p className="text-[11px] sm:text-xs text-white/75">Daily average</p>
            <p className="mt-1 font-mono text-lg sm:text-2xl font-semibold tabular-nums text-white truncate">
              {formatMoney(totalSpent / 7, currency)}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-white/65">Across 7 days</p>
          </div>
          <div className="p-3.5 sm:p-5 min-w-0 border-r border-white/12">
            <p className="text-[11px] sm:text-xs text-white/75">Highest category</p>
            <p className="mt-1 font-display text-base sm:text-lg font-semibold theme-accent-text truncate">
              {categoryBreakdown[0]?.category ?? '—'}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-white/65 font-mono tabular-nums truncate">
              {categoryBreakdown[0]
                ? `${formatMoney(categoryBreakdown[0].amount, currency)} (${Math.round(categoryBreakdown[0].share)}%)`
                : 'No entries'}
            </p>
          </div>
          <div className="p-3.5 sm:p-5 min-w-0">
            <p className="text-[11px] sm:text-xs text-white/75">Peak spend day</p>
            <p className="mt-1 font-display text-base sm:text-lg font-semibold text-white truncate">
              {topDayEntry.amount > 0 ? formatDisplayDate(topDayEntry.day) : '—'}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-white/65 font-mono tabular-nums truncate">
              {topDayEntry.amount > 0 ? formatMoney(topDayEntry.amount, currency) : 'No entries'}
            </p>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 glass-panel rounded-[24px] p-5 flex flex-col">
            <h2 className="font-display text-sm font-semibold text-white mb-4">
              Daily spend this week
            </h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'rgba(255,255,255,0.8)', fontSize: 12 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'rgba(255,255,255,0.72)', fontSize: 11 }}
                    tickFormatter={(v) => formatCompactMoney(Number(v), currency)}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.06)' }}
                    formatter={(value) => [formatMoney(Number(value), currency), 'Spent']}
                    labelFormatter={(_, payload) => {
                      const d = payload?.[0]?.payload?.day;
                      return d ? formatDisplayDate(d) : '';
                    }}
                    contentStyle={{
                      backgroundColor: 'var(--chart-tooltip-bg)',
                      borderRadius: '12px',
                      border: '1px solid var(--chart-tooltip-border)',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="amount" radius={[8, 8, 0, 0]} maxBarSize={44}>
                    {dailyChartData.map((entry) => (
                      <Cell
                        key={entry.day}
                        fill={
                          entry.day === topDayEntry.day && entry.amount > 0
                            ? 'var(--chart-primary)'
                            : 'var(--chart-secondary)'
                        }
                        fillOpacity={entry.day === topDayEntry.day && entry.amount > 0 ? 0.96 : 0.78}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-5 glass-panel rounded-[24px] p-5 flex flex-col">
            <h2 className="font-display text-sm font-semibold text-white mb-4">
              Breakdown by category
            </h2>
            {categoryBreakdown.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-sm text-white/70 py-10">
                Record expenses to see category totals.
              </div>
            ) : (
              <div className="space-y-3.5 flex-1">
                {categoryBreakdown.map((item) => (
                  <div key={item.category}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs mb-1">
                      <span className="font-medium text-white truncate">{item.category}</span>
                      <span className="font-mono tabular-nums text-white/80 shrink-0">
                        {formatMoney(item.amount, currency)} · {Math.round(item.share)}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, item.share)}%`,
                          backgroundColor: CATEGORY_COLORS[item.category] || '#bae6fd',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* NOVA Weekly Summary & Minimize Suggestions */}
        {summary ? (
          <section className="glass-panel rounded-[24px] p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/15 pb-5">
              <div className="max-w-3xl">
                <p className="text-xs theme-accent-text font-medium font-display">
                  NOVA Summary · {summary.language}
                </p>
                <h2 className="mt-1.5 font-display text-xl font-semibold text-white [text-wrap:balance]">
                  {summary.headline}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/85">
                  {summary.overview}
                </p>
              </div>
              {totalPotentialSavings > 0 && (
                <div className="shrink-0 text-left sm:text-right">
                  <p className="text-xs text-white/75">Could save weekly</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums theme-accent-text">
                    {formatMoney(totalPotentialSavings, summary.currency)}
                  </p>
                </div>
              )}
            </div>

            {summary.spendControlSuggestions.length > 0 && (
              <div>
                <h3 className="font-display text-sm font-semibold text-white mb-3">
                  Where NOVA suggests minimizing spend
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/15 text-xs font-medium text-white/80">
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 px-3">Priority</th>
                        <th className="py-2 px-3 text-right">Spent</th>
                        <th className="py-2 px-3 text-right">Suggested target</th>
                        <th className="py-2 px-3 text-right">Could save</th>
                        <th className="py-2 pl-4">Suggestion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/12 text-sm align-top">
                      {summary.spendControlSuggestions.map((s, idx) => (
                        <tr key={`${s.category}-${idx}`}>
                          <td className="py-3.5 pr-4 font-medium text-white whitespace-nowrap">
                            {s.category}
                          </td>
                          <td className="py-3.5 px-3 text-xs font-medium whitespace-nowrap">
                            <span
                              className={
                                s.priority === 'high'
                                  ? 'text-rose-200'
                                  : s.priority === 'medium'
                                    ? 'text-amber-200'
                                    : 'text-white/75'
                              }
                            >
                              {s.priority === 'high'
                                ? 'High priority'
                                : s.priority === 'medium'
                                  ? 'Medium'
                                  : 'Low'}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums text-white/85 whitespace-nowrap">
                            {formatMoney(s.currentSpent, summary.currency)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums text-white whitespace-nowrap">
                            {formatMoney(s.suggestedWeeklyCap, summary.currency)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums theme-accent-text whitespace-nowrap">
                            {formatMoney(s.estimatedWeeklySavings, summary.currency)}
                          </td>
                          <td className="py-3.5 pl-4 min-w-[260px]">
                            <p className="text-sm text-white">{s.actionTip}</p>
                            <p className="mt-1 text-xs text-white/75">{s.reason}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-6 border-t border-white/15 pt-5">
              {summary.positiveHabits.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-semibold text-white mb-2">
                    Positive habits
                  </h3>
                  <ul className="space-y-2 text-sm text-white/85">
                    {summary.positiveHabits.map((habit, i) => (
                      <li key={i} className="leading-relaxed">
                        {i + 1}. {habit}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <h3 className="font-display text-sm font-semibold text-white mb-2">
                  Next week focus
                </h3>
                <p className="text-sm leading-relaxed text-white/90">
                  {summary.nextWeekFocus}
                </p>
              </div>
            </div>
          </section>
        ) : (
          <section className="glass-panel rounded-[24px] px-6 py-12 text-center">
            <h2 className="font-display text-base font-semibold text-white">
              {weekExpenses.length === 0
                ? 'No expenses in this week yet'
                : 'Ready to analyze this week?'}
            </h2>
            <p className="mt-1.5 text-sm text-white/75 max-w-lg mx-auto">
              {weekExpenses.length === 0
                ? 'Record what you spent on the Home screen and NOVA will summarize your week and advise where to minimize spending.'
                : `You logged ${weekExpenses.length} ${weekExpenses.length === 1 ? 'item' : 'items'} totaling ${formatMoney(totalSpent, currency)}. Tap Analyze week to get NOVA’s full summary.`}
            </p>
            {weekExpenses.length > 0 && (
              <button
                type="button"
                onClick={onGenerateSummary}
                disabled={isGenerating}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                {isGenerating ? 'Analyzing…' : 'Analyze week'}
              </button>
            )}
          </section>
        )}

        {/* Saved past summaries */}
        {allSummaries.length > 1 && (
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-white">
              Saved weekly analyses
            </h3>
            <div className="divide-y divide-white/15 glass-panel rounded-[24px] overflow-hidden">
              {allSummaries
                .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
                .map((item) => {
                  const isActive = item.weekStart === activeWeekStart;
                  return (
                    <button
                      key={item.weekStart}
                      type="button"
                      onClick={() => onSelectWeek(item.weekStart)}
                      className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors ${
                        isActive ? 'bg-white/20' : 'hover:bg-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {formatWeekRange(item.weekStart)}
                        </p>
                        <p className="text-xs text-white/75 truncate mt-0.5">
                          {item.headline}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold tabular-nums text-white shrink-0">
                        {formatMoney(item.totalSpent, item.currency)}
                      </span>
                    </button>
                  );
                })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
