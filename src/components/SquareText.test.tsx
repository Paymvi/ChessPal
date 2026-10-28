// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SquareText } from './SquareText';
import { SquareHighlightContext, useSquareHighlight } from '../lib/squareHighlight';

afterEach(cleanup);

/** Renders text inside a highlight provider and exposes the current square via a data attribute. */
function Harness({ text, positionKey = 'p1' }: { text: string | null | undefined; positionKey?: string }) {
  const highlight = useSquareHighlight(positionKey);
  return (
    <SquareHighlightContext value={highlight}>
      <p data-testid="prose">
        <SquareText text={text} />
      </p>
      <output data-testid="current">{highlight.square ?? ''}</output>
      <button type="button">elsewhere</button>
    </SquareHighlightContext>
  );
}

const current = () => screen.getByTestId('current').textContent;
const ref = (square: string, nth = 0) => screen.getAllByRole('button', { name: `Highlight square ${square}` })[nth];

describe('SquareText rendering', () => {
  it('preserves the original text, punctuation and notation exactly', () => {
    const text = 'After 1.e4 e5 2.Nf3, Qxd4+ and Bxh7+ win; e8=Q (d2–d4) — pressure on f7!';
    render(<Harness text={text} />);
    expect(screen.getByTestId('prose').textContent).toBe(text);
    expect(screen.getAllByRole('button', { name: /^Highlight square / }).map((el) => el.textContent)).toEqual([
      'e4', 'e5', 'f3', 'd4', 'h7', 'e8', 'd2', 'd4', 'f7',
    ]);
  });

  it('renders nothing for empty or missing text', () => {
    for (const text of ['', null, undefined]) {
      const { container, unmount } = render(<SquareText text={text} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('renders plain text outside a highlight provider', () => {
    render(<SquareText text="Play d4." />);
    expect(screen.getByText('Play d4.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps long explanations intact', () => {
    const text = Array.from({ length: 40 }, (_, i) => `Move ${i + 1}: the knight on f3 eyes e5 and g5.`).join(' ');
    render(<Harness text={text} />);
    expect(screen.getByTestId('prose').textContent).toBe(text);
    expect(screen.getAllByRole('button', { name: /^Highlight square / })).toHaveLength(120);
  });
});

describe('SquareText interaction', () => {
  it('mouse: hover highlights, moving switches, leaving clears', async () => {
    const user = userEvent.setup();
    render(<Harness text="Play d4; the knight on f3 helps." />);
    await user.hover(ref('d4'));
    expect(current()).toBe('d4');
    expect(ref('d4')).toHaveClass('square-ref-active');
    await user.unhover(ref('d4'));
    await user.hover(ref('f3'));
    expect(current()).toBe('f3');
    expect(ref('d4')).not.toHaveClass('square-ref-active');
    await user.unhover(ref('f3'));
    expect(current()).toBe('');
  });

  it('keyboard: focus highlights, Tab moves it, Escape and blur clear it', async () => {
    const user = userEvent.setup();
    render(<Harness text="Play d4; the knight on f3 helps." />);
    await user.tab();
    expect(ref('d4')).toHaveFocus();
    expect(current()).toBe('d4');
    await user.tab();
    expect(current()).toBe('f3');
    await user.keyboard('{Escape}');
    expect(current()).toBe('');
    await user.keyboard('{Enter}');
    expect(current()).toBe('f3');
    await user.tab(); // to the unrelated button
    expect(current()).toBe('');
  });

  it('touch: tap highlights, tapping another switches, tapping elsewhere clears', () => {
    render(<Harness text="Play d4; the knight on f3 helps." />);
    const tap = (el: Element) => {
      fireEvent.pointerDown(el, { pointerType: 'touch' });
      fireEvent.pointerEnter(el, { pointerType: 'touch' });
      fireEvent.pointerLeave(el, { pointerType: 'touch' }); // fired on finger lift; must not clear
      fireEvent.click(el);
    };
    tap(ref('d4'));
    expect(current()).toBe('d4');
    tap(ref('f3'));
    expect(current()).toBe('f3');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }), { pointerType: 'touch' });
    expect(current()).toBe('');
  });

  it('clears the highlight when the hovered text disappears', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness text="Play d4." />);
    await user.hover(ref('d4'));
    expect(current()).toBe('d4');
    rerender(<Harness text="A new explanation." />);
    expect(current()).toBe('');
  });

  it('never shows a highlight from a previous position', () => {
    const { result, rerender } = renderHook(({ key }: { key: string }) => useSquareHighlight(key), { initialProps: { key: '1:0' } });
    act(() => result.current.show('d4'));
    expect(result.current.square).toBe('d4');
    rerender({ key: '1:1' });
    expect(result.current.square).toBeNull();
    act(() => result.current.show('f3'));
    expect(result.current.square).toBe('f3');
  });

  it('release only clears the square it owns', () => {
    const { result } = renderHook(() => useSquareHighlight('k'));
    act(() => result.current.show('d4'));
    act(() => result.current.release('f3'));
    expect(result.current.square).toBe('d4');
    act(() => result.current.release('d4'));
    expect(result.current.square).toBeNull();
  });
});
