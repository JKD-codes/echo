"use client";

import {
  ChevronRight,
  Lightbulb,
  Mic,
  Receipt,
  Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import { type Transaction } from "@/lib/schema";
import { Header } from "@/components/home/header";
import { SummaryCard } from "@/components/home/summary-card";
import { BulbulOrb } from "@/components/bulbul-orb";
import {
  TransactionRow,
  TransactionRowSkeleton,
} from "@/components/transaction-row";
import { useApp } from "@/context/AppContext";
import { useRouter } from "next/navigation";
import { useTransactions } from "@/lib/use-transactions";

const QUICK_PROMPTS = [
  "Spent ₹250 on lunch",
  "How much this month?",
  "Uber ₹420",
];

export function HomeScreen() {
  const { setVoiceOpen, setEditing } = useApp();
  const router = useRouter();
  const tx = useTransactions();

  const expenses = tx.transactions;
  const loading = tx.loading;
  const configured = tx.configured;
  const empty = !loading && expenses.length === 0;

  return (
    <>
      <Header
        screen="home"
        onVoice={() => setVoiceOpen(true)}
      />
      <main className="flex flex-col gap-6 px-5 pb-32 md:px-8 echo-stagger">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-stretch">
          {/* Interactive Strands Voice Studio */}
          <motion.section
            className="bulbul-studio-card flex flex-col items-center justify-between gap-4 p-6 text-center md:col-span-5"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#123524]/12 bg-[#e9f3ec] px-3 py-1 text-[11px] font-semibold tracking-wide text-[#123524]">
              <span className="size-1.5 rounded-full bg-[#1f6e4a]" />
              Voice Studio · Tap strands to speak
            </div>

            <div className="my-1 flex items-center justify-center">
              <BulbulOrb
                state="idle"
                size={210}
                onClick={() => setVoiceOpen(true)}
                ariaLabel="Tap to speak with Echo"
              />
            </div>

            <div className="w-full space-y-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                Try saying a command
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="prompt-chip"
                    onClick={() => setVoiceOpen(true)}
                  >
                    <Sparkles size={11} className="text-[#1f6e4a]" />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          </motion.section>

          {/* Headline + Summary + Tactile Bento Quick Actions */}
          <div className="flex flex-col justify-between gap-5 md:col-span-7">
            <div>
              <p className="eyebrow text-[#1f6e4a]">Your financial memory</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Ask Echo{" "}
                <span className="text-gradient text-[1.08em]">
                  where your money went.
                </span>
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                The more you remember, the clearer your spending becomes.
              </p>
            </div>

            <SummaryCard expenses={expenses} loading={loading} />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <motion.button
                type="button"
                className="flex items-center gap-3.5 rounded-2xl border border-[#123524]/10 bg-[#fbe89c]/55 p-4 text-left transition-colors hover:bg-[#fbe89c]/75"
                onClick={() => setVoiceOpen(true)}
                whileTap={{ scale: 0.97 }}
                whileHover={{ y: -2 }}
                transition={{ type: "spring", stiffness: 360, damping: 22 }}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#123524] text-[#f7f6f2]">
                  <Mic size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#111a14]">
                    Remember by voice
                  </span>
                  <span className="mt-0.5 block text-xs text-[#4a554c]">
                    Just talk naturally
                  </span>
                </span>
              </motion.button>
              <motion.button
                type="button"
                className="flex items-center gap-3.5 rounded-2xl border border-[#123524]/10 bg-[#d2efe8]/70 p-4 text-left transition-colors hover:bg-[#d2efe8]/95"
                onClick={() => router.push("/insights")}
                whileTap={{ scale: 0.97 }}
                whileHover={{ y: -2 }}
                transition={{ type: "spring", stiffness: 360, damping: 22 }}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#1f6e4a] text-white">
                  <Lightbulb size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#111a14]">
                    View insights
                  </span>
                  <span className="mt-0.5 block text-xs text-[#4a554c]">
                    See your patterns
                  </span>
                </span>
              </motion.button>
            </div>
          </div>
        </div>

        {empty ? (
          <EmptyState
            onVoice={() => setVoiceOpen(true)}
            configured={configured}
          />
        ) : (
          <>
            <div className="section-heading">
              <h2 className="text-lg font-semibold">Recent memories</h2>
              <button
                type="button"
                className="group flex items-center gap-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                onClick={() => router.push("/activity")}
              >
                View all
                <ChevronRight
                  size={15}
                  className="transition-transform group-hover:translate-x-0.5"
                />
              </button>
            </div>
            {loading ? (
              <TransactionRowSkeleton />
            ) : (
              <div className="list-card">
                {expenses.slice(0, 4).map((item, i) => (
                  <TransactionRow
                    item={item}
                    index={i}
                    key={item.id}
                    onClick={setEditing}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}

function EmptyState({
  onVoice,
  configured,
}: {
  onVoice: () => void;
  configured: boolean;
}) {
  return (
    <motion.section
      className="panel flex flex-col items-center gap-3 py-10 text-center"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
    >
      <motion.div
        className="grid size-14 place-items-center rounded-2xl bg-emerald/15 text-emerald ring-1 ring-emerald/25"
        animate={{ y: [0, -4, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
      >
        <Receipt size={24} />
      </motion.div>
      <p className="text-base font-medium">No memories yet</p>
      <p className="max-w-xs text-sm text-muted-foreground">
        Tap the mic and tell Echo one thing you spent on — like
        <em> “lunch, 250 rupees.” </em>
        We&apos;ll remember it for you.
      </p>
      <motion.button
        type="button"
        className="primary-button mt-2"
        onClick={onVoice}
        whileTap={{ scale: 0.97 }}
        whileHover={{ y: -1 }}
      >
        <Mic size={17} />
        Remember your first thing
      </motion.button>
      {!configured && (
        <p className="mt-2 max-w-xs text-xs text-muted-foreground">
          Backend isn&apos;t configured yet, so this memory will stay on this
          device until you connect Supabase.
        </p>
      )}
    </motion.section>
  );
}
