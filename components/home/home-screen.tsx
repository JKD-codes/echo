"use client";

import { ChevronRight, Mic } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/home/header";
import { HeroStats } from "@/components/home/hero-stats";
import { CategorySplit } from "@/components/home/category-split";
import { BulbulOrb } from "@/components/bulbul-orb";
import {
  TransactionRow,
  TransactionRowSkeleton,
} from "@/components/transaction-row";
import { useApp } from "@/context/AppContext";
import { useTransactions } from "@/lib/use-transactions";
import { EASE_OUT } from "@/lib/motion";

const QUICK_PROMPTS = [
  "Spent ₹250 on lunch",
  "How much on food this month?",
  "Change the last one to ₹300",
];

/** The one entrance on this screen: a short fade-and-rise, small stagger. */
const rise = (i: number) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, ease: EASE_OUT, delay: i * 0.06 },
});

export function HomeScreen() {
  const { setVoiceOpen, setEditing, voiceOpen } = useApp();
  const router = useRouter();
  const tx = useTransactions();

  const expenses = tx.transactions;
  const loading = tx.loading;
  const empty = !loading && expenses.length === 0;

  return (
    <>
      <Header screen="home" onVoice={() => setVoiceOpen(true)} />
      <main className="home-main">
        <section className="home-hero">
          <div className="home-hero-copy">
            <motion.h2 className="home-headline" {...rise(0)}>
              Ask Echo{" "}
              <span className="text-gradient">where your money went</span>
            </motion.h2>
            <motion.div {...rise(1)}>
              <HeroStats expenses={expenses} loading={loading} />
            </motion.div>
          </div>

          <motion.div className="home-hero-orb" {...rise(1)}>
            <div className="orb-stage">
              {/* The sheet has its own orb; pause this one meanwhile. */}
              {voiceOpen ? (
                <div
                  className="orb-still"
                  style={{ width: 240, height: 240 }}
                />
              ) : (
                <BulbulOrb
                  state="idle"
                  size={240}
                  onClick={() => setVoiceOpen(true)}
                  ariaLabel="Tap to speak with Echo"
                />
              )}
            </div>
            <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Mic size={14} /> Tap the orb and talk
            </p>
            <div className="mt-4 flex max-w-sm flex-wrap justify-center gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="prompt-chip"
                  onClick={() => setVoiceOpen(true)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </motion.div>
        </section>

        {empty ? (
          <EmptyState onVoice={() => setVoiceOpen(true)} />
        ) : (
          <div className="home-columns">
            <section className="home-block">
              <div className="section-heading">
                <h2 className="text-base font-medium">Recent</h2>
                <button
                  type="button"
                  className="link-arrow"
                  onClick={() => router.push("/activity")}
                >
                  View all <ChevronRight size={15} />
                </button>
              </div>
              {loading ? (
                <TransactionRowSkeleton />
              ) : (
                <div className="flat-list">
                  {expenses.slice(0, 6).map((item, i) => (
                    <TransactionRow
                      item={item}
                      index={i}
                      key={item.id}
                      onClick={setEditing}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="home-block">
              <div className="section-heading">
                <h2 className="text-base font-medium">
                  This month by category
                </h2>
                <button
                  type="button"
                  className="link-arrow"
                  onClick={() => router.push("/insights")}
                >
                  Insights <ChevronRight size={15} />
                </button>
              </div>
              <CategorySplit expenses={expenses} />
            </section>
          </div>
        )}
      </main>
    </>
  );
}

function EmptyState({ onVoice }: { onVoice: () => void }) {
  return (
    <section className="flex flex-col items-center gap-3 py-12 text-center">
      <p className="text-base font-medium">Nothing remembered yet</p>
      <p className="max-w-xs text-sm text-muted-foreground">
        Tap the orb and say what you spent, like “lunch, 250 rupees”
      </p>
      <button
        type="button"
        className="primary-button mt-2 !w-auto px-6"
        onClick={onVoice}
      >
        <Mic size={16} /> Say your first one
      </button>
    </section>
  );
}
