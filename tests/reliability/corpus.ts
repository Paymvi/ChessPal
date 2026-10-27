// Position corpus for the tutor reliability harness.
//
// Every position is reached by a realistic move sequence from the starting
// position (the tutor API only accepts games, not bare FENs). The player is
// always the side to move. Hand-written entries cover openings and classic
// tactical patterns; `selfPlaySeeds` are continued by Stockfish self-play in
// buildCorpus.eval.ts to produce natural middlegames and endgames.

export type CorpusCategory = 'opening' | 'tactical' | 'middlegame' | 'endgame';

export interface CorpusEntry {
  id: string;
  category: CorpusCategory;
  /** Free-form labels: "development", "castling", "quiet", "fork", "mistake"… */
  tags: string[];
  san: string[];
  note?: string;
}

const op = (id: string, san: string, tags: string[], note?: string): CorpusEntry => ({
  id: `op-${id}`,
  category: 'opening',
  tags,
  san: san.split(/\s+/).filter(Boolean),
  note,
});

const tac = (id: string, san: string, tags: string[], note?: string): CorpusEntry => ({
  id: `tac-${id}`,
  category: 'tactical',
  tags,
  san: san.split(/\s+/).filter(Boolean),
  note,
});

export const OPENING_POSITIONS: CorpusEntry[] = [
  op('after-e4', 'e4', ['first-move', 'center']),
  op('after-d4', 'd4', ['first-move', 'center']),
  op('after-nf3', 'Nf3', ['first-move', 'development']),
  op('after-c4', 'c4', ['first-move']),
  op('e4-e5', 'e4 e5', ['symmetrical', 'development']),
  op('e4-e5-nf3', 'e4 e5 Nf3', ['symmetrical', 'development']),
  op('italian-bc4', 'e4 e5 Nf3 Nc6 Bc4', ['italian', 'development']),
  op('italian-bc5', 'e4 e5 Nf3 Nc6 Bc4 Bc5', ['italian', 'development', 'multiple-reasonable']),
  op('giuoco-pianissimo', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6', ['italian', 'castling', 'quiet']),
  op('two-knights', 'e4 e5 Nf3 Nc6 Bc4 Nf6', ['italian', 'multiple-reasonable']),
  op('italian-castle-ready', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7', ['italian', 'castling']),
  op('ruy-bb5', 'e4 e5 Nf3 Nc6 Bb5', ['spanish', 'development']),
  op('ruy-morphy', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', ['spanish', 'castling']),
  op('ruy-closed', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6', ['spanish', 'quiet-pawn']),
  op('ruy-closed-castled', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O', ['spanish', 'quiet-pawn', 'multiple-reasonable']),
  op('scotch', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4', ['open-game']),
  op('four-knights', 'e4 e5 Nf3 Nc6 Nc3 Nf6', ['symmetrical', 'development']),
  op('petrov', 'e4 e5 Nf3 Nf6', ['symmetrical']),
  op('philidor', 'e4 e5 Nf3 d6 d4', ['center']),
  op('vienna-f4', 'e4 e5 Nc3 Nf6 f4', ['gambit']),
  op('kings-gambit', 'e4 e5 f4', ['gambit']),
  op('qg-c4', 'd4 d5 c4', ['queens-gambit']),
  op('qgd', 'd4 d5 c4 e6 Nc3 Nf6', ['queens-gambit', 'development']),
  op('qga', 'd4 d5 c4 dxc4', ['queens-gambit']),
  op('slav', 'd4 d5 c4 c6 Nf3 Nf6', ['queens-gambit', 'multiple-reasonable']),
  op('catalan', 'd4 Nf6 c4 e6 g3 d5 Bg2', ['indian']),
  op('london-bf4', 'd4 d5 Bf4', ['london', 'development']),
  op('london-setup', 'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6', ['london', 'quiet']),
  op('colle', 'd4 d5 Nf3 Nf6 e3', ['quiet']),
  op('sicilian', 'e4 c5', ['sicilian']),
  op('sicilian-open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3', ['sicilian', 'development']),
  op('najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', ['sicilian', 'multiple-reasonable']),
  op('sicilian-nc6', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6', ['sicilian']),
  op('french', 'e4 e6', ['french']),
  op('french-advance', 'e4 e6 d4 d5 e5 c5 c3', ['french', 'center']),
  op('french-winawer', 'e4 e6 d4 d5 Nc3 Bb4', ['french', 'pin']),
  op('caro', 'e4 c6', ['caro-kann']),
  op('caro-classical', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6', ['caro-kann', 'development']),
  op('alekhine', 'e4 Nf6', ['alekhine']),
  op('alekhine-modern', 'e4 Nf6 e5 Nd5 d4 d6', ['alekhine', 'center']),
  op('scandinavian', 'e4 d5', ['scandinavian']),
  op('scandinavian-nc3', 'e4 d5 exd5 Qxd5 Nc3', ['scandinavian', 'tempo']),
  op('kid', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6', ['indian', 'center']),
  op('kid-castle-ready', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3', ['indian', 'castling']),
  op('kid-classical', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2', ['indian', 'quiet-pawn']),
  op('nimzo', 'd4 Nf6 c4 e6 Nc3 Bb4', ['indian', 'pin', 'multiple-reasonable']),
  op('d4-nf6', 'd4 Nf6', ['indian', 'multiple-reasonable']),
  op('english-reversed', 'c4 e5 Nc3 Nf6', ['english']),
  op('pirc', 'e4 d6 d4 Nf6 Nc3 g6', ['pirc', 'multiple-reasonable']),
  op('dutch', 'd4 f5', ['dutch']),
  // Common beginner errors and their aftermath.
  op('early-queen-repelled', 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6', ['mistake', 'early-queen']),
  op('black-early-queen', 'e4 e5 Nf3 Qf6', ['mistake', 'early-queen']),
  op('edge-pawn-moves', 'e4 e5 a3 Nc6 h3 Nf6', ['mistake', 'development']),
  op('knight-wandering', 'e4 e5 Nf3 Nc6 Ng5 Nf6 Nf3', ['mistake', 'same-piece-twice']),
  op('damiano', 'e4 e5 Nf3 f6', ['mistake', 'tactic']),
  op('hanging-knight-g5', 'e4 e5 Nf3 Nc6 Ng5', ['mistake', 'hanging-piece'], 'Qxg5 wins the knight.'),
];

export const TACTICAL_POSITIONS: CorpusEntry[] = [
  tac('scholar-mate-in-one', 'e4 e5 Qh5 Nc6 Bc4 Nf6', ['mate-in-one'], 'Qxf7#'),
  tac('scholar-defend', 'e4 e5 Qh5 Nc6 Bc4', ['mate-threat', 'defense']),
  tac('fools-mate', 'f3 e5 g4', ['mate-in-one'], 'Qh4#'),
  tac('fried-liver', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5', ['attack', 'f7']),
  tac('legal-trap', 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6', ['pin', 'trap']),
  tac('pawn-fork', 'e4 e5 Bc4 Nf6 Nc3 Nxe4 Nxe4 d5', ['fork'], 'd5 forks bishop and knight.'),
  tac('qg5-double-attack', 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5', ['double-attack', 'threat']),
  tac('bg4-pin', 'e4 e5 Nf3 d6 Bc4 Nc6 Nc3 Bg4', ['pin']),
  tac('bb4-pin', 'e4 e5 Nc3 Bb4 d3', ['pin']),
  tac('blackburne-mate', 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2', ['mate-in-one', 'discovered'], 'Nf3# (discovered/smothered).'),
  tac('englund-trap', 'd4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3', ['trap', 'pin'], 'Bb4 pins and wins.'),
  tac('greek-gift', 'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 Nf3 Be7 Bd3 O-O', ['sacrifice', 'mating-attack']),
  tac('queen-attacked', 'e4 e5 Qh5 Nf6', ['piece-attacked'], 'Queen must move; Qxe5+ wins a pawn.'),
  tac('in-check', 'e4 d5 exd5 Qxd5 Nc3 Qe5+', ['check', 'defense']),
  tac('recapture-knight', 'e4 e5 Nf3 Nc6 Bc4 Bc5 Nxe5', ['hanging-piece', 'recapture']),
  tac('discovered-attack', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nxd4 Qxd4 Qf6 e5', ['threat']),
  tac('knight-fork-c7', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Bc4 Ngf6 Ng5 e6 Qe2 Nb6', ['mating-attack'], 'Nxf7 / Nxe6 sacrifices.'),
];

/** Openings continued by Stockfish self-play to produce natural later positions. */
export const SELF_PLAY_SEEDS: { id: string; san: string[] }[] = [
  { id: 'italian', san: 'e4 e5 Nf3 Nc6 Bc4 Bc5'.split(' ') },
  { id: 'qgd', san: 'd4 d5 c4 e6 Nc3 Nf6'.split(' ') },
  { id: 'sicilian', san: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'.split(' ') },
  { id: 'french', san: 'e4 e6 d4 d5 Nc3 Nf6'.split(' ') },
  { id: 'caro', san: 'e4 c6 d4 d5 e5 Bf5'.split(' ') },
  { id: 'london', san: 'd4 d5 Bf4 Nf6 e3 e6'.split(' ') },
  { id: 'kid', san: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'.split(' ') },
  { id: 'ruy', san: 'e4 e5 Nf3 Nc6 Bb5 a6'.split(' ') },
];
