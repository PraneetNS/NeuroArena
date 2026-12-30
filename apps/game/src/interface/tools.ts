import { KEYMAP } from '@na/game-core';
import {
  AttentionIcon, CleanIcon, DatasetIcon, EvaluateIcon, InfoIcon, JournalIcon,
  ModelIcon, PauseIcon, PlayIcon, ScanIcon, SettingsIcon, SunIcon, TokenIcon, TrainIcon
} from '@na/ui/icons/index.js';

export const toolGroups = ['Data', 'Build', 'Run', 'Learn', 'Social'] as const;
export type ToolGroup = typeof toolGroups[number];
export const groupIcons = {
  Data: DatasetIcon, Build: ModelIcon, Run: PlayIcon, Learn: JournalIcon, Social: InfoIcon
};

export const tools = {
  vault: { group: 'Data', label: 'Vault', detail: 'Review and sort the pages you collected.', icon: DatasetIcon },
  refinery: { group: 'Data', label: 'Refinery', detail: 'Clean raw text from the mines.', icon: CleanIcon },
  map: { group: 'Data', label: 'Map', detail: 'Find regions, stations and your current goal.', icon: ScanIcon },
  workbench: { group: 'Build', label: 'Workbench', detail: 'Build and train a language model.', icon: ModelIcon },
  forge: { group: 'Build', label: 'Forge', detail: 'Build a tokenizer from mined text.', icon: TokenIcon },
  lab: { group: 'Build', label: 'Lab', detail: 'Try hands-on machine learning stations.', icon: TrainIcon },
  oracle: { group: 'Run', label: 'Oracle', detail: 'Try a prompt with a model.', icon: InfoIcon },
  loom: { group: 'Run', label: 'Loom', detail: 'Compare next-token predictions from counting.', icon: TokenIcon },
  observatory: { group: 'Run', label: 'Observatory', detail: 'Inspect the model’s attention and embeddings.', icon: AttentionIcon },
  codex: { group: 'Learn', label: 'Codex', detail: 'Read the field guide and try its examples.', icon: JournalIcon },
  reactor: { group: 'Learn', label: 'Reactor', detail: 'Practise wiring attention in the world.', icon: SunIcon },
  xray: { group: 'Learn', label: 'Goggles', detail: 'See how your model reads the Sentence Door.', icon: ScanIcon },
  challenges: { group: 'Social', label: 'Challenges', detail: 'Play and challenge a friend at next-token guessing.', icon: EvaluateIcon },
  rankings: { group: 'Social', label: 'Rankings', detail: 'Compare earned model scores online.', icon: TrainIcon },
  share: { group: 'Social', label: 'Share', detail: 'Send a friend a model or a challenge.', icon: TokenIcon }
} as const;

export type Tool = keyof typeof tools;
export const toolIds = Object.keys(tools) as Tool[];
export const keyForTool = (id: Tool): string | undefined => id === 'map' ? 'N' : KEYMAP[id]?.keyLabel;

export const utilityTools = {
  settings: { label: 'Settings', detail: 'Change how the game looks, moves and sounds.', icon: SettingsIcon },
  lens: { label: 'Inspector Lens', detail: 'See signals in nearby pages.', icon: ScanIcon },
  sweep: { label: 'Sweep Net', detail: 'Collect nearby pages that pass your rules.', icon: CleanIcon },
  bit: { label: 'Talk to Bit', detail: 'Ask your companion a question.', icon: InfoIcon },
  controls: { label: 'Controls', detail: 'See movement and tool shortcuts.', icon: PauseIcon }
} as const;
export type UtilityTool = keyof typeof utilityTools;
