import { useEffect, type KeyboardEvent, type PointerEvent } from 'react';
import type { Square } from 'chess.js';
import { useSquareHighlightContext, type SquareHighlight } from '../lib/squareHighlight';
import { splitSquareRefs } from '../shared/squareRefs';

function SquareRef({ square, highlight }: { square: Square; highlight: SquareHighlight }) {
  const { show, release } = highlight;
  // An element removed while hovered/focused never gets its leave/blur event.
  useEffect(() => () => release(square), [release, square]);

  const onPointerEnter = (e: PointerEvent) => e.pointerType !== 'touch' && show(square);
  const onPointerLeave = (e: PointerEvent) => e.pointerType !== 'touch' && release(square);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') release(square);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      show(square);
    }
  };

  return (
    <span
      role="button"
      tabIndex={0}
      className={highlight.square === square ? 'square-ref square-ref-active' : 'square-ref'}
      data-square-ref={square}
      aria-label={`Highlight square ${square}`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={() => show(square)}
      onBlur={() => release(square)}
      onClick={() => show(square)}
      onKeyDown={onKeyDown}
    >
      {square}
    </span>
  );
}

/**
 * Renders prose exactly as written, but makes every board coordinate in it
 * ("d4", the "f3" of "Nf3") highlight that square on the board when hovered,
 * focused or tapped. Outside a SquareHighlightContext it renders plain text.
 */
export function SquareText({ text }: { text: string | null | undefined }) {
  const highlight = useSquareHighlightContext();
  if (!text) return null;
  if (!highlight) return <>{text}</>;
  return (
    <>
      {splitSquareRefs(text).map((seg, i) =>
        typeof seg === 'string' ? seg : <SquareRef key={i} square={seg.square} highlight={highlight} />,
      )}
    </>
  );
}
