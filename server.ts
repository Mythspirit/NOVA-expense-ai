import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared Gemini client for text & structured reasoning
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for transcription (gemini-3.5-transcribe) & TTS (gemini-3.8-flash-lite-tts)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_CATEGORIES = [
  'Food & Dining',
  'Groceries',
  'Transport',
  'Shopping',
  'Bills & Utilities',
  'Entertainment',
  'Health',
  'Education',
  'Other',
] as const;

interface IncomingExpense {
  id?: string;
  date: string;
  amount: number;
  currency?: string;
  category: string;
  description: string;
}

interface AgentResponsePayload {
  intent: 'record_expense' | 'delete_expense' | 'update_budget' | 'answer_question' | 'chat';
  detectedLanguage: string;
  languageCode: string;
  reply: string;
  expensesToAdd: Array<{
    date: string;
    amount: number;
    category: string;
    description: string;
    currency?: string;
  }>;
  expenseIdsToDelete: string[];
  newWeeklyBudget: number | null;
}

function getApiErrorPayload(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('api key not valid')) {
    return {
      status: 403,
      message: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'API rate limit or quota exceeded. Please try again shortly or upgrade your key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Requested Gemini model was not found: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || 'An unexpected error occurred while contacting Gemini.',
  };
}

function normalizeDate(value: string | undefined, fallback: string): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function normalizeCategory(value: string | undefined): string {
  if (!value) return 'Other';
  const match = ALLOWED_CATEGORIES.find(
    (cat) => cat.toLowerCase() === value.trim().toLowerCase()
  );
  if (match) return match;

  const lower = value.toLowerCase();
  if (lower.includes('grocer') || lower.includes('vegg') || lower.includes('market')) return 'Groceries';
  if (lower.includes('food') || lower.includes('dining') || lower.includes('lunch') || lower.includes('dinner') || lower.includes('breakfast') || lower.includes('coffee') || lower.includes('tea') || lower.includes('snack')) return 'Food & Dining';
  if (lower.includes('transport') || lower.includes('travel') || lower.includes('taxi') || lower.includes('uber') || lower.includes('bus') || lower.includes('train') || lower.includes('auto') || lower.includes('fuel') || lower.includes('gas') || lower.includes('petrol')) return 'Transport';
  if (lower.includes('shop') || lower.includes('cloth') || lower.includes('amazon') || lower.includes('gift')) return 'Shopping';
  if (lower.includes('bill') || lower.includes('rent') || lower.includes('electric') || lower.includes('internet') || lower.includes('phone') || lower.includes('util')) return 'Bills & Utilities';
  if (lower.includes('entertain') || lower.includes('movie') || lower.includes('game') || lower.includes('music') || lower.includes('stream')) return 'Entertainment';
  if (lower.includes('health') || lower.includes('med') || lower.includes('doctor') || lower.includes('gym') || lower.includes('pharmacy')) return 'Health';
  if (lower.includes('edu') || lower.includes('book') || lower.includes('course') || lower.includes('school') || lower.includes('tuition')) return 'Education';
  return 'Other';
}

function validateCurrency(input: string | undefined, fallback: string): string {
  const allowed = new Set(['USD', 'INR', 'NPR', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD']);
  if (input && allowed.has(input.toUpperCase())) return input.toUpperCase();
  return allowed.has(fallback) ? fallback : 'USD';
}

async function runWithRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('ECONNRESET');
      if (!isTransient || i === retries) throw err;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

function resolveHonorific(addressAs: unknown): { spoken: string; capitalized: string } {
  const isMam = String(addressAs || '').toLowerCase() === 'mam';
  return isMam
    ? { spoken: "ma'am", capitalized: "Ma'am" }
    : { spoken: 'sir', capitalized: 'Sir' };
}

async function processExpenseMessage(params: {
  message: string;
  todayDate: string;
  activeWeekStart: string;
  currency: string;
  weeklyBudget: number;
  languagePreference: string;
  voiceLanguage: string;
  addressAs?: string;
  recentExpenses: IncomingExpense[];
  recentConversation: Array<{ role: string; text: string }>;
}): Promise<AgentResponsePayload> {
  const {
    message,
    todayDate,
    activeWeekStart,
    currency,
    languagePreference,
    voiceLanguage,
    addressAs,
    recentExpenses,
    recentConversation,
  } = params;

  const honorific = resolveHonorific(addressAs);

  const weekExpensesText = recentExpenses.length
    ? recentExpenses
        .slice(0, 60)
        .map(
          (e) =>
            `- id:${e.id ?? 'none'} | ${e.date} | ${e.amount} ${e.currency ?? currency} | ${e.category} | ${e.description}`
        )
        .join('\n')
    : '(No expenses recorded yet for this week)';

  const totalWeekSpent = recentExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const historyText = recentConversation.length
    ? recentConversation
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
        .join('\n')
    : '(New conversation)';

  const effectiveReplyLang = voiceLanguage || languagePreference || 'ne-NP';
  const languageRule =
    effectiveReplyLang === 'ne-NP'
      ? `ALWAYS write your "reply" field in natural, polite, everyday ROMANIZED NEPALI (written in English letters, NOT Devanagari script so it matches the user's style). Example style: "Huncha ${honorific.spoken}, ma expense save garchu! Aaja T-shirt ma Rs 100 record bhayo." Always set "languageCode" to "ne-NP". Even if the user writes in English or Nepali or mixed (e.g. "nova mailea aaja tshirt ma 100 rs kharcha garea"), respond warmly in Romanized Nepali addressing them respectfully as "${honorific.spoken}".`
      : effectiveReplyLang !== 'auto'
        ? `ALWAYS write your "reply" field in the language corresponding to BCP-47 code "${effectiveReplyLang}", addressing them respectfully as "${honorific.spoken}".`
        : `Detect the exact language/style the user wrote or spoke in (e.g., English, Hindi, Nepali, Romanized Nepali, Hinglish, Spanish, French, Japanese, Arabic, etc.) and write your "reply" field naturally in that SAME language, addressing them respectfully as "${honorific.spoken}".`;

  const systemInstruction = `You are NOVA, a calm, sharp, multilingual personal expense-tracking assistant.

Context:
- Today's date: ${todayDate}
- Active week starts (Monday): ${activeWeekStart}
- Default currency: ${currency}
- Total spent so far this week: ${totalWeekSpent.toFixed(2)} ${currency}

Expenses currently logged in this week:
${weekExpensesText}

Recent conversation:
${historyText}

Rules:
1. Extract ALL distinct expenses mentioned in the user's message into "expensesToAdd". A single sentence can contain multiple expenses (e.g., "1000 in cloth, 100 on momo, 50 on travel", "nova mailea aaja tshirt ma 100 rs kharcha garea", "aaj auto 80 aur chai 30"). Understand Romanized Nepali words naturally: "maile"/"mailea" (I), "aaja" (today), "hijo" (yesterday), "kharcha garea"/"kharcha gare"/"bhayo" (spent), "ma" (on/in).
2. Choose category strictly from: ${ALLOWED_CATEGORIES.join(', ')}.
3. Resolve relative dates relative to today (${todayDate}): "today"/"aaja" -> ${todayDate}, "yesterday"/"hijo" -> subtract 1 day, weekday names -> the matching date within the active week or most recent past occurrence.
4. Keep "description" concise and clear in clean ENGLISH (2–4 words, e.g., "T-shirt", "Momo", "Travel", "Clothing") so the ledger stays clean in English.
5. If the user explicitly asks to delete/remove/undo a logged expense, return matching ID(s) from the list above in "expenseIdsToDelete". Never invent IDs.
6. Set "newWeeklyBudget" to null (this tracker does not enforce weekly spending limits).
7. If the user asks a question about their spending (totals, highest category, what to reduce), answer accurately using the numbers listed above—do NOT add any expense.
8. ${languageRule}
9. Keep "reply" concise (1–2 crisp sentences), warm, and respectful (ALWAYS address the user politely as "${honorific.spoken}" — NEVER use the opposite title). Confirm exactly what was logged and the updated total without mentioning any budget limit. Do not use markdown tables or asterisks.`;

  const responseSchema = {
    type: 'object',
    properties: {
      intent: {
        type: 'string',
        enum: ['record_expense', 'delete_expense', 'update_budget', 'answer_question', 'chat'],
      },
      detectedLanguage: {
        type: 'string',
        description: 'Human-readable language name, e.g. English, Hindi, Hinglish, Nepali, Spanish.',
      },
      languageCode: {
        type: 'string',
        description: 'Best BCP-47 language code, e.g. en-US, hi-IN, ne-NP, es-ES.',
      },
      reply: {
        type: 'string',
        description: 'Natural concise reply in the user language.',
      },
      expensesToAdd: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'YYYY-MM-DD' },
            amount: { type: 'number', description: 'Positive numeric amount' },
            category: { type: 'string', enum: [...ALLOWED_CATEGORIES] },
            description: { type: 'string' },
            currency: { type: 'string' },
          },
          required: ['date', 'amount', 'category', 'description'],
        },
      },
      expenseIdsToDelete: {
        type: 'array',
        items: { type: 'string' },
      },
      newWeeklyBudget: {
        type: ['number', 'null'],
      },
    },
    required: [
      'intent',
      'detectedLanguage',
      'languageCode',
      'reply',
      'expensesToAdd',
      'expenseIdsToDelete',
      'newWeeklyBudget',
    ],
  };

  const interaction = await runWithRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: message,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: responseSchema,
      },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('The AI assistant returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as Partial<AgentResponsePayload>;
  const validIds = new Set(recentExpenses.map((e) => e.id).filter(Boolean));

  const cleanedExpenses = Array.isArray(parsed.expensesToAdd)
    ? parsed.expensesToAdd
        .filter((item) => Number(item.amount) > 0 && Number.isFinite(Number(item.amount)))
        .map((item) => ({
          date: normalizeDate(item.date, todayDate),
          amount: Math.round(Number(item.amount) * 100) / 100,
          category: normalizeCategory(item.category),
          description: String(item.description || 'Expense').trim().slice(0, 80),
          currency: validateCurrency(item.currency, currency),
        }))
    : [];

  const cleanedDeletes = Array.isArray(parsed.expenseIdsToDelete)
    ? parsed.expenseIdsToDelete.filter((id) => typeof id === 'string' && validIds.has(id))
    : [];

  const budgetVal =
    typeof parsed.newWeeklyBudget === 'number' && parsed.newWeeklyBudget > 0 && Number.isFinite(parsed.newWeeklyBudget)
      ? Math.round(parsed.newWeeklyBudget * 100) / 100
      : null;

  return {
    intent: parsed.intent ?? (cleanedExpenses.length > 0 ? 'record_expense' : 'chat'),
    detectedLanguage: parsed.detectedLanguage || 'English',
    languageCode: parsed.languageCode || 'en-US',
    reply: parsed.reply || 'Got it.',
    expensesToAdd: cleanedExpenses,
    expenseIdsToDelete: cleanedDeletes,
    newWeeklyBudget: budgetVal,
  };
}

function createApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/expense-agent', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const {
        message,
        todayDate,
        activeWeekStart,
        currency = 'NPR',
        weeklyBudget = 0,
        languagePreference = 'en-US',
        voiceLanguage = 'ne-NP',
        addressAs = 'sir',
        recentExpenses = [],
        recentConversation = [],
      } = req.body ?? {};

      if (typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Please provide a message to process.' });
        return;
      }

      const fallbackToday = new Date().toISOString().slice(0, 10);
      const result = await processExpenseMessage({
        message: message.trim().slice(0, 2000),
        todayDate: normalizeDate(todayDate, fallbackToday),
        activeWeekStart: normalizeDate(activeWeekStart, fallbackToday),
        currency: validateCurrency(currency, 'NPR'),
        weeklyBudget: Number(weeklyBudget) > 0 ? Number(weeklyBudget) : 0,
        languagePreference: String(languagePreference || 'en-US'),
        voiceLanguage: String(voiceLanguage || 'ne-NP'),
        addressAs: String(addressAs || 'sir'),
        recentExpenses: Array.isArray(recentExpenses) ? recentExpenses : [],
        recentConversation: Array.isArray(recentConversation) ? recentConversation : [],
      });

      res.json(result);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  app.post('/api/expense-agent/audio', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        todayDate,
        activeWeekStart,
        currency = 'NPR',
        weeklyBudget = 0,
        languagePreference = 'en-US',
        voiceLanguage = 'ne-NP',
        addressAs = 'sir',
        recentExpenses = [],
        recentConversation = [],
      } = req.body ?? {};

      const lang = String(voiceLanguage || 'ne-NP');
      const honorific = resolveHonorific(addressAs);
      const buildRetryPayload = () => {
        const reply =
          lang === 'ne-NP'
            ? `Maile ramro sanga sunina ${honorific.spoken}. Kripaya feri bhannuhos na?`
            : lang === 'hi-IN'
              ? `Maine theek se nahi suna ${honorific.spoken}. Kripya phir se bolein?`
              : `Can you please speak again, ${honorific.spoken}? I didn't hear that clearly.`;
        return {
          needsRetry: true,
          transcript: '',
          intent: 'chat',
          detectedLanguage: lang === 'ne-NP' ? 'Nepali' : lang === 'hi-IN' ? 'Hindi' : 'English',
          languageCode: lang === 'auto' ? 'en-US' : lang,
          reply,
          expensesToAdd: [],
          expenseIdsToDelete: [],
          newWeeklyBudget: null,
        };
      };

      if (typeof audioBase64 !== 'string' || audioBase64.length < 100) {
        res.json(buildRetryPayload());
        return;
      }

      const cleanMime = String(mimeType).split(';')[0].trim() || 'audio/webm';
      const languageHint =
        lang === 'ne-NP'
          ? ' The speaker may be speaking Nepali, Romanized Nepali, or Nepali mixed with English (for example: "nova mailea aaja tshirt ma 100 rs kharcha garea"). Write Romanized Nepali or English clearly keeping exact numbers.'
          : languagePreference && languagePreference !== 'auto'
            ? ` The speaker may be using language code ${languagePreference}, or mixing with English.`
            : ' The speaker may speak in any language (such as English, Hindi, Nepali, Hinglish, Spanish, French, Arabic, Japanese, etc.).';

      // Step 1: Multilingual transcription via gemini-3.5-transcribe
      const transcriptionInteraction = await runWithRetry(() =>
        audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: audioBase64,
              mime_type: cleanMime,
            },
            {
              type: 'text',
              text: `Transcribe this spoken expense note verbatim, keeping exact numbers, amounts, currency names, and original language words.${languageHint} If there is no clear speech, return an empty string. Return only the transcript text.`,
            },
          ],
          store: false,
        })
      );

      const transcript = transcriptionInteraction.output_text?.trim() || '';
      if (!transcript || transcript.length < 2) {
        // Politely ask the user to repeat instead of throwing an error banner
        res.json(buildRetryPayload());
        return;
      }

      // Step 2: Parse transcript with the multilingual expense agent
      const fallbackToday = new Date().toISOString().slice(0, 10);
      const agentResult = await processExpenseMessage({
        message: transcript,
        todayDate: normalizeDate(todayDate, fallbackToday),
        activeWeekStart: normalizeDate(activeWeekStart, fallbackToday),
        currency: validateCurrency(currency, 'NPR'),
        weeklyBudget: Number(weeklyBudget) > 0 ? Number(weeklyBudget) : 0,
        languagePreference: String(languagePreference || 'en-US'),
        voiceLanguage: lang,
        addressAs: String(addressAs || 'sir'),
        recentExpenses: Array.isArray(recentExpenses) ? recentExpenses : [],
        recentConversation: Array.isArray(recentConversation) ? recentConversation : [],
      });

      res.json({
        transcript,
        ...agentResult,
      });
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  app.post('/api/weekly-summary', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const {
        weekStart,
        weekEnd,
        currency = 'USD',
        weeklyBudget = 500,
        languagePreference = 'auto',
        addressAs = 'sir',
        expenses = [],
      } = req.body ?? {};
      const honorific = resolveHonorific(addressAs);

      const list: IncomingExpense[] = Array.isArray(expenses) ? expenses : [];
      if (list.length === 0) {
        res.status(400).json({ error: 'Log at least one expense this week before generating a summary.' });
        return;
      }

      const validCurrency = validateCurrency(currency, 'USD');
      const budgetTarget = 0;

      // Exact server-side calculations so numbers are never hallucinated
      const totalSpent = Math.round(list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) * 100) / 100;
      const byCategory: Record<string, number> = {};
      const byDay: Record<string, number> = {};

      for (const e of list) {
        const amt = Number(e.amount) || 0;
        const cat = normalizeCategory(e.category);
        byCategory[cat] = Math.round(((byCategory[cat] || 0) + amt) * 100) / 100;
        byDay[e.date] = Math.round(((byDay[e.date] || 0) + amt) * 100) / 100;
      }

      const sortedCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
      const sortedDays = Object.entries(byDay).sort((a, b) => b[1] - a[1]);
      const topCategory = sortedCategories[0]?.[0] || 'Other';
      const topDay = sortedDays[0]?.[0] || String(weekStart);
      const activeDayCount = Math.max(1, Object.keys(byDay).length);
      const averageDailySpend = Math.round((totalSpent / 7) * 100) / 100;

      // Infer dominant user language if auto
      const languageInstruction =
        languagePreference && languagePreference !== 'auto'
          ? `Write ALL prose fields (headline, overview, reason, actionTip, positiveHabits, nextWeekFocus, language) in the language for BCP-47 code "${languagePreference}". Keep category names matching the provided category strings.`
          : `Inspect the expense descriptions below to infer the user's language (default to English if mixed/unclear) and write ALL prose fields in that language. Keep category names matching the provided category strings.`;

      const promptData = `You are NOVA, a calm, respectful personal expense assistant. Analyze this week of personal expenses purely by spending patterns (there is NO fixed weekly budget limit—never mention being over or under a budget).

Week: ${weekStart} to ${weekEnd}
Currency: ${validCurrency}
Exact Total Spent: ${totalSpent} ${validCurrency}
Daily Average (7 days): ${averageDailySpend} ${validCurrency} (${activeDayCount} active spend days)
Top Category: ${topCategory} (${(byCategory[topCategory] || 0).toFixed(2)} ${validCurrency})
Highest Spend Day: ${topDay} (${(byDay[topDay] || 0).toFixed(2)} ${validCurrency})

Category Totals:
${sortedCategories.map(([cat, amt]) => `- ${cat}: ${amt.toFixed(2)} ${validCurrency} (${((amt / totalSpent) * 100).toFixed(1)}%)`).join('\n')}

Detailed Entries:
${list.map((e) => `- ${e.date} | ${Number(e.amount).toFixed(2)} ${validCurrency} | ${normalizeCategory(e.category)} | ${e.description}`).join('\n')}

Instructions:
- ${languageInstruction}
- Address the user politely as "${honorific.capitalized}" (ALWAYS use "${honorific.spoken}" — never the opposite title) in the overview and advice—for example: "${honorific.capitalized}, this week you spent most on Shopping. I suggest minimizing..."
- Produce 2 to 4 concrete "spendControlSuggestions" targeting the highest discretionary categories where the user can realistically minimize spending. Every suggestion must use the exact currentSpent from Category Totals, propose a realistic lower suggestedWeeklyCap as an optional reduction target, and set estimatedWeeklySavings = currentSpent - suggestedWeeklyCap.
- Include 2 short, encouraging "positiveHabits" grounded in the actual entries (e.g., low-spend days, controlled essentials).
- Give one crisp "nextWeekFocus" sentence suggesting what to minimize next week.
- Be warm, clear, respectful, and specific to the actual items recorded.`;

      const summarySchema = {
        type: 'object',
        properties: {
          language: { type: 'string' },
          headline: { type: 'string' },
          overview: { type: 'string' },
          spendControlSuggestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: { type: 'string' },
                currentSpent: { type: 'number' },
                suggestedWeeklyCap: { type: 'number' },
                estimatedWeeklySavings: { type: 'number' },
                priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                reason: { type: 'string' },
                actionTip: { type: 'string' },
              },
              required: [
                'category',
                'currentSpent',
                'suggestedWeeklyCap',
                'estimatedWeeklySavings',
                'priority',
                'reason',
                'actionTip',
              ],
            },
          },
          positiveHabits: {
            type: 'array',
            items: { type: 'string' },
          },
          nextWeekFocus: { type: 'string' },
        },
        required: [
          'language',
          'headline',
          'overview',
          'spendControlSuggestions',
          'positiveHabits',
          'nextWeekFocus',
        ],
      };

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: promptData,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: summarySchema,
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The AI returned an empty summary.');
      }

      const aiParsed = JSON.parse(rawText);

      const normalizedSuggestions = Array.isArray(aiParsed.spendControlSuggestions)
        ? aiParsed.spendControlSuggestions.map((s: Record<string, unknown>) => {
            const cat = normalizeCategory(String(s.category || 'Other'));
            const currentSpent = byCategory[cat] ?? Math.max(0, Number(s.currentSpent) || 0);
            const rawCap = Number(s.suggestedWeeklyCap);
            const suggestedWeeklyCap =
              Number.isFinite(rawCap) && rawCap >= 0 && rawCap <= currentSpent
                ? Math.round(rawCap * 100) / 100
                : Math.round(currentSpent * 0.75 * 100) / 100;
            const estimatedWeeklySavings = Math.max(
              0,
              Math.round((currentSpent - suggestedWeeklyCap) * 100) / 100
            );
            const priority =
              s.priority === 'high' || s.priority === 'medium' || s.priority === 'low'
                ? s.priority
                : 'medium';
            return {
              category: cat,
              currentSpent,
              suggestedWeeklyCap,
              estimatedWeeklySavings,
              priority,
              reason: String(s.reason || ''),
              actionTip: String(s.actionTip || ''),
            };
          })
        : [];

      res.json({
        weekStart: String(weekStart),
        weekEnd: String(weekEnd),
        generatedAt: new Date().toISOString(),
        language: String(aiParsed.language || 'English'),
        currency: validCurrency,
        totalSpent,
        budgetTarget,
        averageDailySpend,
        topCategory,
        topDay,
        headline: String(aiParsed.headline || 'Weekly Spending Summary'),
        overview: String(aiParsed.overview || ''),
        spendControlSuggestions: normalizedSuggestions,
        positiveHabits: Array.isArray(aiParsed.positiveHabits)
          ? aiParsed.positiveHabits.map(String)
          : [],
        nextWeekFocus: String(aiParsed.nextWeekFocus || ''),
      });
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // Fast in-memory cache for repeated short TTS replies (e.g., wake greetings)
  const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>();
  const TTS_CACHE_MAX = 40;

  async function synthesizeSpeech(text: string, languageCode: string) {
    const cleanText = text.trim().slice(0, 1200);
    const cleanLang = String(languageCode || 'ne-NP');
    const cacheKey = `${cleanLang}::${cleanText}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) return cached;

    const interaction = await runWithRetry(() =>
      audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, calm, clear personal finance assistant',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: cleanLang,
              voice: 'Kore',
            },
          ],
        },
        store: false,
      })
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return null;
    }

    const result = {
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    };
    if (ttsCache.size >= TTS_CACHE_MAX) {
      const oldest = ttsCache.keys().next().value;
      if (oldest) ttsCache.delete(oldest);
    }
    ttsCache.set(cacheKey, result);
    return result;
  }

  // Instant phonetic matcher for any way of calling NOVA (zero LLM latency)
  function matchWakePhrase(transcript: string): { triggered: boolean; hasExpenseContent: boolean } {
    const raw = transcript.trim();
    if (!raw) return { triggered: false, hasExpenseContent: false };
    const lower = raw.toLowerCase();

    // Matches English, Romanized Nepali/Hindi, Devanagari, and common phonetic mishearings
    const novaWordRegex =
      /(?:^|[\s,.'!?-])(nova+|nowa|noah|nava|noha|noba|nopa|novah|novaa|nova's|no\s*va|नोवा|नोभा|नोबा|नोआ|नोव)(?:$|[\s,.'!?-])/i;
    const greetingWakeRegex =
      /\b(hey|hello|hi|ok|okay|yo|suno|sun|listen|o|oh|wake\s*up|are\s*you\s*there|you\s*there|u\s*there)\b.{0,22}\b(nova+|nowa|noah|nava|noha|noba|novah|no\s*va)\b/i;

    const triggered = novaWordRegex.test(raw) || greetingWakeRegex.test(lower);
    if (!triggered) return { triggered: false, hasExpenseContent: false };

    // Detect if the user ALREADY included an expense amount in the same sentence
    const hasDigit = /\d+/.test(lower);
    const hasExpenseWord =
      /\b(spent|spend|paid|pay|bought|buy|cost|rs|rupee|rupees|npr|inr|dollar|dollars|kharcha|kharch|bhayo|diyo|liyo|momo|cloth|shirt|tshirt|t-shirt|travel|auto|bus|taxi|lunch|dinner|breakfast|chai|tea|coffee|food|grocery|groceries|hundred|thousand|fifty|twenty)\b/i.test(
        lower
      );
    const hasExpenseContent = hasDigit || hasExpenseWord;

    return { triggered: true, hasExpenseContent };
  }

  function getInstantWakeReply(
    voiceLanguage: string,
    addressAs: unknown = 'sir'
  ): { reply: string; languageCode: string } {
    const h = resolveHonorific(addressAs);
    if (voiceLanguage === 'ne-NP') {
      return {
        reply: `Namaste ${h.spoken}! Aaja ko din kasto rahyo? Aaja kehi kharcha garnu bhayo?`,
        languageCode: 'ne-NP',
      };
    }
    if (voiceLanguage === 'hi-IN') {
      return {
        reply: `Namaste ${h.spoken}! Aaj ka din kaisa raha? Aaj kuch kharch kiya kya?`,
        languageCode: 'hi-IN',
      };
    }
    return {
      reply: `Hello ${h.spoken}! How was your day? Did you spend anything today?`,
      languageCode: voiceLanguage && voiceLanguage !== 'auto' ? voiceLanguage : 'en-US',
    };
  }

  app.post('/api/tts', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const { text, languageCode = 'ne-NP' } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech playback.' });
        return;
      }

      const audio = await synthesizeSpeech(text, String(languageCode || 'ne-NP'));
      if (!audio) {
        res.status(502).json({ error: 'No audio was generated for this reply.' });
        return;
      }

      res.json(audio);
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // Pre-warm both Sir and Ma'am wake greetings in background on server start
  if (process.env.GEMINI_API_KEY) {
    setTimeout(() => {
      for (const h of ['sir', 'mam']) {
        const ne = getInstantWakeReply('ne-NP', h);
        synthesizeSpeech(ne.reply, ne.languageCode).catch(() => {});
        const en = getInstantWakeReply('en-US', h);
        synthesizeSpeech(en.reply, en.languageCode).catch(() => {});
      }
    }, 1200);
  }

  app.post('/api/wake-check', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    try {
      const {
        audioBase64,
        mimeType = 'audio/wav',
        languagePreference = 'en-US',
        voiceLanguage = 'ne-NP',
        addressAs = 'sir',
      } = req.body ?? {};
      const lang = String(voiceLanguage || 'ne-NP');
      if (typeof audioBase64 !== 'string' || audioBase64.length < 250) {
        res.json({ triggered: false, transcript: '', hasExpenseContent: false, reply: '', languageCode: lang });
        return;
      }

      const cleanMime = String(mimeType).split(';')[0].trim() || 'audio/wav';
      const languageHint =
        lang === 'ne-NP'
          ? ' The speaker may say "Hey Nova", "Hello Nova", "Nova wake up", "Nova you there?", or speak Nepali/Romanized Nepali/English.'
          : languagePreference && languagePreference !== 'auto'
            ? ` Language hint: ${languagePreference} (may say "Hey Nova" in English).`
            : ' The speaker may say "Hey Nova", "Hello Nova", or speak English, Hindi, Nepali, or Hinglish.';

      // Single fast transcription call (~0.6s) — no second slow LLM call!
      const trans = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: cleanMime,
          },
          {
            type: 'text',
            text: `Transcribe any clear speech verbatim. If only silence or background noise, return an empty string.${languageHint} Return only the transcript.`,
          },
        ],
        store: false,
      });

      const transcript = (trans.output_text || '').trim();
      if (!transcript || transcript.length < 2) {
        res.json({ triggered: false, transcript: '', hasExpenseContent: false, reply: '', languageCode: lang });
        return;
      }

      const match = matchWakePhrase(transcript);
      const instant = getInstantWakeReply(lang, addressAs);

      res.json({
        triggered: match.triggered,
        transcript,
        hasExpenseContent: match.hasExpenseContent,
        languageCode: instant.languageCode,
        reply: match.triggered ? instant.reply : '',
      });
    } catch (err) {
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  // Ensure unknown /api routes always return JSON instead of HTML fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Ensure JSON body-parse / payload errors on /api return JSON instead of Express HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status = errObj?.status || errObj?.statusCode || (errObj?.type === 'entity.too.large' ? 413 : 400);
    const message =
      errObj?.type === 'entity.too.large'
        ? 'Audio recording was too large. Please try a shorter voice note.'
        : errObj?.type === 'entity.parse.failed'
          ? 'Invalid request payload sent to the server.'
          : errObj?.message || 'Unexpected server error.';
    res.status(status).json({ error: message });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pocket Ledger server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
