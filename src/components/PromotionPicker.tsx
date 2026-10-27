import { useEffect, useRef } from 'react';
import type { PieceSymbol } from 'chess.js';
import type { Color } from '../shared/score';

interface PromotionPickerProps {
  color: Color;
  onChoose: (piece: PieceSymbol | null) => void;
}

const CHOICES: { piece: PieceSymbol; name: string; w: string; b: string }[] = [
  { piece: 'q', name: 'Queen', w: '♕', b: '♛' },
  { piece: 'r', name: 'Rook', w: '♖', b: '♜' },
  { piece: 'b', name: 'Bishop', w: '♗', b: '♝' },
  { piece: 'n', name: 'Knight', w: '♘', b: '♞' },
];

export function PromotionPicker({ color, onChoose }: PromotionPickerProps) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => firstRef.current?.focus(), []);

  return (
    <div
      className="promotion-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a piece to promote to"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onChoose(null);
      }}
    >
      <div className="promotion-panel">
        <p className="promotion-title">Promote to</p>
        <div className="promotion-choices">
          {CHOICES.map((choice, i) => (
            <button
              key={choice.piece}
              ref={i === 0 ? firstRef : undefined}
              type="button"
              className="promotion-choice"
              onClick={() => onChoose(choice.piece)}
              aria-label={choice.name}
            >
              <span className={color === 'w' ? 'piece-white' : 'piece-black'} aria-hidden="true">
                {choice[color]}
              </span>
            </button>
          ))}
        </div>
        <button type="button" className="move-reset-btn promotion-cancel" onClick={() => onChoose(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
