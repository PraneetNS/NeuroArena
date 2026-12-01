import { VALIDATION_CORPUS_TEXT as RAW_VAL_TEXT, VAL_START_OFFSET, VAL_CHAR_COUNT, getTrainText } from '@na/ml-core/validation';
import { SHAKESPEARE_TEXT } from './shakespeareCorpus.js';
import { PRIDE_AND_PREJUDICE_TEXT } from './prideAndPrejudiceCorpus.js';
import { TRAIN_VAL_SPLIT_RATIO } from '../types.js';

// Browser fallback when Node fs is unavailable: exclude the held-out General VAL plays
// (All's Well That Ends Well [99828..234460], Antony and Cleopatra [234461..386845],
//  The Comedy of Errors [513888..602235]) and Gutenberg TOC header [0..2400].
// Yields 1,222,222 clean TRAIN chars (~522k bpe1024-v2 tokens, 0 overlap with val_tokens_215k.bin).
const browserCleanTrain =
  SHAKESPEARE_TEXT.slice(2400, 99820) +
  '\n\n' +
  SHAKESPEARE_TEXT.slice(386846, 513880) +
  '\n\n' +
  SHAKESPEARE_TEXT.slice(602236);

const browserValSlice =
  SHAKESPEARE_TEXT.slice(99828, 386845) +
  '\n\n' +
  SHAKESPEARE_TEXT.slice(513888, 602235);

const fullTrain = getTrainText();
let runtimeTrainCorpus: string =
  fullTrain && fullTrain.length > 100000 ? fullTrain : browserCleanTrain;

export function setRuntimeTrainCorpus(text: string): void {
  if (text && text.length > 100000) {
    runtimeTrainCorpus = text;
  }
}

export function getRuntimeTrainCorpus(): string {
  return runtimeTrainCorpus;
}

export const SHAKESPEARE_TRAIN_TEXT = runtimeTrainCorpus;

export const VALIDATION_CORPUS_TEXT = RAW_VAL_TEXT && RAW_VAL_TEXT.length > 10000
  ? RAW_VAL_TEXT
  : browserValSlice;

export {
  SHAKESPEARE_TEXT,
  PRIDE_AND_PREJUDICE_TEXT,
  TRAIN_VAL_SPLIT_RATIO,
  VAL_START_OFFSET,
  VAL_CHAR_COUNT
};
