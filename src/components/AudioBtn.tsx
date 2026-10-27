import { Volume2, VolumeOff } from 'lucide-react';

interface AudioBtnProps {
  aEnabled: boolean;
  aToggle: () => void;
  supported: boolean;
}

export function AudioBtn({ aEnabled, aToggle, supported }: AudioBtnProps) {
  const CurrentAudio = aEnabled ? Volume2 : VolumeOff;

  return (
    <div className="audio">
      <button
        type="button"
        className="move-reset-btn"
        onClick={aToggle}
        disabled={!supported}
        aria-pressed={aEnabled}
        aria-label={supported ? 'Announce moves out loud' : 'Spoken announcements are not supported in this browser'}
        title={supported ? (aEnabled ? 'Move announcements on' : 'Move announcements off') : 'Not supported in this browser'}
      >
        <CurrentAudio size={16} aria-hidden="true" />
        <span>{aEnabled ? 'Sound on' : 'Sound off'}</span>
      </button>
    </div>
  );
}
