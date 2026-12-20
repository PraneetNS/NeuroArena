import { VAL_START_OFFSET, VAL_CHAR_COUNT } from '@na/ml-core/validation';
import { SHAKESPEARE_TEXT, BROWSER_VAL_TEXT } from './shakespeareCorpus.js';
import { PRIDE_AND_PREJUDICE_TEXT } from './prideAndPrejudiceCorpus.js';
import { TRAIN_VAL_SPLIT_RATIO } from '../types.js';

export { WORLD_CORPUS_VERSION } from './worldVersion.js';

// Browser starter corpus: exact prefix [0..1204742] (first 500 canonical ShardGenerator pages)
// of world_corpus_37works.txt (4,440,703 chars; excludes both 4 General VAL plays and 3 Sealed Test plays).
const browserCleanTrain = SHAKESPEARE_TEXT;

function loadNodeWorldCorpus37(): string | null {
  if (typeof window !== 'undefined') return null;
  const proc = (globalThis as any).process;
  if (!proc?.versions?.node) return null;
  try {
    const fs = proc.getBuiltinModule?.('fs');
    const path = proc.getBuiltinModule?.('path');
    if (!fs || !path) return null;
    let curr = proc.cwd();
    for (let i = 0; i < 6; i++) {
      const candidate = path.join(curr, 'apps/game/public/data/world_corpus_37works.txt');
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8').replace(/\r\n/g, '\n');
      }
      const parent = path.dirname(curr);
      if (parent === curr) break;
      curr = parent;
    }
  } catch {
    // Fallback to bundled canonical 37-work prefix
  }
  return null;
}

const fullWorldTrain = loadNodeWorldCorpus37();
let runtimeTrainCorpus: string =
  fullWorldTrain && fullWorldTrain.length > 100000 ? fullWorldTrain : browserCleanTrain;

export function setRuntimeTrainCorpus(text: string): void {
  if (text && text.length > 100000) {
    runtimeTrainCorpus = text.replace(/\r\n/g, '\n');
  }
}

export function getRuntimeTrainCorpus(): string {
  return runtimeTrainCorpus;
}

let runtimeValCorpus: string = BROWSER_VAL_TEXT;
let runtimeOffDomainCorpus: string = PRIDE_AND_PREJUDICE_TEXT;

export function setRuntimeAuxiliaryCorpora(valText: string, offDomainText: string): void {
  if (valText && valText.length > 10000) {
    runtimeValCorpus = valText.replace(/\r\n/g, '\n');
  }
  if (offDomainText && offDomainText.length > 10000) {
    runtimeOffDomainCorpus = offDomainText.replace(/\r\n/g, '\n');
  }
}

export function getRuntimeValCorpus(): string {
  return runtimeValCorpus;
}

export function getRuntimeOffDomainCorpus(): string {
  return runtimeOffDomainCorpus;
}

export const SHAKESPEARE_TRAIN_TEXT = runtimeTrainCorpus;

// Share the exact same bundled General VAL text between Node and browser so all 90 leaked_val shards
// (50 scattered + 40 Fen Archive Cache) are bit-identical across createWorldState(42) and ShardWorld.
export const VALIDATION_CORPUS_TEXT = BROWSER_VAL_TEXT;

export {
  SHAKESPEARE_TEXT,
  PRIDE_AND_PREJUDICE_TEXT,
  TRAIN_VAL_SPLIT_RATIO,
  VAL_START_OFFSET,
  VAL_CHAR_COUNT
};
