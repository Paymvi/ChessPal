import type { Square } from 'chess.js';

/** A piece of prose: either plain text or a board coordinate such as "d4". */
export type SquareRefSegment = string | { square: Square };

const COORD = /[a-h][1-8]/g;
// Characters that make a coordinate part of a larger word, number, path, URL or identifier.
const GLUE_BEFORE = /[A-Za-z0-9_/\\@#=&%$]/;
const GLUE_AFTER = /[A-Za-z0-9_/\\@]/;
// SAN that may sit directly in front of the destination square: "N", "Nb", "R1", "Qh4x", "exd", "x".
const SAN_PREFIX = /(?:(?:[KQRBN][a-h]?[1-8]?|[a-h][1-8]?)?x|[KQRBN][a-h]?[1-8]?)$/;
const STANDALONE_COORD = /^[a-h][1-8](?![A-Za-z0-9_])/;

function boundaryOk(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 8), index);
  const prefix = SAN_PREFIX.exec(before)?.[0] ?? '';
  const at = index - prefix.length - 1; // the character in front of the notation
  if (at < 0) return true;
  const ch = text[at];
  if (ch === '.') return at === 0 || !/[A-Za-z_]/.test(text[at - 1]); // "1.e4", not "file.e4"
  if (ch === '/' && prefix === '') return at >= 2 && STANDALONE_COORD.test(text.slice(at - 2)) && boundaryOk(text, at - 2); // "e4/d4"
  return !GLUE_BEFORE.test(ch);
}

function trailingOk(text: string, end: number): boolean {
  const ch = text[end];
  if (ch === undefined) return true;
  const rest = text.slice(end + 1);
  if (ch === 'x') return STANDALONE_COORD.test(rest); // long algebraic "Qh4xe1"
  if (ch === '/') return STANDALONE_COORD.test(rest); // "e4/d4"
  if (ch === '.') return !/^[A-Za-z0-9_]/.test(rest); // sentence end, not "d4.ts" or "e4.5"
  return !GLUE_AFTER.test(ch);
}

/** Every board coordinate mentioned in `text`, with its character range. */
export function findSquareRefs(text: string): { start: number; end: number; square: Square }[] {
  const refs: { start: number; end: number; square: Square }[] = [];
  for (const m of text.matchAll(COORD)) {
    const start = m.index;
    const end = start + 2;
    if (boundaryOk(text, start) && trailingOk(text, end)) refs.push({ start, end, square: m[0] as Square });
  }
  return refs;
}

/** Splits `text` into plain strings and coordinates; joining the pieces gives back `text` exactly. */
export function splitSquareRefs(text: string): SquareRefSegment[] {
  const segments: SquareRefSegment[] = [];
  let cursor = 0;
  for (const ref of findSquareRefs(text)) {
    if (ref.start > cursor) segments.push(text.slice(cursor, ref.start));
    segments.push({ square: ref.square });
    cursor = ref.end;
  }
  if (cursor < text.length) segments.push(text.slice(cursor));
  return segments;
}
