// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { FakeEngine, fakeServices, realEngineOnlyTutor } from '../tests/fakeServices';
import type { GameServices } from './game/useGameController';
import type { TutorClient } from './tutor/tutorClient';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderApp(engine = new FakeEngine()) {
  const { services } = fakeServices({ engine });
  const createServices = (): GameServices => services; // stable reference
  render(<App createServices={createServices} />);
  return { engine };
}

const square = (name: string) => document.querySelector<HTMLButtonElement>(`[data-square="${name}"]`)!;

describe('App', () => {
  it('renders the board with accessible square labels and coordinates', async () => {
    renderApp();
    expect(screen.getByRole('heading', { name: 'Chess with Built-In Tutor' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /Chessboard, White at the bottom/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'e2, White pawn' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'e8, Black king' })).toBeInTheDocument();
    expect(document.querySelectorAll('.chess-square')).toHaveLength(64);
    // One tab stop for the whole board (roving tabindex).
    expect(document.querySelectorAll('.chess-square[tabindex="0"]')).toHaveLength(1);
    await screen.findByText('Your move.');
  });

  it('plays a move, shows legal-move hints, and records it in the history', async () => {
    const user = userEvent.setup();
    const engine = new FakeEngine();
    engine.auto = () => 'e7e5';
    renderApp(engine);
    await screen.findByText('Your move.');
    await user.click(square('e2'));
    expect(square('e4')).toHaveAccessibleName(/legal move/);
    expect(square('e2')).toHaveAccessibleName(/selected/);
    await user.click(square('e4'));
    const history = screen.getByRole('list', { name: 'Moves played' });
    await waitFor(() => expect(within(history).getAllByRole('listitem')[0]).toHaveTextContent('1.e4e5'));
    expect(square('e5')).toHaveAccessibleName(/last move/);
  });

  it('shows the tutor result for the current position', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByText('Your move.');
    await user.click(screen.getByRole('button', { name: 'Get Hint' }));
    const result = await screen.findByTestId('tutor-result');
    expect(result).toHaveTextContent(/Best move: /);
    expect(result).toHaveTextContent(/Explanation generated from engine data/);
    expect(result).toHaveTextContent(/AI tutor is not configured/);
  });

  it('persists settings and hides the best move for intermediate players', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByText('Your move.');
    await user.selectOptions(screen.getByLabelText('Your level (tutor style)'), 'intermediate');
    await user.selectOptions(screen.getByLabelText('Opponent strength'), 'expert');
    expect(JSON.parse(localStorage.getItem('chesspal:settings:v1')!)).toMatchObject({ skill: 'intermediate', engineLevel: 'expert' });

    await user.click(screen.getByRole('button', { name: 'Get Hint' }));
    const result = await screen.findByTestId('tutor-result');
    expect(result).not.toHaveTextContent(/Best move: /);
    await user.click(within(result).getByRole('button', { name: 'Show best move' }));
    expect(result).toHaveTextContent(/Best move: /);
  });

  it('collapses the tutor with an accessible toggle button', async () => {
    const user = userEvent.setup();
    renderApp();
    const toggle = screen.getByRole('button', { name: /Chess Tutor/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('disables the sound toggle with an explanation when speech is unsupported', () => {
    renderApp();
    const audio = screen.getByRole('button', { name: /not supported/ });
    expect(audio).toBeDisabled();
  });

  it('offers a promotion dialog with all four pieces', async () => {
    const user = userEvent.setup();
    localStorage.setItem('chesspal:settings:v1', JSON.stringify({ side: 'w' }));
    const engine = new FakeEngine();
    engine.auto = (fen) => (fen.split(' ')[0].startsWith('rnbqkb1r') ? 'f6g8' : 'g8f6');
    renderApp(engine);
    await screen.findByText('Your move.');
    for (const [from, to] of [['a2', 'a4'], ['a4', 'a5'], ['a5', 'a6'], ['a6', 'b7'], ['b7', 'a8']]) {
      await screen.findByText(/Your move/);
      await user.click(square(from));
      await user.click(square(to));
    }
    const dialog = await screen.findByRole('dialog', { name: /promote/ });
    for (const name of ['Queen', 'Rook', 'Bishop', 'Knight']) expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Queen' }));
    await waitFor(() => expect(square('a8')).toHaveAccessibleName(/White queen/));
  });

  it('shows the game-over banner after checkmate', async () => {
    const user = userEvent.setup();
    const engine = new FakeEngine();
    const replies = ['e7e5', 'd8h4'];
    engine.auto = () => replies.shift()!;
    renderApp(engine);
    await screen.findByText('Your move.');
    await user.click(square('f2'));
    await user.click(square('f3'));
    await screen.findByText(/Your move/);
    await user.click(square('g2'));
    await user.click(square('g4'));
    expect(await screen.findByRole('heading', { name: 'Checkmate!' })).toBeInTheDocument();
    expect(screen.getByText('Black wins.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Game over' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Play again' }));
    expect(await screen.findByText('No moves yet. Make your first move!')).toBeInTheDocument();
  });

  describe('tutor coordinates highlight board squares', () => {
    const SUMMARY = 'Play d4 to challenge the center. Your knight on f3 supports the e5 square.';

    /** The real engine-only tutor pipeline, with a fixed summary so the coordinates are known. */
    function setup() {
      const real = realEngineOnlyTutor();
      const tutor: TutorClient & { calls: number } = {
        calls: 0,
        async requestExplanation(request) {
          tutor.calls++;
          const res = await real.requestExplanation(request);
          return { ...res, narrative: { ...res.narrative, summary: SUMMARY } };
        },
      };
      const engine = new FakeEngine();
      const { services, analyzer } = fakeServices({ engine, tutor });
      render(<App createServices={() => services} />);
      return { tutor, engine, analyzer };
    }

    const ref = (sq: string) => within(screen.getByTestId('tutor-result')).getAllByRole('button', { name: `Highlight square ${sq}` })[0];
    const referenced = () => [...document.querySelectorAll('.square-referenced')].map((el) => el.getAttribute('data-square'));

    async function openHint() {
      const user = userEvent.setup();
      await screen.findByText('Your move.');
      await user.click(screen.getByRole('button', { name: 'Get Hint' }));
      const result = await screen.findByTestId('tutor-result');
      expect(result).toHaveTextContent(SUMMARY);
      return user;
    }

    it('hovering d4 highlights the (empty) d4 square; moving to f3 switches; leaving clears', async () => {
      setup();
      const user = await openHint();
      expect(referenced()).toEqual([]);
      await user.hover(ref('d4'));
      expect(referenced()).toEqual(['d4']);
      expect(square('d4')).toHaveAccessibleName(/^d4, empty/);
      await user.unhover(ref('d4'));
      await user.hover(ref('f3'));
      expect(referenced()).toEqual(['f3']);
      await user.unhover(ref('f3'));
      expect(referenced()).toEqual([]);
    });

    it('keyboard focus on a coordinate highlights its square', async () => {
      setup();
      await openHint();
      act(() => ref('e5').focus());
      expect(referenced()).toEqual(['e5']);
      act(() => ref('e5').blur());
      expect(referenced()).toEqual([]);
    });

    it('tapping highlights; tapping the board dismisses without affecting the tap', async () => {
      setup();
      await openHint();
      fireEvent.click(ref('d4'));
      expect(referenced()).toEqual(['d4']);
      fireEvent.pointerDown(square('e2'), { pointerType: 'touch' });
      expect(referenced()).toEqual([]);
    });

    it('is purely visual: no moves, selection, engine or tutor calls', async () => {
      const { tutor, engine, analyzer } = setup();
      const user = await openHint();
      const before = { tutor: tutor.calls, analyses: analyzer.calls.length, searches: engine.searches.length, newGames: engine.newGames };
      await user.hover(ref('d4'));
      await user.click(ref('d4'));
      await user.hover(ref('f3'));
      await user.unhover(ref('f3'));
      expect({ tutor: tutor.calls, analyses: analyzer.calls.length, searches: engine.searches.length, newGames: engine.newGames }).toEqual(before);
      expect(screen.getByText('No moves yet. Make your first move!')).toBeInTheDocument();
      expect(document.querySelector('.square-selected')).toBeNull();
      expect(screen.getByText('Your move.')).toBeInTheDocument();
      expect(square('d2')).toHaveAccessibleName('d2, White pawn');
      expect(square('d4')).toHaveAccessibleName('d4, empty');
    });

    it('coexists with selection and legal-move highlights', async () => {
      setup();
      const user = await openHint();
      await user.click(square('d2'));
      expect(square('d4')).toHaveClass('square-highlight');
      fireEvent.pointerEnter(ref('d4'), { pointerType: 'mouse' });
      expect(square('d4')).toHaveClass('square-highlight', 'square-referenced');
      expect(square('d2')).toHaveClass('square-selected');
      fireEvent.pointerLeave(ref('d4'), { pointerType: 'mouse' });
      expect(square('d4')).not.toHaveClass('square-referenced');
      expect(square('d4')).toHaveClass('square-highlight');
      expect(square('d2')).toHaveClass('square-selected');
    });
  });
});
