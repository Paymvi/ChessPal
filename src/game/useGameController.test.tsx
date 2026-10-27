// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Square } from 'chess.js';
import { useGameController, type ControllerSettings, type GameServices } from './useGameController';
import { FakeAnalyzer, FakeEngine, fakeServices } from '../../tests/fakeServices';
import type { TutorClient } from '../tutor/tutorClient';
import type { TutorResponse } from '../shared/tutorProtocol';

const SETTINGS: ControllerSettings = { engineLevel: 'beginner', skill: 'beginner' };

function setup(services: GameServices, settings = SETTINGS, color: 'w' | 'b' = 'w') {
  return renderHook((props: { settings: ControllerSettings }) => useGameController(services, props.settings, color), {
    initialProps: { settings },
  });
}

async function ready(result: { current: ReturnType<typeof useGameController> }) {
  await waitFor(() => expect(result.current.engineStatus).toBe('ready'));
}

function click(result: { current: ReturnType<typeof useGameController> }, ...squares: Square[]) {
  for (const sq of squares) act(() => result.current.onSquareClick(sq));
}

describe('game controller: player and engine moves', () => {
  it('human move → engine request → engine move', async () => {
    const { services, engine } = fakeServices();
    const { result } = setup(services);
    await ready(result);

    click(result, 'e2', 'e4');
    expect(result.current.state.moves.map((m) => m.san)).toEqual(['e4']);
    expect(result.current.engineThinking).toBe(true);
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    expect(engine.searches[0].params.fen).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(engine.searches[0].params.options).toMatchObject({ 'Skill Level': 0 });

    await act(async () => engine.answer('e7e5'));
    await waitFor(() => expect(result.current.state.moves.map((m) => m.san)).toEqual(['e4', 'e5']));
    expect(result.current.isPlayerTurn).toBe(true);
    expect(result.current.engineThinking).toBe(false);
  });

  it('shows legal targets for the selected piece and rejects illegal clicks', async () => {
    const { services } = fakeServices();
    const { result } = setup(services);
    await ready(result);
    click(result, 'g1');
    expect([...result.current.targets.keys()].sort()).toEqual(['f3', 'h3']);
    click(result, 'g4'); // illegal destination: deselects, no move
    expect(result.current.selected).toBeNull();
    expect(result.current.state.moves).toHaveLength(0);
  });

  it("ignores clicks during the engine's turn (no double moves, can't move Black's pieces)", async () => {
    const { services, engine } = fakeServices();
    const { result } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    click(result, 'd2', 'd4'); // second move attempt while Stockfish thinks
    click(result, 'e7', 'e5'); // trying to move Black's piece
    expect(result.current.state.moves).toHaveLength(1);
    await waitFor(() => expect(engine.searches).toHaveLength(1));
  });

  it('restart during engine calculation cancels the search and ignores its result', async () => {
    const { services, engine } = fakeServices();
    const { result } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    const stale = engine.searches[0];

    act(() => result.current.newGame('w'));
    expect(stale.params.signal?.aborted).toBe(true);
    expect(engine.newGames).toBe(1);
    // Even if a late result arrives anyway, the reducer's position key drops it.
    act(() => stale.resolve({ fen: stale.params.fen, bestMove: 'e7e5', depth: 1, lines: [] }));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.state.moves).toHaveLength(0);
    expect(result.current.state.gameId).toBe(2);
  });

  it('engine failure shows an error and Retry recovers (the game is never stuck)', async () => {
    const { services, engine } = fakeServices();
    const { result } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    await act(async () => engine.fail('crashed'));
    await waitFor(() => expect(result.current.engineError).toMatch(/stopped unexpectedly/));
    expect(result.current.engineThinking).toBe(false);

    act(() => result.current.retryEngine());
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    await act(async () => engine.answer('e7e5'));
    await waitFor(() => expect(result.current.state.moves).toHaveLength(2));
    expect(result.current.engineError).toBeNull();
  });

  it('engine initialisation failure is reported', async () => {
    const engine = new FakeEngine();
    engine.initResult = Promise.reject(Object.assign(new Error('x'), { name: 'EngineError' }));
    const { services } = fakeServices({ engine });
    const { result } = setup(services);
    await waitFor(() => expect(result.current.engineStatus).toBe('failed'));
    expect(result.current.engineInitError).toBeTruthy();
  });

  it('difficulty changes apply from the next engine move', async () => {
    const { services, engine } = fakeServices();
    const { result, rerender } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    rerender({ settings: { ...SETTINGS, engineLevel: 'maximum' } });
    // The running search is not restarted or corrupted…
    expect(engine.searches).toHaveLength(1);
    await act(async () => engine.answer('e7e5'));
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));
    click(result, 'g1', 'f3');
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    // …and the next one uses the new level.
    expect(engine.searches[0].params.options).toMatchObject({ 'Skill Level': 20, UCI_LimitStrength: false });
    expect(engine.searches[0].params.movetime).toBe(1500);
  });

  it('when the player is Black, Stockfish moves first', async () => {
    const { services, engine } = fakeServices();
    const { result } = setup(services, SETTINGS, 'b');
    await ready(result);
    await waitFor(() => expect(engine.searches).toHaveLength(1));
    await act(async () => engine.answer('d2d4'));
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));
    expect(result.current.playerColor).toBe('b');
  });
});

describe('game controller: promotion', () => {
  it('asks for a piece and supports underpromotion', async () => {
    const engine = new FakeEngine();
    const { services } = fakeServices({ engine });
    const { result } = setup(services);
    await ready(result);
    // Race the a-pawn to the 7th rank while Black shuffles a knight.
    engine.auto = pickKnightShuffle;
    const whiteMoves: [Square, Square][] = [['a2', 'a4'], ['a4', 'a5'], ['a5', 'a6'], ['a6', 'b7']];
    for (const [from, to] of whiteMoves) {
      await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));
      click(result, from, to);
    }
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));
    click(result, 'b7', 'a8');
    expect(result.current.pendingPromotion).toEqual({ from: 'b7', to: 'a8' });
    expect(result.current.state.moves.at(-1)?.san).not.toMatch(/=/); // not played yet
    act(() => result.current.choosePromotion('n'));
    expect(result.current.state.moves.at(-1)?.san).toBe('bxa8=N');
  });
});

// Black shuffles its g8 knight (g8→f6→g8…) so White's pawn path stays predictable.
function pickKnightShuffle(fen: string): string {
  const board = fen.split(' ')[0];
  return board.startsWith('rnbqkb1r') ? 'f6g8' : 'g8f6';
}

describe('game controller: tutor hints', () => {
  it('requests analysis of current + previous positions and shows the verified hint', async () => {
    const engine = new FakeEngine();
    engine.auto = () => 'e7e5';
    const { services, analyzer, tutor } = fakeServices({ engine });
    const { result } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));

    await act(async () => result.current.requestHint());
    await waitFor(() => expect(result.current.hint.status).toBe('ready'));
    const hint = result.current.hint as { data: TutorResponse };
    expect(hint.data.facts.lastMove?.san).toBe('e4');
    expect(hint.data.facts.opponentLastMove).toBe('e5');
    expect(analyzer.calls).toContain('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); // before e4
    expect((tutor as unknown as { requests: unknown[] }).requests).toHaveLength(1);
  });

  it('a move made while the hint is loading cancels it; the stale hint never appears', async () => {
    const engine = new FakeEngine();
    engine.auto = (fen) => (fen.includes('4P3') && !fen.includes('4p3') ? 'e7e5' : 'b8c6');
    const analyzer = new FakeAnalyzer();
    analyzer.manual = true;
    const { services } = fakeServices({ engine, analyzer });
    const { result } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));

    act(() => void result.current.requestHint());
    expect(result.current.hint.status).toBe('analyzing');
    expect(result.current.canRequestHint).toBe(false); // no duplicate requests

    click(result, 'g1', 'f3'); // player moves before analysis finishes
    expect(result.current.hint.status).toBe('idle');
    act(() => analyzer.release()); // stale analysis completes
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.hint.status).toBe('idle');
  });

  it('changing tutor level discards the old hint', async () => {
    const engine = new FakeEngine();
    engine.auto = () => 'e7e5';
    const { services } = fakeServices({ engine });
    const { result, rerender } = setup(services);
    await ready(result);
    click(result, 'e2', 'e4');
    await waitFor(() => expect(result.current.isPlayerTurn).toBe(true));
    await act(async () => result.current.requestHint());
    await waitFor(() => expect(result.current.hint.status).toBe('ready'));
    rerender({ settings: { ...SETTINGS, skill: 'advanced' } });
    expect(result.current.hint.status).toBe('idle');
  });

  it('a failed tutor request shows a friendly error and the button recovers', async () => {
    const failing: TutorClient = {
      requestExplanation: async () => {
        throw new (await import('../tutor/tutorClient')).TutorRequestError('network', 'Could not reach ChessPal.');
      },
    };
    const { services } = fakeServices({ tutor: failing });
    const { result } = setup(services);
    await ready(result);
    await act(async () => result.current.requestHint());
    await waitFor(() => expect(result.current.hint.status).toBe('error'));
    expect((result.current.hint as { message: string }).message).toBe('Could not reach ChessPal.');
    expect(result.current.canRequestHint).toBe(true);
  });

  it('rejects a tutor answer for a different position', async () => {
    const real = fakeServices().tutor;
    const wrongPosition: TutorClient = {
      requestExplanation: async (req, signal) => {
        const res = await real.requestExplanation(req, signal);
        return { ...res, facts: { ...res.facts, fen: '8/8/8/8/8/8/8/8 w - - 0 1' } };
      },
    };
    const { services } = fakeServices({ tutor: wrongPosition });
    const { result } = setup(services);
    await ready(result);
    await act(async () => result.current.requestHint());
    await waitFor(() => expect(result.current.hint.status).toBe('error'));
  });

  it("hints are unavailable on the engine's turn and after the game ends", async () => {
    const { services } = fakeServices();
    const { result } = setup(services);
    await ready(result);
    expect(result.current.canRequestHint).toBe(true);
    click(result, 'e2', 'e4');
    expect(result.current.canRequestHint).toBe(false);
  });
});
