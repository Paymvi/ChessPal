import { Settings as SettingsIcon } from 'lucide-react';
import { ENGINE_LEVEL_CONFIG, ENGINE_LEVELS, type EngineLevel } from '../engine/strength';
import { SKILL_LEVELS, SKILL_POLICIES, type SkillLevel } from '../shared/tutorLevels';
import type { Settings, SidePreference } from '../lib/settings';

interface GameSettingsProps {
  settings: Settings;
  onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}

export function GameSettings({ settings, onChange }: GameSettingsProps) {
  const level = ENGINE_LEVEL_CONFIG[settings.engineLevel];
  const skill = SKILL_POLICIES[settings.skill];

  return (
    <div className="move-card settings-card">
      <div className="move-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <SettingsIcon size={22} aria-hidden="true" />
          <h2>Game Setup</h2>
        </div>
      </div>

      <div className="move-body settings-body">
        <div className="setting">
          <label htmlFor="skill-select">Your level (tutor style)</label>
          <select
            id="skill-select"
            value={settings.skill}
            onChange={(e) => onChange('skill', e.target.value as SkillLevel)}
            aria-describedby="skill-help"
          >
            {SKILL_LEVELS.map((s) => (
              <option key={s} value={s}>
                {SKILL_POLICIES[s].label} ({SKILL_POLICIES[s].rating})
              </option>
            ))}
          </select>
          <p id="skill-help" className="setting-help">
            {skill.description}
          </p>
        </div>

        <div className="setting">
          <label htmlFor="engine-select">Opponent strength</label>
          <select
            id="engine-select"
            value={settings.engineLevel}
            onChange={(e) => onChange('engineLevel', e.target.value as EngineLevel)}
            aria-describedby="engine-help"
          >
            {ENGINE_LEVELS.map((l) => (
              <option key={l} value={l}>
                {ENGINE_LEVEL_CONFIG[l].label} ({ENGINE_LEVEL_CONFIG[l].rating})
              </option>
            ))}
          </select>
          <p id="engine-help" className="setting-help">
            {level.description} Changes apply from Stockfish&rsquo;s next move.
          </p>
        </div>

        <div className="setting">
          <label htmlFor="side-select">Play as</label>
          <select
            id="side-select"
            value={settings.side}
            onChange={(e) => onChange('side', e.target.value as SidePreference)}
            aria-describedby="side-help"
          >
            <option value="w">White</option>
            <option value="b">Black</option>
            <option value="random">Random</option>
          </select>
          <p id="side-help" className="setting-help">
            Takes effect when you start a new game.
          </p>
        </div>
      </div>
    </div>
  );
}
