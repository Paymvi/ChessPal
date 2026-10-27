# Rejections in "release" (re-validated with the current fact checker)

## op-catalan · new · attempt 1
FEN `rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq - 1 4` · moves: d4 Nf6 c4 e6 g3 d5 Bg2 · best dxc4 · last move best
Recorded failures: [material-gain] guidance says the move "wins a pawn", but along the engine's line you net no material | [material-gain] bestMoveExplanation says the move "wins the pawn", but along the engine's line you net no material
Current validator: [material-gain] guidance says the move "wins a pawn", but along the engine's line you net no material | [material-gain] bestMoveExplanation says the move "wins the pawn", but along the engine's line you net no material
- **guidance**: Play dxc4. It captures the pawn on c4 and wins a pawn from White.
- **bestMoveExplanation**: Play dxc4: your pawn on d5 moves to c4 and captures White's pawn on c4. The engine line shows this is forcing: after dxc4 White checks with Qa4+, you can block with Nbd7, White may take back with Qxc4, and then you can play e5 to strike at the center. The move both wins the pawn on c4 and gives your queen on d8 more scope while leading to a short tactical sequence.

## op-colle · beginner · attempt 1
FEN `rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4PN2/PPP2PPP/RNBQKB1R b KQkq - 0 3` · moves: d4 d5 Nf3 Nf6 e3 · best e6 · last move best
Recorded failures: [piece-square] bestMoveExplanation calls the bishop on f8 light-squared, but f8 is a dark square
Current validator: [piece-square] bestMoveExplanation calls the bishop on f8 light-squared, but f8 is a dark square
- **bestMoveExplanation**: Play e6. It opens the diagonal for your light-squared bishop on f8 and gives more scope to your queen on d8 while also protecting the pawn on d5. The engine’s line shows quiet developing play (e6, then after b3 and c5 the centre exchanges), so this is a positional, non-forcing move that improves your pieces and keeps the centre solid.

## op-french-advance · intermediate · attempt 1
FEN `rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/2P5/PP3PPP/RNBQKBNR b KQkq - 0 4` · moves: e4 e6 d4 d5 e5 c5 c3 · best Qb6 · last move best
Recorded failures: [san-unverified] opponentIdea mentions "Nc5", which is not a legal move or part of the verified engine lines | [san-unverified] opponentIdea mentions "Nb4", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] opponentIdea mentions "Nc5", which is not a legal move or part of the verified engine lines | [san-unverified] opponentIdea mentions "Nb4", which is not a legal move or part of the verified engine lines
- **opponentIdea**: White can try to exploit the b2 square or jump a knight into the queenside (for example aiming for Nf3 followed by Nc5/Nb4 ideas) to create pressure on your queenside pawns.

## op-kid-castle-ready · intermediate · attempt 1
FEN `rnbqk2r/ppp1ppbp/3p1np1/8/2PPP3/2N2N2/PP3PPP/R1BQKB1R b KQkq - 1 5` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 · best O-O · last move best
Recorded failures: [san-unverified] opponentIdea mentions "Qxd4", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] opponentIdea mentions "Qxd4", which is not a legal move or part of the verified engine lines
- **opponentIdea**: White aims to use central pawns and knights to press d5/d4 and may try tactics like Nxd4 or Qxd4 if the centre opens; they also can finish development with Be2 or Be3 and castle.

## op-najdorf · new · attempt 1
FEN `rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 · best Bg5 · last move best
Recorded failures: [piece-square] summary calls the bishop on c1 light-squared, but c1 is a dark square
Current validator: [piece-square] summary calls the bishop on c1 light-squared, but c1 is a dark square
- **summary**: You have equal material and a small lead in space. Your knights are active on c3 and d4, but your light-squared bishop on c1 has not moved yet. The main feature is that you can finish developing that bishop and put pressure on Black's knight on f6.

## op-petrov · advanced · attempt 1
FEN `rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3` · moves: e4 e5 Nf3 Nf6 · best Nxe5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "net material", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Nxe5 captures Black’s pawn on e5 and places your knight on the strong central square e5. The sequence shown by the engine is forcing: after Nxe5 d6 Nf3 Nxe4 d4 d5 (exchange sequence), the net material does not change but your knight and queen gain scope and your pieces exert pressure on Black’s d7 and f7 pawns. This grabs central space immediately and creates concrete threats that justify the temporary piece activity and small tactical sequence.

## op-petrov · intermediate · attempt 1
FEN `rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3` · moves: e4 e5 Nf3 Nf6 · best Nxe5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins a pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: The engine's best move is Nxe5. It captures Black's pawn on e5 with your knight, placing that knight on a strong central square and increasing pressure along the d1–h5 diagonal so your queen on d1 has more scope. The sequence is forcing: after Nxe5 d6, your knight retreats to f3; if Black captures on e4 later, you can counter with d4 and open the center to regain balance. The capture temporarily wins a pawn but the engine line shows the exchanges leave material level overall while giving you better central presence and targets on d7 and f7.

## op-pirc · intermediate · attempt 1
FEN `rnbqkb1r/ppp1pp1p/3p1np1/8/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq - 0 4` · moves: e4 d6 d4 Nf6 Nc3 g6 · best Be3 · last move best
Recorded failures: [piece-square] guidance calls the bishop on c1 light-squared, but c1 is a dark square
Current validator: [piece-square] guidance calls the bishop on c1 light-squared, but c1 is a dark square
- **guidance**: Look at the light-squared bishop on c1 and ask how to activate it while keeping your centre intact and preparing to castle. Also check the kingside: will you castle soon or keep the centre closed? Watch Black's fianchetto setup (the bishop on g7 and castling) and how that influences your bishop deployment.

## op-qg-c4 · advanced · attempt 1
FEN `rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2` · moves: d4 d5 c4 · best e6 · last move excellent
Recorded failures: [san-outside-best-line] bestMoveExplanation mentions "Nc6", which is not part of the engine's recommended line or candidates
Current validator: [san-outside-best-line] bestMoveExplanation mentions "Nc6", which is not part of the engine's recommended line or candidates
- **bestMoveExplanation**: Play e6 to shore up the d5 pawn and free the dark-squared bishop on f8 and give more scope to the queen on d8. It is a quiet developing move that solidifies your centre, keeps flexibility (you can still play Nf6, Nc6 or Be7), and avoids committing to an early capture on c4 which could open lines favoring White.

## op-scandinavian-nc3 · intermediate · attempt 1
FEN `rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 3` · moves: e4 d5 exd5 Qxd5 Nc3 · best Qd8 · last move best
Recorded failures: [piece-square] opponentIdea refers to a knight on d5, but there is none
Current validator: PASS
- **opponentIdea**: White is threatening Nxd5, which would attack your queen on d5 while the knight on d5 would be strong and your queen is currently undefended.

## sp-caro-casual-ply54 · beginner · attempt 1
FEN `7r/pp1k4/2p1pR1n/1PbpP3/3N2q1/3P2Pp/P2BQ2P/7K w - - 3 28` · moves: e4 c6 d4 d5 e5 Bf5 Bd3 Qc8 Nf3 Bxd3 cxd3 Na6 Nc3 Nc7 Ne2 Ne6 b4 h5 Rb1 Qd7 Nh4 g5 Nf5 h4 Ne3 f6 O-O fxe5 dxe5 h3 f4 Nxf4 g3 Nxe2+ Qxe2 e6 Nc2 Qg7 Nd4 Qg6 Bxg5 Kd7 Bd2 Be7 Kh1 Rf8 Rxf8 Bxf8 Rf1 Nh6 b5 Bc5 Rf6 Qg4 · best Qxg4 · last move good
Recorded failures: [material-gain] bestMoveExplanation says the move "wins back material", but along the engine's line you net no material
Current validator: [material-gain] bestMoveExplanation says the move "wins back material", but along the engine's line you net no material
- **bestMoveExplanation**: Qxg4 captures Black's queen on g4 and forces a short tactical sequence: after Qxg4 Black captures back Nxg4, then Rf7+ follows, checking the king and gaining activity. The sequence wins back material balance while removing Black's strong queen, controls key central squares (e4), and reduces the threats against your knight and g3 pawn. This is a forcing capture that simplifies into an equal but safer position.

## sp-caro-casual-ply82 · beginner · attempt 1
FEN `4Q3/1pk5/4p3/p1bpP3/1p2q3/6P1/P4N1P/6K1 w - - 2 42` · moves: e4 c6 d4 d5 e5 Bf5 Bd3 Qc8 Nf3 Bxd3 cxd3 Na6 Nc3 Nc7 Ne2 Ne6 b4 h5 Rb1 Qd7 Nh4 g5 Nf5 h4 Ne3 f6 O-O fxe5 dxe5 h3 f4 Nxf4 g3 Nxe2+ Qxe2 e6 Nc2 Qg7 Nd4 Qg6 Bxg5 Kd7 Bd2 Be7 Kh1 Rf8 Rxf8 Bxf8 Rf1 Nh6 b5 Bc5 Rf6 Qg4 Nf3 Qh5 Be3 Be7 Rxh6 Rxh6 Bxh6 Qxh6 Ng1 cxb5 Qc2 Qh5 Qf2 Qd1 Qe3 b4 Qf2 Qxd3 Nxh3 Kc6 Qf7 Qe4+ Kg1 Bc5+ Nf2 a5 Qe8+ Kc7 · best Qf7+ · last move inaccuracy
Recorded failures: [san-outside-best-line] bestMoveExplanation mentions "Qe6", which is not part of the engine's recommended line or candidates
Current validator: [san-outside-best-line] bestMoveExplanation mentions "Qe6", which is not part of the engine's recommended line or candidates
- **bestMoveExplanation**: Qf7+ gives an immediate check, forcing Black’s king to b6 in the engine line. After Kb6 you play Qxe6+ winning the pawn on e6; the sequence continues Qe6+ Ka7 Qf6 ... which recovers material and protects your knight on f2. The move is forcing (a check leading to a capture) and also attacks the pawn on e6 while improving your queen’s activity.

## sp-kid-casual-ply40 · intermediate · attempt 1
FEN `2r1r1k1/1p1b2bp/1qp1pnp1/p7/P1p1P3/1PN2B1P/4NPP1/1Q1R1RK1 w - - 0 21` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 Nbd7 h3 Nb6 Be3 O-O Be2 c6 a4 a5 O-O Be6 d5 Bc8 Nd4 Bd7 b3 Re8 Qd3 e6 Bf3 Rc8 dxe6 fxe6 Nde2 d5 Rad1 dxc4 Qb1 Qc7 Bxb6 Qxb6 · best e5 · last move good
Recorded failures: [piece-square] bestMoveExplanation refers to "Nb4", but there is no such piece on that square
Current validator: PASS
- **bestMoveExplanation**: Play e5. It advances your e-pawn to the central square e5, immediately attacking the knight on f6 and opening more scope for your queen on b1 and your bishop on f3. The engine's line is e5 Nd5 bxc4 Qxb1 Rxb1 Nb4 — after these forced moves you regain material (the engine line nets you one pawn) and your pieces become active on open files and central squares. The sequence is forcing: Black must move the knight, you capture on c4, exchanges on b1 follow, and Black's Nb4 lets you seize the initiative on the light squares and recoup material.

## sp-kid-casual-ply54 · advanced · attempt 1
FEN `r3b1k1/4r1bp/2p2np1/p1N1p3/p1P1P3/3B3P/5PP1/1N1R1RK1 w - - 4 28` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 Nbd7 h3 Nb6 Be3 O-O Be2 c6 a4 a5 O-O Be6 d5 Bc8 Nd4 Bd7 b3 Re8 Qd3 e6 Bf3 Rc8 dxe6 fxe6 Nde2 d5 Rad1 dxc4 Qb1 Qc7 Bxb6 Qxb6 bxc4 Qxb1 Nxb1 Re7 Nd4 e5 Nb3 b5 Be2 bxa4 Nc5 Ra8 Bd3 Be8 · best Nxa4 · last move good
Recorded failures: [piece-square] opponentIdea imagines a bishop on b4, but no bishop is there or can get there
Current validator: [piece-square] opponentIdea imagines a bishop on b4, but no bishop is there or can get there
- **opponentIdea**: Black will try to increase pressure on the queenside, activate a rook on the b- or a-file and use the a-pawn duo; moves like Rb7/Rb4 or putting a bishop on b4/b5 are typical continuations.

## sp-ruy-advanced-ply138 · new · attempt 1
FEN `7k/1R6/8/8/1P4PP/1r3PK1/8/8 w - - 5 70` · moves: e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 bxc6 O-O Qf6 d4 exd4 Bg5 Qd6 Bh4 c5 Na3 Ne7 Nc4 Qh6 Bg3 Qe6 Qd3 a5 b3 Nc6 Rfe1 Nb4 Qd1 Be7 a3 Na6 c3 d6 cxd4 O-O Nxa5 Bd7 d5 Qg4 Qd2 Qh5 Nc6 Rfe8 b4 Bxc6 dxc6 cxb4 axb4 Qb5 Rab1 Bf6 h3 h6 Bh4 g5 Bg3 Nb8 e5 dxe5 Nd4 Qd5 Qc3 Rf8 Nf5 Qxc6 Qb2 Qe6 Nxh6+ Kg7 Bxe5 Nd7 Bd4 Qd6 Nf5+ Kh7 Qc2 Qa6 Ra1 Qc8 Nd6+ Kg7 Nf5+ Kh7 Rad1 Rb8 Nd6+ Kh8 Qf5 Qa6 Bb2 Qc6 Nxf7+ Rxf7 Rxd7 Qxd7 Bxf6+ Kg8 Qxg5+ Rg7 Qxg7+ Qxg7 Bxg7 Kxg7 Re7+ Kg6 Rxc7 Rd8 g3 Rd1+ Kg2 Rd4 Rb7 Rd1 Rb8 Kg5 Rg8+ Kh5 g4+ Kh6 Re8 Rd4 Kg3 Rd1 Rf8 Rb1 Rb8 Rb3+ f3 Kg6 Rb5 Kh6 h4 Kg6 Rb6+ Kh7 Rb7+ Kh8 · best g5 · last move excellent
Recorded failures: [material-gain] bestMoveExplanation says the move "winning pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play g5 (move the pawn from g4 to g5). The engine likes g5 because it advances your pawn and improves your king-side pawn mass. The suggested line continues g5, Rb1, h5, Rh1, Kg4, Rd1, showing a calm, positional plan where you push pawns and improve your pieces. There is no forcing tactic; this is a quiet, winning pawn advance.

## sp-sicilian-casual-ply138 · advanced · attempt 1
FEN `7Q/1k4r1/1p6/p1p1p3/b1P1Pp2/1q3P1R/4B3/1K6 w - - 2 70` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 h6 Nb3 Nbd7 Be3 e5 Qd2 Qc7 h3 Nb6 g4 Nc4 Qd1 Nxb2 Nd5 Nxd5 Qxd5 Bd7 c4 Na4 Qd2 Rc8 O-O b6 Kh2 Be7 Rac1 a5 Rfd1 Bc6 Qc2 Rd8 Kg1 Nc5 Nxc5 dxc5 Rxd8+ Kxd8 Kg2 Kc8 Rb1 Re8 f3 Kb8 h4 Kb7 Qb3 Rb8 Kh3 Ka7 a4 Bd8 Bf2 h5 Rd1 g6 Bd3 Qd7 Bb1 Qe8 Qd3 Bc7 gxh5 gxh5 Be3 Qc8+ Kg3 Qe8 Bc2 f5 Bh6 f4+ Kf2 Kb7 Qa3 Bd8 Bg5 Bxg5 hxg5 Qe7 Rg1 Rg8 g6 Kc7 Qc1 Qh4+ Ke2 Qe7 Qf1 Bd7 Qg2 h4 Kd2 h3 Qh2 Qf6 Ke2 Qe6 Bd3 Qe7 g7 Kb7 Ke1 Be6 Be2 Qd7 Qf2 Qf7 Qh4 Rxg7 Rh1 Bd7 Qd8 Qe6 Qh8 Qf7 Kf2 Qe7 Rxh3 Qg5 Ke1 Qg1+ Kd2 Qe3+ Kc2 Bxa4+ Kb1 Qb3+ · best Ka1 · last move excellent
Recorded failures: [san-outside-best-line] bestMoveExplanation mentions "Qc2", which is not part of the engine's recommended line or candidates
Current validator: [san-outside-best-line] bestMoveExplanation mentions "Qc2", which is not part of the engine's recommended line or candidates
- **bestMoveExplanation**: Ka1 is the move the engine gives: it keeps the king off c1 so Black cannot play the immediate Qc2#; Black replies with Rg1+ forcing Bf1, after which Rxf1# finishes. In other words Ka1 defers the quickest mate and instead allows the specific forcing rook-and-queen mating sequence shown in the engine line.

## sp-sicilian-casual-ply40 · intermediate · attempt 1
FEN `2r1k2r/2q1bpp1/1pbp3p/p3p3/n1P1P1P1/1N2B2P/P2QBP1K/2RR4 w k - 2 21` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 h6 Nb3 Nbd7 Be3 e5 Qd2 Qc7 h3 Nb6 g4 Nc4 Qd1 Nxb2 Nd5 Nxd5 Qxd5 Bd7 c4 Na4 Qd2 Rc8 O-O b6 Kh2 Be7 Rac1 a5 Rfd1 Bc6 · best f3 · last move excellent
Recorded failures: [piece-square] guidance calls the bishop on e3 light-squared, but e3 is a dark square
Current validator: [piece-square] guidance calls the bishop on e3 light-squared, but e3 is a dark square
- **guidance**: Look at the light-squared bishop on e3 and how it can gain scope while also increasing defence of the e4/g4 pawns. Decide whether to shore up the e-pawn and restrict Black’s bishop or to create counterplay on the kingside; watch for the opponent’s Bxe4 tactic if you ignore the e4 pawn.

## sp-sicilian-casual-ply82 · beginner · attempt 1
FEN `1r2q3/k1b5/1pb4B/p1p1p2p/P1P1Pp1P/3Q1PK1/2B5/3R4 w - - 0 42` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 h6 Nb3 Nbd7 Be3 e5 Qd2 Qc7 h3 Nb6 g4 Nc4 Qd1 Nxb2 Nd5 Nxd5 Qxd5 Bd7 c4 Na4 Qd2 Rc8 O-O b6 Kh2 Be7 Rac1 a5 Rfd1 Bc6 Qc2 Rd8 Kg1 Nc5 Nxc5 dxc5 Rxd8+ Kxd8 Kg2 Kc8 Rb1 Re8 f3 Kb8 h4 Kb7 Qb3 Rb8 Kh3 Ka7 a4 Bd8 Bf2 h5 Rd1 g6 Bd3 Qd7 Bb1 Qe8 Qd3 Bc7 gxh5 gxh5 Be3 Qc8+ Kg3 Qe8 Bc2 f5 Bh6 f4+ · best Kg2 · last move inaccuracy
Recorded failures: [piece-square] lastMoveExplanation refers to a Black queen on d3, but there is none
Current validator: [piece-square] lastMoveExplanation refers to a Black queen on d3, but there is none
- **lastMoveExplanation**: Bh6 was an inaccuracy because it moved a bishop that had already moved and gave more scope to Black's queen on d3, missing a safer developing alternative the engine liked.

## tac-blackburne-mate · advanced · attempt 1
FEN `r1b1kbnr/pppp1Npp/8/8/3nq3/8/PPPPBP1P/RNBQKR2 b Qkq - 1 7` · moves: e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 · best Nf3# · last move best
Recorded failures: [material-gain] guidance says the move "win material", but along the engine's line you net no material
Current validator: PASS
- **guidance**: Critical factors: opponent king safety on e1, your queen and knights' activity, the undefended rook on h8, and the immediate tactical shots available. Compare candidate continuations such as Kxf7 and Nxc2+ to see whether you win material or create decisive threats; also consider quiet developing moves that maintain pressure.

## tac-pawn-fork · advanced · attempt 1
FEN `rnbqkb1r/ppp2ppp/8/3pp3/2B1N3/8/PPPP1PPP/R1BQK1NR w KQkq - 0 5` · moves: e4 e5 Bc4 Nf6 Nc3 Nxe4 Nxe4 d5 · best Bd3 · last move good
Recorded failures: [material-gain] guidance says the move "grabbing material", but along the engine's line you net no material
Current validator: [material-gain] guidance says the move "grabbing material", but along the engine's line you net no material
- **guidance**: Critical factors: king safety (you haven’t castled), piece activity (knight on g1 and bishop on c1 undeveloped), and the immediate attacks on the knight on e4 and bishop on c4. Compare candidate moves Bb5+ and Bxd5 as concrete options to weigh resolving the central tension versus giving a check or grabbing material; also consider calmer developing replies such as Be2 or Qe2.
