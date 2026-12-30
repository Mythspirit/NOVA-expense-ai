import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Droplets,
  FolderOpen,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  X,
} from 'lucide-react';
import {
  type ActiveView,
  type ChatMessage,
  type CurrencyCode,
  type ExpenseCategory,
  type ExpenseEntry,
  type LedgerSettings,
  type LocalLedgerData,
  type WeeklySummary,
} from './types/expense';
import {
  addDays,
  createDefaultLedgerData,
  createId,
  formatMoney,
  formatWeekRange,
  getExpensesForWeek,
  getTodayStr,
  getWeekEnd,
  getWeekStart,
} from './utils/dateAndFormat';
import {
  checkFolderPermission,
  clearHandleFromIndexedDB,
  downloadAllCsv,
  downloadJsonBackup,
  downloadWeekCsv,
  loadFromLocalStorage,
  loadHandleFromIndexedDB,
  parseImportedJsonFile,
  pickLocalFolder,
  readLedgerFromFolder,
  saveHandleToIndexedDB,
  saveToLocalStorage,
  writeLedgerToFolder,
  type DirectoryHandleLike,
} from './utils/localFolderStorage';
import { useWakeWord } from './hooks/useWakeWord';
import { useVoiceRecorder, type RecordedAudioResult } from './hooks/useVoiceRecorder';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  generateOfflineWeeklySummary,
  parseOfflineExpenses,
} from './utils/offlineParser';
import { DynamicNotchPill, DynamicNotchPopup } from './components/DynamicNotchPopup';
import { AssistantView } from './components/AssistantView';
import { LedgerView } from './components/LedgerView';
import { WeeklySummaryView } from './components/WeeklySummaryView';
import { StorageView } from './components/StorageView';
import { ExpenseModal } from './components/ExpenseModal';
import { PWAInstallButton } from './components/PWAInstallButton';

interface AgentApiResponse {
  needsRetry?: boolean;
  transcript?: string;
  intent: string;
  detectedLanguage: string;
  languageCode: string;
  reply: string;
  expensesToAdd: Array<{
    date: string;
    amount: number;
    category: ExpenseCategory;
    description: string;
    currency?: CurrencyCode;
  }>;
  expenseIdsToDelete: string[];
  newWeeklyBudget: number | null;
}

const NAV_ITEMS: Array<{ id: ActiveView; label: string; icon: typeof MessageSquare }> = [
  { id: 'assistant', label: 'Home', icon: MessageSquare },
  { id: 'ledger', label: 'All Weeks', icon: CalendarDays },
  { id: 'summary', label: 'Summary', icon: BarChart3 },
  { id: 'storage', label: 'Storage', icon: FolderOpen },
];

const GREETING_STORAGE_KEY = 'nova_last_greet_date_v2';
const THEME_STORAGE_KEY = 'nova_theme_v1';
type AppTheme = 'obsidian' | 'glacier';

function loadInitialTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'obsidian' || saved === 'glacier') return saved;
  } catch {
    // ignore
  }
  return 'obsidian';
}

function playWakeChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {
    // ignore
  }
}

async function fetchApiJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit,
  fallbackError: string,
  retries = 0
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, init);
    const raw = await res.text();
    const contentType = res.headers.get('content-type') || '';
    const looksLikeJson =
      contentType.includes('application/json') ||
      raw.trimStart().startsWith('{') ||
      raw.trimStart().startsWith('[');

    if (looksLikeJson && raw.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      if (parsed && typeof parsed === 'object') {
        if (!res.ok) {
          const msg = (parsed as { error?: string }).error || fallbackError;
          throw new Error(msg);
        }
        return parsed as T;
      }
    }

    // Transient gateway/HTML error: retry once if configured
    const isTransientHtml = res.status >= 502 || res.status === 500 || raw.trimStart().startsWith('<');
    if (res.status === 413) {
      throw new Error('Recording was too large. Please try a shorter voice note.');
    }
    lastError = new Error(
      res.status >= 500
        ? 'Could not reach NOVA right now. Please try again in a moment.'
        : raw.trimStart().startsWith('<')
          ? 'The server returned a webpage instead of data. Please refresh and try again.'
          : fallbackError
    );

    if (isTransientHtml && attempt < retries) {
      await new Promise((r) => setTimeout(r, 650));
      continue;
    }
    throw lastError;
  }
  throw lastError || new Error(fallbackError);
}

export default function App() {
  const [data, setData] = useState<LocalLedgerData>(() => loadFromLocalStorage());
  const [activeView, setActiveView] = useState<ActiveView>('assistant');
  const [activeWeekStart, setActiveWeekStart] = useState<string>(() => getWeekStart(getTodayStr()));
  const [isAgentBusy, setIsAgentBusy] = useState(false);
  const [isSummaryBusy, setIsSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [appTheme, setAppTheme] = useState<AppTheme>(() => loadInitialTheme());
  const isOnline = useOnlineStatus();

  useEffect(() => {
    document.documentElement.dataset.theme = appTheme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, appTheme);
    } catch {
      // ignore
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', appTheme === 'obsidian' ? '#0a0a0c' : '#5f788e');
    }
  }, [appTheme]);

  // Notch popup state
  const [notchExpanded, setNotchExpanded] = useState(false);
  const [notchReply, setNotchReply] = useState<string | null>(null);
  const notchHideTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const startAutoListenRef = useRef<(() => Promise<void>) | null>(null);

  // Mobile slide-over sidebar drawer
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultDate, setModalDefaultDate] = useState<string | undefined>(undefined);
  const [editingExpense, setEditingExpense] = useState<ExpenseEntry | null>(null);

  // Local folder handle state
  const folderHandleRef = useRef<DirectoryHandleLike | null>(null);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [folderPermission, setFolderPermission] = useState<'connected' | 'needs-permission' | 'disconnected'>('disconnected');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [savedFiles, setSavedFiles] = useState<string[]>([]);
  const [folderError, setFolderError] = useState<string | null>(null);

  // TTS Audio playback
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  // Toast notice
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Optional desktop always-on-top Document Picture-in-Picture mini notch
  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const canPopOut = typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  const closePipWindow = useCallback(() => {
    try {
      pipWindowRef.current?.close();
    } catch {
      // ignore
    }
    pipWindowRef.current = null;
    setPipContainer(null);
  }, []);

  const togglePipWindow = useCallback(async () => {
    if (pipWindowRef.current) {
      closePipWindow();
      return;
    }
    try {
      const dpi = (
        window as unknown as {
          documentPictureInPicture?: {
            requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
          };
        }
      ).documentPictureInPicture;
      if (!dpi) return;
      const win = await dpi.requestWindow({ width: 490, height: 300 });
      pipWindowRef.current = win;
      win.document.documentElement.dataset.theme = appTheme;

      // Mirror app stylesheets into floating mini window
      for (const sheet of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
        win.document.head.appendChild(sheet.cloneNode(true));
      }
      win.document.body.className = 'liquid-backdrop m-0 overflow-hidden text-white';
      const mount = win.document.createElement('div');
      mount.id = 'nova-pip-root';
      mount.style.width = '100%';
      mount.style.height = '100%';
      win.document.body.appendChild(mount);
      setPipContainer(mount);
      setNotchExpanded(true);

      win.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setPipContainer(null);
      });
    } catch {
      showToast('Floating window is not supported in this browser tab.');
    }
  }, [appTheme, closePipWindow, showToast]);

  useEffect(() => {
    if (pipWindowRef.current) {
      pipWindowRef.current.document.documentElement.dataset.theme = appTheme;
    }
  }, [appTheme]);

  useEffect(() => () => closePipWindow(), [closePipWindow]);

  const flashNotchReply = useCallback((text: string) => {
    setNotchReply(text);
    setNotchExpanded(true);
    if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
    notchHideTimerRef.current = window.setTimeout(() => {
      setNotchExpanded(false);
    }, 5500);
  }, []);

  // Automatically ask on fresh start: "Did you spend anything today? What all did you spend on?"
  useEffect(() => {
    const today = getTodayStr();
    const alreadyGreeted = (() => {
      try {
        return sessionStorage.getItem(GREETING_STORAGE_KEY) === today;
      } catch {
        return false;
      }
    })();

    setData((prev) => {
      if (prev.messages.length > 0 && alreadyGreeted) return prev;
      const lastMsg = prev.messages[prev.messages.length - 1];
      const alreadyAskedToday =
        lastMsg &&
        lastMsg.role === 'assistant' &&
        lastMsg.timestamp.slice(0, 10) === today &&
        lastMsg.text.toLowerCase().includes('spend anything today');
      if (alreadyAskedToday) return prev;

      const greetingMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: 'Did you spend anything today? What all did you spend on?',
        timestamp: new Date().toISOString(),
        detectedLanguage: 'English',
      };
      try {
        sessionStorage.setItem(GREETING_STORAGE_KEY, today);
      } catch {
        // ignore
      }
      return {
        ...prev,
        messages: [...prev.messages, greetingMsg],
      };
    });
  }, []);

  // Load remembered local folder handle on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const savedHandle = await loadHandleFromIndexedDB();
      if (!savedHandle || !active) return;
      folderHandleRef.current = savedHandle;
      setFolderName(savedHandle.name);
      try {
        const perm = await checkFolderPermission(savedHandle, false);
        if (!active) return;
        if (perm === 'granted') {
          setFolderPermission('connected');
          const fromDisk = await readLedgerFromFolder(savedHandle);
          if (fromDisk && active && fromDisk.updatedAt > loadFromLocalStorage().updatedAt) {
            setData((prev) => ({
              ...fromDisk,
              messages: prev.messages,
            }));
            saveToLocalStorage(fromDisk);
          }
        } else {
          setFolderPermission('needs-permission');
        }
      } catch {
        if (active) setFolderPermission('needs-permission');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Auto-save to localStorage & connected user folder
  const syncTimerRef = useRef<number | null>(null);
  useEffect(() => {
    saveToLocalStorage(data);

    if (folderPermission !== 'connected' || !folderHandleRef.current) return;
    if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);

    syncTimerRef.current = window.setTimeout(async () => {
      const handle = folderHandleRef.current;
      if (!handle) return;
      try {
        const { filesWritten } = await writeLedgerToFolder(handle, data, activeWeekStart);
        setSavedFiles(filesWritten);
        setLastSavedAt(new Date().toISOString());
        setFolderError(null);
      } catch (err) {
        setFolderError(
          err instanceof Error ? err.message : 'Unable to write to the connected local folder.'
        );
      }
    }, 350);

    return () => {
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    };
  }, [data, activeWeekStart, folderPermission]);

  const ttsCacheRef = useRef<Map<string, string>>(new Map());

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setSpeakingMessageId(null);
  }, []);

  const speakText = useCallback(
    async (messageId: string, text: string, languageCode?: string): Promise<void> => {
      stopSpeaking();
      setSpeakingMessageId(messageId);
      try {
        const resolvedLang =
          languageCode && languageCode !== 'auto'
            ? languageCode
            : data.settings.voiceLanguage || (data.settings.languagePreference !== 'auto'
                ? data.settings.languagePreference
                : 'ne-NP');

        const cacheKey = `${resolvedLang}::${text.trim()}`;
        let audioSrc = ttsCacheRef.current.get(cacheKey);

        if (!audioSrc) {
          const payload = await fetchApiJson<{ audioBase64?: string; mimeType?: string }>(
            '/api/tts',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, languageCode: resolvedLang }),
            },
            'Could not generate spoken audio.',
            1
          );
          audioSrc = `data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`;
          if (ttsCacheRef.current.size >= 24) {
            const oldest = ttsCacheRef.current.keys().next().value;
            if (oldest) ttsCacheRef.current.delete(oldest);
          }
          ttsCacheRef.current.set(cacheKey, audioSrc);
        }

        await new Promise<void>((resolve) => {
          const audio = new Audio(audioSrc);
          audioRef.current = audio;
          audio.onended = () => {
            setSpeakingMessageId(null);
            resolve();
          };
          audio.onerror = () => {
            setSpeakingMessageId(null);
            resolve();
          };
          audio.play().catch(() => {
            setSpeakingMessageId(null);
            resolve();
          });
        });
      } catch (err) {
        setSpeakingMessageId(null);
        showToast(err instanceof Error ? err.message : 'Audio playback failed.');
      }
    },
    [data.settings.languagePreference, data.settings.voiceLanguage, showToast, stopSpeaking]
  );

  // Pre-warm the instant wake greeting audio in browser memory when wake mode is active
  useEffect(() => {
    if (!data.settings.wakeWordEnabled || !data.settings.speakReplies || !isOnline) return;
    const lang = data.settings.voiceLanguage || 'ne-NP';
    const addressAs = data.settings.addressAs || 'sir';
    const h = addressAs === 'mam' ? "ma'am" : 'sir';
    const phrase =
      lang === 'ne-NP'
        ? `Namaste ${h}! Aaja ko din kasto rahyo? Aaja kehi kharcha garnu bhayo?`
        : lang === 'hi-IN'
          ? `Namaste ${h}! Aaj ka din kaisa raha? Aaj kuch kharch kiya kya?`
          : `Hello ${h}! How was your day? Did you spend anything today?`;
    const resolvedLang = lang === 'auto' ? 'en-US' : lang;
    const cacheKey = `${resolvedLang}::${phrase}`;
    if (ttsCacheRef.current.has(cacheKey)) return;

    fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: phrase, languageCode: resolvedLang }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const p = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (p.audioBase64) {
          ttsCacheRef.current.set(
            cacheKey,
            `data:${p.mimeType || 'audio/wav'};base64,${p.audioBase64}`
          );
        }
      })
      .catch(() => {});
  }, [
    data.settings.wakeWordEnabled,
    data.settings.speakReplies,
    data.settings.voiceLanguage,
    data.settings.addressAs,
    isOnline,
  ]);

  // Ask notification permission once when wake word is enabled so hidden tabs can alert the user
  useEffect(() => {
    if (!data.settings.wakeWordEnabled) return;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, [data.settings.wakeWordEnabled]);

  useEffect(() => {
    return () => stopSpeaking();
  }, [stopSpeaking]);

  const weekExpenses = useMemo(
    () => getExpensesForWeek(data.expenses, activeWeekStart),
    [data.expenses, activeWeekStart]
  );
  const activeWeekSummary = data.weeklySummaries[activeWeekStart] ?? null;
  const allSummaries = useMemo(
    () => Object.values(data.weeklySummaries),
    [data.weeklySummaries]
  );

  const updateSettings = useCallback((partial: Partial<LedgerSettings>) => {
    setData((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      settings: {
        ...prev.settings,
        ...partial,
      },
    }));
  }, []);

  const applyAgentResult = useCallback(
    (userText: string, source: 'voice' | 'text', result: AgentApiResponse) => {
      const now = new Date().toISOString();
      const newExpenses: ExpenseEntry[] = (result.expensesToAdd || []).map((item) => ({
        id: createId('exp'),
        date: item.date,
        amount: item.amount,
        currency: item.currency || data.settings.currency,
        category: item.category,
        description: item.description,
        originalInput: userText,
        detectedLanguage: result.detectedLanguage,
        source: source === 'voice' ? 'voice' : 'chat',
        createdAt: now,
      }));

      const deleteSet = new Set(result.expenseIdsToDelete || []);

      const userMsg: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        text: userText,
        timestamp: now,
        source,
        detectedLanguage: result.detectedLanguage,
      };

      const assistantMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: result.reply,
        timestamp: new Date().toISOString(),
        detectedLanguage: result.detectedLanguage,
        recordedExpenseIds: newExpenses.map((e) => e.id),
        deletedExpenseIds: Array.from(deleteSet),
      };

      setData((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        expenses: [
          ...newExpenses,
          ...prev.expenses.filter((e) => !deleteSet.has(e.id)),
        ],
        messages: [...prev.messages, userMsg, assistantMsg],
      }));

      // Pop the top Liquid Glass notch with NOVA's confirmation!
      flashNotchReply(result.reply);

      if (data.settings.speakReplies && result.reply) {
        void speakText(assistantMsg.id, result.reply, result.languageCode);
      }
    },
    [data.settings.currency, data.settings.speakReplies, flashNotchReply, speakText]
  );

  const appendErrorMsg = useCallback((message: string) => {
    const errMsg: ChatMessage = {
      id: createId('msg'),
      role: 'assistant',
      text: message,
      timestamp: new Date().toISOString(),
      isError: true,
    };
    setData((prev) => ({
      ...prev,
      messages: [...prev.messages, errMsg],
    }));
    flashNotchReply(message);
  }, [flashNotchReply]);

  const handleSendText = useCallback(
    async (text: string) => {
      const addressAs = data.settings.addressAs || 'sir';
      if (!navigator.onLine) {
        const offline = parseOfflineExpenses(
          text,
          getTodayStr(),
          data.settings.currency,
          data.settings.voiceLanguage,
          addressAs
        );
        applyAgentResult(text, 'text', {
          intent: offline.expensesToAdd.length > 0 ? 'record_expense' : 'chat',
          detectedLanguage: 'Offline',
          languageCode: data.settings.voiceLanguage || 'en-US',
          reply: offline.reply,
          expensesToAdd: offline.expensesToAdd,
          expenseIdsToDelete: [],
          newWeeklyBudget: null,
        });
        return;
      }

      setIsAgentBusy(true);
      try {
        const payload = await fetchApiJson<AgentApiResponse>(
          '/api/expense-agent',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: text,
              todayDate: getTodayStr(),
              activeWeekStart,
              currency: data.settings.currency,
              weeklyBudget: 0,
              languagePreference: data.settings.languagePreference,
              voiceLanguage: data.settings.voiceLanguage,
              addressAs,
              recentExpenses: weekExpenses,
              recentConversation: data.messages.slice(-6).map((m) => ({
                role: m.role,
                text: m.text,
              })),
            }),
          },
          'Failed to reach NOVA.',
          1
        );

        retryCountRef.current = 0;
        applyAgentResult(text, 'text', payload);
      } catch (err) {
        appendErrorMsg(
          err instanceof Error ? err.message : 'Something went wrong while processing your message.'
        );
      } finally {
        setIsAgentBusy(false);
      }
    },
    [
      activeWeekStart,
      appendErrorMsg,
      applyAgentResult,
      data.messages,
      data.settings.addressAs,
      data.settings.currency,
      data.settings.languagePreference,
      data.settings.voiceLanguage,
      weekExpenses,
    ]
  );

  const presentRetryPrompt = useCallback(
    (replyText: string, languageCode: string) => {
      const retryMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: replyText,
        timestamp: new Date().toISOString(),
        detectedLanguage: languageCode,
      };
      setData((prev) => ({
        ...prev,
        messages: [...prev.messages, retryMsg],
      }));

      const shouldAutoRelisten = retryCountRef.current < 1;
      if (shouldAutoRelisten) {
        retryCountRef.current += 1;
        if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
        setNotchReply(replyText);
        setNotchExpanded(true);
        if (data.settings.speakReplies) {
          void speakText(retryMsg.id, replyText, languageCode).then(() => {
            void startAutoListenRef.current?.();
          });
        } else {
          void startAutoListenRef.current?.();
        }
      } else {
        retryCountRef.current = 0;
        flashNotchReply(replyText);
        if (data.settings.speakReplies) {
          void speakText(retryMsg.id, replyText, languageCode);
        }
      }
    },
    [data.settings.speakReplies, flashNotchReply, speakText]
  );

  const handleSendAudio = useCallback(
    async (audio: RecordedAudioResult) => {
      const addressAs = data.settings.addressAs || 'sir';
      const h = addressAs === 'mam' ? "ma'am" : 'sir';
      const voiceLang = data.settings.voiceLanguage || 'ne-NP';

      if (!navigator.onLine) {
        const offlineMsg =
          voiceLang === 'ne-NP'
            ? `Maaf garnus ${h}, ahile offline cha. Internet aaye pachi bolera save garna saknu huncha, ya type garera save garnus.`
            : `You are offline right now, ${h}. Voice needs internet, so please type amounts like "100 momo" or tap + to save locally.`;
        presentRetryPrompt(offlineMsg, voiceLang);
        return;
      }

      setIsAgentBusy(true);
      try {
        const payload = await fetchApiJson<AgentApiResponse>(
          '/api/expense-agent/audio',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: audio.base64,
              mimeType: audio.mimeType,
              todayDate: getTodayStr(),
              activeWeekStart,
              currency: data.settings.currency,
              weeklyBudget: 0,
              languagePreference: data.settings.languagePreference,
              voiceLanguage: data.settings.voiceLanguage,
              addressAs,
              recentExpenses: weekExpenses,
              recentConversation: data.messages.slice(-6).map((m) => ({
                role: m.role,
                text: m.text,
              })),
            }),
          },
          'Could not process voice recording.',
          1
        );

        if (payload.needsRetry) {
          presentRetryPrompt(payload.reply, payload.languageCode || voiceLang);
          return;
        }

        retryCountRef.current = 0;
        const spokenText = payload.transcript || audio.liveTranscript || '(Voice note)';
        applyAgentResult(spokenText, 'voice', payload);
      } catch {
        const fallbackRetry =
          voiceLang === 'ne-NP'
            ? `Maaf garnus ${h}, maile ramro sanga sunina. Pheri ekchoti bhanna saknu huncha?`
            : voiceLang === 'hi-IN'
              ? `Maaf kijiye ${h}, main theek se sun nahi paya. Kya aap phir se bol sakte hain?`
              : `Sorry ${h}, I couldn't hear that clearly. Can you please speak again, ${h}?`;
        presentRetryPrompt(fallbackRetry, voiceLang);
      } finally {
        setIsAgentBusy(false);
      }
    },
    [
      activeWeekStart,
      applyAgentResult,
      data.messages,
      data.settings.addressAs,
      data.settings.currency,
      data.settings.languagePreference,
      data.settings.voiceLanguage,
      presentRetryPrompt,
      weekExpenses,
    ]
  );

  // Single shared Voice Recorder powering BOTH the Notch Popup AND Home Dock
  const handleAutoStopRef = useRef(handleSendAudio);
  handleAutoStopRef.current = handleSendAudio;

  const recorder = useVoiceRecorder(data.settings.languagePreference, {
    onAutoStop: (result) => {
      void handleAutoStopRef.current(result);
    },
    onSilenceTimeout: () => {
      // Quietly go back to wake-word standby after 7s of no speech — no error, no stuck UI
      retryCountRef.current = 0;
      if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
      setNotchReply(null);
      setNotchExpanded(false);
    },
  });

  startAutoListenRef.current = async () => {
    await recorder.startRecording({ autoStopOnSilence: true });
  };

  const handleStartVoice = useCallback(
    async (autoStop = true) => {
      if (isAgentBusy || recorder.isRecording) return;
      retryCountRef.current = 0;
      stopSpeaking();
      if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
      setNotchReply(null);
      setNotchExpanded(true);
      await recorder.startRecording({ autoStopOnSilence: autoStop });
    },
    [isAgentBusy, recorder, stopSpeaking]
  );

  const handleStopAndSaveVoice = useCallback(async () => {
    const result = await recorder.stopRecording();
    if (result) {
      await handleSendAudio(result);
    }
  }, [handleSendAudio, recorder]);

  // Hands-free wake listener ("Hey NOVA", "Hello NOVA", "NOVA you there?", etc.)
  const handleWake = useCallback(
    (payload: { transcript: string; hasExpenseContent: boolean; languageCode: string; reply: string }) => {
      retryCountRef.current = 0;
      if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
      playWakeChime();
      setNotchExpanded(true);

      // If user said both the wake call AND an expense (e.g. "Hey Nova, spent 100 on momo"), log immediately!
      if (payload.hasExpenseContent && payload.transcript) {
        void handleSendText(payload.transcript);
        return;
      }

      const h = (data.settings.addressAs || 'sir') === 'mam' ? "ma'am" : 'sir';
      const replyText =
        payload.reply ||
        (data.settings.voiceLanguage === 'ne-NP'
          ? `Namaste ${h}! Aaja ko din kasto rahyo? Aaja kehi kharcha garnu bhayo?`
          : `Hello ${h}! How was your day? Did you spend anything today?`);
      setNotchReply(replyText);

      // If NOVA is in a background/minimized tab, fire an OS notification to pop back up!
      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          const notif = new Notification('NOVA Assistant', {
            body: replyText,
            icon: '/pwa-192x192.png',
            tag: 'nova-wake',
          });
          notif.onclick = () => {
            window.focus();
            setNotchExpanded(true);
            notif.close();
          };
        } catch {
          // ignore
        }
      }

      const userMsg: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        text: payload.transcript,
        timestamp: new Date().toISOString(),
        source: 'voice',
      };
      const wakeMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: replyText,
        timestamp: new Date().toISOString(),
        detectedLanguage: payload.languageCode,
      };
      setData((prev) => ({
        ...prev,
        messages: [...prev.messages, userMsg, wakeMsg],
      }));

      // Speak reply if enabled, then start listening for the expense!
      if (data.settings.speakReplies) {
        void speakText(wakeMsg.id, replyText, payload.languageCode).then(() => {
          void recorder.startRecording({ autoStopOnSilence: true });
        });
      } else {
        void recorder.startRecording({ autoStopOnSilence: true });
      }
    },
    [
      data.settings.addressAs,
      data.settings.speakReplies,
      data.settings.voiceLanguage,
      handleSendText,
      recorder,
      speakText,
    ]
  );

  const {
    status: wakeStatus,
    lastHeard: wakeLastHeard,
    micLevel: wakeMicLevel,
    errorMessage: wakeError,
  } = useWakeWord({
    enabled: data.settings.wakeWordEnabled,
    paused: recorder.isRecording || isAgentBusy || Boolean(speakingMessageId),
    languagePreference: data.settings.languagePreference,
    voiceLanguage: data.settings.voiceLanguage,
    addressAs: data.settings.addressAs || 'sir',
    onWake: handleWake,
  });

  const handleSaveExpense = useCallback(
    (payload: {
      id?: string;
      date: string;
      amount: number;
      category: ExpenseCategory;
      description: string;
    }) => {
      const now = new Date().toISOString();
      setData((prev) => {
        if (payload.id) {
          return {
            ...prev,
            updatedAt: now,
            expenses: prev.expenses.map((e) =>
              e.id === payload.id
                ? {
                    ...e,
                    date: payload.date,
                    amount: payload.amount,
                    category: payload.category,
                    description: payload.description,
                  }
                : e
            ),
          };
        }
        const entry: ExpenseEntry = {
          id: createId('exp'),
          date: payload.date,
          amount: payload.amount,
          currency: prev.settings.currency,
          category: payload.category,
          description: payload.description,
          source: 'manual',
          createdAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          expenses: [entry, ...prev.expenses],
        };
      });
      showToast(payload.id ? 'Expense updated' : `Saved ${payload.description}`);
    },
    [showToast]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      setData((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        expenses: prev.expenses.filter((e) => e.id !== id),
      }));
      showToast('Expense removed');
    },
    [showToast]
  );

  const handleGenerateSummary = useCallback(async () => {
    if (weekExpenses.length === 0) return;
    const addressAs = data.settings.addressAs || 'sir';

    if (!navigator.onLine) {
      const offlineSummary = generateOfflineWeeklySummary(
        activeWeekStart,
        data.settings.currency,
        weekExpenses,
        addressAs
      );
      setData((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        weeklySummaries: {
          ...prev.weeklySummaries,
          [offlineSummary.weekStart]: offlineSummary,
        },
      }));
      showToast('Offline summary ready');
      return;
    }

    setIsSummaryBusy(true);
    setSummaryError(null);
    try {
      const summary = await fetchApiJson<WeeklySummary>(
        '/api/weekly-summary',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            weekStart: activeWeekStart,
            weekEnd: getWeekEnd(activeWeekStart),
            currency: data.settings.currency,
            weeklyBudget: 0,
            languagePreference: data.settings.languagePreference,
            addressAs,
            expenses: weekExpenses,
          }),
        },
        'Could not generate weekly summary.',
        1
      );
      setData((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        weeklySummaries: {
          ...prev.weeklySummaries,
          [summary.weekStart]: summary,
        },
      }));
      showToast('Weekly analysis saved');
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Summary generation failed.');
    } finally {
      setIsSummaryBusy(false);
    }
  }, [
    activeWeekStart,
    data.settings.addressAs,
    data.settings.currency,
    data.settings.languagePreference,
    showToast,
    weekExpenses,
  ]);

  // Local folder handlers
  const handleConnectFolder = useCallback(async () => {
    setFolderError(null);
    try {
      const handle = await pickLocalFolder();
      folderHandleRef.current = handle;
      setFolderName(handle.name);
      await saveHandleToIndexedDB(handle);
      setFolderPermission('connected');

      const existing = await readLedgerFromFolder(handle);
      let dataToWrite = data;
      if (existing && existing.expenses.length > 0 && data.expenses.length === 0) {
        dataToWrite = existing;
        setData(existing);
        saveToLocalStorage(existing);
        showToast(`Loaded ${existing.expenses.length} expenses from ${handle.name}`);
      } else {
        showToast(`Connected folder "${handle.name}"`);
      }

      const { filesWritten } = await writeLedgerToFolder(handle, dataToWrite, activeWeekStart);
      setSavedFiles(filesWritten);
      setLastSavedAt(new Date().toISOString());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('aborted') || msg.toLowerCase().includes('cancel')) {
        return;
      }
      if (msg.toLowerCase().includes('cross origin') || msg.toLowerCase().includes('sub frame') || msg.toLowerCase().includes('security')) {
        setFolderError(
          'Your browser blocked the folder picker inside this embedded preview. Open the app directly in a new tab for live folder sync, or use Save JSON / Week CSV below.'
        );
      } else {
        setFolderError(msg);
      }
    }
  }, [activeWeekStart, data, showToast]);

  const handleReconnectFolder = useCallback(async () => {
    const handle = folderHandleRef.current;
    if (!handle) return;
    setFolderError(null);
    try {
      const perm = await checkFolderPermission(handle, true);
      if (perm === 'granted') {
        setFolderPermission('connected');
        const { filesWritten } = await writeLedgerToFolder(handle, data, activeWeekStart);
        setSavedFiles(filesWritten);
        setLastSavedAt(new Date().toISOString());
        showToast(`Reconnected "${handle.name}"`);
      } else {
        setFolderError('Write permission was not granted for the local folder.');
      }
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Failed to reconnect folder.');
    }
  }, [activeWeekStart, data, showToast]);

  const handleSyncNow = useCallback(async () => {
    const handle = folderHandleRef.current;
    if (!handle) return;
    setFolderError(null);
    try {
      const { filesWritten } = await writeLedgerToFolder(handle, data, activeWeekStart);
      setSavedFiles(filesWritten);
      setLastSavedAt(new Date().toISOString());
      showToast('Saved to local folder');
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Failed to sync folder.');
    }
  }, [activeWeekStart, data, showToast]);

  const handleDisconnectFolder = useCallback(async () => {
    folderHandleRef.current = null;
    setFolderName(null);
    setFolderPermission('disconnected');
    setSavedFiles([]);
    setLastSavedAt(null);
    setFolderError(null);
    await clearHandleFromIndexedDB();
    showToast('Disconnected local folder');
  }, [showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      const imported = await parseImportedJsonFile(file);
      setData((prev) => ({
        ...imported,
        messages: prev.messages.length > 0 ? prev.messages.slice(0, 1) : [],
      }));
      saveToLocalStorage(imported);
      showToast(`Restored ${imported.expenses.length} expenses`);
    },
    [showToast]
  );

  const handleClearAllData = useCallback(() => {
    stopSpeaking();
    const fresh = createDefaultLedgerData();
    fresh.messages = [
      {
        id: createId('msg'),
        role: 'assistant',
        text: 'Did you spend anything today? What all did you spend on?',
        timestamp: new Date().toISOString(),
        detectedLanguage: 'English',
      },
    ];
    setData(fresh);
    saveToLocalStorage(fresh);
    setNotchReply(null);
    showToast('Started fresh');
  }, [showToast, stopSpeaking]);

  const shiftWeek = (deltaWeeks: number) => {
    setActiveWeekStart((prev) => addDays(prev, deltaWeeks * 7));
    setSummaryError(null);
  };

  const isCurrentWeek = activeWeekStart === getWeekStart(getTodayStr());
  const todayStr = getTodayStr();
  const todayExpenses = useMemo(
    () =>
      weekExpenses
        .filter((e) => e.date === todayStr)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [weekExpenses, todayStr]
  );
  const loggedDaysCount = useMemo(
    () => new Set(weekExpenses.map((e) => e.date)).size,
    [weekExpenses]
  );

  const notchElement = (
    <DynamicNotchPopup
      expanded={Boolean(pipContainer) || notchExpanded}
      isRecording={recorder.isRecording}
      isBusy={isAgentBusy}
      levels={recorder.levels}
      liveTranscript={recorder.liveTranscript}
      durationSec={recorder.durationSec}
      wakeEnabled={data.settings.wakeWordEnabled}
      wakeStatus={wakeStatus}
      wakeLastHeard={wakeLastHeard}
      wakeMicLevel={wakeMicLevel}
      wakeError={wakeError}
      latestReply={notchReply}
      todayExpenses={todayExpenses}
      currency={data.settings.currency}
      loggedDaysCount={loggedDaysCount}
      pipActive={Boolean(pipContainer)}
      canPopOut={canPopOut}
      onTogglePopOut={() => void togglePipWindow()}
      onClose={() => {
        if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
        if (pipContainer) {
          closePipWindow();
        } else {
          setNotchExpanded(false);
        }
      }}
      onStartVoice={() => void handleStartVoice(true)}
      onStopAndSaveVoice={() => void handleStopAndSaveVoice()}
      onCancelVoice={() => {
        recorder.cancelRecording();
        if (!pipContainer) setNotchExpanded(false);
      }}
      onSendQuickText={(txt) => void handleSendText(txt)}
      onOpenAddManual={() => {
        setEditingExpense(null);
        setModalDefaultDate(getTodayStr());
        setModalOpen(true);
      }}
    />
  );

  return (
    <div className="liquid-backdrop relative flex h-dvh w-full overflow-hidden text-white">
      {/* Floating Top Liquid Glass Dynamic Notch Popup (or desktop PiP window) */}
      {pipContainer ? createPortal(notchElement, pipContainer) : notchElement}

      {/* Desktop Frosted Sidebar */}
      <aside className="relative z-10 hidden md:flex w-56 shrink-0 flex-col border-r border-white/12 bg-black/20 backdrop-blur-2xl">
        <div className="flex h-14 items-center px-5 border-b border-white/10">
          <span className="font-display text-sm font-semibold tracking-wider text-white whitespace-nowrap">
            NOVA
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveView(id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap ${
                  active
                    ? 'glass-row text-white'
                    : 'text-white/70 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-white' : 'text-white/55'}`} />
                  {label}
                </span>
                {id === 'ledger' && data.expenses.length > 0 && (
                  <span className="font-mono text-xs tabular-nums text-white/60">
                    {data.expenses.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-2.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setActiveView('storage')}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-white/70 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-white/55" />
            <span className="truncate">
              {folderPermission === 'connected' && folderName
                ? `Synced: ${folderName}`
                : folderPermission === 'needs-permission' && folderName
                  ? `Reconnect: ${folderName}`
                  : 'Browser storage'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="relative z-10 flex flex-1 min-w-0 flex-col">
        {/* Balanced 3-Column Header: Left (Menu / Week), Center (NOVA Notch Pill), Right (Theme / Add) */}
        <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-white/10 bg-black/15 backdrop-blur-xl px-3 sm:px-6 pt-[env(safe-area-inset-top)] min-h-14">
          <div className="flex items-center justify-start gap-2 min-w-0">
            {/* Mobile 3-line Hamburger Menu Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden glass-row flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/20 transition-colors"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            {/* Desktop Week Switcher */}
            <div className="hidden lg:flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                className="rounded-full p-1 text-white/75 hover:bg-white/15 hover:text-white transition-colors shrink-0"
                aria-label="Previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 font-mono text-xs tabular-nums text-white/90 whitespace-nowrap truncate">
                {formatWeekRange(activeWeekStart)}
              </span>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                className="rounded-full p-1 text-white/75 hover:bg-white/15 hover:text-white transition-colors shrink-0"
                aria-label="Next week"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {!isCurrentWeek && (
                <button
                  type="button"
                  onClick={() => setActiveWeekStart(getWeekStart(getTodayStr()))}
                  className="theme-accent-text ml-1 text-xs font-medium hover:underline underline-offset-2 whitespace-nowrap shrink-0"
                >
                  Today
                </button>
              )}
            </div>
          </div>

          {/* Center Slot: In-flow NOVA Pill (impossible to overlap side buttons) */}
          <div className="flex items-center justify-center py-2">
            <DynamicNotchPill
              wakeEnabled={data.settings.wakeWordEnabled}
              wakeStatus={wakeStatus}
              wakeMicLevel={wakeMicLevel}
              onExpandToggle={() => {
                if (notchHideTimerRef.current !== null) window.clearTimeout(notchHideTimerRef.current);
                setNotchExpanded((prev) => !prev);
              }}
            />
          </div>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAppTheme((t) => (t === 'obsidian' ? 'glacier' : 'obsidian'))}
              title={appTheme === 'obsidian' ? 'Switch to Glacier Blue theme' : 'Switch to Obsidian Dark theme'}
              aria-label={appTheme === 'obsidian' ? 'Switch to Glacier Blue theme' : 'Switch to Obsidian Dark theme'}
              className="glass-row flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/20 hover:text-white transition-colors shrink-0"
            >
              {appTheme === 'obsidian' ? (
                <Droplets className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingExpense(null);
                setModalDefaultDate(getTodayStr());
                setModalOpen(true);
              }}
              className="glass-row inline-flex h-8 items-center gap-1.5 rounded-full px-3 sm:px-3.5 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add Expense</span>
              <span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeView === 'assistant' && (
            <AssistantView
              activeWeekStart={activeWeekStart}
              messages={data.messages}
              expenses={data.expenses}
              weekExpenses={weekExpenses}
              settings={data.settings}
              isBusy={isAgentBusy}
              isRecording={recorder.isRecording}
              durationSec={recorder.durationSec}
              levels={recorder.levels}
              liveTranscript={recorder.liveTranscript}
              recorderError={recorder.error}
              speakingMessageId={speakingMessageId}
              wakeStatus={wakeStatus}
              wakeError={wakeError}
              onDismissRecorderError={recorder.clearError}
              onStartVoice={() => void handleStartVoice(true)}
              onStopAndSaveVoice={() => void handleStopAndSaveVoice()}
              onCancelVoice={() => recorder.cancelRecording()}
              onSendText={handleSendText}
              onSpeakMessage={speakText}
              onStopSpeaking={stopSpeaking}
              onUpdateSettings={updateSettings}
              onOpenAddManual={() => {
                setEditingExpense(null);
                setModalDefaultDate(getTodayStr());
                setModalOpen(true);
              }}
              onOpenLedger={() => setActiveView('ledger')}
              onOpenSummary={() => setActiveView('summary')}
            />
          )}

          {activeView === 'ledger' && (
            <LedgerView
              activeWeekStart={activeWeekStart}
              allExpenses={data.expenses}
              summaries={data.weeklySummaries}
              currency={data.settings.currency}
              onSelectWeek={(ws) => setActiveWeekStart(ws)}
              onOpenSummaryForWeek={(ws) => {
                setActiveWeekStart(ws);
                setActiveView('summary');
              }}
              onAddExpense={(defaultDate) => {
                setEditingExpense(null);
                setModalDefaultDate(defaultDate || getTodayStr());
                setModalOpen(true);
              }}
              onEditExpense={(exp) => {
                setEditingExpense(exp);
                setModalOpen(true);
              }}
              onDeleteExpense={handleDeleteExpense}
              onExportWeekCsv={(ws) => {
                downloadWeekCsv(getExpensesForWeek(data.expenses, ws), ws);
                showToast(`Exported CSV for week of ${ws}`);
              }}
            />
          )}

          {activeView === 'summary' && (
            <WeeklySummaryView
              activeWeekStart={activeWeekStart}
              weekExpenses={weekExpenses}
              currency={data.settings.currency}
              summary={activeWeekSummary}
              allSummaries={allSummaries}
              isGenerating={isSummaryBusy}
              error={summaryError}
              isSpeakingSummary={speakingMessageId === 'weekly-summary'}
              onGenerateSummary={handleGenerateSummary}
              onSelectWeek={(weekStart) => setActiveWeekStart(weekStart)}
              onSpeakSummary={(text) =>
                void speakText('weekly-summary', text, data.settings.languagePreference)
              }
              onStopSpeaking={stopSpeaking}
            />
          )}

          {activeView === 'storage' && (
            <StorageView
              settings={data.settings}
              expenseCount={data.expenses.length}
              summaryCount={allSummaries.length}
              folderName={folderName}
              folderPermission={folderPermission}
              lastSavedAt={lastSavedAt}
              savedFiles={savedFiles}
              folderError={folderError}
              wakeStatus={wakeStatus}
              appTheme={appTheme}
              onChangeTheme={setAppTheme}
              onConnectFolder={handleConnectFolder}
              onReconnectFolder={handleReconnectFolder}
              onSyncNow={handleSyncNow}
              onDisconnectFolder={handleDisconnectFolder}
              onDownloadJson={() => {
                downloadJsonBackup(data);
                showToast('Downloaded JSON backup');
              }}
              onDownloadWeekCsv={() => {
                downloadWeekCsv(weekExpenses, activeWeekStart);
                showToast('Downloaded weekly CSV');
              }}
              onDownloadAllCsv={() => {
                downloadAllCsv(data.expenses);
                showToast('Downloaded all expenses CSV');
              }}
              onImportJson={handleImportJson}
              onUpdateSettings={updateSettings}
              onClearAllData={handleClearAllData}
            />
          )}
        </main>
      </div>

      {/* Mobile Slide-Over Frosted Glass Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="glass-notch relative flex h-full w-72 max-w-[82vw] flex-col rounded-none border-y-0 border-l-0 border-r border-white/15 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <div className="flex h-14 items-center justify-between px-5 border-b border-white/12">
              <div className="flex items-center gap-2.5">
                <span className="theme-orb h-4 w-4 rounded-full" />
                <span className="font-display text-sm font-semibold tracking-wider text-white">
                  NOVA
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/85 hover:bg-white/20 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Week switcher inside mobile drawer */}
            <div className="border-b border-white/10 px-4 py-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-white/50 mb-2">
                Active week
              </p>
              <div className="glass-row flex items-center justify-between gap-1 rounded-full px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => shiftWeek(-1)}
                  className="rounded-full p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                  aria-label="Previous week"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-mono text-[11px] tabular-nums text-white/90 truncate">
                  {formatWeekRange(activeWeekStart)}
                </span>
                <button
                  type="button"
                  onClick={() => shiftWeek(1)}
                  className="rounded-full p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                  aria-label="Next week"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {!isCurrentWeek && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveWeekStart(getWeekStart(getTodayStr()));
                    setMobileMenuOpen(false);
                  }}
                  className="theme-accent-text mt-2 block w-full text-center text-xs font-medium hover:underline underline-offset-2"
                >
                  Jump to Today
                </button>
              )}
            </div>

            <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto" aria-label="Mobile navigation">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = activeView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveView(id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-sm font-medium transition-all ${
                      active
                        ? 'glass-row text-white'
                        : 'text-white/75 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className={`h-4.5 w-4.5 ${active ? 'text-white' : 'text-white/60'}`} />
                      {label}
                    </span>
                    {id === 'ledger' && data.expenses.length > 0 && (
                      <span className="font-mono text-xs tabular-nums text-white/60">
                        {data.expenses.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-white/12 p-4 space-y-2.5">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => {
                  setActiveView('storage');
                  setMobileMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-white/75 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-white/60" />
                <span className="truncate">
                  {folderPermission === 'connected' && folderName
                    ? `Synced: ${folderName}`
                    : folderPermission === 'needs-permission' && folderName
                      ? `Reconnect: ${folderName}`
                      : 'Browser storage'}
                </span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Add / Edit Expense Modal */}
      <ExpenseModal
        open={modalOpen}
        currency={data.settings.currency}
        defaultDate={modalDefaultDate}
        editingExpense={editingExpense}
        onClose={() => {
          setModalOpen(false);
          setEditingExpense(null);
        }}
        onSave={handleSaveExpense}
      />

      {/* Quiet Glass Offline Indicator */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-4 sm:left-6 z-40 glass-notch rounded-full border border-amber-200/45 px-4 py-2 text-xs font-medium text-amber-50"
        >
          Offline mode — expenses are saved on your phone
        </div>
      )}

      {/* Quiet Glass Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 glass-notch rounded-full px-4 py-2 text-xs font-medium text-white"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
