import { useEffect, useRef, useState } from 'react';
import type { GameOutcome } from '../shared/chessRules';
import type { GameState } from '../game/gameModel';
import { cancelSpeech, describeMove, speak } from './speech';

/**
 * Announces each move exactly once — for screen readers (aria-live text,
 * always) and out loud (only when audio is on). Keyed by gameId:ply, so
 * re-renders, StrictMode double effects or toggling audio never repeat or
 * replay an old move.
 */
export function useMoveAnnouncer(state: GameState, outcome: GameOutcome | null, audioEnabled: boolean): string {
  const [liveText, setLiveText] = useState('');
  const announcedRef = useRef<string>(`${state.gameId}:${state.moves.length}`);

  useEffect(() => {
    const key = `${state.gameId}:${state.moves.length}`;
    if (announcedRef.current === key) return;
    announcedRef.current = key;
    const last = state.moves[state.moves.length - 1];
    if (!last) {
      cancelSpeech();
      setLiveText('New game started.');
      return;
    }
    const text = describeMove(last, outcome);
    setLiveText(text);
    if (audioEnabled) speak(text);
  }, [state.gameId, state.moves, outcome, audioEnabled]);

  useEffect(() => {
    if (!audioEnabled) cancelSpeech();
  }, [audioEnabled]);

  return liveText;
}
