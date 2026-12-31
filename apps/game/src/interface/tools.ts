import { KEYMAP } from '@na/game-core';
import {
  AttentionIcon, ChatIcon, CleanIcon, DatasetIcon, DuelIcon, FlaskIcon, ForgeIcon, GogglesIcon, JournalIcon, KeyboardIcon, LoomIcon,
  MapIcon, ModelIcon, NetIcon, OracleIcon, PeopleIcon, ReactorIcon, ScanIcon, SettingsIcon, ShareIcon, TrophyIcon
} from '@na/ui/icons/index.js';

export const toolGroups = ['Data', 'Build', 'Run', 'Learn', 'Social'] as const;
export type ToolGroup = typeof toolGroups[number];
export const groupIcons = {
  Data: DatasetIcon, Build: ModelIcon, Run: OracleIcon, Learn: JournalIcon, Social: PeopleIcon
};

export const tools = {
  vault: { group: 'Data', label: 'Vault', detail: 'Review and sort the pages you collected.', icon: DatasetIcon },
  refinery: { group: 'Data', label: 'Refinery', detail: 'Clean raw text from the mines.', icon: CleanIcon },
  map: { group: 'Data', label: 'Map', detail: 'Find regions, stations and your current goal.', icon: MapIcon },
  workbench: { group: 'Build', label: 'Workbench', detail: 'Build and train a language model.', icon: ModelIcon },
  forge: { group: 'Build', label: 'Forge', detail: 'Build a tokenizer from mined text.', icon: ForgeIcon },
  lab: { group: 'Build', label: 'Lab', detail: 'Try hands-on machine learning stations.', icon: FlaskIcon },
  oracle: { group: 'Run', label: 'Oracle', detail: 'Try a prompt with a model.', icon: OracleIcon },
  loom: { group: 'Run', label: 'Loom', detail: 'Compare next-token predictions from counting.', icon: LoomIcon },
  observatory: { group: 'Run', label: 'Observatory', detail: 'Inspect the model’s attention and embeddings.', icon: AttentionIcon },
  codex: { group: 'Learn', label: 'Codex', detail: 'Read the field guide and try its examples.', icon: JournalIcon },
  reactor: { group: 'Learn', label: 'Reactor', detail: 'Practise wiring attention in the world.', icon: ReactorIcon },
  xray: { group: 'Learn', label: 'Goggles', detail: 'See how your model reads the Sentence Door.', icon: GogglesIcon },
  challenges: { group: 'Social', label: 'Challenges', detail: 'Play and challenge a friend at next-token guessing.', icon: DuelIcon },
  rankings: { group: 'Social', label: 'Rankings', detail: 'Compare earned model scores online.', icon: TrophyIcon },
  share: { group: 'Social', label: 'Share', detail: 'Send a friend a model or a challenge.', icon: ShareIcon }
} as const;

export type Tool = keyof typeof tools;
export const toolIds = Object.keys(tools) as Tool[];
export const keyForTool = (id: Tool): string | undefined => id === 'map' ? 'N' : KEYMAP[id]?.keyLabel;

export const utilityTools = {
  settings: { label: 'Settings', detail: 'Change how the game looks, moves and sounds.', icon: SettingsIcon },
  lens: { label: 'Inspector Lens', detail: 'See signals in nearby pages.', icon: ScanIcon },
  sweep: { label: 'Sweep Net', detail: 'Collect nearby pages that pass your rules.', icon: NetIcon },
  bit: { label: 'Talk to Bit', detail: 'Ask your companion a question.', icon: ChatIcon },
  controls: { label: 'Controls', detail: 'See movement and tool shortcuts.', icon: KeyboardIcon }
} as const;
export type UtilityTool = keyof typeof utilityTools;
