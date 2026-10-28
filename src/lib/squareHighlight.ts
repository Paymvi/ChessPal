import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Square } from 'chess.js';

/** A purely visual "this is the square the text is talking about" marker on the board. */
export interface SquareHighlight {
  square: Square | null;
  show: (square: Square) => void;
  /** Clears the highlight, but only if `square` is still the one shown. */
  release: (square: Square) => void;
  clear: () => void;
}

export const SquareHighlightContext = createContext<SquareHighlight | null>(null);

export function useSquareHighlightContext(): SquareHighlight | null {
  return useContext(SquareHighlightContext);
}

/**
 * Owns the highlighted square. It is tied to `positionKey`, so a highlight set
 * in one position is never shown after a move, takeback or new game.
 */
export function useSquareHighlight(positionKey: string): SquareHighlight {
  const [state, setState] = useState<{ square: Square; positionKey: string } | null>(null);
  const square = state && state.positionKey === positionKey ? state.square : null;

  const show = useCallback((sq: Square) => setState({ square: sq, positionKey }), [positionKey]);
  const release = useCallback((sq: Square) => setState((s) => (s && s.square === sq ? null : s)), []);
  const clear = useCallback(() => setState(null), []);

  // A tap on a touch screen has no "pointer leave": dismiss on any press elsewhere.
  useEffect(() => {
    if (!square) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-square-ref]')) clear();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [square, clear]);

  return useMemo(() => ({ square, show, release, clear }), [square, show, release, clear]);
}
