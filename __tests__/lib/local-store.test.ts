import { beforeEach, describe, expect, it } from "vitest";
import { STORE_EVENT, aiContext, loadCategories, loadTransactions } from "@/lib/local-store";
import { LocalStorageProvider } from "@/lib/storage-providers";

const store = new LocalStorageProvider();

beforeEach(() => {
  window.localStorage.clear();
});

describe("local store", () => {
  it("starts with the default categories", () => {
    const names = loadCategories().map((c) => c.name);
    expect(names).toEqual([
      "Food & Drink",
      "Groceries",
      "Transport",
      "Entertainment",
      "Shopping",
      "Bills",
      "Other",
    ]);
  });

  it("adds, updates and removes transactions, newest first", async () => {
    const lunch = await store.add({
      amountMinor: 150,
      merchantRaw: "Zomato",
      categoryId: "sys-food",
      transactedAt: "2026-12-15T08:00:00.000Z",
      source: "voice",
    });
    const cab = await store.add({
      amountMinor: 320,
      merchantRaw: "Uber",
      transactedAt: "2026-12-16T08:00:00.000Z",
    });

    expect(lunch.categoryName).toBe("Food & Drink");
    expect(lunch.tone).toBe("orange");
    expect(loadTransactions().map((t) => t.merchantRaw)).toEqual(["Uber", "Zomato"]);

    await store.update(lunch.id, { amountMinor: 180 });
    expect(loadTransactions().find((t) => t.id === lunch.id)?.amountMinor).toBe(180);

    await store.remove(cab.id);
    expect(loadTransactions().map((t) => t.id)).toEqual([lunch.id]);
  });

  it("rejects rows without an amount or merchant", async () => {
    await expect(store.add({ amountMinor: 0, merchantRaw: "X" })).rejects.toThrow();
    await expect(store.add({ amountMinor: 10, merchantRaw: "  " })).rejects.toThrow();
    expect(loadTransactions()).toEqual([]);
  });

  it("bulk-imports rows, matching category names and reporting bad rows", async () => {
    const { transactions, failures } = await store.bulkAdd([
      { amountMinor: 99, merchantRaw: "Big Bazaar", categoryName: "groceries" },
      { amountMinor: -5, merchantRaw: "Bad" },
    ]);
    expect(transactions).toHaveLength(1);
    expect(transactions[0].categoryId).toBe("sys-groceries");
    expect(failures).toEqual([{ rowIndex: 1, error: "Amount must be a positive number" }]);
  });

  it("adopts transactions left by older versions", () => {
    window.localStorage.setItem(
      "echo-tx-local-v1",
      JSON.stringify([
        { id: "old-1", amountMinor: 120, merchantRaw: "Chai", transactedAt: "2026-09-01T08:00:00.000Z" },
      ]),
    );
    expect(loadTransactions().map((t) => t.id)).toEqual(["old-1"]);
    expect(window.localStorage.getItem("echo-tx-local-v1")).toBeNull();
  });

  it("announces every write so all hooks re-read", async () => {
    let events = 0;
    const count = () => events++;
    window.addEventListener(STORE_EVENT, count);
    await store.add({ amountMinor: 1, merchantRaw: "A" });
    window.removeEventListener(STORE_EVENT, count);
    expect(events).toBe(1);
  });

  it("gives the AI backend the transactions and category names", async () => {
    await store.add({ amountMinor: 50, merchantRaw: "Chai" });
    const ctx = aiContext();
    expect(ctx.transactions).toHaveLength(1);
    expect(ctx.categories[0]).toEqual({ id: "sys-food", name: "Food & Drink" });
  });
});
