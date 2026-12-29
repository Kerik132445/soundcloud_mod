import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  clearTranslationCache,
  getTranslationCacheCount,
  type LyricsTranslateMode,
  type LyricsTranslateSize,
  type LyricsTranslateSyncedView,
} from '../../lib/lyrics-translate';
import { type LyricsSize, useSettingsStore } from '../../stores/settings';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { SettingRow, SettingsGroup, SettingsSection, SliderRow, SwitchRow } from './SettingsKit';

/** Three lines sung over and over, the way the lyrics page draws them. */
function Stage() {
  const { t } = useTranslation();
  const { lyricsWordMode, lyricsSize, lyricsSoft } = useSettingsStore();
  const lines = t('settings.lyricsSample', { returnObjects: true }) as string[];
  return (
    <div
      aria-hidden="true"
      className="lyric-sample"
      data-size={lyricsSize}
      data-soft={lyricsSoft || undefined}
      data-words={lyricsWordMode || undefined}
    >
      {lines.map((line, i) => (
        <p key={line} style={{ '--line': i } as React.CSSProperties}>
          {line.split(' ').map((word, n) => (
            <React.Fragment key={word + String(n)}>
              <span style={{ '--word': n } as React.CSSProperties}>{word}</span>{' '}
            </React.Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}

const SIZES: LyricsSize[] = ['s', 'm', 'l'];
const TRANSLATE_MODES: LyricsTranslateMode[] = ['liked', 'all', 'manual'];
const TRANSLATE_SYNCED_VIEWS: LyricsTranslateSyncedView[] = ['active', 'all'];
const TRANSLATE_MODELS = [
  { id: 'gemini-flash-lite-latest', key: 'settings.lyricsTranslateModel_lite' },
  { id: 'gemini-flash-latest', key: 'settings.lyricsTranslateModel_flash' },
  { id: 'gemini-2.5-flash', key: 'settings.lyricsTranslateModel_25' },
] as const;

export const LyricsSection = React.memo(function LyricsSection() {
  const { t } = useTranslation();
  const s = useSettingsStore();
  const [cacheCount, setCacheCount] = useState(() => getTranslationCacheCount());
  return (
    <SettingsSection id="lyrics" title={t('settings.lyrics')} stage={<Stage />}>
      <SettingsGroup title={t('settings.lyricsGroupText')}>
        <SwitchRow
          title={t('settings.lyricsWords')}
          desc={t('settings.lyricsWordsDesc')}
          checked={s.lyricsWordMode}
          onChange={s.setLyricsWordMode}
        />
        <SwitchRow
          title={t('settings.lyricsFindWords')}
          desc={t('settings.lyricsFindWordsDesc')}
          checked={s.lyricsFindWords}
          onChange={s.setLyricsFindWords}
        />
        <SettingRow title={t('settings.lyricsSize')}>
          <Segmented
            value={s.lyricsSize}
            options={SIZES.map((id) => ({ id, label: t(`settings.lyricsSize_${id}`) }))}
            onChange={s.setLyricsSize}
          />
        </SettingRow>
        <SwitchRow
          title={t('settings.lyricsSoft')}
          desc={t('settings.lyricsSoftDesc')}
          checked={s.lyricsSoft}
          onChange={s.setLyricsSoft}
        />
      </SettingsGroup>
      <SettingsGroup title={t('settings.lyricsGroupTranslate')}>
        <SwitchRow
          title={t('settings.lyricsTranslate')}
          desc={t('settings.lyricsTranslateDesc')}
          checked={s.lyricsTranslateEnabled}
          onChange={s.setLyricsTranslateEnabled}
        />
        <SettingRow title={t('settings.lyricsTranslateSyncedView')}>
          <Segmented
            value={s.lyricsTranslateSyncedView}
            options={TRANSLATE_SYNCED_VIEWS.map((id) => ({
              id,
              label: t(`settings.lyricsTranslateSyncedView_${id}`),
            }))}
            onChange={s.setLyricsTranslateSyncedView}
          />
        </SettingRow>
        <SettingRow title={t('settings.lyricsTranslateSize')}>
          <Segmented
            value={s.lyricsTranslateSize}
            options={SIZES.map((id) => ({
              id: id as LyricsTranslateSize,
              label: t(`settings.lyricsTranslateSize_${id}`),
            }))}
            onChange={s.setLyricsTranslateSize}
          />
        </SettingRow>
        <SettingRow
          title={t('settings.lyricsTranslateMode')}
          desc={t('settings.lyricsTranslateModeDesc')}
        >
          <Segmented
            value={s.lyricsTranslateMode}
            options={TRANSLATE_MODES.map((id) => ({
              id,
              label: t(`settings.lyricsTranslateMode_${id}`),
            }))}
            onChange={s.setLyricsTranslateMode}
          />
        </SettingRow>
        <SettingRow title={t('settings.lyricsTranslateModel')}>
          <Segmented
            value={s.lyricsTranslateModel}
            options={TRANSLATE_MODELS.map((m) => ({
              id: m.id,
              label: t(m.key),
            }))}
            onChange={s.setLyricsTranslateModel}
          />
        </SettingRow>
        <SettingRow
          title={t('settings.lyricsTranslateKey')}
          desc={t('settings.lyricsTranslateKeyDesc')}
        >
          <input
            type="password"
            value={s.lyricsTranslateKey}
            onChange={(e) => s.setLyricsTranslateKey(e.target.value)}
            placeholder={t('settings.lyricsTranslateKeyPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            className="w-56 ui-card px-3 py-1.5 rounded-lg text-[13px] text-white outline-none focus-visible:ring-1 focus-visible:ring-white/25 placeholder:text-white/35"
          />
        </SettingRow>
        <SettingRow
          title={t('settings.lyricsTranslateCache')}
          desc={t('settings.lyricsTranslateCacheDesc', { count: cacheCount })}
        >
          <Button
            kind="plain"
            disabled={cacheCount === 0}
            onClick={() => {
              clearTranslationCache();
              setCacheCount(0);
            }}
            className="px-4 py-1.5 text-[13px]"
          >
            {t('settings.lyricsTranslateCacheClear')}
          </Button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title={t('settings.lyricsGroupAround')}>
        <SwitchRow
          title={t('settings.lyricsVisualizer')}
          desc={t('settings.lyricsVisualizerDesc')}
          checked={s.lyricsVisualizer}
          onChange={s.setLyricsVisualizer}
        />
        <SwitchRow
          title={t('track.videoBackground')}
          desc={t('settings.videoDesc')}
          checked={s.videoEnabled}
          onChange={s.setVideoEnabled}
        />
        {s.videoEnabled && (
          <SettingRow title={t('track.videoPlace')}>
            <Segmented
              value={s.videoPlace}
              options={[
                { id: 'background', label: t('track.videoPlaceBackground') },
                { id: 'cover', label: t('track.videoPlaceCover') },
              ]}
              onChange={s.setVideoPlace}
            />
          </SettingRow>
        )}
        {s.videoEnabled && s.videoPlace === 'background' && (
          <SliderRow
            title={t('track.videoDarkness')}
            value={s.videoDarkness}
            shown={`${s.videoDarkness}%`}
            min={20}
            max={90}
            onChange={s.setVideoDarkness}
          />
        )}
      </SettingsGroup>
    </SettingsSection>
  );
});
