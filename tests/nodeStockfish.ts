// Adapts the real Stockfish WASM build (npm "stockfish", running in Node) to
// the WorkerLike interface, so tests exercise ChessPal's actual StockfishEngine
// class against the actual engine — not a mock.

import { createRequire } from 'node:module';
import type { WorkerLike } from '../src/engine/stockfishEngine';

const require = createRequire(import.meta.url);

interface NodeEngine {
  processCommand(cmd: string): void;
  terminate(): void;
  listener?: (line: string) => void;
}

export function createNodeStockfishWorker(): WorkerLike {
  const init = require('stockfish') as (flavor: string, onMessage: (line: string) => void) => NodeEngine;
  const adapter: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (cmd: string) => engine.processCommand(cmd),
    terminate: () => engine.terminate(),
  };
  const engine = init('lite-single', (line: string) => adapter.onmessage?.({ data: line }));
  return adapter;
}
