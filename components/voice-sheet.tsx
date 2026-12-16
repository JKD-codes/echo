"use client";

import { useEffect, useState, forwardRef, useImperativeHandle } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Check,
  Mic,
  Plus,
  Tag as TagIcon,
  Type,
  Volume2,
} from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { LiveListening } from "@/components/voice/live-listening";
import { TxGlyph } from "@/components/transaction-row";
import { Field } from "@/components/ui/field";
import { AmountStepper } from "@/components/ui/amount-stepper";
import { Segmented } from "@/components/ui/segmented";
import { money } from "@/lib/fmt";
import { toUiCategory, useCategories } from "@/lib/use-categories";
import { useSpeech } from "@/lib/use-speech";
import { useSpeechSynth } from "@/lib/use-speech-synth";
import { haptic } from "@/lib/native/haptics";
import { sendVoice } from "@/lib/voice-api";
import type { Transaction } from "@/lib/schema";

type CaptureMode = "listening" | "confirm" | "manual" | "answer";

interface AnswerState {
  headline: string;
  spoken: string;
  rows: Transaction[];
  kind: "sum" | "list" | "biggest";
}

interface VoiceSheetProps {
  open: boolean;
  onClose: () => void;
  /** A draft the user confirmed; the parent must save it. */
  onSave: (expense: Transaction) => void;
  /** A transaction the server already saved; the parent just shows it. */
  onCreated?: (expense: Transaction) => void;
  onUpdated?: (expense: Transaction) => void;
  onDeleted?: (id: string) => void;
}

/** Imperative controls the shell uses to drive the microphone. */
export interface VoiceSheetHandle {
  start: () => void;
  stop: () => void;
}

export const VoiceSheet = forwardRef<VoiceSheetHandle, VoiceSheetProps>(
  function VoiceSheet(
    { open, onClose, onSave, onCreated, onUpdated, onDeleted },
    ref,
  ) {
    const { categories: rawCats } = useCategories();
    const categories = rawCats.map(toUiCategory);
    const [mode, setMode] = useState<CaptureMode>("listening");
    const [confirmedAmount, setConfirmedAmount] = useState(150);
    const [amount, setAmount] = useState(0);
    const [merchant, setMerchant] = useState("");
    const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
    const [direction, setDirection] = useState<"expense" | "income">("expense");
    const [transcript, setTranscript] = useState("");
    const [parseError, setParseError] = useState<string | null>(null);
    const [answer, setAnswer] = useState<AnswerState | null>(null);
    const synth = useSpeechSynth();

    const handleVoice = async (audio: Blob, filename: string) => {
      setParseError(null);
      let data;
      try {
        data = await sendVoice(audio, filename);
      } catch (e) {
        haptic("error");
        speech.done(e instanceof Error ? e.message : "Voice request failed");
        return;
      }
      const text = data.transcript ?? "";
      setTranscript(text);
      if (!text) {
        haptic("warning");
        speech.done("I couldn't make that out. Try again, a little closer to the mic.");
        return;
      }
      speech.done();
      const result = data.result;

      if (data.query) {
        setAnswer({
          headline: data.query.headline,
          spoken: data.query.spoken,
          rows: data.query.rows ?? [],
          kind: data.query.kind,
        });
        setMode("answer");
        haptic("success");
        if (data.query.spoken) synth.speak(data.query.spoken);
        return;
      }
      if (!result) {
        setParseError("Couldn't understand that.");
        setMode("manual");
        return;
      }
      if (result.action === "update" && data.transaction) {
        onUpdated?.(data.transaction);
        onClose();
        return;
      }
      if (result.action === "delete" && data.deletedId) {
        onDeleted?.(data.deletedId);
        onClose();
        return;
      }
      if (
        (result.action === "update" || result.action === "delete") &&
        data.warning
      ) {
        setParseError(data.warning);
        setMode("manual");
        return;
      }

      const draft = data.draft;
      if (draft) {
        setConfirmedAmount(draft.amount);
        setAmount(draft.amount);
        setMerchant(draft.merchant);
        if (draft.categoryId) setCategoryId(draft.categoryId);
        if (draft.direction) setDirection(draft.direction);
      } else {
        if (typeof result.amount === "number" && result.amount > 0) {
          setConfirmedAmount(result.amount);
          setAmount(result.amount);
        }
        if (result.merchant) setMerchant(result.merchant);
        if (result.category) {
          const cat = categories.find(
            (c) => c.name.toLowerCase() === result.category!.toLowerCase(),
          );
          if (cat) setCategoryId(cat.id);
        }
      }

      if (!draft || result.confidence < 0.3) {
        haptic("warning");
        setParseError(
          data.warning ?? `I heard “${text}” but couldn't pin it down. Check below.`,
        );
        setMode("manual");
      } else if (result.confidence >= 0.7) {
        saveFromDraft(draft);
        onClose();
      } else {
        setMode("confirm");
      }
    };

    const speech = useSpeech({
      onAudio: (audio, filename) => handleVoice(audio, filename),
    });

    const listen = () => {
      synth.cancel();
      speech.reset();
      setMode("listening");
      speech.start();
    };

    useImperativeHandle(ref, () => ({
      start: listen,
      stop: () => speech.cancel(),
    }));

    // Reset state when the sheet opens
    useEffect(() => {
      if (!open) return;
      setMode("listening");
      setMerchant("");
      setAmount(0);
      setConfirmedAmount(150);
      setDirection("expense");
      setTranscript("");
      setParseError(null);
      setAnswer(null);
      synth.cancel();
      speech.reset();
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    // Stop any TTS when the sheet closes so it doesn't keep playing in the bg.
    useEffect(() => {
      if (open) return;
      synth.cancel();
    }, [open, synth]);

    const category =
      categories.find((c) => c.id === categoryId) ?? categories[0];

    const saveFromDraft = (draft: {
      amount: number;
      merchant: string;
      categoryId: string | null;
      direction: "expense" | "income";
      transactedAt: string;
      rawTranscript: string;
      confidence: number;
    }) => {
      const cat = categories.find((c) => c.id === draft.categoryId);
      const expense: Transaction = {
        id: `local-${Date.now()}`,
        userId: "user-1",
        accountId: "acc-default",
        categoryId: draft.categoryId,
        amountMinor: draft.amount,
        currency: "INR",
        direction: draft.direction,
        merchantRaw: draft.merchant,
        merchantCanonical: draft.merchant,
        transactedAt: draft.transactedAt,
        createdAt: new Date().toISOString(),
        source: "voice",
        confidence: draft.confidence,
        rawTranscript: draft.rawTranscript,
        clarified: false,
        icon: draft.merchant.charAt(0).toUpperCase(),
        tone: cat?.tone ?? "neutral",
        date: "Today, just now",
        categoryName: cat?.name ?? null,
      };
      speech.cancel();
      onSave(expense);
    };

    const save = (
      amountValue: number,
      merchantValue: string,
      confidenceOverride?: number | null,
    ) => {
      const cat = category;
      const isManual = mode === "manual";
      const fallbackName = direction === "income" ? "Income" : "Expense";
      const expense: Transaction = {
        id: `local-${Date.now()}`,
        userId: "user-1",
        accountId: "acc-default",
        categoryId: cat?.id ?? null,
        amountMinor: amountValue,
        currency: "INR",
        direction,
        merchantRaw: merchantValue || fallbackName,
        merchantCanonical: merchantValue || fallbackName,
        transactedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        source: isManual ? "manual" : "voice",
        confidence: isManual ? null : (confidenceOverride ?? 0.88),
        rawTranscript: isManual
          ? null
          : transcript || `spent ${amountValue} on ${merchantValue}`,
        clarified: false,
        icon: (merchantValue || fallbackName).charAt(0).toUpperCase(),
        tone: cat?.tone ?? "neutral",
        date: "Today, just now",
        categoryName: cat?.name ?? null,
      };
      speech.cancel();
      onSave(expense);
    };

    return (
      <BottomSheet
        open={open}
        onClose={() => {
          speech.cancel();
          onClose();
        }}
        title={
          mode === "manual"
            ? "Add a memory"
            : mode === "confirm"
              ? "Did I get this right?"
              : mode === "answer"
                  ? "Here's what I found"
                  : undefined
        }
        subtitle={
          mode === "manual" || mode === "answer"
            ? undefined
            : "Quick capture"
        }
      >
        <AnimatePresence mode="wait">
          {mode === "listening" ? (
            <LiveListening
              key="listening"
              speech={speech}
              onSkip={() => {
                speech.cancel();
                setMode("manual");
              }}
              onRetry={listen}
            />
          ) : mode === "answer" ? (
            <AnswerState
              key="answer"
              answer={answer}
              speaking={synth.speaking}
              supported={synth.supported}
              onReplay={() => answer && synth.speak(answer.spoken)}
              onAskAgain={() => {
                setAnswer(null);
                listen();
              }}
              onClose={onClose}
            />
          ) : mode === "confirm" ? (
            <ConfirmState
              key="confirm"
              amount={confirmedAmount}
              merchant={
                merchant || (direction === "income" ? "Income" : "Lunch")
              }
              direction={direction}
              setDirection={setDirection}
              onPick={setConfirmedAmount}
              onSave={() =>
                save(
                  confirmedAmount,
                  merchant || (direction === "income" ? "Income" : "Lunch"),
                )
              }
              onSwitchToManual={() => setMode("manual")}
            />
          ) : (
            <ManualState
              key="manual"
              amount={amount}
              setAmount={setAmount}
              merchant={merchant}
              setMerchant={setMerchant}
              categoryId={categoryId}
              setCategoryId={setCategoryId}
              direction={direction}
              setDirection={setDirection}
              categories={categories}
              categoryName={category?.name ?? "your account"}
              parseError={parseError}
              onSave={() => save(amount, merchant)}
            />
          )}
        </AnimatePresence>
      </BottomSheet>
    );
  },
);

function AnswerState({
  answer,
  speaking,
  supported,
  onReplay,
  onAskAgain,
  onClose,
}: {
  answer: AnswerState | null;
  speaking: boolean;
  supported: boolean;
  onReplay: () => void;
  onAskAgain: () => void;
  onClose: () => void;
}) {
  if (!answer) return null;
  return (
    <motion.div
      className="confirm-card"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="flex items-center gap-3">
        <div className="merchant-icon bg-surface-2 text-muted-foreground">
          <Volume2 size={18} />
        </div>
        <div>
          <p className="font-medium">{answer.headline}</p>
          <p className="text-sm text-muted-foreground">
            {answer.kind === "sum"
              ? "Voice query · Total"
              : answer.kind === "biggest"
                ? "Voice query · Biggest"
                : "Voice query · Recent"}
          </p>
        </div>
      </div>

      {answer.rows.length > 0 && (
        <ul className="mt-4 flex max-h-72 flex-col overflow-y-auto border-t border-border">
          {answer.rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-3 border-b border-border py-2.5 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid w-4 shrink-0 place-items-center text-muted-foreground">
                  <TxGlyph icon={row.icon} size={14} />
                </span>
                <span className="truncate">{row.merchantRaw}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {row.date}
                </span>
                <span className="tabular-nums font-medium">
                  {row.direction === "income" ? "+" : "−"}
                  {money(row.amountMinor)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex gap-2">
        {supported && (
          <motion.button
            type="button"
            className="secondary-button !w-auto px-4"
            onClick={onReplay}
            whileTap={{ scale: 0.98 }}
            disabled={speaking}
          >
            <Volume2 size={16} /> {speaking ? "Speaking…" : "Replay"}
          </motion.button>
        )}
        <motion.button
          type="button"
          className="secondary-button !w-auto px-4"
          onClick={onAskAgain}
          whileTap={{ scale: 0.98 }}
        >
          <Mic size={16} /> Ask again
        </motion.button>
        <motion.button
          type="button"
          className="primary-button ml-auto !w-auto px-6"
          onClick={onClose}
          whileTap={{ scale: 0.98 }}
        >
          Done
        </motion.button>
      </div>
    </motion.div>
  );
}

function ConfirmState({
  amount,
  merchant,
  direction,
  setDirection,
  onPick,
  onSave,
  onSwitchToManual,
}: {
  amount: number;
  merchant: string;
  direction: "expense" | "income";
  setDirection: (v: "expense" | "income") => void;
  onPick: (v: number) => void;
  onSave: () => void;
  onSwitchToManual: () => void;
}) {
  const isIncome = direction === "income";
  return (
    <motion.div
      className="confirm-card"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="flex items-center gap-3">
        <div
          className={`merchant-icon ${
            isIncome
              ? "bg-emerald-soft text-emerald"
              : "bg-orange-soft text-orange"
          }`}
        >
          {merchant.charAt(0).toUpperCase()}
        </div>
        <div>
          <p className="font-medium">{merchant}</p>
          <p className="text-sm text-muted-foreground">Voice capture · Today</p>
        </div>
      </div>
      <div className="mt-4">
        <Segmented<"expense" | "income">
          ariaLabel="confirm-direction"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "expense", label: "Expense" },
            { value: "income", label: "Income" },
          ]}
          size="sm"
        />
      </div>
      <p className="mt-5 text-sm text-muted-foreground">
        I heard you {isIncome ? "earned" : "spent"}{" "}
        <span className="font-medium text-foreground">{money(amount)}</span>{" "}
        {isIncome ? "from" : "on"}{" "}
        <span className="font-medium text-foreground">{merchant}</span>.
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        Which amount did you mean?
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {[amount, Math.round((amount * 100) / 150) / 100].map((value, i) => (
          <motion.button
            key={`${value}-${i}`}
            type="button"
            className={`choice-button ${amount === value ? "choice-selected" : ""}`}
            onClick={() => onPick(value)}
            whileTap={{ scale: 0.97 }}
          >
            {money(value)}
          </motion.button>
        ))}
      </div>
      <motion.button
        type="button"
        className="primary-button mt-3"
        onClick={onSave}
        whileTap={{ scale: 0.99 }}
      >
        Remember this <Check size={17} />
      </motion.button>
      <motion.button
        type="button"
        className="secondary-button mt-2"
        onClick={onSwitchToManual}
        whileTap={{ scale: 0.99 }}
      >
        <Plus size={17} /> Edit manually
      </motion.button>
    </motion.div>
  );
}

function ManualState({
  amount,
  setAmount,
  merchant,
  setMerchant,
  categoryId,
  setCategoryId,
  direction,
  setDirection,
  categories,
  categoryName,
  parseError,
  onSave,
}: {
  amount: number;
  setAmount: (v: number) => void;
  merchant: string;
  setMerchant: (v: string) => void;
  categoryId: string;
  setCategoryId: (v: string) => void;
  direction: "expense" | "income";
  setDirection: (v: "expense" | "income") => void;
  categories: Array<{ id: string; name: string }>;
  categoryName: string;
  parseError: string | null;
  onSave: () => void;
}) {
  const valid = amount > 0 && merchant.trim().length > 0;
  const isIncome = direction === "income";
  return (
    <motion.div
      className="flex flex-col gap-4"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      {parseError && (
        <p className="rounded-lg border border-orange/30 bg-orange/10 px-3 py-2 text-xs text-orange">
          Voice parse didn&apos;t work: {parseError}
        </p>
      )}
      <Segmented<"expense" | "income">
        ariaLabel="manual-direction"
        value={direction}
        onChange={setDirection}
        options={[
          { value: "expense", label: "Expense" },
          { value: "income", label: "Income" },
        ]}
        size="sm"
      />
      <AmountStepper value={amount} onChange={setAmount} />
      <Field
        label={isIncome ? "What did you receive?" : "What was it for?"}
        placeholder={isIncome ? "e.g. Salary" : "e.g. Lunch"}
        leadingIcon={<Type size={16} />}
        autoFocus
        value={merchant}
        onChange={(e) => setMerchant(e.target.value)}
      />
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <TagIcon size={12} /> Category
        </p>
        {categories.length > 0 ? (
          <Segmented
            ariaLabel="category"
            value={categoryId}
            onChange={setCategoryId}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            size="sm"
          />
        ) : (
          <p className="text-xs text-muted-foreground">Loading categories…</p>
        )}
      </div>
      <motion.button
        type="button"
        className="primary-button"
        disabled={!valid}
        onClick={onSave}
        whileTap={valid ? { scale: 0.99 } : undefined}
        style={!valid ? { opacity: 0.45, pointerEvents: "none" } : undefined}
      >
        Remember this <Check size={17} />
      </motion.button>
      <p className="text-center text-xs text-muted-foreground">
        Will be saved to {categoryName}
      </p>
    </motion.div>
  );
}
