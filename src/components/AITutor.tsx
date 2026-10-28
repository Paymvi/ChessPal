import { useState } from 'react';
import { AlertTriangle, BookOpen, ChevronDown, ChevronUp, Lightbulb, RotateCcw } from 'lucide-react';
import { CLASSIFICATION_LABELS } from '../shared/classification';
import { colorName } from '../shared/chessRules';
import { formatScore } from '../shared/score';
import { SKILL_POLICIES, type SkillLevel } from '../shared/tutorLevels';
import type { TutorResponse } from '../shared/tutorProtocol';
import type { EngineStatus, HintState } from '../game/useGameController';
import type { Color } from '../shared/score';
import { SquareText } from './SquareText';

interface AITutorProps {
  hint: HintState;
  skill: SkillLevel;
  canRequestHint: boolean;
  onRequestHint: () => void;
  engineStatus: EngineStatus;
  isPlayerTurn: boolean;
  gameOver: boolean;
  plies: number;
  turn: Color;
  playerColor: Color;
}

function TutorResult({ data, skill }: { data: TutorResponse; skill: SkillLevel }) {
  const policy = SKILL_POLICIES[skill];
  const [revealed, setRevealed] = useState(false);
  const { facts, narrative } = data;
  const showBest = policy.revealBestMove || revealed;

  return (
    <div className="hint-box" data-testid="tutor-result">
      <div style={{ display: 'flex', gap: '12px' }}>
        <Lightbulb size={20} aria-hidden="true" style={{ flexShrink: 0 }} />
        <div className="hint-content">
          {data.notice && (
            <p className="tutor-notice" role="note">
              <SquareText text={data.notice} />
            </p>
          )}

          <p className="hint-title">Position</p>
          <p>
            {policy.showEvaluation && (
              <strong className="eval-badge" aria-label={`Evaluation ${formatScore(facts.evaluation)} for you`}>
                {formatScore(facts.evaluation)}
              </strong>
            )}{' '}
            <SquareText text={narrative.summary} />
          </p>

          {facts.lastMove && (
            <>
              <p className="hint-title">
                Your last move: <SquareText text={facts.lastMove.san} />{' '}
                <span className={`classification classification-${facts.lastMove.classification}`}>
                  {CLASSIFICATION_LABELS[facts.lastMove.classification]}
                </span>
              </p>
              {narrative.lastMoveExplanation && (
                <p>
                  <SquareText text={narrative.lastMoveExplanation} />
                </p>
              )}
            </>
          )}

          {narrative.opponentIdea && (
            <>
              <p className="hint-title">Opponent&rsquo;s idea</p>
              <p>
                <SquareText text={narrative.opponentIdea} />
              </p>
            </>
          )}

          <p className="hint-title">{policy.revealBestMove ? 'Hint' : 'What to look for'}</p>
          <p>
            <SquareText text={narrative.guidance} />
          </p>

          {showBest ? (
            <>
              <p className="hint-title">
                Best move: <SquareText text={facts.bestMove.san} />
              </p>
              <p>
                <SquareText text={narrative.bestMoveExplanation} />
              </p>
            </>
          ) : (
            <button type="button" className="reveal-btn" onClick={() => setRevealed(true)}>
              Show best move
            </button>
          )}

          {policy.showCandidateLines && facts.candidates.length > 0 && showBest && (
            <>
              <p className="hint-title">Engine lines</p>
              <ol className="candidate-lines">
                {facts.candidates.map((c) => (
                  <li key={c.move.uci}>
                    <strong>{formatScore(c.score)}</strong> <span className="mono">
                      <SquareText text={c.line.join(' ')} />
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}

          {narrative.themes.length > 0 && (
            <p className="hint-sub">
              Themes: {narrative.themes.map((t) => t.replace(/-/g, ' ')).join(' · ')}
            </p>
          )}
          {narrative.caveat && (
            <p className="hint-sub">
              <SquareText text={narrative.caveat} />
            </p>
          )}

          <p className="hint-sub tutor-source">
            Analysis: Stockfish, depth {facts.depth}.{' '}
            {data.source === 'ai' ? 'Explanation written by AI and checked against the engine.' : 'Explanation generated from engine data.'}
          </p>
        </div>
      </div>
    </div>
  );
}

export function AITutor({
  hint,
  skill,
  canRequestHint,
  onRequestHint,
  engineStatus,
  isPlayerTurn,
  gameOver,
  plies,
  turn,
  playerColor,
}: AITutorProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const busy = hint.status === 'analyzing' || hint.status === 'explaining';

  let buttonText = 'Get Hint';
  if (hint.status === 'analyzing') buttonText = 'Stockfish is analyzing…';
  else if (hint.status === 'explaining') buttonText = 'ChessPal is studying the position…';
  else if (engineStatus === 'loading') buttonText = 'Loading Stockfish…';
  else if (gameOver) buttonText = 'Game over';
  else if (!isPlayerTurn) buttonText = 'Wait for your turn';

  return (
    <div className="card">
      <button
        type="button"
        className="card-header-blue"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
        aria-controls="tutor-body"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <BookOpen size={24} aria-hidden="true" />
          <span style={{ fontSize: '1.2rem', fontWeight: 'bold' }}>Chess Tutor</span>
        </span>
        {isExpanded ? <ChevronUp size={20} aria-hidden="true" /> : <ChevronDown size={20} aria-hidden="true" />}
      </button>

      {isExpanded && (
        <div id="tutor-body" style={{ padding: '16px' }}>
          <div aria-live="polite" aria-busy={busy}>
            {hint.status === 'ready' && <TutorResult key={hint.key} data={hint.data} skill={skill} />}

            {hint.status === 'error' && (
              <div className="advice-box advice-danger" role="alert">
                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                  <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                  <p>{hint.message}</p>
                </div>
              </div>
            )}

            {busy && (
              <p className="loading-line">
                <span className="spinner" aria-hidden="true" />
                {hint.status === 'analyzing'
                  ? 'Stockfish is analyzing the position at full strength…'
                  : 'ChessPal is studying the position and writing your explanation…'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onRequestHint}
            disabled={!canRequestHint}
            className={canRequestHint ? 'btn-blue' : 'btn-disabled'}
            style={{ marginTop: hint.status === 'idle' ? 0 : '12px' }}
          >
            {hint.status === 'error' ? <RotateCcw size={20} aria-hidden="true" /> : <Lightbulb size={20} aria-hidden="true" />}
            {hint.status === 'error' && canRequestHint ? 'Try again' : buttonText}
          </button>

          <div className="stats-box" style={{ marginTop: '12px' }}>
            <div className="stats-row">
              <span>Moves played:</span>
              <strong>{Math.ceil(plies / 2)}</strong>
            </div>
            <div className="stats-row">
              <span>Current turn:</span>
              <strong>
                {colorName(turn)}
                {turn === playerColor ? ' (you)' : ' (Stockfish)'}
              </strong>
            </div>
            <div className="stats-row">
              <span>Tutor level:</span>
              <strong>{SKILL_POLICIES[skill].label}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
