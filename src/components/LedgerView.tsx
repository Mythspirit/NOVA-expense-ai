import { useMemo, useState } from 'react';
import { BarChart3, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type CurrencyCode,
  type ExpenseEntry,
  type WeeklySummary,
} from '../types/expense';
import {
  formatCompactMoney,
  formatDisplayDate,
  formatMoney,
  formatShortDay,
  formatWeekRange,
  getTodayStr,
  getWeekDays,
  getWeekStart,
} from '../utils/dateAndFormat';

interface LedgerViewProps {
  activeWeekStart: string;
  allExpenses: ExpenseEntry[];
  summaries: Record<string, WeeklySummary>;
  currency: CurrencyCode;
  onSelectWeek: (weekStart: string) => void;
  onOpenSummaryForWeek: (weekStart: string) => void;
  onAddExpense: (defaultDate?: string) => void;
  onEditExpense: (expense: ExpenseEntry) => void;
  onDeleteExpense: (id: string) => void;
  onExportWeekCsv: (weekStart: string) => void;
}

export function LedgerView({
  activeWeekStart,
  allExpenses,
  summaries,
  currency,
  onSelectWeek,
  onOpenSummaryForWeek,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onExportWeekCsv,
}: LedgerViewProps) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Build list of EVERY week that has expenses (always include activeWeekStart & current week)
  const weeklyGroups = useMemo(() => {
    const map = new Map<string, ExpenseEntry[]>();
    const currentWeek = getWeekStart(getTodayStr());
    map.set(currentWeek, []);
    map.set(activeWeekStart, []);

    for (const e of allExpenses) {
      const ws = getWeekStart(e.date);
      const list = map.get(ws) ?? [];
      list.push(e);
      map.set(ws, list);
    }

    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([weekStart, items]) => {
        const total = items.reduce((sum, item) => sum + item.amount, 0);
        const byCat: Record<string, number> = {};
        for (const item of items) {
          byCat[item.category] = (byCat[item.category] ?? 0) + item.amount;
        }
        const topCategory =
          Object.entries(byCat).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
        return {
          weekStart,
          items,
          total,
          topCategory,
          hasSummary: Boolean(summaries[weekStart]),
        };
      });
  }, [allExpenses, activeWeekStart, summaries]);

  const weekExpenses = useMemo(
    () =>
      (weeklyGroups.find((g) => g.weekStart === activeWeekStart)?.items ?? []).sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      }),
    [weeklyGroups, activeWeekStart]
  );

  const weekDays = useMemo(() => getWeekDays(activeWeekStart), [activeWeekStart]);
  const todayStr = getTodayStr();

  const dailyTotals = useMemo(() => {
    const map: Record<string, number> = {};
    for (const day of weekDays) map[day] = 0;
    for (const e of weekExpenses) {
      map[e.date] = (map[e.date] ?? 0) + e.amount;
    }
    return map;
  }, [weekDays, weekExpenses]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return weekExpenses.filter((e) => {
      if (selectedDay && e.date !== selectedDay) return false;
      if (categoryFilter !== 'All' && e.category !== categoryFilter) return false;
      if (q) {
        const hay = `${e.description} ${e.category} ${e.originalInput ?? ''} ${e.detectedLanguage ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [weekExpenses, selectedDay, categoryFilter, searchQuery]);

  const filteredTotal = filtered.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* All Weeks Archive Selector */}
        <section aria-label="Every week expenses">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-semibold text-white">
              Every week recorded
            </h2>
            <span className="text-xs text-white/75 font-mono tabular-nums">
              {weeklyGroups.length} {weeklyGroups.length === 1 ? 'week' : 'weeks'}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {weeklyGroups.map((group) => {
              const isActive = group.weekStart === activeWeekStart;
              const isCurrent = group.weekStart === getWeekStart(todayStr);
              return (
                <button
                  key={group.weekStart}
                  type="button"
                  onClick={() => {
                    onSelectWeek(group.weekStart);
                    setSelectedDay(null);
                  }}
                  className={`flex flex-col items-start rounded-2xl p-4 text-left transition-all ${
                    isActive
                      ? 'glass-panel ring-1 ring-white/70'
                      : 'glass-row hover:bg-white/[0.22]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2 text-xs">
                    <span className={isActive ? 'theme-accent-text font-medium' : 'text-white/75'}>
                      {isCurrent ? 'Current week' : 'Past week'}
                    </span>
                    <span className="font-mono tabular-nums text-white/70">
                      {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-white">
                    {formatWeekRange(group.weekStart)}
                  </p>
                  <div className="mt-2.5 flex w-full items-baseline justify-between gap-2 pt-2.5 border-t border-white/15">
                    <span className="font-mono text-base font-semibold tabular-nums text-white">
                      {formatMoney(group.total, currency)}
                    </span>
                    <span className="text-xs text-white/75 truncate">
                      {group.items.length > 0 ? group.topCategory : 'No entries'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Selected Week 7-Day Breakdown */}
        <section aria-label="Selected week daily breakdown">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-sm font-semibold text-white">
              {formatWeekRange(activeWeekStart)}
            </h2>
            <div className="flex items-center gap-3 text-xs">
              {selectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="theme-accent-text font-medium hover:underline underline-offset-2"
                >
                  Show all 7 days
                </button>
              )}
              {weekExpenses.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenSummaryForWeek(activeWeekStart)}
                  className="inline-flex items-center gap-1 font-medium text-white hover:opacity-80"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Analyze this week
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-7 glass-panel rounded-2xl divide-x divide-white/12 overflow-hidden">
            {weekDays.map((day) => {
              const total = dailyTotals[day] ?? 0;
              const isSelected = selectedDay === day;
              const isToday = day === todayStr;
              const dayNum = Number(day.slice(-2));
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDay(isSelected ? null : day)}
                  className={`flex flex-col items-center sm:items-start justify-between px-1 sm:px-3.5 py-2.5 sm:py-3 text-center sm:text-left transition-colors min-w-0 ${
                    isSelected ? 'bg-white/25' : 'hover:bg-white/12'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row w-full items-center sm:justify-between gap-0.5 text-[10px] sm:text-xs">
                    <span className={`leading-tight ${isSelected ? 'font-semibold text-white' : 'text-white/70'}`}>
                      {formatShortDay(day)}
                    </span>
                    <span
                      className={`font-mono tabular-nums leading-tight ${
                        isToday ? 'font-semibold theme-accent-text' : 'text-white/65'
                      }`}
                    >
                      {dayNum}
                    </span>
                  </div>
                  <span
                    className={`mt-1.5 w-full truncate font-mono text-[10px] sm:text-sm font-semibold tabular-nums ${
                      total === 0 ? 'text-white/40' : 'text-white'
                    }`}
                  >
                    {total === 0 ? '—' : formatCompactMoney(total, currency)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="relative w-full sm:flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/65" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search item or note…"
                className="h-10 sm:h-9 w-full rounded-xl border border-white/30 bg-white/15 pl-9 pr-3 text-base sm:text-sm text-white placeholder:text-white/60 focus:border-white/65 focus:outline-none backdrop-blur-md"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="h-10 sm:h-9 w-full sm:w-auto rounded-xl border border-white/30 bg-white/15 px-3 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none backdrop-blur-md"
            >
              <option value="All" className="bg-[#18181b] text-white">All categories</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat} className="bg-[#18181b] text-white">
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onExportWeekCsv(activeWeekStart)}
              disabled={weekExpenses.length === 0}
              className="inline-flex h-9 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl border border-white/30 bg-white/15 px-3 text-xs font-medium text-white hover:bg-white/25 disabled:opacity-40 transition-colors whitespace-nowrap backdrop-blur-md"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => onAddExpense(selectedDay || undefined)}
              className="inline-flex h-9 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add expense
            </button>
          </div>
        </div>

        {/* Glass High-Density Table */}
        <div className="overflow-hidden glass-panel rounded-[24px]">
          {filtered.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-white">
                {weekExpenses.length === 0
                  ? 'No expenses recorded in this week yet'
                  : 'No entries match your filter'}
              </p>
              <p className="mt-1 text-xs text-white/70 max-w-md mx-auto">
                Speak or type what you spent on the Home screen, or add an entry manually.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/15 bg-white/[0.08] text-xs font-medium text-white/80">
                    <th className="py-2.5 pl-5 pr-3">Date</th>
                    <th className="py-2.5 px-3">Item</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3 hidden md:table-cell">Method</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 pl-3 pr-5 text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/12 text-sm">
                  {filtered.map((exp) => (
                    <tr key={exp.id} className="h-11 hover:bg-white/[0.09] transition-colors">
                      <td className="py-2 pl-5 pr-3 text-xs text-white/80 whitespace-nowrap font-mono tabular-nums">
                        {formatDisplayDate(exp.date)}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-white">{exp.description}</div>
                        {exp.originalInput && exp.originalInput.toLowerCase() !== exp.description.toLowerCase() && (
                          <div className="truncate max-w-xs text-xs text-white/65">
                            “{exp.originalInput}”
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-xs text-white/80 whitespace-nowrap">
                        {exp.category}
                      </td>
                      <td className="py-2 px-3 text-xs text-white/70 whitespace-nowrap hidden md:table-cell">
                        {exp.source === 'voice' ? 'Voice' : exp.source === 'chat' ? 'Chat' : 'Manual'}
                        {exp.detectedLanguage ? ` · ${exp.detectedLanguage}` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium tabular-nums text-white whitespace-nowrap">
                        {formatMoney(exp.amount, exp.currency)}
                      </td>
                      <td className="py-2 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditExpense(exp)}
                            className="rounded-lg p-1.5 text-white/70 hover:bg-white/15 hover:text-white transition-colors"
                            aria-label={`Edit ${exp.description}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(exp.id)}
                            className="rounded-lg p-1.5 text-white/70 hover:bg-red-500/25 hover:text-red-100 transition-colors"
                            aria-label={`Delete ${exp.description}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-white/15 bg-white/[0.08] text-xs font-semibold text-white/90">
                    <td colSpan={4} className="py-3 pl-5 pr-3">
                      {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
                      {selectedDay ? ` on ${formatDisplayDate(selectedDay)}` : ' in this week'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-sm tabular-nums theme-accent-text">
                      {formatMoney(filteredTotal, currency)}
                    </td>
                    <td className="pr-5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
