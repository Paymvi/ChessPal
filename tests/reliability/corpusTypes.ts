import type { TutorRequest } from '../../src/shared/tutorProtocol';
import type { CorpusCategory } from './corpus';

export interface GeneratedPosition {
  id: string;
  category: CorpusCategory;
  tags: string[];
  note?: string;
  fen: string;
  phase: 'opening' | 'middlegame' | 'endgame';
  san: string[];
  /** Tutor request without the skill level (the harness fills it in). */
  request: Omit<TutorRequest, 'skill'>;
}

export interface GeneratedCorpus {
  generatedAt: string;
  engine: string;
  positions: GeneratedPosition[];
}
