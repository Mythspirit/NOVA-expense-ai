import {
  CURRENCY_OPTIONS,
  type CurrencyCode,
  type ExpenseCategory,
  type ExpenseEntry,
  type LocalLedgerData,
} from '../types/expense';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getTodayStr(): string {
  return toDateStr(new Date());
}

/** Returns Monday YYYY-MM-DD for the week containing dateStr */
export function getWeekStart(dateStr: string): string {
  const d = parseDateStr(dateStr);
  const day = d.getDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toDateStr(d);
}

export function addDays(dateStr: string, days: number): string {
  const d = parseDateStr(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function getWeekEnd(weekStart: string): string {
  return addDays(weekStart, 6);
}

export function getWeekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function formatShortDay(dateStr: string): string {
  const d = parseDateStr(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

export function formatDisplayDate(dateStr: string): string {
  const d = parseDateStr(dateStr);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatWeekRange(weekStart: string): string {
  const start = parseDateStr(weekStart);
  const end = parseDateStr(getWeekEnd(weekStart));
  const sameYear = start.getFullYear() === end.getFullYear();
  const startFmt = start.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endFmt = end.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startFmt} – ${endFmt}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function getCurrencySymbol(code: CurrencyCode): string {
  return CURRENCY_OPTIONS.find((c) => c.code === code)?.symbol ?? '$';
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const symbol = getCurrencySymbol(currency);
  const abs = Math.abs(amount);
  const isZeroDecimal = currency === 'JPY';
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: isZeroDecimal ? 0 : 2,
    maximumFractionDigits: isZeroDecimal ? 0 : 2,
  });
  return `${amount < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatCompactMoney(amount: number, currency: CurrencyCode): string {
  const symbol = getCurrencySymbol(currency);
  const isWhole = Math.abs(amount % 1) < 0.005 || currency === 'JPY';
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  });
  return `${symbol}${formatted}`;
}

export function createId(prefix = 'exp'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isSundayOrLateWeek(weekStart: string): boolean {
  const today = getTodayStr();
  const weekEnd = getWeekEnd(weekStart);
  if (today > weekEnd) return true;
  if (today === weekEnd) return true;
  return today >= addDays(weekStart, 5); // Sat or Sun
}

export function createDefaultLedgerData(): LocalLedgerData {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    settings: {
      currency: 'NPR',
      weeklyBudget: 0,
      languagePreference: 'en-US',
      voiceLanguage: 'ne-NP',
      addressAs: 'sir',
      speakReplies: true,
      wakeWordEnabled: false,
    },
    expenses: [],
    messages: [],
    weeklySummaries: {},
  };
}

export function getExpensesForWeek(expenses: ExpenseEntry[], weekStart: string): ExpenseEntry[] {
  const weekEnd = getWeekEnd(weekStart);
  return expenses
    .filter((e) => e.date >= weekStart && e.date <= weekEnd)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function buildWeekCsv(expenses: ExpenseEntry[]): string {
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = ['Date', 'Category', 'Description', 'Amount', 'Currency', 'Source', 'Language', 'Original Input'];
  const rows = expenses.map((e) => [
    e.date,
    e.category,
    e.description,
    e.amount.toFixed(2),
    e.currency,
    e.source,
    e.detectedLanguage ?? '',
    e.originalInput ?? '',
  ]);
  return [header, ...rows].map((row) => row.map(escape).join(',')).join('\n');
}

export const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  'Food & Dining': '#0f766e',
  Groceries: '#15803d',
  Transport: '#1d4ed8',
  Shopping: '#b45309',
  'Bills & Utilities': '#475569',
  Entertainment: '#6d28d9',
  Health: '#be123c',
  Education: '#0369a1',
  Other: '#64748b',
};
