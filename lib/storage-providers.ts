import type { Transaction } from "@/lib/schema";
import type {
  BulkRowInput,
  EditTransactionPatch,
  NewTransaction,
} from "@/lib/use-transactions";
import {
  decorate,
  loadCategories,
  loadTransactions,
  newId,
  saveTransactions,
} from "@/lib/local-store";

const MAX_MERCHANT = 200;
const MAX_NOTE = 500;

function cleanAmount(value: unknown): number {
  const n = typeof value === "number" ? Math.round(value) : NaN;
  if (!Number.isFinite(n) || n <= 0) throw new Error("Amount must be a positive number");
  return n;
}

function cleanMerchant(value: unknown): string {
  const s = typeof value === "string" ? value.trim().slice(0, MAX_MERCHANT) : "";
  if (!s) throw new Error("Merchant is required");
  return s;
}

function cleanDate(value: unknown): string {
  const d = typeof value === "string" && value ? new Date(value) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

/** Keeps every transaction in this browser's localStorage. */
export class LocalStorageProvider {
  async list(): Promise<{ transactions: Transaction[]; configured: boolean }> {
    return { transactions: loadTransactions(), configured: true };
  }

  async add(patch: Partial<NewTransaction>): Promise<Transaction> {
    const now = new Date().toISOString();
    const tx: Transaction = {
      id: newId(),
      userId: "local",
      accountId: "local",
      categoryId: patch.categoryId ?? null,
      amountMinor: cleanAmount(patch.amountMinor),
      currency: patch.currency || "INR",
      direction: patch.direction ?? "expense",
      merchantRaw: cleanMerchant(patch.merchantRaw),
      merchantCanonical: patch.merchantCanonical ?? patch.merchantRaw ?? null,
      note: patch.note ? String(patch.note).slice(0, MAX_NOTE) : undefined,
      transactedAt: cleanDate(patch.transactedAt),
      createdAt: now,
      source: patch.source ?? "manual",
      confidence: patch.confidence ?? null,
      rawTranscript: patch.rawTranscript ?? null,
      clarified: patch.clarified ?? false,
      icon: "",
      tone: "neutral",
      date: "",
      categoryName: null,
    };
    saveTransactions([tx, ...loadTransactions()]);
    return decorate(tx, loadCategories());
  }

  /** Saves a whole transaction (one the voice backend changed), replacing any with the same id. */
  async put(tx: Transaction): Promise<Transaction> {
    const all = loadTransactions().filter((t) => t.id !== tx.id);
    saveTransactions([tx, ...all]);
    return decorate(tx, loadCategories());
  }

  async update(id: string, patch: EditTransactionPatch): Promise<Transaction> {
    const all = loadTransactions();
    const current = all.find((t) => t.id === id);
    if (!current) throw new Error("That transaction no longer exists");
    const next: Transaction = { ...current };
    if (patch.amountMinor !== undefined) next.amountMinor = cleanAmount(patch.amountMinor);
    if (patch.currency !== undefined) next.currency = patch.currency;
    if (patch.merchantRaw !== undefined) next.merchantRaw = cleanMerchant(patch.merchantRaw);
    if (patch.merchantCanonical !== undefined) next.merchantCanonical = patch.merchantCanonical;
    if (patch.categoryId !== undefined) next.categoryId = patch.categoryId;
    if (patch.note !== undefined) next.note = patch.note ? patch.note.slice(0, MAX_NOTE) : undefined;
    if (patch.transactedAt !== undefined) next.transactedAt = cleanDate(patch.transactedAt);
    if (patch.direction !== undefined) next.direction = patch.direction;
    saveTransactions(all.map((t) => (t.id === id ? next : t)));
    return decorate(next, loadCategories());
  }

  /** @returns True once the transaction is gone (including "already gone"). */
  async remove(id: string): Promise<boolean> {
    saveTransactions(loadTransactions().filter((t) => t.id !== id));
    return true;
  }

  async bulkAdd(rows: BulkRowInput[]): Promise<{
    transactions: Transaction[];
    failures: Array<{ rowIndex: number; error: string }>;
  }> {
    const categories = loadCategories();
    const byName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const known = new Set(categories.map((c) => c.id));
    const created: Transaction[] = [];
    const failures: Array<{ rowIndex: number; error: string }> = [];
    rows.forEach((r, rowIndex) => {
      try {
        const categoryId =
          (r.categoryId && known.has(r.categoryId) ? r.categoryId : null) ??
          (r.categoryName ? byName.get(r.categoryName.trim().toLowerCase()) ?? null : null);
        const now = new Date().toISOString();
        created.push({
          id: newId(),
          userId: "local",
          accountId: "local",
          categoryId,
          amountMinor: cleanAmount(r.amountMinor),
          currency: r.currency || "INR",
          direction: r.direction ?? "expense",
          merchantRaw: cleanMerchant(r.merchantRaw),
          merchantCanonical: r.merchantCanonical ?? r.merchantRaw,
          note: r.note ? r.note.slice(0, MAX_NOTE) : undefined,
          transactedAt: cleanDate(r.date),
          createdAt: now,
          source: "import",
          confidence: null,
          rawTranscript: null,
          clarified: false,
          icon: "",
          tone: "neutral",
          date: "",
          categoryName: null,
        });
      } catch (e) {
        failures.push({ rowIndex, error: e instanceof Error ? e.message : "Invalid row" });
      }
    });
    if (created.length > 0) saveTransactions([...created, ...loadTransactions()]);
    return { transactions: created.map((t) => decorate(t, categories)), failures };
  }
}
