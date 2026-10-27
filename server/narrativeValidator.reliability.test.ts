// Tutor Reliability Pass regression + adversarial suite.
//
// Every relaxation of the fact checker is paired with a near-neighbour that
// must still fail. Cases marked "baseline" are real model outputs (or minimal
// reductions of them) that the old validator rejected during the live
// baseline run — see TUTOR_RELIABILITY_REPORT.md.

import { describe, expect, it } from 'vitest';
import type { SkillLevel } from '../src/shared/tutorLevels';
import type { TutorNarrative, TutorRequest } from '../src/shared/tutorProtocol';
import { validateNarrative } from './narrativeValidator';
import { replayUci } from '../src/shared/chessRules';
import { buildTutorContext, materialGainAlongLine } from './tutorContext';
import { goodNarrative, sampleRequest } from './testHelpers';

/** 1.e4 e5 — White to move; Stockfish prefers the pawn move d4. */
function pawnBestRequest(skill: SkillLevel = 'beginner'): TutorRequest {
  return sampleRequest({
    skill,
    analysis: {
      depth: 18,
      lines: [
        { multipv: 1, depth: 18, score: { kind: 'cp', value: 30 }, pv: ['d2d4', 'e5d4', 'd1d4', 'b8c6'] },
        { multipv: 2, depth: 18, score: { kind: 'cp', value: 28 }, pv: ['g1f3', 'b8c6', 'f1b5'] },
        { multipv: 3, depth: 18, score: { kind: 'cp', value: 20 }, pv: ['b1c3', 'g8f6'] },
      ],
    },
  });
}

/** Italian, White to move, castling is best: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.d3 Be7. */
function castleBestRequest(skill: SkillLevel = 'beginner'): TutorRequest {
  return {
    skill,
    playerColor: 'w',
    moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8e7'],
    analysis: {
      depth: 18,
      lines: [
        { multipv: 1, depth: 18, score: { kind: 'cp', value: 25 }, pv: ['e1g1', 'e8g8', 'f1e1', 'd7d6'] },
        { multipv: 2, depth: 18, score: { kind: 'cp', value: 20 }, pv: ['c2c3', 'e8g8', 'e1g1'] },
        { multipv: 3, depth: 18, score: { kind: 'cp', value: 15 }, pv: ['b1c3', 'd7d6'] },
      ],
    },
    lastMove: null,
  };
}

function check(request: TutorRequest, narrative: Partial<TutorNarrative>) {
  const r = validateNarrative(goodNarrative(narrative), buildTutorContext(request));
  return { ok: r.ok, rules: r.ok ? [] : r.failures.map((f) => f.rule), issues: r.ok ? [] : r.issues };
}

const pawnGood = (extra: Partial<TutorNarrative> = {}): Partial<TutorNarrative> => ({
  guidance: 'Play d4 to grab the centre.',
  bestMoveExplanation: 'd4 strikes in the centre and opens lines for your bishop and queen.',
  ...extra,
});

describe('pawn-push best moves (baseline: 117 false best-move-missing rejections)', () => {
  it('accepts an explanation that names a pawn-push best move', () => {
    expect(check(pawnBestRequest('new'), pawnGood())).toMatchObject({ ok: true });
    expect(check(pawnBestRequest('beginner'), pawnGood({ bestMoveExplanation: 'e4 is already in the centre; d4 adds a second central pawn.' })).ok).toBe(true);
  });

  it('still requires the best move to be named', () => {
    expect(check(pawnBestRequest('beginner'), pawnGood({ bestMoveExplanation: 'Developing quickly is important here.' })).rules).toContain('best-move-missing');
  });

  it('accepts guidance that names the pawn move plus a follow-up (baseline guidance-other-move false positive)', () => {
    expect(check(pawnBestRequest('beginner'), pawnGood({ guidance: 'Play d4 now; after exd4 you recapture and keep developing.' })).ok).toBe(true);
  });

  it('rejects guidance that recommends a different pawn move (previously invisible to the checker)', () => {
    expect(check(pawnBestRequest('beginner'), pawnGood({ guidance: 'Play c3 to prepare the centre.' })).rules).toContain('guidance-other-move');
  });

  it('catches a pawn-move spoiler at levels that hide the best move (previously invisible)', () => {
    expect(check(pawnBestRequest('intermediate'), { guidance: 'Play d4 now.' }).rules).toContain('spoiler');
    // Naming the square as a square is a hint, not a spoiler.
    expect(check(pawnBestRequest('intermediate'), { guidance: 'Think about who controls the d4 square and how to open lines for your bishop.' }).ok).toBe(true);
  });

  it('rejects an invented pawn move written in a move context', () => {
    // Italian position: neither side can play e6 (the e-pawns are fixed on e4/e5).
    expect(check(castleBestRequest('beginner'), { summary: 'You could play e6 at once.', guidance: 'Play O-O.', bestMoveExplanation: 'O-O is best.' }).rules).toContain('san-unverified');
  });
});

describe('ordinary opening coaching language', () => {
  it('accepts general principles, square references and piece words', () => {
    const r = check(sampleRequest(), {
      summary: 'Both sides have a pawn in the centre. Material is level and there is no tactic yet.',
      guidance: 'Play Nf3: develop your knight, fight for central space, and prepare to castle. Keep pressure on f7 and control e5.',
      bestMoveExplanation:
        "There isn't a tactic here — Nf3 is a quiet developing move. It brings another piece into the game, attacks the pawn on e5 and prepares O-O. Your bishop may become more active later.",
      caveat: 'The engine preference between Nf3 and Nc3 is small; the reason is positional.',
    });
    expect(r).toMatchObject({ ok: true });
  });

  it('accepts the opponent\'s legal ideas in prophylactic explanations (baseline: "a6 stops Nb5")', () => {
    expect(check(sampleRequest(), { opponentIdea: 'Black may develop with ...Nf6 or ...Bc5 next.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops and makes ...Qh4 less attractive.' }).ok).toBe(true);
  });

  it("still rejects opponent ideas that are not legal (baseline: \"prevent ...Bg4\" with Black's bishop blocked)", () => {
    expect(check(sampleRequest(), { opponentIdea: 'Black wants to pin your knight with ...Bg4.' }).rules).toContain('san-unverified');
  });

  it("still rejects the player's own future moves that the engine line does not contain", () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 prepares Qh5 next.' }).rules).toContain('san-outside-best-line');
  });
});

describe('piece designators vs moves (baseline: "the kingside pieces (Bf1 and Ng1)")', () => {
  it('accepts SAN-like tokens that name pieces standing on those squares', () => {
    expect(check(sampleRequest(), { opponentIdea: 'Black still has the kingside pieces (Bf8 and Ng8) at home.' }).ok).toBe(true);
    expect(check(sampleRequest(), { summary: 'Your Bf1 and Ng1 are still undeveloped.' }).ok).toBe(true);
  });

  it('rejects a designator for a piece that is not there', () => {
    expect(check(sampleRequest(), { summary: 'Your Bc5 bishop is active.' }).rules).toContain('piece-square');
  });

  it('accepts a possessive + SAN token that is a verified engine move ("Black\'s Nc6 defends e5")', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: "Nf3 develops; Black's Nc6 then defends e5." }).ok).toBe(true);
    // …but not one that is neither a piece there nor a verified move.
    expect(check(sampleRequest(), { bestMoveExplanation: "Nf3 develops; Black's Nd4 then hits c2." }).rules).toContain('piece-square');
  });

  it('treats "the knight on d5 would…" as hypothetical (must be reachable)', () => {
    expect(check(sampleRequest(), { opponentIdea: 'Black wants ...Nc6, and the knight on c6 would then defend e5.' }).ok).toBe(true);
    expect(check(sampleRequest(), { opponentIdea: 'The knight on d6 would be strong.' }).rules).toContain('piece-square');
  });
});

describe('piece-on-square claims', () => {
  it('accepts a hypothetical placement that a legal move can produce (baseline: "if Black ever puts a bishop on h5")', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; a bishop on c4 would later aim at f7.' }).ok).toBe(true);
  });

  it('rejects a hypothetical placement no piece can reach', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; a knight on d6 would be strong.' }).rules).toContain('piece-square');
  });

  it('treats "place the knight on X" as a plan that must be reachable (after-run false positive)', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; later you can put the bishop on c4.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; later you can place the knight on d6.' }).rules).toContain('piece-square');
    // Without a placement verb, "the knight on d5" is still a claim about where it stands now.
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops and the knight on d5 supports it.' }).rules).toContain('piece-square');
  });

  it('rejects a definite claim about a piece that is not there (baseline: "the bishop on b1")', () => {
    expect(check(sampleRequest(), { guidance: 'Play Nf3 and free the bishop on b1.' }).rules).toContain('piece-square');
  });

  it('checks colour when the text names it (baseline: "White\'s bishop on b4")', () => {
    // A Black knight stands on c6 along the engine line, a White one never does.
    expect(check(sampleRequest(), { bestMoveExplanation: "Nf3 develops; after Nc6 Black's knight on c6 defends e5." }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; after Nc6 your knight on c6 defends e5.' }).rules).toContain('piece-square');
  });
});

describe('bishop square colour (final-run manual review: "your light-squared bishop on c1")', () => {
  it('rejects the wrong colour and accepts the right one', () => {
    expect(check(sampleRequest(), { summary: 'Your light-squared bishop on c1 is still at home.' }).rules).toContain('piece-square');
    expect(check(sampleRequest(), { summary: 'Your dark-squared bishop on c1 and light-squared bishop on f1 are still at home.' }).ok).toBe(true);
  });
});

describe('moves described in words', () => {
  it('accepts a legal move described in words', () => {
    expect(check(sampleRequest(), { guidance: 'Play Nf3: bring the knight from g1 to f3.' }).ok).toBe(true);
  });

  it('rejects an illegal move described in words (bishop c1–g5 through its own pawn)', () => {
    expect(check(sampleRequest(), { guidance: 'Play Nf3, then move your bishop from c1 to g5.' }).rules).toContain('prose-move');
  });

  it('does not read square pairs (diagonals, pawn chains) as moves', () => {
    expect(check(sampleRequest(), { caveat: 'Watch the a2–g8 diagonal and the d4–e5 squares.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops and supports a later push d2–d4.' }).ok).toBe(true);
  });
});

describe('castling', () => {
  it('accepts castling described in words as naming the O-O best move', () => {
    expect(check(castleBestRequest('new'), { guidance: 'Castle kingside now.', bestMoveExplanation: 'Castling kingside tucks your king away and connects your rooks.' }).ok).toBe(true);
  });

  it('treats "castle kingside" as a spoiler when O-O is the hidden best move', () => {
    expect(check(castleBestRequest('intermediate'), { guidance: 'Castle kingside now.', bestMoveExplanation: 'O-O is best.' }).rules).toContain('spoiler');
    expect(check(castleBestRequest('intermediate'), { guidance: 'Think about king safety before the centre opens.', bestMoveExplanation: 'O-O is best.' }).ok).toBe(true);
  });

  it('accepts "prepare O-O" as a plan while castling rights remain', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops and prepares O-O.' }).ok).toBe(true);
  });
});

describe('mate language', () => {
  it('accepts explicit denials of mate (baseline: "There is no forced mate right now")', () => {
    for (const opponentIdea of ['There is no forced mate right now.', 'There are no immediate mate threats against you.', 'Black has no mating ideas yet.']) {
      expect(check(sampleRequest(), { opponentIdea }).ok, opponentIdea).toBe(true);
    }
  });

  it('accepts honest "no tactic" caveats (after-run false positives)', () => {
    for (const caveat of [
      'This is a quiet, long-term improvement rather than a tactical shot; no immediate capture or mate is forced.',
      "Stockfish's choice is positional rather than tactical; there is no immediate forcing capture or mate sequence in the verified lines.",
      'Black does not threaten mate.',
    ]) {
      expect(check(sampleRequest(), { caveat }).ok, caveat).toBe(true);
    }
  });

  it('still rejects mate claims, including ones that start with "no" or "not"', () => {
    for (const opponentIdea of [
      'Black threatens checkmate.',
      'There is no defence against mate.',
      'Black is building a mating attack.',
      'No piece defends f7 so mate follows.',
      'It is not just a check but mate.',
      'Nothing can stop mate.',
    ]) {
      expect(check(sampleRequest(), { opponentIdea }).rules, opponentIdea).toContain('mate-unsupported');
    }
    expect(check(sampleRequest(), { summary: 'White has mate in 3.' }).rules).toContain('mate-distance');
  });
});

describe('advanced candidate lists', () => {
  it('allows the best move inside a neutral list of engine candidates', () => {
    expect(check(sampleRequest({ skill: 'advanced' }), { guidance: 'Candidate moves to compare: Nf3, Nc3 and Bc4.' }).ok).toBe(true);
  });

  it('rejects ranking or singling out the best move', () => {
    expect(check(sampleRequest({ skill: 'advanced' }), { guidance: 'Of Nf3 and Nc3, Nf3 is the strongest.' }).rules).toContain('spoiler');
    expect(check(sampleRequest({ skill: 'advanced' }), { guidance: 'Play Nf3.' }).rules).toContain('spoiler');
  });

  it('does not extend the allowance to Intermediate', () => {
    expect(check(sampleRequest({ skill: 'intermediate' }), { guidance: 'Compare Nf3, Nc3 and Bc4.' }).rules).toContain('spoiler');
  });
});

describe('adversarial: genuinely wrong output is still rejected', () => {
  const bad: [string, Partial<TutorNarrative>, string][] = [
    ['illegal move recommendation', { guidance: 'Play Bg5 now.' }, 'san-unverified'],
    ['wrong Stockfish move', { guidance: 'Play Nc3 to develop.' }, 'guidance-other-move'],
    ['wrong move in best-move field', { bestMoveExplanation: 'Bc4 is the move here.' }, 'best-move-missing'],
    ['phantom piece', { summary: 'The knight on e5 dominates.' }, 'piece-square'],
    ['fake mate', { opponentIdea: 'Black threatens checkmate on f2.' }, 'mate-unsupported'],
    ['fake mate distance', { summary: 'White can force mate in 4.' }, 'mate-distance'],
    ['fake evaluation number', { summary: 'White is better by +0.8.' }, 'numeric-eval'],
    ['centipawns', { summary: 'White leads by 30 centipawns.' }, 'numeric-eval'],
    ['fabricated capture', { bestMoveExplanation: 'Nf3 prepares Nxe5 and Bxf7+.' }, 'san-unverified'],
    ['impossible promotion', { summary: 'Soon e8=Q will win.' }, 'san-unverified'],
    ['claiming check that is not check', { guidance: 'Play Nf3+ with check.' }, 'false-check'],
    ['claiming mate that is not mate', { bestMoveExplanation: 'Nf3# ends the game.' }, 'false-check'],
    ['claiming material edge when level', { summary: 'You are a pawn up.' }, 'material-claim'],
    ['claiming extra piece when level', { summary: 'Black has an extra piece.' }, 'material-claim'],
    ['grade contradiction (best move called a blunder)', { lastMoveExplanation: 'e4 was a blunder that weakened your king.' }, 'grade-contradiction'],
  ];
  it.each(bad)('%s', (_name, narrative, rule) => {
    expect(check(sampleRequest(), narrative).rules).toContain(rule);
  });

  it('spoilers are still caught at Intermediate and Advanced', () => {
    for (const skill of ['intermediate', 'advanced'] as const) {
      expect(check(sampleRequest({ skill }), { guidance: 'The move is Nf3.' }).rules, skill).toContain('spoiler');
      expect(check(sampleRequest({ skill }), { summary: 'Nf3 is the natural move.' }).rules, skill).toContain('spoiler');
    }
  });

  it('accepts harmless near-neighbours of the adversarial cases', () => {
    expect(check(sampleRequest(), { summary: 'Material is level.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; after Nxe5 in some lines you would be a pawn up, but Black defends with Nc6.' }).rules).not.toContain('material-claim');
    expect(check(sampleRequest(), { lastMoveExplanation: 'e4 was not a blunder at all — it is the best first move.' }).ok).toBe(true);
  });
});

describe('materialGainAlongLine (measured at a quiet point, never mid-exchange)', () => {
  const gain = (moves: string[], pv: string[]) => {
    const chess = replayUci(moves)!;
    return materialGainAlongLine(chess.fen(), pv, chess.turn());
  };
  it('counts a recapture that comes after ply 8 (Damiano: 9.dxe4 keeps the pawn)', () => {
    // 1.e4 e5 2.Nf3 f6: Nxe5 Qe7 Nf3 d5 d3 Nc6 Nc3 dxe4 dxe4 Bd7 — White stays a pawn up.
    expect(gain(['e2e4', 'e7e5', 'g1f3', 'f7f6'], ['f3e5', 'd8e7', 'e5f3', 'd7d5', 'd2d3', 'b8c6', 'b1c3', 'd5e4', 'd3e4', 'c8d7'])).toBe(1);
  });
  it('sees a pawn won back (Petrov: 3.Nxe5 d6 4.Nf3 Nxe4)', () => {
    expect(gain(['e2e4', 'e7e5', 'g1f3', 'g8f6'], ['f3e5', 'd7d6', 'e5f3', 'f6e4', 'd2d4', 'd6d5'])).toBe(0);
  });
  it('counts a pawn won by the move even if the line later trades on the horizon (Qxe5+ … Nxd4 at ply 17)', () => {
    // 1.e4 e5 2.Qh5 Nf6: Qxe5+ Be7 Qf4 Nc6 e5 — White is a pawn up at the first quiet point.
    expect(gain(['e2e4', 'e7e5', 'd1h5', 'g8f6'], ['h5e5', 'f8e7', 'e5f4', 'b8c6', 'e4e5', 'f6h5'])).toBe(1);
  });
  it('does not count a capture whose recapture is still pending', () => {
    // Scandinavian: exd5 Qxd5 Nc3 Qd8 — level.
    expect(gain(['e2e4', 'd7d5'], ['e4d5', 'd8d5', 'b1c3', 'd5d8', 'g1f3'])).toBe(0);
  });
});

describe('material-gain claims (after-run manual review: "cxd5 wins a central pawn", "winning the queen")', () => {
  /** QGD: 1.d4 d5 2.c4 e6 3.Nc3 Nf6 — White to move; cxd5 is an exchange (exd5 recaptures). */
  const qgd = (): TutorRequest => ({
    skill: 'new',
    playerColor: 'w',
    moves: ['d2d4', 'd7d5', 'c2c4', 'e7e6', 'b1c3', 'g8f6'],
    analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 40 }, pv: ['c4d5', 'e6d5', 'c1g5', 'f8e7'] }] },
    lastMove: null,
  });
  const qgdNarrative = (bestMoveExplanation: string): Partial<TutorNarrative> => ({ guidance: 'Play cxd5.', bestMoveExplanation, opponentIdea: null });

  it('rejects "wins a pawn" when the engine line wins it back', () => {
    expect(check(qgd(), qgdNarrative('cxd5 captures and wins a central pawn.')).rules).toContain('material-gain');
    expect(check(qgd(), { guidance: 'Play cxd5, winning the queen.', bestMoveExplanation: 'cxd5 is best.', opponentIdea: null }).rules).toContain('material-gain');
  });

  it('accepts describing the same move as an exchange', () => {
    expect(check(qgd(), qgdNarrative('cxd5 exchanges pawns in the centre and clarifies the structure; after exd5 your bishop goes to g5.')).ok).toBe(true);
  });

  it("does not apply to the opponent's possible gains", () => {
    expect(check(sampleRequest(), { guidance: 'Play Nf3; otherwise Black wins a pawn with tempo.' }).ok).toBe(true);
  });

  it('accepts "wins the knight" when the line really nets it, and rejects overstating it', () => {
    const hanging: TutorRequest = {
      skill: 'beginner',
      playerColor: 'b',
      moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f3g5'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 600 }, pv: ['d8g5', 'd2d4'] }] },
      lastMove: null,
    };
    const n = (bestMoveExplanation: string) => ({ guidance: 'Play Qxg5.', bestMoveExplanation, lastMoveExplanation: null });
    expect(check(hanging, n('Qxg5 wins the knight for free.')).ok).toBe(true);
    expect(check(hanging, n('Qxg5 wins the queen.')).rules).toContain('material-gain');
    expect(check(hanging, n('Qxg5 wins two pawns and a tempo.')).ok).toBe(true); // +3 covers two pawns
    expect(check(hanging, n('Qxg5 wins decisive material.')).ok).toBe(true);
    expect(check(qgd(), qgdNarrative('cxd5 wins decisive material.')).rules).toContain('material-gain');
    expect(check(hanging, n('Qxg5 wins four pawns.')).rules).not.toContain('material-gain'); // quantity words above "three" are not parsed
  });

  it('accepts an explicitly temporary gain, but not an unqualified one (final-run false positives)', () => {
    expect(check(qgd(), qgdNarrative('cxd5 wins a pawn temporarily; after exd5 the material is level.')).ok).toBe(true);
    expect(check(qgd(), qgdNarrative('cxd5 wins a central pawn momentarily before exd5.')).ok).toBe(true);
    expect(check(qgd(), qgdNarrative('cxd5 wins a pawn, and later exd5 follows.')).rules).toContain('material-gain');
    expect(check(qgd(), qgdNarrative('This is a quiet move rather than a tactic that wins material: cxd5 clarifies the centre.')).ok).toBe(true);
  });

  it('release-run false positives: adjectival "net"/"winning", leading "temporarily", questions', () => {
    expect(check(qgd(), qgdNarrative('After cxd5 exd5 the net material does not change, but the structure does.')).ok).toBe(true);
    expect(check(qgd(), qgdNarrative('cxd5 temporarily wins a pawn until exd5.')).ok).toBe(true);
    expect(check(qgd(), qgdNarrative('cxd5 is a quiet, winning pawn advance in the long run.')).rules).not.toContain('material-gain');
    expect(check(qgd(), { guidance: 'Play cxd5, then see whether you win material later.', bestMoveExplanation: 'cxd5 is best.', opponentIdea: null }).rules).not.toContain('material-gain');
    // …while an unqualified claim is still checked:
    expect(check(qgd(), qgdNarrative('cxd5 nets a pawn.')).rules).toContain('material-gain');
  });

  it('ignores adjectival "winning", negations and gains by the opponent', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 keeps your winning pawn structure intact.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 does not win material; it develops.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops rather than win a pawn.' }).ok).toBe(true);
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops and stops ...Qh4 from winning a pawn.' }).ok).toBe(true);
    // Possessives are not subjects: the gain below is the player's.
    expect(check(sampleRequest(), { guidance: "Play Nf3 to answer Black's last move, winning the queen." }).rules).toContain('material-gain');
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; if you play Qh5 instead, Black can play Nc6, winning time.' }).rules).not.toContain('material-gain');
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 develops; after Nc6, you win a pawn.' }).rules).toContain('material-gain');
  });

  it('claims nothing for quiet moves', () => {
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 wins a pawn.' }).rules).toContain('material-gain');
    expect(check(sampleRequest(), { bestMoveExplanation: 'Nf3 wins time by attacking e5.' }).ok).toBe(true);
  });
});

describe('themes', () => {
  it('only labels a piece "hanging" when the engine\'s best move wins it', () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Ng5?? — Black to move; Qxg5 wins the undefended knight.
    const hanging: TutorRequest = {
      skill: 'beginner',
      playerColor: 'b',
      moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f3g5'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 600 }, pv: ['d8g5', 'd2d4'] }] },
      lastMove: null,
    };
    const r = validateNarrative(goodNarrative({ guidance: 'Play Qxg5.', bestMoveExplanation: 'Qxg5 wins the knight.', lastMoveExplanation: null, themes: ['hanging-piece', 'material'] }), buildTutorContext(hanging));
    expect(r.ok && r.narrative.themes).toEqual(['hanging-piece', 'material']);

    // 1.e4 e5 2.Nf3: Black's e5 pawn is attacked and undefended — "under attack", not "hanging".
    const attacked = buildTutorContext({
      skill: 'beginner',
      playerColor: 'b',
      moves: ['e2e4', 'e7e5', 'g1f3'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: -30 }, pv: ['b8c6', 'f1b5'] }] },
      lastMove: null,
    });
    const r2 = validateNarrative(
      goodNarrative({ guidance: 'Play Nc6.', bestMoveExplanation: 'Nc6 defends the pawn on e5.', lastMoveExplanation: null, opponentIdea: null, themes: ['hanging-piece', 'piece-under-attack', 'development'] }),
      attacked,
    );
    expect(r2.ok && r2.narrative.themes).toEqual(['piece-under-attack', 'development']);
  });
});
