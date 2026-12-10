import { useCallback, useEffect, useState } from 'react';
import { ChessBoard } from './components/ChessBoard';
import { AITutor } from './components/AITutor';
import { ApiKeyPanel } from './components/ApiKeyPanel';
import { MoveHistory } from './components/MoveHistory';
import { AudioBtn } from './components/AudioBtn';
import { GameSettings } from './components/GameSettings';
import { GameStatus } from './components/GameStatus';
import { PositionAnalyzer } from './engine/analysis';
import { createStockfishWorker } from './engine/createWorker';
import { StockfishEngine } from './engine/stockfishEngine';
import { useGameController, type GameServices } from './game/useGameController';
import { loadApiKey } from './lib/apiKey';
import { resolveSide, useSettings } from './lib/settings';
import { speechSupported } from './lib/speech';
import { SquareHighlightContext, useSquareHighlight } from './lib/squareHighlight';
import { useMoveAnnouncer } from './lib/useMoveAnnouncer';
import { createTutorClient } from './tutor/tutorClient';
import type { Square } from 'chess.js';

function createDefaultServices(): GameServices {
  const engine = new StockfishEngine(createStockfishWorker);
  return { engine, analyzer: new PositionAnalyzer(engine), tutor: createTutorClient({ getApiKey: loadApiKey }) };
}

interface AppProps {
  /** Injected in tests; production builds create a real Stockfish worker. */
  createServices?: () => GameServices;
}

function App({ createServices = createDefaultServices }: AppProps) {
  const [settings, updateSetting] = useSettings();

  // Created in an effect (not during render) so React StrictMode's
  // mount/unmount/mount cycle never leaves us holding a disposed engine.
  const [services, setServices] = useState<GameServices | null>(null);
  useEffect(() => {
    const created = createServices();
    setServices(created);
    return () => created.engine.dispose();
  }, [createServices]);

  const [initialColor] = useState(() => resolveSide(settings.side));
  const game = useGameController(services, { engineLevel: settings.engineLevel, skill: settings.skill }, initialColor);
  const { snap, state } = game;

  const liveText = useMoveAnnouncer(state, snap.outcome, settings.audio);
  const [canSpeak] = useState(speechSupported);
  const squareHighlight = useSquareHighlight(snap.positionKey);

  const startNewGame = useCallback(() => game.newGame(resolveSide(settings.side)), [game, settings.side]);

  let checkSquare: Square | null = null;
  if (snap.inCheck) {
    for (const row of snap.board) for (const cell of row) if (cell && cell.type === 'k' && cell.color === snap.turn) checkSquare = cell.square;
  }

  return (
    <div className="page-container">
      <header>
        <ApiKeyPanel />
        <h1 className="header-title">Chess with Built-In Tutor</h1>
        <p className="header-subtitle">Learn and improve your chess skills with real-time guidance</p>
      </header>

      <p className="visually-hidden" aria-live="polite">
        {liveText}
      </p>

      <main className="main-grid">
        <div className="board-column">
          <ChessBoard
            board={snap.board}
            orientation={game.playerColor}
            selectedSquare={game.selected}
            targets={game.targets}
            lastMove={game.lastMove}
            checkSquare={checkSquare}
            referencedSquare={squareHighlight.square}
            interactive={game.isPlayerTurn}
            onSquareClick={game.onSquareClick}
            pendingPromotion={game.pendingPromotion}
            promotionColor={game.playerColor}
            onPromotionChoice={game.choosePromotion}
          />

          <GameStatus
            outcome={snap.outcome}
            playerColor={game.playerColor}
            inCheck={snap.inCheck}
            isPlayerTurn={game.isPlayerTurn}
            engineStatus={game.engineStatus}
            engineInitError={game.engineInitError}
            engineThinking={game.engineThinking}
            engineError={game.engineError}
            engineLevel={settings.engineLevel}
            onRetryEngine={game.retryEngine}
            onNewGame={startNewGame}
          />

          <div style={{ paddingTop: '20px' }}>
            <AudioBtn aEnabled={settings.audio && canSpeak} aToggle={() => updateSetting('audio', !settings.audio)} supported={canSpeak} />
          </div>
        </div>

        <div className="side-column">
          <SquareHighlightContext value={squareHighlight}>
            <AITutor
              hint={game.hint}
              skill={settings.skill}
              canRequestHint={game.canRequestHint}
              onRequestHint={game.requestHint}
              engineStatus={game.engineStatus}
              isPlayerTurn={game.isPlayerTurn}
              gameOver={snap.outcome !== null}
              plies={snap.ply}
              turn={snap.turn}
              playerColor={game.playerColor}
            />
          </SquareHighlightContext>

          <GameSettings settings={settings} onChange={updateSetting} />

          <MoveHistory moves={state.moves} onNewGame={startNewGame} />
        </div>
      </main>
    </div>
  );
}

export default App;
