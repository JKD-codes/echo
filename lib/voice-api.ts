/**
 * @file voice-api.ts
 * @description Uploads a recorded clip to the backend.
 *  - `sendVoice`: one round trip that transcribes, parses and returns the
 *    action or answer (/api/voice).
 *  - `transcribe`: text only (/api/transcribe), for onboarding.
 */

import { aiContext } from "@/lib/local-store";
import type { ParseResult } from "@/lib/parse";
import type { Transaction } from "@/lib/schema";

export interface VoiceDraft {
  amount: number;
  merchant: string;
  categoryId: string | null;
  direction: "expense" | "income";
  transactedAt: string;
  rawTranscript: string;
  confidence: number;
}

export interface VoiceQuery {
  headline: string;
  spoken: string;
  rows: Transaction[];
  kind: "sum" | "list" | "biggest";
}

export interface VoiceResponse {
  transcript: string;
  result?: ParseResult;
  draft?: VoiceDraft;
  transaction?: Transaction;
  deletedId?: string;
  query?: VoiceQuery;
  warning?: string;
}

async function post<T>(path: string, fd: FormData): Promise<T> {
  const res = await fetch(path, { method: "POST", body: fd });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok || data.error) {
    throw new Error(
      data.error ??
        (res.status === 429
          ? "Too many requests. Wait a moment and try again."
          : `Voice service unavailable (HTTP ${res.status}).`),
    );
  }
  return data;
}

function form(audio: Blob, filename: string): FormData {
  const fd = new FormData();
  fd.append("file", audio, filename);
  fd.append("language", "en");
  return fd;
}

export function sendVoice(
  audio: Blob,
  filename: string,
): Promise<VoiceResponse> {
  const fd = form(audio, filename);
  // Updates come back built from these rows, so send them whole.
  fd.append("context", JSON.stringify(aiContext()));
  return post<VoiceResponse>("/api/voice", fd);
}

export async function transcribe(
  audio: Blob,
  filename: string,
): Promise<string> {
  const data = await post<{ text?: string }>(
    "/api/transcribe",
    form(audio, filename),
  );
  return (data.text ?? "").trim();
}
