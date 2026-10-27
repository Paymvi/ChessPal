import { RotateCcw } from 'lucide-react';
import { describeOutcome, type GameOutcome } from '../shared/chessRules';
import type { Color } from '../shared/score';
import type { EngineStatus } from '../game/useGameController';
import { ENGINE_LEVEL_CONFIG, type EngineLevel } from '../engine/strength';

interface GameStatusProps {
  outcome: GameOutcome | null;
  playerColor: Color;
  inCheck: boolean;
  isPlayerTurn: boolean;
  engineStatus: EngineStatus;
  engineInitError: string | null;
  engineThinking: boolean;
  engineError: string | null;
  engineLevel: EngineLevel;
  onRetryEngine: () => void;
  onNewGame: () => void;
}

export function GameStatus({
  outcome,
  playerColor,
  inCheck,
  isPlayerTurn,
  engineStatus,
  engineInitError,
  engineThinking,
  engineError,
  engineLevel,
  onRetryEngine,
  onNewGame,
}: GameStatusProps) {
  if (outcome) {
    const title = outcome.kind === 'checkmate' ? 'Checkmate!' : 'Draw';
    const subtitle =
      outcome.kind === 'checkmate'
        ? `${outcome.winner === 'w' ? 'White' : 'Black'} wins${outcome.winner === playerColor ? ' — well played!' : '.'}`
        : describeOutcome(outcome);
    return (
      <div className="game-over-banner" role="status">
        <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{title}</h2>
        <p>{subtitle}</p>
        <button type="button" className="move-reset-btn" style={{ margin: '12px auto 0' }} onClick={onNewGame}>
          <RotateCcw size={16} aria-hidden="true" />
          Play again
        </button>
      </div>
    );
  }

  if (engineStatus === 'failed') {
    return (
      <div className="status-error" role="alert">
        <p>{engineInitError ?? 'Stockfish could not start.'}</p>
        <p className="status-sub">Reload the page to try again.</p>
      </div>
    );
  }

  if (engineError) {
    return (
      <div className="status-error" role="alert">
        <p>{engineError}</p>
        <button type="button" className="move-reset-btn" style={{ margin: '8px auto 0' }} onClick={onRetryEngine}>
          <RotateCcw size={16} aria-hidden="true" />
          Retry Stockfish&rsquo;s move
        </button>
      </div>
    );
  }

  let text = '';
  if (engineStatus === 'loading') text = 'Loading Stockfish…';
  else if (engineThinking) text = `Stockfish (${ENGINE_LEVEL_CONFIG[engineLevel].label}) is thinking…`;
  else if (isPlayerTurn) text = inCheck ? 'Check! Your move.' : 'Your move.';

  return (
    <p className="status-line" role="status" aria-live="polite">
      {(engineStatus === 'loading' || engineThinking) && <span className="spinner spinner-light" aria-hidden="true" />}
      {text}
    </p>
  );
}
