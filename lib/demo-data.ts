/**
 * @file demo-data.ts
 * @description Sample transactions so a fresh install has something to
 * show: about two months of everyday Indian spending, plus salary and a
 * couple of refunds. Seeded once per browser; deleting them all does not
 * bring them back.
 */

import { loadTransactions, newId, saveTransactions } from "@/lib/local-store";
import type { Transaction } from "@/lib/schema";

const SEEDED_KEY = "echo-demo-seeded-v1";

type Row = [
  daysAgo: number,
  hour: number,
  merchant: string,
  amount: number,
  categoryId: string,
  direction?: "expense" | "income",
  source?: Transaction["source"],
  transcript?: string,
];

const ROWS: Row[] = [
  [
    0,
    9,
    "Third Wave Coffee",
    240,
    "sys-food",
    "expense",
    "voice",
    "coffee at third wave 240",
  ],
  [
    0,
    13,
    "Swiggy",
    386,
    "sys-food",
    "expense",
    "voice",
    "swiggy lunch 386 rupees",
  ],
  [
    1,
    8,
    "Uber",
    212,
    "sys-transport",
    "expense",
    "voice",
    "uber to office 212",
  ],
  [1, 19, "BigBasket", 1840, "sys-groceries", "expense", "manual"],
  [1, 21, "Netflix", 649, "sys-entertainment", "expense", "recurring"],
  [
    2,
    12,
    "Subway",
    450,
    "sys-food",
    "expense",
    "voice",
    "spent 450 on lunch at subway",
  ],
  [2, 18, "Metro card", 500, "sys-transport", "expense", "manual"],
  [3, 20, "Zomato", 612, "sys-food", "expense", "voice", "zomato dinner 612"],
  [4, 11, "Amazon", 2299, "sys-shopping", "expense", "manual"],
  [4, 16, "Cashback · Amazon Pay", 150, "sys-other", "income", "import"],
  [5, 10, "Electricity bill", 1460, "sys-bills", "expense", "recurring"],
  [
    5,
    22,
    "PVR Cinemas",
    780,
    "sys-entertainment",
    "expense",
    "voice",
    "movie tickets 780 pvr",
  ],
  [6, 9, "Chai Point", 60, "sys-food", "expense", "voice", "chai 60"],
  [
    7,
    14,
    "Zepto",
    734,
    "sys-groceries",
    "expense",
    "voice",
    "zepto groceries 734",
  ],
  [8, 9, "Rapido", 96, "sys-transport", "expense", "voice", "rapido 96"],
  [9, 19, "Myntra", 1899, "sys-shopping", "expense", "manual"],
  [10, 13, "Haldiram's", 320, "sys-food", "expense", "voice", "haldirams 320"],
  [11, 10, "Airtel Postpaid", 599, "sys-bills", "expense", "recurring"],
  [12, 20, "Swiggy Instamart", 528, "sys-groceries", "expense", "voice"],
  [13, 18, "Spotify", 119, "sys-entertainment", "expense", "recurring"],
  [14, 9, "Salary · Acme Labs", 85000, "sys-other", "income", "import"],
  [
    14,
    21,
    "Barbeque Nation",
    2150,
    "sys-food",
    "expense",
    "voice",
    "barbeque nation dinner 2150",
  ],
  [15, 8, "Uber", 264, "sys-transport", "expense", "voice"],
  [16, 12, "Starbucks", 410, "sys-food", "expense", "voice"],
  [17, 17, "DMart", 2630, "sys-groceries", "expense", "manual"],
  [18, 11, "Freelance · Logo design", 12000, "sys-other", "income", "manual"],
  [19, 20, "Domino's", 559, "sys-food", "expense", "voice"],
  [20, 15, "Decathlon", 1499, "sys-shopping", "expense", "manual"],
  [21, 9, "Petrol · HP", 1200, "sys-transport", "expense", "manual"],
  [22, 13, "Swiggy", 342, "sys-food", "expense", "voice"],
  [24, 10, "Gas cylinder", 903, "sys-bills", "expense", "manual"],
  [25, 19, "BookMyShow", 640, "sys-entertainment", "expense", "voice"],
  [27, 12, "Blinkit", 455, "sys-groceries", "expense", "voice"],
  [29, 21, "Zomato", 488, "sys-food", "expense", "voice"],
  [31, 9, "Ola", 318, "sys-transport", "expense", "voice"],
  [33, 18, "Nykaa", 1340, "sys-shopping", "expense", "manual"],
  [35, 10, "Water bill", 380, "sys-bills", "expense", "recurring"],
  [37, 20, "Social · Toit", 1860, "sys-entertainment", "expense", "voice"],
  [40, 13, "Subway", 390, "sys-food", "expense", "voice"],
  [42, 17, "BigBasket", 2210, "sys-groceries", "expense", "manual"],
  [44, 9, "Salary · Acme Labs", 85000, "sys-other", "income", "import"],
  [45, 21, "Netflix", 649, "sys-entertainment", "expense", "recurring"],
  [47, 12, "Uber", 236, "sys-transport", "expense", "voice"],
  [50, 19, "Croma", 3499, "sys-shopping", "expense", "manual"],
  [53, 10, "Airtel Postpaid", 599, "sys-bills", "expense", "recurring"],
  [56, 14, "Third Wave Coffee", 280, "sys-food", "expense", "voice"],
];

export function demoTransactions(now = new Date()): Transaction[] {
  return ROWS.map(
    ([
      daysAgo,
      hour,
      merchant,
      amount,
      categoryId,
      direction = "expense",
      source = "manual",
      transcript,
    ]) => {
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      d.setHours(hour, (daysAgo * 17) % 60, 0, 0);
      // Today's rows can't be later than now.
      if (d > now) d.setTime(now.getTime() - ((hour % 5) + 1) * 60_000);
      const at = d.toISOString();
      return {
        id: newId(),
        userId: "local",
        accountId: "acc-default",
        categoryId,
        amountMinor: amount,
        currency: "INR",
        direction,
        merchantRaw: merchant,
        merchantCanonical: merchant,
        transactedAt: at,
        createdAt: at,
        source,
        confidence: source === "voice" ? 0.92 : null,
        rawTranscript: transcript ?? null,
        clarified: false,
        icon: "",
        tone: "neutral",
        date: "",
        categoryName: null,
      };
    },
  );
}

/** Adds the sample data once, on a browser that has never had it. */
export function seedDemoDataOnce(): void {
  try {
    if (window.localStorage.getItem(SEEDED_KEY)) return;
    window.localStorage.setItem(SEEDED_KEY, "1");
    saveTransactions([...loadTransactions(), ...demoTransactions()]);
  } catch {
    /* storage unavailable: run without sample data */
  }
}
