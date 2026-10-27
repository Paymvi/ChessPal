// Coordinates the game: player input, the Stockfish opponent, and tutor hints.
//
// Race-condition rules enforced here:
//  * Every async result is tied to the position it was computed for (the
//    "position key" = gameId:ply). Results for any other position are dropped.
//  * In-flight engine searches and hint requests are aborted whenever the
//    position changes, a new game starts, or the component unmounts.
//  * The board only accepts input on the player's turn, so a second move can't
//    be made while the engine is replying.
//  * The engine's move goes through the reducer with `expectedKey`, so even a
//    late result that slipped past the abort can't be applied to a new position.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Move, PieceSymbol, Square } from 'chess.js';
import { moveToUci } from '../shared/chessRules';
import { negateScore, type Color } from '../shared/score';
import type { SkillLevel } from '../shared/tutorLevels';
import type { TutorRequest, TutorResponse } from '../shared/tutorProtocol';
import type { PositionAnalyzer } from '../engine/analysis';
import { EngineError, isAbortError, type StockfishEngine } from '../engine/stockfishEngine';
import { minimumThinkTime, opponentSearch, type EngineLevel } from '../engine/strength';
import { TutorRequestError, type TutorClient } from '../tutor/tutorClient';
import { gameReducer, initialGameState, snapshot, type GameState } from './gameModel';

export interface GameServices {
  engine: StockfishEngine;
  analyzer: PositionAnalyzer;
  tutor: TutorClient;
  /** Minimum "thinking" pause for the opponent, in ms (injectable for tests). */
  thinkTime?: () => number;
}

export type EngineStatus = 'loading' | 'ready' | 'failed';

export type HintState =
  | { status: 'idle' }
  | { status: 'analyzing' | 'explaining'; key: string }
  | { status: 'ready'; key: string; data: TutorResponse }
  | { status: 'error'; key: string; message: string };

export interface ControllerSettings {
  engineLevel: EngineLevel;
  skill: SkillLevel;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new EngineError('aborted', 'cancelled'));
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new EngineError('aborted', 'cancelled'));
      },
      { once: true },
    );
  });
}

function engineErrorMessage(err: unknown): string {
  if (err instanceof EngineError) {
    switch (err.code) {
      case 'unavailable':
        return 'Stockfish cannot run in this browser. Please try an up-to-date Chrome, Edge, Firefox or Safari.';
      case 'timeout':
        return 'Stockfish took too long to respond.';
      case 'crashed':
        return 'Stockfish stopped unexpectedly.';
      default:
        return 'Stockfish ran into a problem.';
    }
  }
  return 'Stockfish ran into a problem.';
}

export function useGameController(services: GameServices | null, settings: ControllerSettings, initialColor: Color = 'w') {
  const [state, dispatch] = useReducer(gameReducer, initialColor, (c: Color) => initialGameState(c));
  const snap = useMemo(() => snapshot(state), [state]);
  const { positionKey, fen, turn, outcome } = snap;
  const playerColor = state.playerColor;
  const isPlayerTurn = !outcome && turn === playerColor;
  const isEngineTurn = !outcome && turn !== playerColor;

  // ---- Engine lifecycle ----------------------------------------------------
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [engineInitError, setEngineInitError] = useState<string | null>(null);
  useEffect(() => {
    if (!services) return;
    let cancelled = false;
    services.engine.init().then(
      () => !cancelled && setEngineStatus('ready'),
      (err: unknown) => {
        if (cancelled) return;
        setEngineStatus('failed');
        setEngineInitError(engineErrorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [services]);

  // ---- Opponent move -------------------------------------------------------
  const engineLevelRef = useRef(settings.engineLevel);
  useEffect(() => {
    engineLevelRef.current = settings.engineLevel; // applies from the next engine move
  }, [settings.engineLevel]);

  const [engineError, setEngineError] = useState<{ key: string; message: string } | null>(null);
  const [engineRetry, setEngineRetry] = useState(0);

  useEffect(() => {
    if (!services || !isEngineTurn || engineStatus !== 'ready') return;
    const controller = new AbortController();
    const { signal } = controller;
    const think = services.thinkTime ?? minimumThinkTime;
    (async () => {
      try {
        const [result] = await Promise.all([
          services.engine.search(opponentSearch(engineLevelRef.current, fen, signal)),
          delay(think(), signal),
        ]);
        if (signal.aborted) return;
        if (!result.bestMove) throw new EngineError('crashed', 'Engine returned no move');
        dispatch({ type: 'move', uci: result.bestMove, expectedKey: positionKey });
      } catch (err) {
        if (signal.aborted || isAbortError(err)) return;
        if (import.meta.env.DEV) console.error('[game] engine move failed', err);
        setEngineError({ key: positionKey, message: engineErrorMessage(err) });
      }
    })();
    return () => controller.abort();
  }, [services, isEngineTurn, engineStatus, fen, positionKey, engineRetry]);

  const visibleEngineError = engineError && engineError.key === positionKey ? engineError.message : null;
  const engineThinking = isEngineTurn && engineStatus === 'ready' && !visibleEngineError;

  const retryEngine = useCallback(() => {
    setEngineError(null);
    setEngineRetry((n) => n + 1);
  }, []);

  // ---- Player input --------------------------------------------------------
  const [selection, setSelection] = useState<{ key: string; square: Square } | null>(null);
  const [promotion, setPromotion] = useState<{ key: string; from: Square; to: Square } | null>(null);
  const selected = selection && selection.key === positionKey ? selection.square : null;
  const pendingPromotion = useMemo(
    () => (promotion && promotion.key === positionKey ? { from: promotion.from, to: promotion.to } : null),
    [promotion, positionKey],
  );

  const targets = useMemo(() => {
    const map = new Map<Square, boolean>();
    if (!selected) return map;
    for (const m of snap.legalMoves) if (m.from === selected) map.set(m.to, Boolean(m.captured));
    return map;
  }, [selected, snap.legalMoves]);

  const lastPlayed = state.moves[state.moves.length - 1];
  const lastMove = lastPlayed ? { from: lastPlayed.from, to: lastPlayed.to } : null;

  const playMove = useCallback(
    (move: Pick<Move, 'from' | 'to' | 'promotion'>) => {
      setSelection(null);
      setPromotion(null);
      dispatch({ type: 'move', uci: moveToUci(move), expectedKey: positionKey });
    },
    [positionKey],
  );

  const onSquareClick = useCallback(
    (square: Square) => {
      if (!isPlayerTurn || pendingPromotion) return;
      const piece = snap.board[8 - Number(square[1])][square.charCodeAt(0) - 97];
      if (selected) {
        const options = snap.legalMoves.filter((m) => m.from === selected && m.to === square);
        if (options.length > 0) {
          if (options.some((m) => m.promotion)) setPromotion({ key: positionKey, from: selected, to: square });
          else playMove(options[0]);
          return;
        }
        if (piece && piece.color === playerColor && square !== selected) {
          setSelection({ key: positionKey, square });
          return;
        }
        setSelection(null);
        return;
      }
      if (piece && piece.color === playerColor) setSelection({ key: positionKey, square });
    },
    [isPlayerTurn, pendingPromotion, snap.board, snap.legalMoves, selected, playerColor, positionKey, playMove],
  );

  const choosePromotion = useCallback(
    (piece: PieceSymbol | null) => {
      if (!pendingPromotion) return;
      if (!piece) {
        setPromotion(null);
        return;
      }
      playMove({ from: pendingPromotion.from, to: pendingPromotion.to, promotion: piece });
    },
    [pendingPromotion, playMove],
  );

  // ---- Tutor hints ---------------------------------------------------------
  const hintKey = `${positionKey}|${settings.skill}`;
  const [hint, setHint] = useState<HintState>({ status: 'idle' });
  const hintAbortRef = useRef<AbortController | null>(null);

  // Any position or skill change cancels the hint in flight.
  useEffect(() => () => hintAbortRef.current?.abort(), [hintKey]);

  const visibleHint: HintState = hint.status !== 'idle' && hint.key === hintKey ? hint : { status: 'idle' };
  const hintBusy = visibleHint.status === 'analyzing' || visibleHint.status === 'explaining';
  const canRequestHint = Boolean(services) && engineStatus === 'ready' && isPlayerTurn && !hintBusy;

  const requestHint = useCallback(async () => {
    if (!services || !canRequestHint) return;
    hintAbortRef.current?.abort();
    const controller = new AbortController();
    hintAbortRef.current = controller;
    const { signal } = controller;
    const key = hintKey;
    const moves = state.moves;
    setHint({ status: 'analyzing', key });

    try {
      const current = await services.analyzer.analyze(fen, { signal });
      if (current.lines.length === 0) throw new EngineError('crashed', 'No analysis produced');

      let lastMove: TutorRequest['lastMove'] = null;
      let idx = -1;
      for (let i = moves.length - 1; i >= 0; i--) {
        if (moves[i].color === playerColor) {
          idx = i;
          break;
        }
      }
      if (idx >= 0) {
        const played = moves[idx];
        const before = await services.analyzer.analyze(played.fenBefore, { signal });
        const matched = before.lines.find((l) => l.pv[0] === played.uci);
        let after: { depth: number; score: TutorRequest['analysis']['lines'][number]['score'] } | null = null;
        if (matched) {
          after = { depth: matched.depth, score: negateScore(matched.score) };
        } else {
          const a = await services.analyzer.analyze(played.fenAfter, { multiPv: 1, signal });
          if (a.lines[0]) after = { depth: a.lines[0].depth, score: a.lines[0].score };
        }
        if (after && before.lines.length > 0) {
          lastMove = { before: { depth: before.depth, lines: before.lines }, after };
        }
      }
      if (signal.aborted) return;

      setHint({ status: 'explaining', key });
      const data = await services.tutor.requestExplanation(
        {
          skill: settings.skill,
          playerColor,
          moves: moves.map((m) => m.uci),
          analysis: { depth: current.depth, lines: current.lines },
          lastMove,
        },
        signal,
      );
      if (signal.aborted) return;
      // Belt and braces: the server echoes the position it analysed.
      if (data.facts.fen !== fen) throw new TutorRequestError('bad-response', 'The tutor answered for a different position.');
      setHint({ status: 'ready', key, data });
    } catch (err) {
      if (signal.aborted || isAbortError(err)) return;
      if (import.meta.env.DEV) console.error('[game] hint failed', err);
      const message =
        err instanceof TutorRequestError
          ? err.message
          : err instanceof EngineError
            ? `${engineErrorMessage(err)} Please try again.`
            : 'Something went wrong while preparing your hint. Please try again.';
      setHint({ status: 'error', key, message });
    }
  }, [services, canRequestHint, hintKey, state.moves, fen, playerColor, settings.skill]);

  // ---- New game ------------------------------------------------------------
  const newGame = useCallback(
    (color: Color) => {
      hintAbortRef.current?.abort();
      setSelection(null);
      setPromotion(null);
      setEngineError(null);
      setHint({ status: 'idle' });
      dispatch({ type: 'new-game', playerColor: color });
      services?.engine.newGame().catch(() => undefined);
    },
    [services],
  );

  // Cancel everything on unmount.
  useEffect(() => () => hintAbortRef.current?.abort(), []);

  return {
    state,
    snap,
    playerColor,
    isPlayerTurn,
    selected,
    targets,
    lastMove,
    pendingPromotion,
    engineStatus,
    engineInitError,
    engineThinking,
    engineError: visibleEngineError,
    hint: visibleHint,
    canRequestHint,
    onSquareClick,
    choosePromotion,
    requestHint,
    retryEngine,
    newGame,
  };
}

export type GameController = ReturnType<typeof useGameController>;

export type { GameState };
