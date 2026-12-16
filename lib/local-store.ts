/**
 * @file local-store.ts
 * @description Echo keeps all data in this browser's localStorage:
 * transactions, categories and generated insights. The backend stores
 * nothing; requests send it the data they need.
 *
 * Every write fires a `STORE_EVENT` so each hook that reads the store can
 * re-read it (several components mount their own `useCategories`).
 */

import { formatDate } from "@/lib/fmt";
import { isIconName } from "@/lib/icon-vocab";
import type { DbCategory, Transaction } from "@/lib/schema";

const TX_KEY = "echo-transactions-v2";
const CAT_KEY = "echo-categories-v2";
const INSIGHTS_KEY = "echo-insights-v2";
/** Key older versions of Echo used to keep guest transactions. */
const LEGACY_TX_KEY = "echo-tx-local-v1";

export const STORE_EVENT = "echo-store-change";

/** The categories every new install starts with. */
export const DEFAULT_CATEGORIES: DbCategory[] = [
  ["sys-food", "Food & Drink", "UtensilsCrossed", "orange", 0],
  ["sys-groceries", "Groceries", "ShoppingBasket", "green", 1],
  ["sys-transport", "Transport", "Car", "violet", 2],
  ["sys-entertainment", "Entertainment", "Music", "pink", 3],
  ["sys-shopping", "Shopping", "ShoppingBag", "blue", 4],
  ["sys-bills", "Bills", "Receipt", "red", 5],
  ["sys-other", "Other", "Package", "neutral", 99],
].map(([id, name, icon, tone, sort_order]) => ({
  id: id as string,
  user_id: null,
  parent_id: null,
  name: name as string,
  icon: icon as string,
  color: null,
  tone: tone as DbCategory["tone"],
  sort_order: sort_order as number,
}));

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  window.localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new CustomEvent(STORE_EVENT, { detail: key }));
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 from Math.random, for old WebViews without randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export function loadCategories(): DbCategory[] {
  const stored = read<DbCategory[]>(CAT_KEY);
  const list = Array.isArray(stored) && stored.length > 0 ? stored : DEFAULT_CATEGORIES;
  return [...list].sort((a, b) => a.sort_order - b.sort_order);
}

export function saveCategories(categories: DbCategory[]): void {
  write(CAT_KEY, categories);
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

/** Fills the UI-only fields (icon, tone, date label, category name). */
export function decorate(tx: Transaction, categories: DbCategory[]): Transaction {
  const cat = tx.categoryId ? categories.find((c) => c.id === tx.categoryId) : undefined;
  const merchant = tx.merchantRaw || "Expense";
  return {
    ...tx,
    merchantRaw: merchant,
    // A category's Lucide icon name, else the merchant's initial.
    icon: cat?.icon && isIconName(cat.icon) ? cat.icon : merchant.charAt(0).toUpperCase(),
    tone: cat?.tone ?? "neutral",
    date: formatDate(tx.transactedAt),
    categoryName: cat?.name ?? null,
  };
}

function byDateDesc(a: Transaction, b: Transaction): number {
  return b.transactedAt.localeCompare(a.transactedAt);
}

function isTransaction(value: unknown): value is Transaction {
  const t = value as Transaction;
  return (
    !!t &&
    typeof t.id === "string" &&
    typeof t.amountMinor === "number" &&
    typeof t.transactedAt === "string"
  );
}

/** All transactions, newest first, with UI fields filled in. */
export function loadTransactions(): Transaction[] {
  let stored = read<unknown[]>(TX_KEY);
  if (!Array.isArray(stored)) {
    // First run of this version: adopt anything an older version left.
    const legacy = read<unknown[]>(LEGACY_TX_KEY);
    stored = Array.isArray(legacy) ? legacy : [];
    if (stored.length > 0) {
      write(TX_KEY, stored);
      window.localStorage.removeItem(LEGACY_TX_KEY);
    }
  }
  const categories = loadCategories();
  return stored
    .filter(isTransaction)
    .map((t) => decorate(t, categories))
    .sort(byDateDesc);
}

export function saveTransactions(transactions: Transaction[]): void {
  write(TX_KEY, transactions);
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------

export interface StoredInsights<T> {
  generatedAt: string;
  /** Number of transactions the insights were generated from. */
  basedOn: number;
  insights: T[];
}

export function loadInsights<T>(): StoredInsights<T> | null {
  return read<StoredInsights<T>>(INSIGHTS_KEY);
}

export function saveInsights<T>(value: StoredInsights<T>): void {
  write(INSIGHTS_KEY, value);
}

// ---------------------------------------------------------------------------
// Payloads for the AI backend
// ---------------------------------------------------------------------------

/** What the voice / insights routes need to see of the local data. */
export function aiContext(): {
  transactions: Transaction[];
  categories: Pick<DbCategory, "id" | "name">[];
} {
  return {
    transactions: loadTransactions(),
    categories: loadCategories().map((c) => ({ id: c.id, name: c.name })),
  };
}
