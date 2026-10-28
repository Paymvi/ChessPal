import { useRef, useState, type KeyboardEvent } from 'react';
import type { Chess, PieceSymbol, Square } from 'chess.js';
import { colorName, PIECE_NAMES } from '../shared/chessRules';
import type { Color } from '../shared/score';
import { PromotionPicker } from './PromotionPicker';

// Credit to Bolt for the original chessboard component this is based on.

type Board = ReturnType<Chess['board']>;

interface ChessBoardProps {
  board: Board;
  orientation: Color;
  selectedSquare: Square | null;
  /** Legal destinations of the selected piece → whether the move captures. */
  targets: Map<Square, boolean>;
  lastMove: { from: Square; to: Square } | null;
  checkSquare: Square | null;
  /** Square the tutor's text is pointing at (hover/focus/tap on a coordinate). Purely visual. */
  referencedSquare?: Square | null;
  interactive: boolean;
  onSquareClick: (square: Square) => void;
  pendingPromotion: { from: Square; to: Square } | null;
  promotionColor: Color;
  onPromotionChoice: (piece: PieceSymbol | null) => void;
}

const pieceSymbols: Record<string, string> = {
  'w-k': '♔', 'w-q': '♕', 'w-r': '♖', 'w-b': '♗', 'w-n': '♘', 'w-p': '♙',
  'b-k': '♚', 'b-q': '♛', 'b-r': '♜', 'b-b': '♝', 'b-n': '♞', 'b-p': '♟',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export function ChessBoard({
  board,
  orientation,
  selectedSquare,
  targets,
  lastMove,
  checkSquare,
  referencedSquare = null,
  interactive,
  onSquareClick,
  pendingPromotion,
  promotionColor,
  onPromotionChoice,
}: ChessBoardProps) {
  // Display order: rows/cols flipped when playing Black.
  const rows = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const cols = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const squareAt = (r: number, c: number) => `${FILES[c]}${8 - r}` as Square;

  // Roving tabindex: one tab stop for the whole board, arrow keys move between squares.
  const [focusSquare, setFocusSquare] = useState<Square>(orientation === 'w' ? 'e2' : 'e7');
  const gridRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, displayRow: number, displayCol: number) => {
    const delta: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const d = delta[event.key];
    if (!d) return;
    event.preventDefault();
    const nr = Math.min(7, Math.max(0, displayRow + d[0]));
    const nc = Math.min(7, Math.max(0, displayCol + d[1]));
    const next = squareAt(rows[nr], cols[nc]);
    setFocusSquare(next);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-square="${next}"]`)?.focus();
  };

  return (
    <div className="chessboard-wrapper">
      <div className="board-layout">
        <div className="rank-labels" aria-hidden="true">
          {rows.map((r) => (
            <span key={r}>{8 - r}</span>
          ))}
        </div>
        <div className="board-container">
          <div className="chess-grid" ref={gridRef} role="group" aria-label={`Chessboard, ${orientation === 'w' ? 'White' : 'Black'} at the bottom`}>
            {rows.map((r, displayRow) =>
              cols.map((c, displayCol) => {
                const square = squareAt(r, c);
                const piece = board[r][c];
                const isLight = (r + c) % 2 === 0;
                const isTarget = targets.has(square);
                const isCapture = targets.get(square) === true;
                const isLast = lastMove !== null && (square === lastMove.from || square === lastMove.to);

                const classes = [
                  'chess-square',
                  isLight ? 'square-light' : 'square-dark',
                  selectedSquare === square ? 'square-selected' : '',
                  isLast ? 'square-lastmove' : '',
                  isTarget && !isCapture ? 'square-highlight' : '',
                  isCapture ? 'square-capture' : '',
                  checkSquare === square ? 'square-check' : '',
                  referencedSquare === square ? 'square-referenced' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const label = [
                  square,
                  piece ? `${colorName(piece.color)} ${PIECE_NAMES[piece.type]}` : 'empty',
                  selectedSquare === square ? 'selected' : '',
                  isCapture ? 'capture available' : isTarget ? 'legal move' : '',
                  isLast ? 'last move' : '',
                  checkSquare === square ? 'in check' : '',
                ]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <button
                    key={square}
                    type="button"
                    data-square={square}
                    className={classes}
                    onClick={() => onSquareClick(square)}
                    onKeyDown={(e) => handleKeyDown(e, displayRow, displayCol)}
                    onFocus={() => setFocusSquare(square)}
                    tabIndex={square === focusSquare ? 0 : -1}
                    aria-label={label}
                    aria-disabled={!interactive}
                  >
                    {piece && (
                      <span className={piece.color === 'w' ? 'piece-white' : 'piece-black'} aria-hidden="true">
                        {pieceSymbols[`${piece.color}-${piece.type}`]}
                      </span>
                    )}
                  </button>
                );
              }),
            )}
          </div>
          {pendingPromotion && <PromotionPicker color={promotionColor} onChoose={onPromotionChoice} />}
        </div>
        <span aria-hidden="true" />
        <div className="file-labels" aria-hidden="true">
          {cols.map((c) => (
            <span key={c}>{FILES[c].toUpperCase()}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
