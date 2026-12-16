/**
 * @file use-transactions.tsx
 * @description Shared transaction state for the whole app.
 * `TransactionsProvider` owns one list (mounted once in the root layout);
 * `useTransactions()` reads it, so a change made anywhere — voice sheet,
 * manual add, bulk import — shows up everywhere.
 */

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Transaction } from "@/lib/schema";
import { STORE_EVENT, loadTransactions } from "@/lib/local-store";
import { LocalStorageProvider } from "@/lib/storage-providers";
import { seedDemoDataOnce } from "@/lib/demo-data";

/** Fields the UI is allowed to edit. id / userId / source
 *  are intentionally excluded.
 *  Direction is editable so the user can flip a memory between
 *  expense and income after the fact. */
export type EditTransactionPatch = {
  /** Updated amount in minor units. */
  amountMinor?: number;
  /** Updated currency code. */
  currency?: string;
  /** Updated raw merchant name. */
  merchantRaw?: string;
  /** Updated canonical merchant identifier. */
  merchantCanonical?: string | null;
  /** Updated category ID. */
  categoryId?: string | null;
  /** Updated note. */
  note?: string | null;
  /** Updated transaction timestamp (ISO 8601). */
  transactedAt?: string;
  /** Updated transaction direction. */
  direction?: "expense" | "income";
};

/** Input for bulk-add. Matches the shape produced by the bulk parser:
 *  human-friendly fields, with categoryId OR categoryName (names are
 *  matched against local categories). */
export interface BulkRowInput {
  /** Transaction date (ISO 8601). */
  date?: string | null;
  /** Amount in minor units. */
  amountMinor: number;
  /** Currency code. */
  currency?: string;
  /** Raw merchant name. */
  merchantRaw: string;
  /** Canonical merchant identifier. */
  merchantCanonical?: string | null;
  /** Resolved category ID. */
  categoryId?: string | null;
  /** Category name, matched against local categories. */
  categoryName?: string | null;
  /** Transaction note. */
  note?: string | null;
  /** Transaction direction. */
  direction?: "expense" | "income";
}

/** Result of a bulk transaction import operation. */
export interface BulkAddResult {
  /** Successfully created transactions. */
  transactions: Transaction[];
  /** List of rows that failed to import. */
  failures: Array<{ rowIndex: number; error: string }>;
}

/** Fields a caller supplies to create a transaction. */
export type NewTransaction = Omit<
  Transaction,
  "id" | "userId" | "createdAt" | "date" | "icon" | "tone" | "categoryName"
>;

/** State and actions provided by useTransactions. */
export type TransactionsState = {
  /** List of transactions sorted by date. */
  transactions: Transaction[];
  /** True until the list has first been read. */
  loading: boolean;
  /** Error message from the last operation, if any. */
  error: string | null;
  /** Always true now that data lives in this browser. */
  configured: boolean;
  /** Re-reads the transaction list from localStorage. */
  refresh: () => Promise<void>;
  /** Creates a single new transaction. */
  add: (patch: NewTransaction) => Promise<Transaction | null>;
  /** Saves (or replaces) a whole transaction, e.g. one a voice edit changed. */
  ingest: (tx: Transaction) => void;
  /** Updates an existing transaction. */
  update: (
    id: string,
    patch: EditTransactionPatch,
  ) => Promise<Transaction | null>;
  /** Removes a transaction. */
  remove: (id: string) => Promise<boolean>;
  /** Performs a bulk import of transactions. */
  bulkAdd: (rows: BulkRowInput[]) => Promise<BulkAddResult>;
};

const TransactionsContext = createContext<TransactionsState | null>(null);

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

function useTransactionsState(): TransactionsState {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const store = useMemo(() => new LocalStorageProvider(), []);

  const refresh = useCallback(async () => {
    try {
      setTransactions(loadTransactions());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Every write to the store (from this tab or another) re-reads it.
  useEffect(() => {
    seedDemoDataOnce();
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener(STORE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(STORE_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  /** Runs a store write, recording its error message if it throws. */
  const attempt = useCallback(
    async <T,>(op: () => Promise<T>, failed: T): Promise<T> => {
      try {
        const result = await op();
        setError(null);
        return result;
      } catch (e) {
        setError(messageOf(e));
        return failed;
      }
    },
    [],
  );

  const ingest = useCallback(
    (tx: Transaction) => {
      void attempt<Transaction | null>(() => store.put(tx), null);
    },
    [attempt, store],
  );

  const add = useCallback(
    (patch: NewTransaction) =>
      attempt<Transaction | null>(() => store.add(patch), null),
    [attempt, store],
  );

  const update = useCallback(
    (id: string, patch: EditTransactionPatch) =>
      attempt<Transaction | null>(() => store.update(id, patch), null),
    [attempt, store],
  );

  const remove = useCallback(
    (id: string) => attempt(() => store.remove(id), false),
    [attempt, store],
  );

  const bulkAdd = useCallback(
    (rows: BulkRowInput[]) =>
      attempt<BulkAddResult>(() => store.bulkAdd(rows), {
        transactions: [],
        failures: [],
      }),
    [attempt, store],
  );

  return {
    transactions,
    loading,
    error,
    configured: true,
    refresh,
    add,
    ingest,
    update,
    remove,
    bulkAdd,
  };
}

/** Provides the shared transaction list. Mount once, near the root. */
export function TransactionsProvider({ children }: { children: ReactNode }) {
  const state = useTransactionsState();
  return (
    <TransactionsContext.Provider value={state}>
      {children}
    </TransactionsContext.Provider>
  );
}

/**
 * Returns the shared transaction state and actions.
 * Must be used inside a TransactionsProvider.
 */
export function useTransactions(): TransactionsState {
  const ctx = useContext(TransactionsContext);
  if (!ctx) {
    throw new Error("useTransactions must be used within a TransactionsProvider");
  }
  return ctx;
}
