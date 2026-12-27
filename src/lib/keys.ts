/**
 * Recognising API keys by their shape. Shared by the settings panel (to switch to the right service
 * when someone pastes a key) and the server (to refuse a key before sending it anywhere).
 */
export type KeyProvider = "groq" | "gemini" | "openai" | "anthropic";

const SHAPES: Record<KeyProvider, RegExp> = {
  groq: /^gsk_[A-Za-z0-9]{20,200}$/,
  anthropic: /^sk-ant-[A-Za-z0-9_-]{20,300}$/,
  openai: /^sk-(?!ant-)[A-Za-z0-9_-]{20,300}$/,
  // Google AI Studio keys start with "AIza" (older) or "AQ." (newer); allow other shapes Google may introduce, without spaces
  gemini: /^(AIza[0-9A-Za-z_-]{30,60}|[A-Za-z0-9_.-]{30,200})$/,
};

export function keyLooksRight(provider: KeyProvider, key: string): boolean {
  return SHAPES[provider].test(key.trim());
}

/** Which service a pasted key belongs to, when its prefix says so. */
export function detectProvider(key: string): KeyProvider | null {
  const k = key.trim();
  if (k.startsWith("gsk_")) return "groq";
  if (k.startsWith("sk-ant-")) return "anthropic";
  if (k.startsWith("sk-")) return "openai";
  if (k.startsWith("AIza") || /^AQ\.[\w-]{30,}$/.test(k)) return "gemini";
  return null;
}

export const KEY_HINT: Record<KeyProvider, string> = {
  groq: "Groq keys start with gsk_",
  anthropic: "Anthropic keys start with sk-ant-",
  openai: "OpenAI keys start with sk-",
  gemini: "Gemini keys from Google AI Studio start with AIza or AQ.",
};

/** Model names are only ever sent to the service they belong to, but are still kept to a safe shape. */
export const MODEL_SHAPE = /^[A-Za-z0-9][\w.:/-]{0,99}$/;
