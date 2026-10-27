// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { FakeEngine, fakeServices } from '../tests/fakeServices';
import type { GameServices } from './game/useGameController';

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
});
