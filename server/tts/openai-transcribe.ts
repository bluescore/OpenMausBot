import type { AppConfig } from "../config.ts";

const API = "https://api.openai.com/v1";
export const OPENAI_TRANSCRIBE_MODEL = "whisper-1";
const TIMEOUT_MS = 60_000;

/** The OpenAI key in Settings → AI, else the OpenAI image key: both are the person's own OpenAI API keys. */
export function openaiTranscribeKey(cfg: AppConfig): string | null {
  return cfg.openai?.key?.trim() || cfg.imageGen?.key?.trim() || null;
}

export class OpenAiTranscribeError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function transcribe(audio: Uint8Array, mime: string, key: string, language?: string, signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([audio as Uint8Array<ArrayBuffer>], { type: mime }), "speech.wav");
  form.append("model", OPENAI_TRANSCRIBE_MODEL);
  form.append("response_format", "json");
  if (language) form.append("language", language);
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new OpenAiTranscribeError("Could not reach OpenAI to transcribe the recording.", 502);
  }
  const body = await res.json().catch(() => null) as { text?: unknown; error?: { message?: unknown } } | null;
  if (!res.ok) {
    const said = typeof body?.error?.message === "string" ? ` ${body.error.message.slice(0, 200)}` : "";
    const status = res.status === 401 || res.status === 403 ? 409 : 502;
    throw new OpenAiTranscribeError(`OpenAI refused the transcription with the key in Settings (${res.status}).${said}`, status);
  }
  return typeof body?.text === "string" ? body.text.trim() : "";
}
