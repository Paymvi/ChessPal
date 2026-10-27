// Finds the chess-notation claims inside tutor prose and says what KIND of
// claim each one is. The fact checker validates each kind differently:
//
//   move        "Play Nf3", "...Bxh7+", "3.d4", "push d4", "O-O"   → must be a verified move
//   designator  "your Nf3 knight", "the Bc4"                       → a piece standing on a square
//   prose-move  "move the bishop from c1 to g5", "knight to f3"    → must be a verified move
//   castle      "castle kingside", "castling queenside"            → castling (used for spoiler/best-move checks)
//
// Bare squares in ordinary prose ("pressure on f7", "control e5", "the e-pawn")
// are NOT moves and are never extracted as such. A bare square only counts as a
// pawn move when the wording makes it one ("play d4", "the d4 push", "...e5").

import type { PieceSymbol, Square } from 'chess.js';
import { normalizeSan } from './tutorContext.js';

export type MoveReferenceKind = 'move' | 'designator' | 'prose-move' | 'castle';

export interface MoveReference {
  kind: MoveReferenceKind;
  /** Normalised SAN for moves; for designators the "piece@square" key; for prose moves "p:from:to". */
  value: string;
  /** Text as written. */
  raw: string;
  index: number;
  /** Piece type, for designators and prose moves. */
  piece?: PieceSymbol;
  from?: Square;
  to?: Square;
  castle?: 'O-O' | 'O-O-O';
  /** Designators only: a piece noun follows ("the Nf3 knight"), so it cannot be read as a move. */
  pieceNounAfter?: boolean;
  /** Check / mate mark written after the move ("Bxh7+", "Qxf7#"). */
  mark?: '+' | '#';
}

const PIECE_WORDS: Record<string, PieceSymbol> = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };

// Explicit SAN: piece moves, pawn captures, promotions, castling. Optional "..." / move number prefix.
const SAN_RE = /(?<![A-Za-z0-9])(O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])([+#]?[!?]*)(?![A-Za-z0-9-])/g;

// Bare pawn pushes only in unmistakable move contexts.
const MOVE_VERBS =
  'play|plays|played|playing|push|pushes|pushed|pushing|advance|advances|advancing|try|tries|consider|considering|recommend|recommends|recommended|prefer|prefers|preferred|' +
  'answer(?:s|ed)?\\s+with|repl(?:y|ies|ied)\\s+with|respond(?:s|ed)?\\s+with|follow(?:s|ed)?\\s+up\\s+with|prepar(?:e|es|ing)|the\\s+move';
const PAWN_PUSH_RE = new RegExp(
  `(?:\\b(?:${MOVE_VERBS})\\s+(?:with\\s+)?(?:the\\s+)?(?:pawn\\s+)?(?:\\.\\.\\.\\s?)?|(?<![\\w.])\\.\\.\\.\\s?|(?<!\\w)\\d{1,3}\\.(?:\\.\\.)?\\s?)([a-h][1-8])(?![\\w–—-])` +
    `|(?<![\\w-])([a-h][1-8])(?=\\s+(?:push|break|advance|thrust|pawn\\s+push)\\b|!)`,
  'gi',
);
// Words after a piece-SAN that make it a move rather than a designator.
// A slash list ("Nb5/Na4 jumps") is a list of moves too.
const MOVE_NOUN_AFTER =
  /^\s*(?:\/|(?:move|moves|idea|ideas|plan|push|break|line|option|continuation|recapture|capture|reply|response|jump|jumps|sortie|sorties|route|maneuver|manoeuvre|is\s+(?:the\s+)?(?:best|strongest|top|engine|main|recommended))\b)/i;
const DESIGNATOR_BEFORE = /\b(?:your|my|our|his|her|their|white's|black's|opponent's|enemy|both|the)\s+$/i;
const DESIGNATOR_AFTER = /^\s*(?:knight|bishop|rook|queen|king|pawn|piece)s?\b/i;

const PROSE_MOVE_RE = /\b(king|queen|rook|bishop|knight|pawn)\s+(?:from\s+([a-h][1-8])\s+)?(?:to|onto|into)\s+([a-h][1-8])\b/gi;
// Square pairs ("d2–d4", "the a1–h8 diagonal", "the d4–c3 chain") are deliberately not
// extracted: in tutor prose they describe lines and pawn chains far more often than moves.
const CASTLE_WORD_RE = /\bcastl(?:e|es|ed|ing)\s+(?:on\s+the\s+)?(kingside|king-side|short|queenside|queen-side|long)\b|\b(kingside|queenside)\s+castling\b/gi;

export function extractMoveReferences(text: string): MoveReference[] {
  const refs: MoveReference[] = [];
  const taken: [number, number][] = [];
  const overlaps = (start: number, end: number) => taken.some(([s, e]) => start < e && end > s);

  for (const m of text.matchAll(SAN_RE)) {
    const raw = m[1];
    const index = m.index;
    const end = index + m[0].length;
    taken.push([index, end]);
    const san = normalizeSan(raw);
    const plainPiece = /^[KQRBN][a-h][1-8]$/.test(san) && !m[2];
    if (plainPiece) {
      const before = text.slice(Math.max(0, index - 20), index);
      const after = text.slice(end, end + 40);
      const prev = refs[refs.length - 1];
      // "your Bf1 and Ng1": a list continues the designator reading.
      const continuesList = prev?.kind === 'designator' && /^\s*(?:,|and|,\s*and|or)\s*$/i.test(text.slice(prev.index + prev.raw.length, index));
      const isDesignator = !MOVE_NOUN_AFTER.test(after) && (continuesList || DESIGNATOR_AFTER.test(after) || DESIGNATOR_BEFORE.test(before));
      if (isDesignator) {
        const piece = san[0].toLowerCase() as PieceSymbol;
        const square = san.slice(1) as Square;
        refs.push({ kind: 'designator', value: `${piece}@${square}`, raw, index, piece, to: square, pieceNounAfter: DESIGNATOR_AFTER.test(after) });
        continue;
      }
    }
    const castle = san === 'O-O' || san === 'O-O-O' ? san : undefined;
    const mark = m[2].match(/[+#]/)?.[0] as '+' | '#' | undefined;
    refs.push({ kind: 'move', value: san, raw, index, castle, mark });
  }

  for (const m of text.matchAll(PAWN_PUSH_RE)) {
    const square = (m[1] ?? m[2]).toLowerCase();
    const index = m.index + m[0].toLowerCase().lastIndexOf(square);
    if (overlaps(index, index + 2)) continue;
    taken.push([index, index + 2]);
    refs.push({ kind: 'move', value: square, raw: square, index });
  }

  // A bare square directly continuing a written move sequence is a move too: "4.Ng5 d5 5.exd5".
  let grew = true;
  while (grew) {
    grew = false;
    for (const ref of refs.filter((r) => r.kind === 'move')) {
      const tail = text.slice(ref.index + ref.raw.length).match(/^[+#!?]*\s+(?:\d{1,3}\.(?:\.\.)?\s?)?([a-h][1-8])(?![\w–—-])/);
      if (!tail) continue;
      const index = ref.index + ref.raw.length + tail[0].length - 2;
      if (overlaps(index, index + 2)) continue;
      taken.push([index, index + 2]);
      refs.push({ kind: 'move', value: tail[1], raw: tail[1], index });
      grew = true;
    }
  }

  for (const m of text.matchAll(PROSE_MOVE_RE)) {
    const piece = PIECE_WORDS[m[1].toLowerCase()];
    const from = m[2]?.toLowerCase() as Square | undefined;
    const to = m[3].toLowerCase() as Square;
    refs.push({ kind: 'prose-move', value: `${piece}:${from ?? '*'}:${to}`, raw: m[0], index: m.index, piece, from, to });
  }

  for (const m of text.matchAll(CASTLE_WORD_RE)) {
    const side = (m[1] ?? m[2]).toLowerCase();
    const castle = side.startsWith('king') || side === 'short' ? 'O-O' : 'O-O-O';
    refs.push({ kind: 'castle', value: castle, raw: m[0], index: m.index, castle });
  }

  return refs.sort((a, b) => a.index - b.index);
}

/** Normalised SAN of every explicit move reference (designators excluded). */
export function movesIn(text: string): string[] {
  return extractMoveReferences(text)
    .filter((r) => r.kind === 'move')
    .map((r) => r.value);
}
