import type { AppConfig } from "../config.ts";

const API = "https://api.openai.com/v1";
export const OPENAI_TRANSCRIBE_MODEL = "gpt-transcribe";
/** The tail of what was already heard that goes along as context; OpenAI refuses a prompt past an unstated limit. */
export const PROMPT_MAX_CHARS = 400;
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

export interface TranscribeOptions {
  /** ISO 639-1 or 639-3; absent lets the model detect it. */
  language?: string;
  /** What was said just before this audio, so a dictation heard in pieces keeps its names and punctuation. */
  prompt?: string;
  signal?: AbortSignal;
}

export async function transcribe(audio: Uint8Array, mime: string, key: string, options: TranscribeOptions = {}): Promise<string> {
  const prompt = options.prompt?.trim().slice(-PROMPT_MAX_CHARS);
  const res = await post(audio, mime, key, { ...options, prompt });
  // A prompt OpenAI will not take must not cost the person the words: hear the audio again without it.
  const answer = res.status === 400 && prompt ? await post(audio, mime, key, { ...options, prompt: undefined }) : res;
  const body = await answer.json().catch(() => null) as { text?: unknown; error?: { message?: unknown } } | null;
  if (!answer.ok) {
    const said = typeof body?.error?.message === "string" ? ` ${body.error.message.slice(0, 200)}` : "";
    const status = answer.status === 401 || answer.status === 403 ? 409 : 502;
    throw new OpenAiTranscribeError(`OpenAI refused the transcription with the key in Settings (${answer.status}).${said}`, status);
  }
  return typeof body?.text === "string" ? body.text.trim() : "";
}

async function post(audio: Uint8Array, mime: string, key: string, { language, prompt, signal }: TranscribeOptions): Promise<Response> {
  const form = new FormData();
  form.append("file", new Blob([audio as Uint8Array<ArrayBuffer>], { type: mime }), "speech.wav");
  form.append("model", OPENAI_TRANSCRIBE_MODEL);
  form.append("response_format", "json");
  if (language) form.append("languages[]", language);
  if (prompt) form.append("prompt", prompt);
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    return await fetch(`${API}/audio/transcriptions`, {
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
}
