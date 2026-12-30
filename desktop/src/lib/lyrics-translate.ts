/**
 * Translates lyric lines via Gemini Flash and caches results locally by track URN and text hash.
 * Comments and prompts keep line counts exact so synced timings stay aligned 1-to-1.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
] as const;
const CACHE_STORAGE_KEY = '__sc_lyrics_tr_v1';
const CACHE_MAX_ENTRIES = 400;
const REQUEST_TIMEOUT_MS = 25_000;

export type LyricsTranslateMode = 'liked' | 'all' | 'manual';
export type LyricsTranslateSyncedView = 'active' | 'all';
export type LyricsTranslateSize = 's' | 'm' | 'l';

export type TranslateFailureReason =
  | 'no_key'
  | 'already_target'
  | 'bad_key'
  | 'quota'
  | 'network'
  | 'parse';

export type TranslateResult =
  | { ok: true; lines: string[]; fromCache: boolean }
  | { ok: false; reason: TranslateFailureReason; detail?: string };

/** FNV-1a 32-bit hash encoded in base36 so cache keys stay compact and deterministic. */
export function hashLyricsLines(lines: string[]): string {
  const input = lines.join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function translationCacheKey(trackUrn: string, targetLang: string, lines: string[]): string {
  return `${trackUrn}::${targetLang}::${hashLyricsLines(lines)}`;
}

/**
 * Returns false when lines contain no translatable letters or are already mostly Cyrillic
 * (for Russian target language). Avoids wasting API requests on tracks in the target language.
 */
export function shouldTranslateLines(lines: string[], targetLang: string): boolean {
  let letters = 0;
  let cyrillic = 0;
  for (const line of lines) {
    for (const ch of line) {
      if (/\p{L}/u.test(ch)) {
        letters++;
        if (/\p{Script=Cyrillic}/u.test(ch)) cyrillic++;
      }
    }
  }
  if (letters < 4) return false;
  if (targetLang.toLowerCase().startsWith('ru') && cyrillic / letters >= 0.5) return false;
  return true;
}

export function buildGeminiPrompt(
  lines: string[],
  targetLang: string,
  meta?: { artist?: string; title?: string },
): string {
  const langName = targetLang.toLowerCase().startsWith('ru') ? 'Russian' : targetLang;
  const about =
    meta?.artist || meta?.title
      ? `Song: ${[meta.artist, meta.title].filter(Boolean).join(' — ')}.\n`
      : '';
  return [
    `Translate the song lyrics below into natural, idiomatic ${langName} (keep slang, tone, and meaning; do not translate word-for-word awkwardly).`,
    about.trim(),
    'Rules:',
    `- Return ONLY a JSON array of strings with EXACTLY ${lines.length} elements (one per input line, same order).`,
    '- Keep empty input lines as empty strings "".',
    '- If a line is a short vocalization or already in the target language, keep it natural or unchanged.',
    '- Do not merge or split lines. Do not add notes, explanations, or markdown.',
    '',
    'Input JSON array:',
    JSON.stringify(lines),
  ]
    .filter(Boolean)
    .join('\n');
}

export function extractGeminiText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  const text = (parts[0] as { text?: unknown })?.text;
  return typeof text === 'string' && text.trim().length > 0 ? text : null;
}

/**
 * Parses a JSON array of strings from Gemini output, stripping optional markdown fences
 * and verifying the count matches the source lines exactly.
 */
export function parseTranslationResponse(raw: string, expectedCount: number): string[] | null {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(parsed) || parsed.length !== expectedCount) return null;
    return parsed.map((item) => (typeof item === 'string' ? item.trim() : ''));
  } catch {
    return null;
  }
}

export function syncedTimeKey(time: number): string {
  return time.toFixed(2);
}

/* ── Persistent local cache ─────────────────────────────────── */

function readCache(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, string[]>): void {
  try {
    const keys = Object.keys(cache);
    if (keys.length > CACHE_MAX_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - CACHE_MAX_ENTRIES)) {
        delete cache[oldKey];
      }
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Best-effort cache; ignore storage quota errors.
  }
}

export function getCachedTranslation(
  trackUrn: string,
  targetLang: string,
  lines: string[],
): string[] | null {
  const key = translationCacheKey(trackUrn, targetLang, lines);
  const hit = readCache()[key];
  return Array.isArray(hit) && hit.length === lines.length ? hit : null;
}

export function getTranslationCacheCount(): number {
  return Object.keys(readCache()).length;
}

export function clearTranslationCache(): void {
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function saveCachedTranslation(
  trackUrn: string,
  targetLang: string,
  lines: string[],
  translated: string[],
): void {
  const cache = readCache();
  const key = translationCacheKey(trackUrn, targetLang, lines);
  // Move refreshed key to the end for simple FIFO/LRU eviction.
  delete cache[key];
  cache[key] = translated;
  writeCache(cache);
}

/* ── Gemini API request (deduplicated per track/hash) ───────── */

const inFlight = new Map<string, Promise<TranslateResult>>();

async function tauriFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    const mod = await import('@tauri-apps/plugin-http');
    return await mod.fetch(url, init);
  } catch {
    return await globalThis.fetch(url, init);
  }
}

export async function translateLyricsLines(params: {
  trackUrn: string;
  lines: string[];
  targetLang: string;
  apiKey: string;
  artist?: string;
  title?: string;
  model?: string;
}): Promise<TranslateResult> {
  const { trackUrn, lines, targetLang, artist, title } = params;
  const apiKey = params.apiKey.trim();
  const model = params.model?.trim() || DEFAULT_GEMINI_MODEL;

  const cached = getCachedTranslation(trackUrn, targetLang, lines);
  if (cached) return { ok: true, lines: cached, fromCache: true };

  if (!shouldTranslateLines(lines, targetLang)) {
    return { ok: false, reason: 'already_target' };
  }
  if (!apiKey) {
    return { ok: false, reason: 'no_key' };
  }

  const key = translationCacheKey(trackUrn, targetLang, lines);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const candidates = Array.from(new Set([model, ...GEMINI_FALLBACK_MODELS]));

  const task = (async (): Promise<TranslateResult> => {
    let lastError: TranslateResult = { ok: false, reason: 'network' };
    try {
      for (const candidateModel of candidates) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await tauriFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [{ text: buildGeminiPrompt(lines, targetLang, { artist, title }) }],
                },
              ],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json',
              },
            }),
          });

          if (!res.ok) {
            let serverMsg = '';
            try {
              const errJson = (await res.json()) as { error?: { message?: string } };
              serverMsg = errJson?.error?.message?.slice(0, 120) ?? '';
            } catch {
              // ignore body parse failure
            }
            const detail = serverMsg ? `HTTP ${res.status}: ${serverMsg}` : `HTTP ${res.status}`;
            if (res.status === 400 || res.status === 401 || res.status === 403) {
              return { ok: false, reason: 'bad_key', detail };
            }
            if (res.status === 429) {
              lastError = { ok: false, reason: 'quota', detail };
              continue;
            }
            lastError = { ok: false, reason: 'network', detail };
            continue;
          }

          const payload: unknown = await res.json();
          const text = extractGeminiText(payload);
          if (!text) {
            lastError = { ok: false, reason: 'parse', detail: 'Empty response' };
            continue;
          }

          const translated = parseTranslationResponse(text, lines.length);
          if (!translated) {
            lastError = { ok: false, reason: 'parse', detail: 'Line count mismatch' };
            continue;
          }

          saveCachedTranslation(trackUrn, targetLang, lines, translated);
          return { ok: true, lines: translated, fromCache: false };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          lastError = { ok: false, reason: 'network', detail: msg.slice(0, 120) };
        } finally {
          clearTimeout(timer);
        }
      }
      return lastError;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}
