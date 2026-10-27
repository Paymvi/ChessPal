import { useEffect, useRef } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { PlayedMove } from '../game/gameModel';

interface MoveHistoryProps {
  moves: PlayedMove[];
  onNewGame: () => void;
}

export function MoveHistory({ moves, onNewGame }: MoveHistoryProps) {
  // Games always start from the standard position, so moves alternate White/Black.
  const grouped: [PlayedMove, PlayedMove | null][] = [];
  for (let i = 0; i < moves.length; i += 2) {
    grouped.push([moves[i], moves[i + 1] ?? null]);
  }

  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [moves.length]);

  return (
    <div className="move-card">
      {/* HEADER */}
      <div className="move-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <History size={22} aria-hidden="true" />
          <h2>Move History</h2>
        </div>

        <button type="button" className="move-reset-btn" onClick={onNewGame}>
          <RotateCcw size={16} aria-hidden="true" />
          New Game
        </button>
      </div>

      {/* BODY */}
      <div className="move-body">
        {moves.length === 0 ? (
          <p className="move-empty">No moves yet. Make your first move!</p>
        ) : (
          <ol className="move-list" ref={listRef} aria-label="Moves played">
            {grouped.map(([wm, bm], idx) => (
              <li key={idx} className="move-row">
                <span className="move-number">{idx + 1}.</span>
                <span className="move-text">{wm.san}</span>
                <span className="move-text">{bm?.san ?? ''}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
