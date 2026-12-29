import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGeminiPrompt,
  extractGeminiText,
  hashLyricsLines,
  parseTranslationResponse,
  shouldTranslateLines,
  syncedTimeKey,
  translationCacheKey,
} from '../lyrics-translate.ts';

describe('lyrics-translate helpers', () => {
  it('skips translation for Russian text when target is ru', () => {
    assert.equal(shouldTranslateLines(['Привет мир', 'Это песня про ночь'], 'ru'), false);
    assert.equal(shouldTranslateLines(['Yeah it is dark', 'Ночь'], 'ru'), true);
    assert.equal(shouldTranslateLines(['Yeah, it is night again'], 'ru'), true);
    assert.equal(shouldTranslateLines(['', '   ', '...'], 'ru'), false);
  });

  it('produces deterministic cache keys sensitive to line content', () => {
    const a = translationCacheKey('urn:1', 'ru', ['Line one', 'Line two']);
    const b = translationCacheKey('urn:1', 'ru', ['Line one', 'Line two']);
    const c = translationCacheKey('urn:1', 'ru', ['Line one', 'Line three']);
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(hashLyricsLines(['a', 'b']), hashLyricsLines(['a', 'b']));
  });

  it('parses plain and fenced JSON arrays matching expected length', () => {
    assert.deepEqual(parseTranslationResponse('["Привет", ""]', 2), ['Привет', '']);
    assert.deepEqual(parseTranslationResponse('```json\n["Один", "Два"]\n```', 2), ['Один', 'Два']);
    assert.equal(parseTranslationResponse('["Только одна"]', 2), null);
    assert.equal(parseTranslationResponse('not json', 1), null);
  });

  it('extracts text from Gemini response payload', () => {
    assert.equal(
      extractGeminiText({ candidates: [{ content: { parts: [{ text: '["ok"]' }] } }] }),
      '["ok"]',
    );
    assert.equal(extractGeminiText({ candidates: [] }), null);
    assert.equal(extractGeminiText(null), null);
  });

  it('builds prompt with exact line count and formats synced time keys', () => {
    const prompt = buildGeminiPrompt(['Hello', ''], 'ru', {
      artist: 'Nokia Angel',
      title: 'A Night Again',
    });
    assert.match(prompt, /EXACTLY 2 elements/);
    assert.match(prompt, /Nokia Angel — A Night Again/);
    assert.equal(syncedTimeKey(12.345), '12.35');
  });
});
