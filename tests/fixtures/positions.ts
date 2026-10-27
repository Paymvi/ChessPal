// Deterministic positions used to validate the rules layer, the fact
// extractor, the tutor pipeline and (in engine-positions.test.ts) real
// Stockfish. Each entry documents what must be true about it.

export interface TestPosition {
  fen: string;
  description: string;
  /** Moves (UCI) Stockfish must choose as best in this position. */
  engineBestIn?: string[];
  /** Expected mate distance for the side to move, if a forced mate exists. */
  mateIn?: number;
  /** Expected sign of the evaluation for the side to move. */
  evalSign?: 'positive' | 'negative' | 'equal';
}

export const TEST_POSITIONS = {
  hangingKnight: {
    fen: 'r1bqkb1r/pppp1ppp/5n2/4n3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4',
    description: 'Black knight on e5 is undefended and attacked by the f3 knight.',
    engineBestIn: ['f3e5'],
    evalSign: 'positive',
  },
  fork: {
    fen: 'r3k3/8/8/1N6/8/8/7P/4K3 w q - 0 1',
    description: 'Winning tactic: Nc7+ forks the king on e8 and the rook on a8 (the h-pawn makes the ending winning).',
    engineBestIn: ['b5c7'],
    evalSign: 'positive',
  },
  pin: {
    fen: 'rnbqk1nr/pppp1ppp/8/4p3/1b2P3/2NP4/PPP2PPP/R1BQKBNR w KQkq - 1 3',
    description: 'The black bishop on b4 pins the c3 knight to the white king (the knight has no legal moves).',
    evalSign: 'equal',
  },
  mateInOne: {
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    description: "Scholar's mate: Qxf7# is available.",
    engineBestIn: ['h5f7'],
    mateIn: 1,
  },
  backRankMate: {
    fen: '6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1',
    description: 'Back-rank mate: Rd8# (Re8# also mates).',
    engineBestIn: ['d1d8', 'e1e8'],
    mateIn: 1,
  },
  mateThreat: {
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4',
    description: 'Black to move faces the Qxf7# threat, but Nxh5 simply wins the queen.',
    engineBestIn: ['f6h5'],
    evalSign: 'positive',
  },
  losingMove: {
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
    description: 'After 1.f3 e5 2.g4, Black has Qh4# (White just blundered).',
    engineBestIn: ['d8h4'],
    mateIn: 1,
  },
  quietPositional: {
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    description: 'After 1.e4 e5 there is no tactic; best moves are developing (Nf3, Nc3, Bc4, d4).',
    engineBestIn: ['g1f3', 'b1c3', 'f1c4', 'd2d4'],
    evalSign: 'equal',
  },
  equal: {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    description: 'Starting position.',
    evalSign: 'equal',
  },
  castlingAvailable: {
    fen: 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 6 8',
    description: 'Both castling moves are legal for White.',
  },
  enPassant: {
    fen: 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
    description: 'exd6 en passant is legal.',
  },
  promotion: {
    fen: '7k/P7/8/8/8/8/8/4K3 w - - 0 1',
    description: 'Promotion is available (a8=Q+, underpromotions legal). Several moves mate in the same number, so only the forced win is asserted.',
    evalSign: 'positive',
  },
} satisfies Record<string, TestPosition>;
