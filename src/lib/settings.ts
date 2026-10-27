// Player preferences, remembered in localStorage (no account needed).
// Storage can be unavailable (private mode, blocked cookies); every access is
// guarded and the app works with defaults.

import { useCallback, useState } from 'react';
import { DEFAULT_ENGINE_LEVEL, isEngineLevel, type EngineLevel } from '../engine/strength';
import { DEFAULT_SKILL, isSkillLevel, type SkillLevel } from '../shared/tutorLevels';

export type SidePreference = 'w' | 'b' | 'random';

export interface Settings {
  skill: SkillLevel;
  engineLevel: EngineLevel;
  side: SidePreference;
  audio: boolean;
}

export const DEFAULT_SETTINGS: Settings = { skill: DEFAULT_SKILL, engineLevel: DEFAULT_ENGINE_LEVEL, side: 'w', audio: false };

const STORAGE_KEY = 'chesspal:settings:v1';

export function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const data = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
    return {
      skill: isSkillLevel(data.skill) ? data.skill : DEFAULT_SETTINGS.skill,
      engineLevel: isEngineLevel(data.engineLevel) ? data.engineLevel : DEFAULT_SETTINGS.engineLevel,
      side: data.side === 'w' || data.side === 'b' || data.side === 'random' ? data.side : DEFAULT_SETTINGS.side,
      audio: typeof data.audio === 'boolean' ? data.audio : DEFAULT_SETTINGS.audio,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable: preferences just won't persist */
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const update = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      saveSettings(next);
      return next;
    });
  }, []);
  return [settings, update] as const;
}

export function resolveSide(side: SidePreference, random: () => number = Math.random): 'w' | 'b' {
  if (side === 'random') return random() < 0.5 ? 'w' : 'b';
  return side;
}
