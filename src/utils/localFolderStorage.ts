import { type ExpenseEntry, type LocalLedgerData } from '../types/expense';
import { buildWeekCsv, createDefaultLedgerData, getExpensesForWeek } from './dateAndFormat';

const LS_KEY = 'pocket_ledger_data_v2';
const LEGACY_LS_KEY = 'pocket_ledger_data_v1';
const IDB_NAME = 'pocket-ledger-local-fs';
const IDB_STORE = 'handles';
const HANDLE_KEY = 'user_folder_handle';
const DATA_FILENAME = 'pocket-ledger-data.json';

// Minimal TypeScript typings for the File System Access API
export interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    getFile: () => Promise<File>;
    createWritable: () => Promise<{
      write: (content: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirectoryHandleLike>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: 'documents' | 'desktop' | 'downloads';
    }) => Promise<DirectoryHandleLike>;
  }
}

export function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function sanitizeMessages(rawMessages: unknown): LocalLedgerData['messages'] {
  if (!Array.isArray(rawMessages)) return [];
  return rawMessages.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    const msg = m as { isError?: boolean; text?: string };
    if (msg.isError && typeof msg.text === 'string') {
      const t = msg.text;
      if (t.includes("Unexpected token '<'") || t.includes('is not valid JSON')) {
        return false;
      }
    }
    return true;
  }) as LocalLedgerData['messages'];
}

export function loadFromLocalStorage(): LocalLedgerData {
  try {
    // Clear older v1 session containing stale budget/example conversation
    if (localStorage.getItem(LEGACY_LS_KEY) !== null) {
      localStorage.removeItem(LEGACY_LS_KEY);
    }
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return createDefaultLedgerData();
    const parsed = JSON.parse(raw) as Partial<LocalLedgerData>;
    const defaults = createDefaultLedgerData();
    return {
      schemaVersion: 1,
      updatedAt: parsed.updatedAt || defaults.updatedAt,
      settings: {
        ...defaults.settings,
        ...(parsed.settings ?? {}),
      },
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      messages: sanitizeMessages(parsed.messages),
      weeklySummaries: parsed.weeklySummaries && typeof parsed.weeklySummaries === 'object' ? parsed.weeklySummaries : {},
    };
  } catch {
    return createDefaultLedgerData();
  }
}

export function saveToLocalStorage(data: LocalLedgerData): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues
  }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveHandleToIndexedDB(handle: DirectoryHandleLike): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadHandleFromIndexedDB(): Promise<DirectoryHandleLike | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryHandleLike) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearHandleFromIndexedDB(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function pickLocalFolder(): Promise<DirectoryHandleLike> {
  if (!window.showDirectoryPicker) {
    throw new Error('Your browser does not support choosing a local folder directly. Use JSON/CSV export below.');
  }
  return await window.showDirectoryPicker({
    id: 'pocket-ledger-folder',
    mode: 'readwrite',
    startIn: 'documents',
  });
}

export async function checkFolderPermission(
  handle: DirectoryHandleLike,
  requestIfNeeded = false
): Promise<'granted' | 'denied' | 'prompt'> {
  if (typeof handle.queryPermission === 'function') {
    const current = await handle.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return 'granted';
  }
  if (requestIfNeeded && typeof handle.requestPermission === 'function') {
    return await handle.requestPermission({ mode: 'readwrite' });
  }
  return 'prompt';
}

export async function readLedgerFromFolder(
  handle: DirectoryHandleLike
): Promise<LocalLedgerData | null> {
  try {
    const fileHandle = await handle.getFileHandle(DATA_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as Partial<LocalLedgerData>;
    const defaults = createDefaultLedgerData();
    return {
      schemaVersion: 1,
      updatedAt: parsed.updatedAt || defaults.updatedAt,
      settings: {
        ...defaults.settings,
        ...(parsed.settings ?? {}),
      },
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      messages: sanitizeMessages(parsed.messages),
      weeklySummaries: parsed.weeklySummaries && typeof parsed.weeklySummaries === 'object' ? parsed.weeklySummaries : {},
    };
  } catch {
    return null;
  }
}

export async function writeLedgerToFolder(
  handle: DirectoryHandleLike,
  data: LocalLedgerData,
  activeWeekStart: string
): Promise<{ filesWritten: string[] }> {
  const filesWritten: string[] = [];

  // 1. Main complete database JSON
  const mainHandle = await handle.getFileHandle(DATA_FILENAME, { create: true });
  const mainWritable = await mainHandle.createWritable();
  await mainWritable.write(JSON.stringify(data, null, 2));
  await mainWritable.close();
  filesWritten.push(DATA_FILENAME);

  // 2. Active week snapshot JSON & CSV inside /weeks/
  const weeksDir = await handle.getDirectoryHandle('weeks', { create: true });
  const weekExpenses = getExpensesForWeek(data.expenses, activeWeekStart);
  const weekSummary = data.weeklySummaries[activeWeekStart] ?? null;

  const weekJsonName = `${activeWeekStart}.json`;
  const weekJsonHandle = await weeksDir.getFileHandle(weekJsonName, { create: true });
  const weekJsonWritable = await weekJsonHandle.createWritable();
  await weekJsonWritable.write(
    JSON.stringify(
      {
        weekStart: activeWeekStart,
        updatedAt: data.updatedAt,
        currency: data.settings.currency,
        weeklyBudget: data.settings.weeklyBudget,
        expenses: weekExpenses,
        summary: weekSummary,
      },
      null,
      2
    )
  );
  await weekJsonWritable.close();
  filesWritten.push(`weeks/${weekJsonName}`);

  const weekCsvName = `${activeWeekStart}.csv`;
  const weekCsvHandle = await weeksDir.getFileHandle(weekCsvName, { create: true });
  const weekCsvWritable = await weekCsvHandle.createWritable();
  await weekCsvWritable.write(buildWeekCsv(weekExpenses));
  await weekCsvWritable.close();
  filesWritten.push(`weeks/${weekCsvName}`);

  return { filesWritten };
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJsonBackup(data: LocalLedgerData): void {
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `pocket-ledger-backup-${stamp}.json`,
    JSON.stringify(data, null, 2),
    'application/json'
  );
}

export function downloadWeekCsv(expenses: ExpenseEntry[], weekStart: string): void {
  triggerDownload(
    `pocket-ledger-week-${weekStart}.csv`,
    buildWeekCsv(expenses),
    'text/csv;charset=utf-8'
  );
}

export function downloadAllCsv(expenses: ExpenseEntry[]): void {
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  triggerDownload(
    `pocket-ledger-all-expenses.csv`,
    buildWeekCsv(sorted),
    'text/csv;charset=utf-8'
  );
}

export async function parseImportedJsonFile(file: File): Promise<LocalLedgerData> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<LocalLedgerData>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Selected file is not a valid Pocket Ledger JSON backup.');
  }
  const defaults = createDefaultLedgerData();
  const expenses = Array.isArray(parsed.expenses)
    ? parsed.expenses.filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          typeof e.date === 'string' &&
          typeof e.amount === 'number' &&
          e.amount > 0
      )
    : [];

  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    settings: {
      ...defaults.settings,
      ...(parsed.settings ?? {}),
    },
    expenses,
    messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    weeklySummaries:
      parsed.weeklySummaries && typeof parsed.weeklySummaries === 'object'
        ? parsed.weeklySummaries
        : {},
  };
}
