import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiked } from '../../../lib/likes';
import { plainVerses } from '../../../lib/lyrics-pick';
import {
  getCachedTranslation,
  shouldTranslateLines,
  syncedTimeKey,
  type TranslateFailureReason,
  translateLyricsLines,
} from '../../../lib/lyrics-translate';
import { getArtistDisplay, getSong } from '../../../lib/track-display';
import type { Track } from '../../../stores/player';
import { useSettingsStore } from '../../../stores/settings';
import type { LyricsState } from './useLyrics';

const TARGET_LANG = 'ru';

export interface LyricsTranslationState {
  enabled: boolean;
  loading: boolean;
  available: boolean;
  error: TranslateFailureReason | null;
  errorDetail: string | null;
  /** Synced line translation keyed by `syncedTimeKey(line.time)`. */
  byTime: Map<string, string> | null;
  /** Plain lyrics translation lines matching `plainVerses(plain).split('\n')`. */
  plainLines: string[] | null;
  toggleOrTranslate: () => void;
}

/**
 * Loads cached translations immediately and triggers Gemini Flash according to
 * the configured mode (`liked`, `all`, or `manual`) or an explicit button press.
 */
export function useLyricsTranslation(track: Track, lyrics: LyricsState): LyricsTranslationState {
  const apiKey = useSettingsStore((s) => s.lyricsTranslateKey);
  const mode = useSettingsStore((s) => s.lyricsTranslateMode);
  const model = useSettingsStore((s) => s.lyricsTranslateModel);
  const enabled = useSettingsStore((s) => s.lyricsTranslateEnabled);
  const setEnabled = useSettingsStore((s) => s.setLyricsTranslateEnabled);
  const likedFromStore = useLiked(track.urn);
  const isLiked = likedFromStore || !!track.user_favorite;

  const sourceLines = useMemo(() => {
    if (lyrics.synced?.length) return lyrics.synced.map((line) => line.text);
    if (lyrics.plain) return plainVerses(lyrics.plain).split('\n');
    return null;
  }, [lyrics.synced, lyrics.plain]);

  const translatable = useMemo(
    () => (sourceLines ? shouldTranslateLines(sourceLines, TARGET_LANG) : false),
    [sourceLines],
  );

  const trackKey = `${track.urn}::${lyrics.synced ? 's' : 'p'}::${sourceLines?.length ?? 0}`;
  const [translated, setTranslated] = useState<{ key: string; lines: string[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<TranslateFailureReason | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const autoTriedRef = useRef<Set<string>>(new Set());

  const runTranslate = useCallback(async () => {
    if (!sourceLines?.length) return;
    const cached = getCachedTranslation(track.urn, TARGET_LANG, sourceLines);
    if (cached) {
      setTranslated({ key: trackKey, lines: cached });
      setError(null);
      setErrorDetail(null);
      return;
    }
    if (!translatable) {
      setError('already_target');
      setErrorDetail(null);
      return;
    }
    if (!apiKey.trim()) {
      setError('no_key');
      setErrorDetail(null);
      return;
    }
    setLoading(true);
    setError(null);
    setErrorDetail(null);
    const result = await translateLyricsLines({
      trackUrn: track.urn,
      lines: sourceLines,
      targetLang: TARGET_LANG,
      apiKey,
      model,
      artist: getArtistDisplay(track).primary,
      title: getSong(track).title,
    });
    setLoading(false);
    if (result.ok) {
      setTranslated({ key: trackKey, lines: result.lines });
    } else {
      setError(result.reason);
      setErrorDetail(result.detail ?? null);
    }
  }, [apiKey, model, sourceLines, track, trackKey, translatable]);

  // Show cached translation immediately when switching tracks or lyrics arrive.
  useEffect(() => {
    setError(null);
    setErrorDetail(null);
    if (!sourceLines?.length) {
      setTranslated(null);
      return;
    }
    const cached = getCachedTranslation(track.urn, TARGET_LANG, sourceLines);
    if (cached) {
      setTranslated({ key: trackKey, lines: cached });
    } else {
      setTranslated((prev) => (prev?.key === trackKey ? prev : null));
    }
  }, [sourceLines, track.urn, trackKey]);

  // Auto-translate only when enabled, key is set, text is foreign, and mode permits it.
  useEffect(() => {
    if (!enabled || !sourceLines || !translatable || !apiKey.trim()) return;
    if (translated?.key === trackKey) return;
    if (mode === 'manual') return;
    if (mode === 'liked' && !isLiked) return;
    if (autoTriedRef.current.has(trackKey)) return;
    autoTriedRef.current.add(trackKey);
    void runTranslate();
  }, [
    apiKey,
    enabled,
    isLiked,
    mode,
    runTranslate,
    sourceLines,
    trackKey,
    translated?.key,
    translatable,
  ]);

  const activeLines = translated?.key === trackKey ? translated.lines : null;

  const byTime = useMemo(() => {
    if (!enabled || !lyrics.synced || !activeLines) return null;
    const map = new Map<string, string>();
    for (let i = 0; i < lyrics.synced.length; i++) {
      const tr = activeLines[i]?.trim();
      if (tr) map.set(syncedTimeKey(lyrics.synced[i].time), tr);
    }
    return map;
  }, [activeLines, enabled, lyrics.synced]);

  const plainLines = useMemo(() => {
    if (!enabled || lyrics.synced || !activeLines) return null;
    return activeLines;
  }, [activeLines, enabled, lyrics.synced]);

  const toggleOrTranslate = useCallback(() => {
    if (loading) return;
    if (!enabled) {
      setEnabled(true);
      if (!activeLines && sourceLines) void runTranslate();
      return;
    }
    if (!activeLines && sourceLines) {
      void runTranslate();
      return;
    }
    setEnabled(false);
  }, [activeLines, enabled, loading, runTranslate, setEnabled, sourceLines]);

  return {
    enabled,
    loading,
    available: !!sourceLines?.length && translatable,
    error,
    errorDetail,
    byTime,
    plainLines,
    toggleOrTranslate,
  };
}
