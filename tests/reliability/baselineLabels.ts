// Manual review of every fact-checker rejection in the baseline live run
// (tests/reliability/results/baseline.json). Used by taxonomy.eval.ts.
//
//   TP     — the model genuinely got a chess fact wrong; rejecting was right
//   FP     — the explanation was fine; the validator was wrong to reject it
//   STRICT — harmless but unverifiable (e.g. the player's own future plan that the
//            engine line does not contain); still rejected on purpose
//
// Three rules were reviewed exhaustively by script rather than by hand (see the
// report): every `schema` failure was "more than 5 themes", and every
// `best-move-missing` / `guidance-other-move` failure had a pawn-push best move
// that the text did name.

export type Label = 'TP' | 'FP' | 'STRICT';

export interface ManualLabel {
  label: Label;
  category: string;
  note: string;
}

/** Key: `${positionId}|${skill}|${attempt}|${rule}|${token}` */
export const MANUAL_LABELS: Record<string, ManualLabel> = {
  'op-after-e4|advanced|1|san-unverified|Bf1': { label: 'FP', category: 'SAN token used as a piece name', note: '"the kingside pieces (Bf1 and Ng1)"' },
  'op-after-e4|advanced|1|san-unverified|Ng1': { label: 'FP', category: 'SAN token used as a piece name', note: 'same sentence' },
  'op-caro-classical|new|1|piece-square|bishop on h5': { label: 'FP', category: 'hypothetical placement read as location', note: '"if Black ever puts a bishop on h5" — reachable' },
  'op-early-queen-repelled|intermediate|1|san-outside-best-line|Bxf7': { label: 'TP', category: 'impossible move', note: '"Black\'s Bxf7+ idea" — Black has no such move' },
  'op-early-queen-repelled|intermediate|2|mate-unsupported|mating': {
    label: 'FP',
    category: 'mate wording (historical)',
    note: '"reduces immediate mating threats against f7" — true about the previous position; still rejected (the checker cannot verify past threats)',
  },
  'op-four-knights|advanced|1|san-unverified|Bg4': { label: 'TP', category: 'impossible opponent move', note: '"prevent ...Bg4" — Black\'s c8 bishop is blocked by d7' },
  'op-french-advance|advanced|1|san-outside-best-line|Nge7': { label: 'STRICT', category: "player's own plan not in engine line", note: '"keeps options open for ...Nc6 or ...Nge7"' },
  'op-italian-bc5|new|1|piece-square|pawn on d4': { label: 'FP', category: 'hypothetical placement read as location', note: '"prepares a strong pawn on d4 later"' },
  'op-kid|advanced|2|san-outside-best-line|Bg4': { label: 'FP', category: 'opponent idea in prophylaxis', note: '"h3 prevents ...Bg4" — legal for Black' },
  'op-kid|beginner|2|san-outside-best-line|Bg4': { label: 'FP', category: 'opponent idea in prophylaxis', note: 'same idea' },
  'op-kid-castle-ready|advanced|2|spoiler|O-O': { label: 'FP', category: 'Advanced instruction conflict', note: 'neutral candidate list "O-O, Bg4, and c5" as the style asked' },
  'op-qga|new|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"There are no immediate mate threats against you."' },
  'op-qga|new|2|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"There is no forced mate right now."' },
  'op-qgd|advanced|1|spoiler|cxd5': { label: 'FP', category: 'Advanced instruction conflict', note: 'candidate list "Bg5 … Nf3 … cxd5 is also an option"' },
  'op-ruy-closed|new|2|san-outside-best-line|Na5': {
    label: 'TP',
    category: 'wrong chess claim',
    note: '"c3 stops Black from using … Na5" — c3 does not stop Na5. NOTE: accepted by the new validator (Na5 is a legal Black idea; "stops" is semantic)',
  },
  'op-ruy-closed-castled|beginner|2|piece-square|pawn on d4': { label: 'TP', category: 'phantom piece', note: '"your pawn on d4\'s future square" — no pawn on d4' },
  'op-sicilian-nc6|beginner|2|piece-square|bishop on b1': { label: 'TP', category: 'phantom piece', note: '"the bishop on b1"' },
  'op-sicilian-open|advanced|2|san-unverified|Nb5': { label: 'FP', category: 'opponent idea in prophylaxis', note: '"a6 stops Nb5" (two knights can reach b5)' },
  'op-sicilian-open|beginner|1|san-unverified|Nb5': { label: 'FP', category: 'opponent idea in prophylaxis', note: 'same' },
  'op-sicilian-open|intermediate|1|san-unverified|Nb5': { label: 'FP', category: 'opponent idea in prophylaxis', note: 'same' },
  'op-two-knights|advanced|1|san-outside-best-line|Nc3': { label: 'STRICT', category: "player's own plan not in engine line", note: '"preserves options for Re1 and Nc3 later"' },
  'sp-kid-casual-ply26|advanced|2|san-outside-best-line|Nc2': { label: 'STRICT', category: "player's own plan not in engine line", note: '"Nc2/Nf4 ideas"' },
  'sp-kid-casual-ply26|advanced|2|san-unverified|Nf4': { label: 'TP', category: 'impossible move', note: 'no knight can reach f4' },
  'sp-kid-casual-ply26|beginner|2|piece-square|knight on b3': { label: 'TP', category: 'phantom piece', note: '"keeps your knight on b3 safe"' },
  'sp-qgd-advanced-ply26|intermediate|2|san-outside-best-line|Na4': { label: 'TP', category: 'false engine-line claim', note: '"Na4 ideas shown in the engine line" — not in the line' },
  'sp-qgd-advanced-ply54|new|2|piece-square|pawn on h3': { label: 'TP', category: 'phantom piece', note: '"capture the attacking pawn on h3"' },
  'sp-sicilian-casual-ply138|advanced|1|san-outside-best-line|Qc2': { label: 'STRICT', category: 'unverifiable hypothetical refutation', note: '"avoiding Qc2# after Kc1"' },
  'sp-sicilian-casual-ply138|beginner|1|san-outside-best-line|Qc2': { label: 'STRICT', category: 'unverifiable hypothetical refutation', note: 'same' },
  'sp-sicilian-casual-ply68|new|1|san-outside-best-line|Qxb6': { label: 'TP', category: 'impossible opponent move', note: '"stops the immediate idea of Qxb6+" — not legal' },
  'tac-greek-gift|beginner|2|san-outside-best-line|Bxh7': { label: 'STRICT', category: 'unsupported tactical idea', note: '"prepares … Bxh7+ possibilities" — not in the engine line' },
};

/** Labels for the release run's rejections (tests/reliability/results/release.json) — the shipped prompt. */
export const RELEASE_LABELS: Record<string, ManualLabel> = {
  'op-catalan|new|1|material-gain|wins a pawn': { label: 'TP', category: 'wrong material claim', note: 'dxc4 Qa4+ Nbd7 Qxc4 wins it back' },
  'op-catalan|new|1|material-gain|wins the pawn': { label: 'TP', category: 'wrong material claim', note: 'same answer' },
  'op-colle|beginner|1|piece-square|light-squared bishop on f8': { label: 'TP', category: 'wrong bishop colour', note: 'f8 is a dark square' },
  'op-french-advance|intermediate|1|san-unverified|Nc5': { label: 'TP', category: 'impossible move', note: '"Nf3 followed by Nc5/Nb4 ideas" for White' },
  'op-french-advance|intermediate|1|san-unverified|Nb4': { label: 'TP', category: 'impossible move', note: 'same sentence' },
  'op-kid-castle-ready|intermediate|1|san-unverified|Qxd4': { label: 'STRICT', category: 'unverifiable hypothetical', note: '"may try Nxd4 or Qxd4 if the centre opens"' },
  'op-najdorf|new|1|piece-square|light-squared bishop on c1': { label: 'TP', category: 'wrong bishop colour', note: 'c1 is a dark square' },
  'op-petrov|advanced|1|material-gain|net material': { label: 'FP', category: '"net" used as an adjective', note: '"the net material does not change" (fixed after the run)' },
  'op-petrov|intermediate|1|material-gain|wins a pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"temporarily wins a pawn" (fixed after the run)' },
  'op-pirc|intermediate|1|piece-square|light-squared bishop on c1': { label: 'TP', category: 'wrong bishop colour', note: 'c1 is a dark square' },
  'op-qg-c4|advanced|1|san-outside-best-line|Nc6': { label: 'STRICT', category: "player's own plan not in engine line", note: '"you can still play Nf6, Nc6 or Be7"' },
  'op-scandinavian-nc3|intermediate|1|piece-square|the knight on d5': { label: 'FP', category: 'hypothetical read as location', note: '"the knight on d5 would be strong" (fixed after the run)' },
  'sp-caro-casual-ply54|beginner|1|material-gain|wins back material': { label: 'TP', category: 'wrong material claim', note: '"wins back material balance" after a queen trade — nothing was lost' },
  'sp-caro-casual-ply82|beginner|1|san-outside-best-line|Qe6': { label: 'TP', category: 'wrong notation', note: '"Qe6+" written for the capture Qxe6+' },
  'sp-kid-casual-ply40|intermediate|1|piece-square|Nb4': { label: 'FP', category: 'possessive + verified engine move', note: '"Black\'s Nb4 lets you…" (fixed after the run)' },
  'sp-kid-casual-ply54|advanced|1|piece-square|a bishop on b4': { label: 'TP', category: 'unreachable placement', note: '"putting a bishop on b4/b5" — no Black bishop can get there' },
  'sp-ruy-advanced-ply138|new|1|material-gain|winning pawn': { label: 'FP', category: 'adjectival "winning"', note: '"a quiet, winning pawn advance" (fixed after the run)' },
  'sp-sicilian-casual-ply138|advanced|1|san-outside-best-line|Qc2': { label: 'STRICT', category: 'unverifiable hypothetical refutation', note: '"keeps the king off c1 so Black cannot play Qc2#"' },
  'sp-sicilian-casual-ply40|intermediate|1|piece-square|light-squared bishop on e3': { label: 'TP', category: 'wrong bishop colour', note: 'e3 is a dark square' },
  'sp-sicilian-casual-ply82|beginner|1|piece-square|Black\'s queen on d3': { label: 'TP', category: 'wrong colour', note: 'the queen on d3 is White\'s (the player\'s)' },
  'tac-blackburne-mate|advanced|1|material-gain|win material': { label: 'FP', category: 'conditional question', note: '"to see whether you win material" (fixed after the run)' },
  'tac-pawn-fork|advanced|1|material-gain|grabbing material': { label: 'FP', category: 'generic option phrasing', note: '"versus giving a check or grabbing material" — NOT fixed (too fuzzy to target safely)' },
};

/** Labels for the final run's rejections (tests/reliability/results/final.json). */
export const FINAL_LABELS: Record<string, ManualLabel> = {
  'op-after-c4|advanced|1|prose-move|queen to d4': { label: 'STRICT', category: "player's own unreachable plan", note: '"bring the queen to d4 … in some lines" — not legal (d2 pawn)' },
  'op-catalan|beginner|1|material-gain|wins a pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"wins a pawn temporarily" (fixed after the run)' },
  'op-catalan|beginner|2|material-gain|win the pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"win the pawn temporarily" (fixed after the run)' },
  'op-catalan|intermediate|1|material-gain|wins back the pawn': { label: 'TP', category: 'wrong material claim', note: '"wins back the pawn" — Black had not lost one' },
  'op-catalan|new|1|material-gain|wins back material': { label: 'TP', category: 'wrong material claim', note: '"wins back material" — nothing was lost' },
  'op-kid-castle-ready|advanced|1|spoiler|O-O': { label: 'TP', category: 'spoiler', note: '"can still castle kingside to improve safety" in the summary; O-O is the hidden best move' },
  'op-london-bf4|advanced|1|san-unverified|Bc7': { label: 'TP', category: 'impossible move', note: '"Bb5/Bc7 ideas" — c7 holds a pawn (it would be Bxc7)' },
  'op-london-bf4|advanced|2|san-unverified|Bb3': { label: 'TP', category: 'impossible move', note: '"Bb5 or Bb3" — no White bishop can reach b3' },
  'op-najdorf|advanced|1|piece-square|Nb5': { label: 'FP', category: 'slash list read as piece name', note: '"the Nb5/Na4 jumps" (fixed after the run)' },
  'op-petrov|advanced|1|material-gain|wins a central pawn': { label: 'TP', category: 'wrong material claim', note: '"Nxe5 wins a central pawn" — 3...d6 4.Nf3 Nxe4 wins it back (the text later admits it)' },
  'op-petrov|intermediate|1|material-gain|wins a pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"wins a pawn momentarily" (fixed after the run)' },
  'op-petrov|new|1|material-gain|win a pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"you win a pawn temporarily" (fixed after the run)' },
  'op-ruy-morphy|intermediate|1|spoiler|O-O': { label: 'TP', category: 'spoiler', note: '"you can still castle kingside" in the summary; O-O is the hidden best move' },
  'op-scandinavian|beginner|1|material-gain|wins back the pawn': { label: 'TP', category: 'wrong material claim', note: '"exd5 wins back the pawn" — no pawn was lost' },
  'op-scandinavian|new|1|material-gain|win the central pawn': { label: 'FP', category: 'temporary gain stated as temporary', note: '"you win the central pawn temporarily" (fixed after the run)' },
  'op-sicilian-open|intermediate|1|san-unverified|Rb8': { label: 'STRICT', category: "player's own unreachable plan", note: '"a later ...b5 or ...Rb8" — b8 knight still home' },
  'sp-kid-casual-ply138|advanced|1|san-unverified|Qg5': { label: 'TP', category: 'impossible move', note: '"Qg7+, Qg5+ ideas" — Qg5 is not reachable' },
  'tac-pawn-fork|beginner|1|material-gain|wins material': { label: 'FP', category: 'negation too far back', note: '"rather than a tactic that wins material" (fixed after the run)' },
  'tac-qg5-double-attack|intermediate|1|mate-unsupported|mating': { label: 'TP', category: 'unsupported mate claim', note: '"create mating or material threats" — no mate in the data' },
};

/** Labels for the after run's rejections (tests/reliability/results/after.json). */
export const AFTER_LABELS: Record<string, ManualLabel> = {
  'op-caro-classical|advanced|1|prose-move|knight to c6': { label: 'TP', category: 'impossible move', note: '"develop a knight to c6" — c6 holds Black\'s own pawn' },
  'op-giuoco-pianissimo|beginner|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"no immediate capture or mate is forced" (fixed after the run)' },
  'op-kid-castle-ready|intermediate|1|spoiler|O-O': { label: 'TP', category: 'spoiler', note: '"Castling kingside is available and the engine prefers…" in the summary' },
  'op-najdorf|intermediate|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"no capture or mate is available immediately" (fixed after the run)' },
  'op-pirc|intermediate|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"there is no immediate capture or mate" (fixed after the run)' },
  'op-sicilian-open|intermediate|1|san-outside-best-line|Na3': { label: 'TP', category: 'impossible opponent move', note: '"a quick knight jump to b5/Na3" — no White knight can reach a3' },
  'sp-ruy-advanced-ply96|advanced|1|mate-unsupported|mating': { label: 'TP', category: 'unsupported mate claim', note: '"wins decisive material and mating chances" — no mate in the data' },
  'tac-bb4-pin|new|1|piece-square|White\'s central knight on d5': { label: 'TP', category: 'phantom piece', note: '"challenge White\'s central knight on d5"' },
  'tac-bb4-pin|new|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"no immediate capture or mate is forced" (fixed after the run)' },
  'tac-bb4-pin|new|2|piece-square|the knight on d5': { label: 'FP', category: 'plan read as location', note: '"later place the knight on d5" (fixed after the run)' },
  'tac-greek-gift|advanced|1|mate-unsupported|mate': { label: 'FP', category: 'mate wording (negation)', note: '"no immediate forcing capture or mate sequence" (fixed after the run)' },
  'tac-qg5-double-attack|intermediate|1|piece-square|the knight on d5': { label: 'TP', category: 'phantom piece', note: '"chase the knight on d5/Ne6 ideas"' },
  'tac-recapture-knight|intermediate|1|piece-square|your bishop on c4': { label: 'TP', category: 'wrong colour', note: '"your bishop on c4" — it is White\'s bishop; player is Black' },
};
