import { EngineError, type WorkerLike } from './stockfishEngine.js';

/**
 * Starts the Stockfish WASM build (copied to /engine by scripts/copy-stockfish.mjs).
 * The single-threaded build needs no SharedArrayBuffer, so it runs on any
 * modern browser — including iOS Safari — without special server headers.
 */
export function createStockfishWorker(): WorkerLike {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
    throw new EngineError('unavailable', 'This browser does not support Web Workers or WebAssembly');
  }
  return new Worker(`${import.meta.env.BASE_URL}engine/stockfish.js`) as unknown as WorkerLike;
}
