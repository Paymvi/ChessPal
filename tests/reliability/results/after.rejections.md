# Rejections in "after" (re-validated with the current fact checker)

## op-caro-classical · advanced · attempt 1
FEN `rn1qkbnr/pp2pppp/2p3b1/8/3P4/6N1/PPP2PPP/R1BQKBNR w KQkq - 3 6` · moves: e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 · best h4 · last move best
Recorded failures: [prose-move] opponentIdea describes "knight to c6", which is not a legal move in any position under discussion
Current validator: [prose-move] opponentIdea describes "knight to c6", which is not a legal move in any position under discussion
- **opponentIdea**: Black is keeping the bishop pair active (the bishop on g6) and may continue with ...e6 or develop a knight to c6 or f6 to challenge your centre and complete development.

## op-giuoco-pianissimo · beginner · attempt 1
FEN `r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R w KQkq - 0 6` · moves: e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 · best O-O · last move best
Recorded failures: [mate-unsupported] caveat talks about checkmate, but no mate exists in the verified data
Current validator: PASS
- **caveat**: This is a quiet, long-term improvement rather than a tactical shot; no immediate capture or mate is forced.

## op-kid-castle-ready · intermediate · attempt 1
FEN `rnbqk2r/ppp1ppbp/3p1np1/8/2PPP3/2N2N2/PP3PPP/R1BQKB1R b KQkq - 1 5` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 · best O-O · last move best
Recorded failures: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
Current validator: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
- **summary**: You are in an opening position where both sides have most pieces on; your king is still in the centre on e8 and you have two minor pieces undeveloped. Your opponent has strong central pawns on d4 and e4 and knights developed to c3 and f3. Castling kingside is available and the engine prefers a quiet, positional choice.

## op-najdorf · intermediate · attempt 1
FEN `rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 · best Bg5 · last move best
Recorded failures: [mate-unsupported] caveat talks about checkmate, but no mate exists in the verified data
Current validator: PASS
- **caveat**: This is a long-term positional idea rather than a forcing tactic; no capture or mate is available immediately.

## op-pirc · intermediate · attempt 1
FEN `rnbqkb1r/ppp1pp1p/3p1np1/8/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq - 0 4` · moves: e4 d6 d4 Nf6 Nc3 g6 · best Be3 · last move best
Recorded failures: [mate-unsupported] caveat talks about checkmate, but no mate exists in the verified data
Current validator: PASS
- **caveat**: This is a quiet, positional choice rather than a forcing tactic; there is no immediate capture or mate.

## op-sicilian-open · intermediate · attempt 1
FEN `rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq - 2 5` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 · best a6 · last move best
Recorded failures: [san-outside-best-line] bestMoveExplanation mentions "Na3", which is not part of the engine's recommended line or candidates
Current validator: [san-outside-best-line] bestMoveExplanation mentions "Na3", which is not part of the engine's recommended line or candidates
- **bestMoveExplanation**: Play a6. This pawn move is a quiet, positional choice that stops White ideas of Nb5 or a quick knight jump to b5/Na3 and prepares to expand on the queenside; most importantly it gives more scope to your rook on a8 by preparing eventual a-file activity and prevents opponent pieces from harassing your queenside. The engine prefers this calm developing pawn push rather than an immediate piece sortie.

## sp-ruy-advanced-ply96 · advanced · attempt 1
FEN `1r5k/2pq1r2/5b2/5Qp1/1P6/7P/1B3PP1/4R1K1 w - - 0 49` · moves: e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 bxc6 O-O Qf6 d4 exd4 Bg5 Qd6 Bh4 c5 Na3 Ne7 Nc4 Qh6 Bg3 Qe6 Qd3 a5 b3 Nc6 Rfe1 Nb4 Qd1 Be7 a3 Na6 c3 d6 cxd4 O-O Nxa5 Bd7 d5 Qg4 Qd2 Qh5 Nc6 Rfe8 b4 Bxc6 dxc6 cxb4 axb4 Qb5 Rab1 Bf6 h3 h6 Bh4 g5 Bg3 Nb8 e5 dxe5 Nd4 Qd5 Qc3 Rf8 Nf5 Qxc6 Qb2 Qe6 Nxh6+ Kg7 Bxe5 Nd7 Bd4 Qd6 Nf5+ Kh7 Qc2 Qa6 Ra1 Qc8 Nd6+ Kg7 Nf5+ Kh7 Rad1 Rb8 Nd6+ Kh8 Qf5 Qa6 Bb2 Qc6 Nxf7+ Rxf7 Rxd7 Qxd7 · best Bxf6+ · last move best
Recorded failures: [mate-unsupported] bestMoveExplanation talks about checkmate, but no mate exists in the verified data
Current validator: [mate-unsupported] bestMoveExplanation talks about checkmate, but no mate exists in the verified data
- **bestMoveExplanation**: Bxf6+ is a forcing capture that opens Black's king and wins decisive material and mating chances. By capturing the bishop on f6 with check you force Kg8, then Qxg5+ follows (removing a defender and attacking g5); after Rg7 you can play Bxg7 Qxg7 Qd5+ (engine line) or the main line Bxf6+ Kg8 Qxg5+ Rg7 Bxg7 Qxg7, leaving you with overwhelming material and continued checks against the exposed king. The sequence wins material and maintains decisive king attacks.

## tac-bb4-pin · new · attempt 1
FEN `rnbqk1nr/pppp1ppp/8/4p3/1b2P3/2NP4/PPP2PPP/R1BQKBNR b KQkq - 0 3` · moves: e4 e5 Nc3 Bb4 d3 · best Nf6 · last move good
Recorded failures: [piece-square] bestMoveExplanation refers to a White knight on d5, but there is none | [mate-unsupported] caveat talks about checkmate, but no mate exists in the verified data
Current validator: [piece-square] bestMoveExplanation refers to a White knight on d5, but there is none
- **bestMoveExplanation**: Play Nf6. This move develops the knight from g8 for the first time, controls the central squares e4 and d5, and brings the rook on h8 into better scope. The engine line shows Nf6, then after Ne2 and Ba5 you can castle kingside and later challenge White's central knight on d5. There is no tactic here; this is a quiet, positional developing move.
- **caveat**: This is a calm developing move, not a tactic; no immediate capture or mate is forced.

## tac-bb4-pin · new · attempt 2
FEN `rnbqk1nr/pppp1ppp/8/4p3/1b2P3/2NP4/PPP2PPP/R1BQKBNR b KQkq - 0 3` · moves: e4 e5 Nc3 Bb4 d3 · best Nf6 · last move good
Recorded failures: [piece-square] bestMoveExplanation refers to a knight on d5, but there is none
Current validator: PASS
- **bestMoveExplanation**: Play Nf6. It develops the knight from g8 for the first time, controls the central squares e4 and d5, gives more scope to your rook on h8, attacks the pawn on e4, and helps protect your pawns on d7 and h7. The engine line shows Nf6, then after Ne2 and Ba5 you can continue calmly (for example castle) and later place the knight on d5 to increase your central presence. There is no tactic here; this is a quiet, positional developing move.

## tac-greek-gift · advanced · attempt 1
FEN `rnbq1rk1/pppnbppp/4p3/3pP3/3P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 5 7` · moves: e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 Nf3 Be7 Bd3 O-O · best h4 · last move good
Recorded failures: [mate-unsupported] caveat talks about checkmate, but no mate exists in the verified data
Current validator: PASS
- **caveat**: Stockfish's choice is positional rather than tactical; there is no immediate forcing capture or mate sequence in the verified lines.

## tac-qg5-double-attack · intermediate · attempt 1
FEN `r1b1kbnr/pppp1ppp/8/4N1q1/2BnP3/8/PPPP1PPP/RNBQK2R w KQkq - 1 5` · moves: e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 · best O-O · last move inaccuracy
Recorded failures: [piece-square] bestMoveExplanation refers to a knight on d5, but there is none
Current validator: [piece-square] bestMoveExplanation refers to a knight on d5, but there is none
- **bestMoveExplanation**: The engine’s top choice is O-O (castle kingside). Castling moves your king to safety, brings the rook to f1 where it helps the centre and the e-file, and immediately protects your pawns on f2, g2 and h2 as well as the rook on f1. In the engine line Black replies Qxe5 (winning back the e5-knight), then you play c3 to chase the knight on d5/Ne6 ideas and follow with d4 in time; overall castling reduces tactical risk to your king and improves coordination between your queen on d1 and the rook on f1 so you can meet the queen’s threats and complete development.

## tac-recapture-knight · intermediate · attempt 1
FEN `r1bqk1nr/pppp1ppp/2n5/2b1N3/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 0 4` · moves: e4 e5 Nf3 Nc6 Bc4 Bc5 Nxe5 · best Nxe5 · last move excellent
Recorded failures: [piece-square] guidance refers to a Black bishop on c4, but there is none
Current validator: [piece-square] guidance refers to a Black bishop on c4, but there is none
- **guidance**: Look at the central and kingside area around the e- and f-files. The white knight that moved to e5 is currently unprotected; also note your bishop on c4 is being eyed by that knight. Check whether you can win material by resolving the tension in the centre and whether any checks or captures are forcing.
