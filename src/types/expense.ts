export type ExpenseCategory =
  | 'Food & Dining'
  | 'Groceries'
  | 'Transport'
  | 'Shopping'
  | 'Bills & Utilities'
  | 'Entertainment'
  | 'Health'
  | 'Education'
  | 'Other';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Food & Dining',
  'Groceries',
  'Transport',
  'Shopping',
  'Bills & Utilities',
  'Entertainment',
  'Health',
  'Education',
  'Other',
];

export type CurrencyCode = 'USD' | 'INR' | 'NPR' | 'EUR' | 'GBP' | 'JPY' | 'AUD' | 'CAD';

export interface CurrencyOption {
  code: CurrencyCode;
  symbol: string;
  label: string;
}

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: 'USD', symbol: '$', label: 'US Dollar ($)' },
  { code: 'INR', symbol: '₹', label: 'Indian Rupee (₹)' },
  { code: 'NPR', symbol: 'Rs ', label: 'Nepali Rupee (Rs)' },
  { code: 'EUR', symbol: '€', label: 'Euro (€)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (£)' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen (¥)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (A$)' },
  { code: 'CAD', symbol: 'C$', label: 'Canadian Dollar (C$)' },
];

export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'auto', label: 'Auto-detect', nativeLabel: 'Auto-detect' },
  { code: 'en-US', label: 'English', nativeLabel: 'English' },
  { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ne-NP', label: 'Nepali', nativeLabel: 'नेपाली' },
  { code: 'es-ES', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'fr-FR', label: 'French', nativeLabel: 'Français' },
  { code: 'de-DE', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'pt-BR', label: 'Portuguese', nativeLabel: 'Português' },
  { code: 'ar-EG', label: 'Arabic', nativeLabel: 'العربية' },
  { code: 'bn-IN', label: 'Bengali', nativeLabel: 'বাংলা' },
  { code: 'ta-IN', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'ja-JP', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko-KR', label: 'Korean', nativeLabel: '한국어' },
  { code: 'zh-CN', label: 'Chinese', nativeLabel: '中文' },
];

export interface ExpenseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  currency: CurrencyCode;
  category: ExpenseCategory;
  description: string;
  originalInput?: string;
  detectedLanguage?: string;
  source: 'voice' | 'chat' | 'manual';
  createdAt: string; // ISO
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string; // ISO
  source?: 'voice' | 'text';
  detectedLanguage?: string;
  recordedExpenseIds?: string[];
  deletedExpenseIds?: string[];
  isError?: boolean;
}

export interface SpendControlSuggestion {
  category: string;
  currentSpent: number;
  suggestedWeeklyCap: number;
  estimatedWeeklySavings: number;
  priority: 'high' | 'medium' | 'low';
  reason: string;
  actionTip: string;
}

export interface WeeklySummary {
  weekStart: string; // YYYY-MM-DD (Monday)
  weekEnd: string; // YYYY-MM-DD (Sunday)
  generatedAt: string; // ISO
  language: string;
  currency: CurrencyCode;
  totalSpent: number;
  budgetTarget: number;
  averageDailySpend: number;
  topCategory: string;
  topDay: string;
  headline: string;
  overview: string;
  spendControlSuggestions: SpendControlSuggestion[];
  positiveHabits: string[];
  nextWeekFocus: string;
}

export type AddressHonorific = 'sir' | 'mam';

export interface LedgerSettings {
  currency: CurrencyCode;
  weeklyBudget: number;
  languagePreference: string; // UI / default input language ('en-US' default)
  voiceLanguage: string; // Spoken & reply voice language ('ne-NP' default)
  addressAs: AddressHonorific; // How NOVA addresses the user ('sir' | 'mam')
  speakReplies: boolean;
  wakeWordEnabled: boolean;
}

export interface LocalLedgerData {
  schemaVersion: number;
  updatedAt: string;
  settings: LedgerSettings;
  expenses: ExpenseEntry[];
  messages: ChatMessage[];
  weeklySummaries: Record<string, WeeklySummary>; // keyed by weekStart
}

export type ActiveView = 'assistant' | 'ledger' | 'summary' | 'storage';
