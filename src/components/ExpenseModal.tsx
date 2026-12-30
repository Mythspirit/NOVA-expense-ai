import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type CurrencyCode,
  type ExpenseCategory,
  type ExpenseEntry,
} from '../types/expense';
import { getCurrencySymbol, getTodayStr } from '../utils/dateAndFormat';

interface ExpenseModalProps {
  open: boolean;
  currency: CurrencyCode;
  defaultDate?: string;
  editingExpense?: ExpenseEntry | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    date: string;
    amount: number;
    category: ExpenseCategory;
    description: string;
  }) => void;
}

export function ExpenseModal({
  open,
  currency,
  defaultDate,
  editingExpense,
  onClose,
  onSave,
}: ExpenseModalProps) {
  const [date, setDate] = useState(defaultDate || getTodayStr());
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food & Dining');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFormError('');
    if (editingExpense) {
      setDate(editingExpense.date);
      setAmount(String(editingExpense.amount));
      setCategory(editingExpense.category);
      setDescription(editingExpense.description);
    } else {
      setDate(defaultDate || getTodayStr());
      setAmount('');
      setCategory('Food & Dining');
      setDescription('');
    }
  }, [open, editingExpense, defaultDate]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numericAmount = parseFloat(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Enter an amount greater than 0.');
      return;
    }
    if (!description.trim()) {
      setFormError('Add a short description for this expense.');
      return;
    }
    onSave({
      id: editingExpense?.id,
      date,
      amount: Math.round(numericAmount * 100) / 100,
      category,
      description: description.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
      onClick={onClose}
    >
      <div
        className="glass-notch w-full max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/30 sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between pb-3.5 border-b border-white/15">
          <h2 id="expense-modal-title" className="font-display text-lg font-semibold text-white">
            {editingExpense ? 'Edit Expense' : 'Add Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label htmlFor="exp-amount" className="block text-xs font-medium text-white/80 mb-1.5">
                Amount ({getCurrencySymbol(currency).trim()})
              </label>
              <input
                id="exp-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                autoFocus
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-white/14 px-3 py-2.5 text-base sm:text-sm font-mono tabular-nums text-white placeholder:text-white/55 focus:border-white/65 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-xs font-medium text-white/80 mb-1.5">
                Date
              </label>
              <input
                id="exp-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-white/25 bg-white/14 px-3 py-2.5 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="exp-category" className="block text-xs font-medium text-white/80 mb-1.5">
              Category
            </label>
            <select
              id="exp-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full rounded-xl border border-white/25 bg-white/14 px-3 py-2.5 text-base sm:text-sm text-white focus:border-white/65 focus:outline-none"
            >
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat} className="bg-[#18181b] text-white">
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="exp-desc" className="block text-xs font-medium text-white/80 mb-1.5">
              Item / Description
            </label>
            <input
              id="exp-desc"
              type="text"
              maxLength={80}
              placeholder="e.g., T-shirt, momo, travel"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-white/25 bg-white/14 px-3 py-2.5 text-base sm:text-sm text-white placeholder:text-white/55 focus:border-white/65 focus:outline-none"
            />
          </div>

          {formError && <p className="text-xs text-red-200 font-medium">{formError}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 pt-3 border-t border-white/15">
            <button
              type="button"
              onClick={onClose}
              className="h-11 sm:h-auto rounded-xl border border-white/25 px-4 py-2 text-sm font-medium text-white/90 hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-11 sm:h-auto rounded-xl bg-white px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap"
            >
              {editingExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
