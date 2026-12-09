import { VALIDATION_CORPUS_TEXT as RAW_VAL_TEXT, VAL_START_OFFSET, VAL_CHAR_COUNT, getTrainText } from '@na/ml-core/validation';
import { SHAKESPEARE_TEXT, BROWSER_VAL_TEXT } from './shakespeareCorpus.js';
import { PRIDE_AND_PREJUDICE_TEXT } from './prideAndPrejudiceCorpus.js';
import { TRAIN_VAL_SPLIT_RATIO } from '../types.js';

// Browser starter corpus: exact prefix [0..1210582] (first 500 canonical ShardGenerator pages)
// of train_corpus_canonical.txt (4,862,508 chars, 0% overlap with val_tokens_215k.bin).
const browserCleanTrain = SHAKESPEARE_TEXT;

const fullTrain = getTrainText();
let runtimeTrainCorpus: string =
  fullTrain && fullTrain.length > 100000 ? fullTrain : browserCleanTrain;

export function setRuntimeTrainCorpus(text: string): void {
  if (text && text.length > 100000) {
    runtimeTrainCorpus = text.replace(/\r\n/g, '\n');
  }
}

export function getRuntimeTrainCorpus(): string {
  return runtimeTrainCorpus;
}

export const SHAKESPEARE_TRAIN_TEXT = runtimeTrainCorpus;

export const VALIDATION_CORPUS_TEXT = RAW_VAL_TEXT && RAW_VAL_TEXT.length > 10000
  ? RAW_VAL_TEXT
  : BROWSER_VAL_TEXT;

export {
  SHAKESPEARE_TEXT,
  PRIDE_AND_PREJUDICE_TEXT,
  TRAIN_VAL_SPLIT_RATIO,
  VAL_START_OFFSET,
  VAL_CHAR_COUNT
};
