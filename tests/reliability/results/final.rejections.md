# Rejections in "final" (re-validated with the current fact checker)

## op-after-c4 · advanced · attempt 1
FEN `rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq - 0 1` · moves: c4 · best e5 · last move —
Recorded failures: [prose-move] opponentIdea describes "queen to d4", which is not a legal move in any position under discussion
Current validator: [prose-move] opponentIdea describes "queen to d4", which is not a legal move in any position under discussion
- **opponentIdea**: White may be aiming to play d4 or develop pieces to c3 and Nf3, bring the queen to d4 or a4 in some lines, or castle kingside to complete development.

## op-catalan · beginner · attempt 1
FEN `rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq - 1 4` · moves: d4 Nf6 c4 e6 g3 d5 Bg2 · best dxc4 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins a pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play dxc4: this captures the pawn on c4 and gives more scope to your queen on d8. The engine’s line is dxc4 then Qa4+ (a check), Nbd7, Qxc4, and then e5 — a forcing sequence that recovers activity and keeps equality. The move is a forcing capture that wins a pawn temporarily and creates a check that helps you complete development.

## op-catalan · beginner · attempt 2
FEN `rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq - 1 4` · moves: d4 Nf6 c4 e6 g3 d5 Bg2 · best dxc4 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "win the pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play dxc4: this captures the pawn on c4 and immediately opens lines. The engine’s line is dxc4, Qa4+ (a check), Nbd7, Qxc4, e5 — a forcing sequence that uses the check to gain time and develop Black’s pieces while maintaining equality. The idea is to win the pawn temporarily, force the check, and then strike in the centre with e5 to free your position; the line shows the resulting play is forcing rather than a quiet plan.

## op-catalan · intermediate · attempt 1
FEN `rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq - 1 4` · moves: d4 Nf6 c4 e6 g3 d5 Bg2 · best dxc4 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins back the pawn", but along the engine's line you net no material
Current validator: [material-gain] bestMoveExplanation says the move "wins back the pawn", but along the engine's line you net no material
- **bestMoveExplanation**: Play dxc4. This capture wins back the pawn on c4 and opens the d-file and the diagonal for your queen on d8. After dxc4 White can try Qa4+ to check; you respond with Nbd7 and after Qxc4 you can strike in the centre with e5. The sequence is forcing for a few moves and while there are exchanges, the engine’s line shows no net material gain—what you gain is freer queen and central play and the chance to challenge White’s centre.

## op-catalan · new · attempt 1
FEN `rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/6P1/PP2PPBP/RNBQK1NR b KQkq - 1 4` · moves: d4 Nf6 c4 e6 g3 d5 Bg2 · best dxc4 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins back material", but along the engine's line you net no material
Current validator: [material-gain] bestMoveExplanation says the move "wins back material", but along the engine's line you net no material
- **bestMoveExplanation**: Play dxc4. The engine’s best line begins with dxc4: you take the pawn on c4 and then White checks with Qa4+. After Nbd7 and Qxc4 the centre stays tense and your queen on d8 has more scope. This is a forcing sequence that wins back material or trades into an equal, calm position while activating your queen.

## op-kid-castle-ready · advanced · attempt 1
FEN `rnbqk2r/ppp1ppbp/3p1np1/8/2PPP3/2N2N2/PP3PPP/R1BQKB1R b KQkq - 1 5` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 · best O-O · last move best
Recorded failures: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
Current validator: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
- **summary**: Black is slightly behind in development: the knight on b8 and bishop on c8 remain undeveloped while White already has pawns on d4 and e4 and knights on c3 and f3. Both kings are uncastled, but your king on e8 has a two-pawn shield and can still castle kingside to improve safety and connect rooks.

## op-london-bf4 · advanced · attempt 1
FEN `rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq - 1 2` · moves: d4 d5 Bf4 · best c5 · last move excellent
Recorded failures: [san-unverified] opponentIdea mentions "Bc7", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] opponentIdea mentions "Bc7", which is not a legal move or part of the verified engine lines
- **opponentIdea**: White is developing pieces toward the queenside and center while keeping their bishop active on f4; they may play moves like e3, Nc3 or Nf3 to build in the center or aim for Bb5/Bc7 ideas.

## op-london-bf4 · advanced · attempt 2
FEN `rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq - 1 2` · moves: d4 d5 Bf4 · best c5 · last move excellent
Recorded failures: [san-unverified] opponentIdea mentions "Bb3", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] opponentIdea mentions "Bb3", which is not a legal move or part of the verified engine lines
- **opponentIdea**: White is finishing development and keeping the light-squared bishop active; typical continuations include moves like e3, Nc3 or Nf3 and bishop redeployments such as Bb5 or Bb3 to pressure your position.

## op-najdorf · advanced · attempt 1
FEN `rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 · best Bg5 · last move best
Recorded failures: [piece-square] opponentIdea refers to "Nb5", but there is no such piece on that square
Current validator: PASS
- **opponentIdea**: By playing a6 Black prepares queenside expansion (b5) and reduces the Nb5/Na4 jumps from your knights.

## op-petrov · advanced · attempt 1
FEN `rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3` · moves: e4 e5 Nf3 Nf6 · best Nxe5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins a central pawn", but along the engine's line you net no material
Current validator: [material-gain] bestMoveExplanation says the move "wins a central pawn", but along the engine's line you net no material
- **bestMoveExplanation**: Nxe5 wins a central pawn by capturing on e5 with the knight, bringing a piece to a strong central square and opening lines for your queen on d1; it also creates immediate tactical pressure on Black's d7 and f7 pawns. The engine's line shows this is a forcing sequence: after Nxe5 d6 Nf3 Nxe4 d4 d5 the exchanges and tactics leave you with active central control and better piece coordination even though the material balance in the line is restored by recaptures.

## op-petrov · intermediate · attempt 1
FEN `rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3` · moves: e4 e5 Nf3 Nf6 · best Nxe5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "wins a pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play Nxe5: your knight from f3 captures the pawn on e5. This wins a pawn momentarily and places a knight on the strong central square e5, increasing pressure along the d1–h5 diagonal and giving more scope to your queen on d1. The engine line shows Black can respond with d6 and the sequence leads to exchanges that leave material effectively level long-term, but you gain central presence and targets (d7 and f7) and disrupt Black’s coordination.

## op-petrov · new · attempt 1
FEN `rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3` · moves: e4 e5 Nf3 Nf6 · best Nxe5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "win a pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Nxe5 takes the pawn on e5 right away. The engine line shows Nxe5 d6 Nf3 Nxe4 d4 d5, which means you win a pawn temporarily and place a knight on the central square e5. This move also opens more scope for your queen on d1 and immediately threatens Black's pawns on d7 and f7. This is a forcing capture: you are taking material and forcing a sequence of replies.

## op-ruy-morphy · intermediate · attempt 1
FEN `r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 5` · moves: e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 · best O-O · last move best
Recorded failures: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
Current validator: [spoiler] summary reveals the best move O-O; at this level it must stay hidden
- **summary**: You have developed knights to f3 and bishop to a4, putting pressure on Black's knight on c6. Black has just played Nf6 and is ready to jump into the centre; your king remains on e1 and you can still castle kingside.

## op-scandinavian · beginner · attempt 1
FEN `rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2` · moves: e4 d5 · best exd5 · last move best
Recorded failures: [material-gain] guidance says the move "wins back the pawn", but along the engine's line you net no material
Current validator: [material-gain] guidance says the move "wins back the pawn", but along the engine's line you net no material
- **guidance**: Play exd5. It wins back the pawn in the centre and resolves the immediate threat to your e-pawn.

## op-scandinavian · new · attempt 1
FEN `rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2` · moves: e4 d5 · best exd5 · last move best
Recorded failures: [material-gain] bestMoveExplanation says the move "win the central pawn", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play exd5. This move captures the pawn on d5 and places your pawn on the central square d5. The engine's line shows Black replies Qxd5 and then you play Nc3, chasing the queen away to d8 and continuing your development. This is a forcing capture: you win the central pawn temporarily and gain time to develop your knight while Black's queen is exposed.

## op-sicilian-open · intermediate · attempt 1
FEN `rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq - 2 5` · moves: e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 · best a6 · last move best
Recorded failures: [san-unverified] bestMoveExplanation mentions "Rb8", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] bestMoveExplanation mentions "Rb8", which is not a legal move or part of the verified engine lines
- **bestMoveExplanation**: Play a6. This quiet pawn move prepares a useful queenside expansion and immediately gives the a8 rook more scope by preventing a White knight or bishop from jumping to b5 or harassing the queenside squares. It’s a preparatory, non-forcing move that keeps your structure flexible and supports a later ...b5 or ...Rb8 if convenient; in the engine line it also helps free you to play ...e5 at the right moment.

## sp-kid-casual-ply138 · advanced · attempt 1
FEN `5k2/3Q4/8/1N4p1/7p/5P1P/5K2/8 w - - 3 70` · moves: d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 Nbd7 h3 Nb6 Be3 O-O Be2 c6 a4 a5 O-O Be6 d5 Bc8 Nd4 Bd7 b3 Re8 Qd3 e6 Bf3 Rc8 dxe6 fxe6 Nde2 d5 Rad1 dxc4 Qb1 Qc7 Bxb6 Qxb6 bxc4 Qxb1 Nxb1 Re7 Nd4 e5 Nb3 b5 Be2 bxa4 Nc5 Ra8 Bd3 Be8 Bc2 Bf8 Bxa4 Rf7 Nd3 Rc7 Rfe1 Bb4 Re3 Rb8 Nxe5 Kg7 Nd2 Nd7 Nxc6 Nc5 Nxb4 Bxa4 Nd5 Bxd1 Nxc7 Rb7 Ne8+ Kf8 Ra3 a4 Nd6 Rd7 e5 Rd8 N2e4 Nxe4 Nxe4 Ke8 Kh2 Rd4 Nd6+ Ke7 Kg3 Bc2 Nc8+ Ke6 Nb6 h5 c5 g5 Kh2 Rd3 Rxd3 Bxd3 Nxa4 Bb5 Nc3 Bc6 Kg3 Kxe5 f3 Kf5 Ne4 Ba8 Nd6+ Kf6 Kf2 Kg7 Ne8+ Kh7 Nc7 Bb7 Ne8 Ba8 Nc7 Bxf3 gxf3 Kg7 Nb5 Kh7 c6 Kg8 c7 h4 c8=Q+ Kf7 Qd7+ Kf8 · best Nc7 · last move best
Recorded failures: [san-unverified] guidance mentions "Qg5", which is not a legal move or part of the verified engine lines
Current validator: [san-unverified] guidance mentions "Qg5", which is not a legal move or part of the verified engine lines
- **guidance**: Key factors: king safety (Black's king is exposed), piece activity (queen and knight dominate central and mating squares), and the forcing tactical path to mate. Compare these candidate moves: Nd4 and Ke1. Also keep in mind checks available with the queen (Qg7+, Qg5+ ideas) and the possibility of pawn replies g4 or gxf3 that appear in the forcing lines.

## tac-pawn-fork · beginner · attempt 1
FEN `rnbqkb1r/ppp2ppp/8/3pp3/2B1N3/8/PPPP1PPP/R1BQK1NR w KQkq - 0 5` · moves: e4 e5 Bc4 Nf6 Nc3 Nxe4 Nxe4 d5 · best Bd3 · last move good
Recorded failures: [material-gain] bestMoveExplanation says the move "wins material", but along the engine's line you net no material
Current validator: PASS
- **bestMoveExplanation**: Play Bd3. It retreats the bishop that already moved to a safer square while protecting your knight on e4 and the pawn on c2. The engine line shows dxe4 (a forced capture on the knight), then Bxe4 recaptures, after which Black plays f5 and tries to push you back; Bd3 avoids losing material immediately and keeps your central control. This is a forcing sequence (a capture is visible) but overall a quiet positional defense rather than a tactic that wins material.

## tac-qg5-double-attack · intermediate · attempt 1
FEN `r1b1kbnr/pppp1ppp/8/4N1q1/2BnP3/8/PPPP1PPP/RNBQK2R w KQkq - 1 5` · moves: e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 · best O-O · last move inaccuracy
Recorded failures: [mate-unsupported] opponentIdea talks about checkmate, but no mate exists in the verified data
Current validator: [mate-unsupported] opponentIdea talks about checkmate, but no mate exists in the verified data
- **opponentIdea**: Black is threatening Qxe5 to win your knight and Qxg2 to attack your undefended g2 pawn and create mating or material threats.
