import {
  type AddressHonorific,
  type CurrencyCode,
  type ExpenseCategory,
  type ExpenseEntry,
  type WeeklySummary,
} from '../types/expense';
import { formatMoney, getWeekEnd } from './dateAndFormat';

const CATEGORY_KEYWORDS: Array<{ category: ExpenseCategory; words: string[] }> = [
  {
    category: 'Food & Dining',
    words: ['momo', 'food', 'lunch', 'dinner', 'breakfast', 'coffee', 'tea', 'chai', 'snack', 'pizza', 'burger', 'noodle', 'chowmein', 'khana', 'khaja', 'restaurant', 'cafe', 'drink', 'juice', 'meal'],
  },
  {
    category: 'Groceries',
    words: ['grocery', 'groceries', 'veg', 'vegetable', 'fruit', 'milk', 'bread', 'rice', 'egg', 'meat', 'chicken', 'dal', 'ration', 'tarkari', 'sabji', 'market'],
  },
  {
    category: 'Transport',
    words: ['travel', 'bus', 'taxi', 'auto', 'uber', 'pathao', 'indrive', 'cab', 'train', 'metro', 'fuel', 'petrol', 'gas', 'bike', 'fare', 'ticket', 'ride', 'bhada'],
  },
  {
    category: 'Shopping',
    words: ['cloth', 'clothes', 'clothing', 'shirt', 'tshirt', 't-shirt', 'pant', 'shoe', 'shoes', 'jacket', 'dress', 'kapda', 'lugaa', 'luga', 'amazon', 'shop', 'shopping', 'bag', 'watch', 'gift'],
  },
  {
    category: 'Bills & Utilities',
    words: ['rent', 'electric', 'electricity', 'water', 'internet', 'wifi', 'recharge', 'data', 'phone', 'bill', 'mobile', 'bijli'],
  },
  {
    category: 'Entertainment',
    words: ['movie', 'cinema', 'game', 'netflix', 'spotify', 'concert', 'music', 'party', 'fun'],
  },
  {
    category: 'Health',
    words: ['medicine', 'med', 'doctor', 'hospital', 'pharmacy', 'gym', 'clinic', 'checkup', 'ausadhi', 'dawai'],
  },
  {
    category: 'Education',
    words: ['book', 'books', 'pen', 'course', 'fee', 'tuition', 'school', 'college', 'exam', 'class', 'copy'],
  },
];

function inferCategory(text: string): ExpenseCategory {
  const lower = text.toLowerCase();
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.words.some((w) => lower.includes(w))) {
      return rule.category;
    }
  }
  return 'Other';
}

function cleanLabel(raw: string): string {
  const cleaned = raw
    .replace(/\b(nova|hey|hello|hi|spent|spend|paid|bought|for|on|in|at|of|rs\.?|npr|inr|usd|eur|today|yesterday|aaj|aaja|hijo|maile|mailea|mile|rupaye|rupiya|rupees|money|kharch|kharcha|hua|bhayo|gare|garea|gareko|garchu|ma|pe|ka|ko|the|a|an|my)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Expense';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1, 50);
}

export interface OfflineParsedExpense {
  date: string;
  amount: number;
  category: ExpenseCategory;
  description: string;
  currency: CurrencyCode;
}

/**
 * Offline fallback parser used strictly when the device has no internet connection.
 * Handles phrases like "1000 in cloth, 100 on momo" and "nova mailea aaja tshirt ma 100 rs kharcha garea".
 */
export function parseOfflineExpenses(
  message: string,
  todayDate: string,
  currency: CurrencyCode,
  voiceLanguage = 'ne-NP',
  addressAs: AddressHonorific = 'sir'
): {
  expensesToAdd: OfflineParsedExpense[];
  reply: string;
} {
  const segments = message
    .split(/[,;&\n]+|\band\b|\baur\b|\bर\b|\bra\b/gi)
    .map((s) => s.trim())
    .filter(Boolean);

  const expensesToAdd: OfflineParsedExpense[] = [];

  for (const seg of segments) {
    const numMatch = seg.match(/(\d+(?:\.\d{1,2})?)/);
    if (!numMatch) continue;
    const amount = Math.round(parseFloat(numMatch[1]) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const withoutNum = seg.replace(numMatch[0], ' ');
    const description = cleanLabel(withoutNum);
    const category = inferCategory(seg);

    expensesToAdd.push({
      date: todayDate,
      amount,
      category,
      description,
      currency,
    });
  }

  const isNepali = voiceLanguage.toLowerCase().startsWith('ne');
  const h = addressAs === 'mam' ? "ma'am" : 'sir';
  const hCap = addressAs === 'mam' ? "Ma'am" : 'Sir';

  if (expensesToAdd.length === 0) {
    return {
      expensesToAdd: [],
      reply: isNepali
        ? `${hCap}, ahile offline cha. "tshirt ma 100" jastai amount lekhnus ya + button thichnus, ma offline save garchu.`
        : `You are offline right now, ${h}. Type amounts like "1000 cloth, 100 momo" or use the + button to save locally.`,
    };
  }

  const total = expensesToAdd.reduce((sum, e) => sum + e.amount, 0);
  const listText = expensesToAdd
    .map((e) =>
      isNepali
        ? `${e.description} ma ${formatMoney(e.amount, currency)}`
        : `${formatMoney(e.amount, currency)} for ${e.description}`
    )
    .join(', ');

  return {
    expensesToAdd,
    reply: isNepali
      ? `Huncha ${h}, ma expense save garchu (offline): ${listText} record bhayo (jamma ${formatMoney(total, currency)}).`
      : `Saved offline, ${h}: ${listText} (total ${formatMoney(total, currency)}). Everything is stored on your phone.`,
  };
}

/**
 * Offline weekly summary generator used strictly when the device has no internet connection.
 */
export function generateOfflineWeeklySummary(
  weekStart: string,
  currency: CurrencyCode,
  expenses: ExpenseEntry[],
  addressAs: AddressHonorific = 'sir'
): WeeklySummary {
  const hCap = addressAs === 'mam' ? "Ma'am" : 'Sir';
  const totalSpent = Math.round(expenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
  const byCategory: Record<string, number> = {};
  const byDay: Record<string, number> = {};

  for (const e of expenses) {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
    byDay[e.date] = (byDay[e.date] ?? 0) + e.amount;
  }

  const sortedCats = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  const sortedDays = Object.entries(byDay).sort((a, b) => b[1] - a[1]);

  const topCategory = sortedCats[0]?.[0] ?? 'Other';
  const topDay = sortedDays[0]?.[0] ?? weekStart;

  const suggestions = sortedCats.slice(0, 3).map(([category, spent], idx) => {
    const currentSpent = Math.round(spent * 100) / 100;
    const share = totalSpent > 0 ? Math.round((currentSpent / totalSpent) * 100) : 0;
    const suggestedWeeklyCap = Math.round(currentSpent * 0.8 * 100) / 100;
    const estimatedWeeklySavings = Math.max(0, Math.round((currentSpent - suggestedWeeklyCap) * 100) / 100);
    return {
      category,
      currentSpent,
      suggestedWeeklyCap,
      estimatedWeeklySavings,
      priority: (idx === 0 ? 'high' : idx === 1 ? 'medium' : 'low') as 'high' | 'medium' | 'low',
      reason: `${category} made up ${share}% of your spending this week.`,
      actionTip: `${hCap}, try trimming ${category} by about 20% next week to save ${formatMoney(estimatedWeeklySavings, currency)}.`,
    };
  });

  const zeroDays = Math.max(0, 7 - Object.keys(byDay).length);

  return {
    weekStart,
    weekEnd: getWeekEnd(weekStart),
    generatedAt: new Date().toISOString(),
    language: 'English (Offline)',
    currency,
    totalSpent,
    budgetTarget: 0,
    averageDailySpend: Math.round((totalSpent / 7) * 100) / 100,
    topCategory,
    topDay,
    headline: `Offline summary: ${formatMoney(totalSpent, currency)} spent this week`,
    overview: `${hCap}, your highest spending this week was on ${topCategory} (${formatMoney(byCategory[topCategory] ?? 0, currency)}). I suggest minimizing non-essential items in your top categories next week. Reconnect to the internet anytime for deeper analysis.`,
    spendControlSuggestions: suggestions,
    positiveHabits:
      zeroDays > 0
        ? [`You had ${zeroDays} zero-spend ${zeroDays === 1 ? 'day' : 'days'} this week.`]
        : ['You consistently recorded your expenses throughout the week.'],
    nextWeekFocus: `Focus on reducing ${topCategory} first to keep next week lighter.`,
  };
}
