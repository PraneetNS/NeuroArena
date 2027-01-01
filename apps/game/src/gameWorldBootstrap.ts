/**
 * NeuroArena Main Game Orchestrator:
 * Connects 3D Engine, 2 km x 2 km Streamed Terrain with WebGPURenderer,
 * ML-Core TinyGPT, and UI System into an end-to-end interactive experience.
 */

import * as THREE from 'three/webgpu';
import React from 'react';
import ReactDOM from 'react-dom/client';
import {
  World,
  Player,
  SoundEngine,
  WorldTerminal,
  LumenCompanion,
  WorldCharacterManager,
  PLAYER_PALETTES,
  PlayerPaletteId,
  PlayerAccessoryId,
  QualityTier,
  CampScene,
  CameraMode,
  FpsTargetSetting,
  getTerrainHeight,
  BenchmarkHarness,
  detectDeviceProfile,
  formatDeviceProfileOneLine,
  AdaptiveQuality,
  DeviceProfile,
  AdaptiveQualityMode,
  ART_STYLES,
  ART_STYLE_KEY,
  ArtStyleId,
  ReactorArena,
  ArenaEvent,
  SentenceGate
} from '@na/engine';
import { tierCeiling } from '@na/engine';
import type { AvatarTrainingState } from '@na/engine';
import { gameplayAvatarModel, getAvatarChoice, type AvatarId } from './avatarPreference.js';
import { ByteBPE, PlayerModel, TextGenerator, createPlayerGenerator, decodePlayerModel, deletePlayerModel, getPlayerId, GpuContext, encodePlayerModel, listPlayerModels, savePlayerModel, toTinyGPT, loadShippedBrowserAssets, fetchValidatedAsset, SHIPPED_TOKENIZER_ID, CORPUS_PROVENANCE, NGramEngine, NGRAM_CANONICAL_GATES, assertSameTokenizerForGate, resolveTrainerOverride, selectEffectiveTrainerBackend, getTrainingBudget, setTrainerOverride, markWebGpuUnusable, loadElderCheckpoint, loadElderPebbleCheckpoint, Xoshiro128StarStar } from '@na/ml-core';
import type { LoraBase } from '@na/ml-core';
import { makeGuessRound } from '@na/ui/lab/labCore.js';
import type { ElderWeights } from './companions.js';
import type { LabTab } from '@na/ui/lab/LabModal.js';
import type { RealRuntime } from '@na/ui/workbench/RealRuntime.js';

(window as any).__THREE = THREE;
(window as any).__CampScene = CampScene;
(window as any).__loadMLCore = () => import('@na/ml-core').then(core => {
  (window as any).__mlCore = core;
  return core;
});
import {
  HUD,
  CampOverlay,
  LumenSubtitles,
  BenchmarkModal,
  CharacterDevModal
} from '@na/ui';
import '@na/ui/styles';
import {
  CapabilityReportModal,
  getPreferredGpuSetting,
  resolvePowerPreference
} from './capability.js';
import { TerrainStatsOverlay } from './statsOverlay.js';
import { EnvironmentDebugPanel } from './environmentDebugPanel.js';
import { VaultManager, Shard, TutorialDirector, TutorialStepId, CodexConceptId, KEYMAP, DEFAULT_LENS_RULES, MINES, MineId, ANVIL_COSTS, ANVIL_LIMITS, FORGE_SIZES, loadForgedTokenizer, saveForgedTokenizer, mineTexts, packSpeed, strikeCost, saveMinesProgress, upgradeAnvil, MineDef, REACTOR_SITE, ReactorPuzzle, drawPuzzles, INGOTS, REFINERY_SITE, assayCrystals, loadPipeline, savePipeline, perplexityOf, LeakQuestManager, tutorialEvents, setRuntimeTrainCorpus, setRuntimeAuxiliaryCorpora } from '@na/game-core';
import { ShardWorld, ShardInteractionState, STARTER_CACHE } from './shardWorld.js';
import { Minimap } from './minimap.js';
import { DataMines, MAX_STAMINA } from './dataMines.js';
import { ONLINE_URL, OnlineError, loadAccount, saveOnline } from './online/onlineClient.js';
import type { AttentionSource } from '@na/ui/beams/useAttention.js';
import { LiveMascot } from '@na/ui/mascot/index.js';
import { Companions } from './companions.js';
import { BIT } from './mind/mind.js';
import type { Persona } from './mind/mind.js';
import { LiveClient } from './live/liveClient.js';
import { OtherPlayers } from './live/otherPlayers.js';
import { SharedWorld } from './live/SharedWorld.js';
import { GameFeel } from './gameFeel.js';
import { ExamBits, Haunting, UNSEEN_PLAYS, examine, hauntingsFrom } from './ghosts.js';
import { ShardHUD } from './shardHUD.js';
import { Navigation, type NavigationTarget, type Surface } from './interface/Navigation.js';
import type { MessageKey } from './interface/en.js';
import { getInterfaceSettings, subscribeInterfaceSettings } from './interface/settings.js';
import { accessoryOptions, resolveAccessory } from './playerAccessories.js';
import { setPanelOrigin } from '@na/ui/components/ModalFrame.js';
import { Skeleton } from '@na/ui/design/feedback.js';
import { InterfaceGamepad } from './interface/gamepad.js';
import type { Tool } from './interface/tools.js';
import { Notifications } from '@na/ui/design/notifications.js';
import { WorldPreferences, type LumenSubtitlesProps } from '@na/ui/tutorial/LumenSubtitles.js';

function lazyScreen<P extends object>(load: () => Promise<{ default: React.ComponentType<P> }>): React.FC<P> {
  const Screen = React.lazy(load);
  return (props) => React.createElement(React.Suspense, {
    fallback: React.createElement(Skeleton, { label: 'Loading instrument…' })
  }, React.createElement(Screen, props));
}
const loadWorkbench = () => import('@na/ui/workbench/Workbench.js').then(module => ({ default: module.Workbench }));
const Workbench = lazyScreen(loadWorkbench);
const loadObservatoryModal = () => import('@na/ui/observatory/ObservatoryModal.js').then(module => ({ default: module.ObservatoryModal }));
const ObservatoryModal = lazyScreen(loadObservatoryModal);
const loadCodexModal = () => import('@na/ui/codex/CodexModal.js').then(module => ({ default: module.CodexModal }));
const CodexModal = lazyScreen(loadCodexModal);
const loadOracleModal = () => import('@na/ui/oracle/OracleModal.js').then(module => ({ default: module.OracleModal }));
const OracleModal = lazyScreen(loadOracleModal);
const loadLoomModal = () => import('@na/ui/loom/LoomModal.js').then(module => ({ default: module.LoomModal }));
const LoomModal = lazyScreen(loadLoomModal);

const loadXRay = () => import('@na/ui/xray/XRayGoggles.js').then(module => ({ default: module.XRayGoggles }));
const XRayGoggles = lazyScreen(loadXRay);
const loadForgeModal = () => import('@na/ui/forge/ForgeModal.js').then(module => ({ default: module.ForgeModal }));
const ForgeModal = lazyScreen(loadForgeModal);
const loadRefineryModal = () => import('@na/ui/refinery/RefineryModal.js').then(module => ({ default: module.RefineryModal }));
const RefineryModal = lazyScreen(loadRefineryModal);
const lazyLandscape = <K extends 'LandscapeLab' | 'LandscapeLive' | 'MyLandscape'>(name: K) =>
  lazyScreen(() => import('@na/ui/landscape/index.js').then(module => ({ default: module[name] as any }))) as typeof import('@na/ui/landscape/index.js')[K];
const LandscapeLab = lazyLandscape('LandscapeLab');
const LandscapeLive = lazyLandscape('LandscapeLive');
const MyLandscape = lazyLandscape('MyLandscape');
const loadChatPanel = () => import('./mind/ChatPanel.js').then(module => ({ default: module.ChatPanel }));
const ChatPanel = lazyScreen(loadChatPanel);
const loadTeachPanel = () => import('./mind/TeachPanel.js').then(module => ({ default: module.TeachPanel }));
const TeachPanel = lazyScreen(loadTeachPanel);
const loadLiveDuel = () => import('./live/LiveDuel.js').then(module => ({ default: module.LiveDuel }));
const LiveDuel = lazyScreen(loadLiveDuel);
const loadRankingsModal = () => import('./online/RankingsModal.js').then(module => ({ default: module.RankingsModal }));
const RankingsModal = lazyScreen(loadRankingsModal);
const loadLabModal = () => import('@na/ui/lab/LabModal.js').then(module => ({ default: module.LabModal }));
const LabModal = lazyScreen(loadLabModal);

const ELDER_ID = 'elder';
/** Typing must never move the character or open panels. */
const isTyping = (e: KeyboardEvent): boolean => {
  const t = e.target as HTMLElement | null;
  return Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
};
const loadUILabGallery = () => import('@na/ui/gallery/UILabGallery.js').then(module => ({ default: module.UILabGallery }));
const UILabGallery = lazyScreen(loadUILabGallery);


export interface PhotoSpotDef {
  id: string;
  name: string;
  timeHours: number;
  camPos: [number, number, number];
  lookAt: [number, number, number];
  playerPos: [number, number, number];
  description: string;
}

export const PHOTO_SPOTS: Record<string, PhotoSpotDef> = {
  ridge_sunrise: {
    id: 'ridge_sunrise',
    name: 'Ridge at Sunrise',
    timeHours: 7.5,
    camPos: [-85, 68, 120],
    lookAt: [10, 32, 40],
    playerPos: [-78, 23, 110],
    description: 'Looking eastward from the western ridge as golden morning light rises over the valley mist'
  },
  meadow_golden_hour: {
    id: 'meadow_golden_hour',
    name: 'Meadow at Golden Hour',
    timeHours: 17.8,
    camPos: [32, 54, 52],
    lookAt: [48, 48, 30],
    playerPos: [42, 48, 35],
    description: 'Immersed in meadow flora with low warm sunlight and floating verse shards'
  },
  river_midday: {
    id: 'river_midday',
    name: 'River at Midday',
    timeHours: 12.0,
    camPos: [-8, 22, -42],
    lookAt: [18, 11, -75],
    playerPos: [8, 9, -60],
    description: 'Standing on the sandy shore looking across the crystal turquoise water and distant cliffs'
  },
  camp_dusk: {
    id: 'camp_dusk',
    name: 'Camp at Dusk',
    timeHours: 19.5,
    camPos: [-18, 42, 25],
    lookAt: [-4, 38, 8],
    playerPos: [-4, 38, 8],
    description: 'The scholar camp at twilight with glowing loss lantern, orrery, and indigo sky'
  },
  border_blue_hour: {
    id: 'border_blue_hour',
    name: 'Region Border at Blue Hour',
    timeHours: 20.75,
    camPos: [155, 30, -95],
    lookAt: [215, 36, -155],
    playerPos: [180, 26, -120],
    description: 'The transition boundary between biomes under luminous deep periwinkle nightfall'
  }
};

export class NeuroArenaGame {
  private canvasContainer: HTMLElement;
  private uiContainer: HTMLElement;

  private world: World;
  private player: Player;
  private audio: SoundEngine;
  private shardHumTimer = 0;
  private oracleHumTimer = 0;
  public characters!: WorldCharacterManager;
  public activePlayerPalette: PlayerPaletteId = 'scholar_teal';
  private activeAccessory: PlayerAccessoryId = 'none';
  private readonly openedCodexPages = new Set<string>();

  private terminals: WorldTerminal[] = [];

  public shippedBpe: ByteBPE | null = null;
  public shippedValTokens: Uint16Array | null = null;
  public shippedAssetsReady: Promise<void>;
  public readonly ready: Promise<void>;
  public controllable = false;
  public renderedFrames = 0;
  private nextOverlayAt = 0;
  private lastShardHudValues: unknown[] = [];
  private trainingSlowSec = 0;
  private focusTraining = false;
  private nextFocusFrame = 0;
  private trainingControls: HTMLDivElement | null = null;
  private trainingPausedForFrames = false;

  private vaultManager: VaultManager;
  private shardWorld: ShardWorld;
  private shardHudContainer: HTMLElement;
  private shardHudRoot: ReactDOM.Root;
  private isVaultOpen = false;
  private regionBannerEl: HTMLElement | null = null;
  private regionBannerTimeout: any = null;
  private currentActiveBiomeId = '';

  // Tutorial Director, Lumen Spirit & Codex Journal
  private lumen: LumenCompanion;
  private director: TutorialDirector;
  private lumenSubtitlesContainer: HTMLElement;
  private lumenSubtitlesRoot: ReactDOM.Root;
  private codexContainer: HTMLElement;
  private codexRoot: ReactDOM.Root;
  private isCodexOpen = false;
  private codexInitialEntry?: CodexConceptId;
  private oracleContainer: HTMLElement;
  private oracleRoot: ReactDOM.Root;
  private isOracleOpen = false;
  private loomContainer: HTMLElement;
  private loomRoot: ReactDOM.Root;
  private isLoomOpen = false;
  private labRoot: ReactDOM.Root | null = null;
  private isLabOpen = false;
  private forgeRoot: ReactDOM.Root | null = null;
  private isForgeOpen = false;
  private refineryRoot: ReactDOM.Root | null = null;
  private isRefineryOpen = false;
  private rankingsRoot: ReactDOM.Root | null = null;
  private isRankingsOpen = false;
  private pipeline = loadPipeline();
  /** The first faulty crystal of a visit is pointed out; after that, reading them is the player's job. */
  private faultPointedOut = false;
  /** The tokenizer used for mining and training: the player's forged one, or the standard one. */
  private forged = loadForgedTokenizer();
  private forgedBpe: ByteBPE | null = null;
  private strikeCosts = new Map<MineId, number>();
  /** The Attention Reactor: one arena, used for practice and for every ghost. */
  public readonly arena = new ReactorArena();
  private fight: { mine: MineDef | null; modelId: string | null; puzzles: ReactorPuzzle[] } | null = null;
  public hauntings: Haunting[] = [];
  private hauntedBy: string | null = null;
  private wailIn = 0;
  /** The Sentence Door near the clearing, opened by the player's own model. */
  public readonly gate = new SentenceGate(30, 30, Math.atan2(-30, -20), (x, z) => getTerrainHeight(x, z));
  private gateLocks: number[] = [];
  private xrayRoot: ReactDOM.Root | null = null;
  private isXrayOpen = false;
  private labTab: LabTab | undefined;
  private elder: TextGenerator | null = null;
  /** Trained by this player, newest first. */
  private playerModels: PlayerModel[] = [];
  private playerGenerators = new Map<string, Promise<TextGenerator>>();
  /** One graphics device for every model that speaks. */
  private speechGpu: Promise<GpuContext> | null = null;
  private oracleModelId = ELDER_ID;
  private minimap!: Minimap;
  public mines!: DataMines;
  private currentMine = '';
  private npcLine = new Map<string, number>();
  private panelWasOpen = false;
  private hasOpenedObservatory = false;

  private lastInteractionState: ShardInteractionState = {
    targetShard: null,
    targetDistance: Infinity,
    holdProgress: 0,
    isHolding: false,
    scanResult: null,
    isScanMode: false,
    isSweeping: false,
    sweepProgress: 0,
    sweepDuration: 1.0,
    sweepCooldown: 0,
    sweepCandidatesCount: 0,
    activeRule: DEFAULT_LENS_RULES[0],
    allRules: [...DEFAULT_LENS_RULES],
    lastSweepSummary: null,
    selectedToolId: 'sweep_net'
  };

  private hud: HUD;
  private statsOverlay: TerrainStatsOverlay;
  private capabilityModal: CapabilityReportModal;
  private debugContainer!: HTMLElement;
  private debugRoot!: ReactDOM.Root;
  private isDebugPanelOpen = false;

  private workbenchContainer: HTMLElement | null = null;
  private workbenchRoot: ReactDOM.Root | null = null;
  private isWorkbenchOpen = false;

  private observatoryContainer: HTMLElement | null = null;
  private observatoryRoot: ReactDOM.Root | null = null;
  private isObservatoryOpen = false;

  private benchmarkContainer: HTMLElement | null = null;
  private benchmarkRoot: ReactDOM.Root | null = null;
  private isBenchmarkOpen = false;
  private benchmarkHarness: BenchmarkHarness | null = null;
  private deviceProfile: DeviceProfile | null = null;
  private adaptiveQuality: AdaptiveQuality | null = null;
  private navigation: Surface | null = null;
  private navigationBack: Surface | null = null;
  private navigationSetting?: string;
  private navigationRoot: ReactDOM.Root | null = null;
  private readonly interfaceGamepad = new InterfaceGamepad();
  private hubHold = 0;
  private nextTitleFrame = 0;
  private readonly promptProjection = new THREE.Vector3();
  private readonly audioRight = new THREE.Vector3();
  private lastPromptPoint: { x: number; y: number } | undefined;
  private readonly notifications: Notifications;
  private playerPausedTraining = false;
  private activeTier: QualityTier = 'high';
  private showFpsCounter = false;

  private characterDevContainer: HTMLElement | null = null;
  private characterDevRoot: ReactDOM.Root | null = null;
  private isCharacterDevOpen = false;

  // The Camp State & Subsystems
  private campScene: CampScene | null = null;
  public isCampActive = false;
  private activeRuntime: RealRuntime | null = null;
  private campOverlayContainer: HTMLElement | null = null;
  private campOverlayRoot: ReactDOM.Root | null = null;
  private portalStartedAt = -Infinity;
  private portalHandoffAt = -Infinity;
  private displayedCamp = false;
  private titleStudioActive = false;
  private arrivalProgress = 1;
  private avatarChoice = getAvatarChoice();
  private pendingAvatar?: { path: string; promise: Promise<void> };
  private avatarTraining: AvatarTrainingState = { phase: 'collecting' };
  private readonly systemReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private campUnsubscribe: (() => void) | null = null;
  private latestStepStats: any = null;
  private latestSample: any = null;
  private isTrainingCompleted = false;

  private activeNearbyTerminal: WorldTerminal | null = null;

  private clock = new THREE.Clock();

  constructor(private onBootProgress?: (percent: number, label: string) => void, private titlePreview = false) {
    this.canvasContainer = document.getElementById('app-canvas-container')!;
    this.uiContainer = document.getElementById('app-ui-container')!;
    this.notifications = new Notifications(this.uiContainer);
    if (titlePreview) this.uiContainer.inert = true;

    // 1. Initialize Engine & Audio with Persisted Preferred GPU
    const preferredGpu = getPreferredGpuSetting();
    const targetPowerPreference = resolvePowerPreference(preferredGpu);
    this.world = new World(this.canvasContainer, { powerPreference: targetPowerPreference, initialTier: 'ultra-low' });
    this.player = new Player(null);
    try {
      const pages: unknown = JSON.parse(localStorage.getItem('na_opened_codex_pages') ?? '[]');
      if (Array.isArray(pages)) {
        for (const page of pages) if (typeof page === 'string') this.openedCodexPages.add(page);
      }
      this.activeAccessory = resolveAccessory(localStorage.getItem('na_player_accessory'), this.openedCodexPages);
      this.player.setAccessory(this.activeAccessory);
    } catch {}
    this.world.scene.add(this.player.group);

    this.audio = new SoundEngine();
    this.uiContainer.addEventListener('pointerdown', event => {
      document.documentElement.dataset.uiInput = event.pointerType === 'touch' ? 'touch' : 'keyboard';
      if ((event.target as Element).closest('button, summary')) setPanelOrigin(event.clientX, event.clientY);
    });
    this.uiContainer.addEventListener('pointerover', event => {
      if (event.pointerType !== 'mouse') return;
      const control = (event.target as Element).closest('button:not(:disabled), summary');
      if (control && !(event.relatedTarget instanceof Node && control.contains(event.relatedTarget))) this.audio.playUITick();
    });
    this.uiContainer.addEventListener('click', event => {
      if ((event.target as Element).closest('button:not(:disabled), summary')) this.audio.playUIClick();
    });
    this.player.onFootstep = () => {
      const y = this.player.position.y;
      let surface: 'grass' | 'sand' | 'rock' | 'water' = 'grass';
      if (y <= 1.0) surface = 'water';
      else if (y < 2.8) surface = 'sand';
      else if (y > 20.0) surface = 'rock';
      this.audio.playFootstep(surface);
      const env = this.world.environment;
      if (env.features.particles && this.world.artStyle === 'diorama' && !getInterfaceSettings().reducedMotion) {
        const waterLevel = env.water.waterLevel;
        const particleSurface = y <= waterLevel && env.features.water ? 'water' : surface === 'water' ? 'sand' : surface;
        env.particles.kickUp(this.player.position, particleSurface, waterLevel);
      }
    };

    // User gesture handler to initiate ambient soundscape
    const startAudio = () => {
      this.audio.startAmbientLoop();
      window.removeEventListener('pointerdown', startAudio);
      window.removeEventListener('keydown', startAudio);
    };
    window.addEventListener('pointerdown', startAudio, { once: true });
    window.addEventListener('keydown', startAudio, { once: true });
    const charGroundFn = (x: number, z: number) =>
      this.world.terrain ? this.world.terrain.getHeight(x, z) : getTerrainHeight(x, z);
    this.characters = new WorldCharacterManager(this.activeTier, charGroundFn, (cue) => this.audio.playCompanionCue(cue));
    this.world.scene.add(this.characters.group);

    // 2. Initialize ML Core & eagerly lock canonical shipped bpe1024-v2 + General VAL
    const startShippedAssets = () => loadShippedBrowserAssets()
      .then(({ tokenizer, valTokens }) => {
        this.shippedBpe = tokenizer;
        this.shippedValTokens = valTokens;
        this.refreshHauntings();
        if (this.isLoomOpen) this.renderLoom();
        // Lazily stream the 37-work World TRAIN corpus (excluding 4 General VAL + 3 Sealed Test plays)
        // AFTER tokenizer + VAL so it never competes with boot or leaks sealed test plays into the world.
        fetchValidatedAsset('/data/world_corpus_37works.txt')
          .then((res) => res.text())
          .then((fullTrainText) => {
            if (fullTrainText && fullTrainText.length > 4000000) {
              this.shardWorld?.refreshFromFullTrainCorpus(fullTrainText.replace(/\r\n/g, '\n'));
            }
          })
          .catch((err) => {
            console.warn('[NeuroArena] Failed to lazily load 37-work world corpus:', err);
          });
      })
      .catch((err) => {
        console.warn('[NeuroArena] Failed to preload shipped bpe1024-v2 assets:', err);
      });

    // 3. Initialize UI System & Diagnostics Overlay
    this.hud = new HUD(this.uiContainer, {
      onHub: (button, touch) => {
        const rect = button.getBoundingClientRect();
        setPanelOrigin(rect.left + rect.width / 2, rect.top + rect.height / 2);
        this.openNavigation(touch ? 'radial' : 'hub');
      },
      onContext: key => {
        if (key === 'E') this.handleInteraction();
        if (key === 'X') void this.openXray();
      }
    });

    this.debugContainer = document.createElement('div');
    this.debugContainer.id = 'app-debug-container';
    this.uiContainer.appendChild(this.debugContainer);
    this.debugRoot = ReactDOM.createRoot(this.debugContainer);

    this.benchmarkHarness = new BenchmarkHarness(this.world, this.player);

    this.statsOverlay = new TerrainStatsOverlay(this.uiContainer, {
      onQualityChange: (tier: QualityTier | 'auto') => {
        if (this.adaptiveQuality) {
          this.adaptiveQuality.setMode(tier);
          this.activeTier = this.adaptiveQuality.getCurrentTier();
          this.characters?.setQualityTier(this.activeTier);
        } else if (tier !== 'auto') {
          this.activeTier = tier;
          this.world.setQualityTier(tier);
          this.feel?.setQuality(tier);
          this.characters?.setQualityTier(tier);
        }
        this.renderLumenSubtitles();
        this.renderDebugPanel();
      },
      onToggleFreeFly: () => {
        this.toggleFreeFly();
      },
      onOpenDebugPanel: () => {
        this.toggleDebugPanel();
      },
      onOpenBenchmark: () => {
        this.openBenchmark();
      }
    });

    this.capabilityModal = new CapabilityReportModal(this.uiContainer);

    // 4. Initialize Vault Manager and Shard World
    this.vaultManager = new VaultManager();
    this.shardHudContainer = document.createElement('div');
    this.shardHudContainer.id = 'app-shard-hud-container';
    this.uiContainer.appendChild(this.shardHudContainer);
    this.shardHudRoot = ReactDOM.createRoot(this.shardHudContainer);

    this.feel = new GameFeel(this.world.scene, this.audio);
    this.robotContainer.className = 'na-world-robot';
    this.uiContainer.appendChild(this.robotContainer);
    ReactDOM.createRoot(this.robotContainer).render(React.createElement(LiveMascot, { store: this.feel.mascot, size: 84, bubble: 'right' }));
    this.shardWorld = new ShardWorld(
      this.world.scene,
      this.vaultManager,
      (x, z) => getTerrainHeight(x, z),
      (shard: Shard) => {
        this.audio.playShardCollect();
        this.companions.did('collect');
        this.pagesSinceTraining++;
        this.feel.collect(shard.position, shard.text, this.activeTokenizer);
        this.characters.companion.emit({ type: 'shard_harvested' });
        const { keptCount, tokens } = this.vaultManager.getState().stats;
        this.director.handleEvent(tutorialEvents.harvested(keptCount, tokens));
      }
    );
    this.companions = new Companions({
      state: () => this.playerState(),
      pages: () => this.vaultManager.getState().entries.filter((e) => e.status === 'keep').map((e) => e.text),
      elder: (base) => this.elderWeights(base),
      unseenPlays: () => this.shippedValTokens!.slice(175_000, 181_000),
      usesProcessor: () => this.isCompatibilityMode(),
      suggest: (line) => {
        if (this.isPanelOpen() || this.isCampActive || document.hidden) return false;
        this.feel.mascot.push({ type: 'curious', line });
        return true;
      },
      adaptersChanged: () => { if (this.isOracleOpen) this.renderOracle(); }
    });
    this.otherPlayers = new OtherPlayers(this.world.scene, this.live, (x, z) => getTerrainHeight(x, z));
    if (ONLINE_URL && this.live.wanted) this.live.turnOn();
    this.shardWorld.onSweepComplete = (sweep) => this.director.handleEvent(tutorialEvents.swept(sweep.collected, sweep.tokens));

    // 5. Initialize Lumen Companion & Tutorial Director
    this.lumen = new LumenCompanion();
    this.world.scene.add(this.lumen.group);

    this.director = new TutorialDirector();
    const calm = () => this.feel.setCalm(this.director.getAccessibilitySettings().reducedMotion);
    const applyInterface = () => {
      const settings = getInterfaceSettings();
      this.director.setAccessibilitySettings({ subtitleSize: settings.size, reducedMotion: settings.reducedMotion });
      this.audio.setUIVolume(settings.uiMuted ? 0 : settings.uiVolume / 100);
    };
    subscribeInterfaceSettings(applyInterface);
    applyInterface();
    calm();
    this.director.subscribe(calm);
    this.lumenSubtitlesContainer = document.createElement('div');
    this.lumenSubtitlesContainer.id = 'app-lumen-subtitles-container';
    this.uiContainer.appendChild(this.lumenSubtitlesContainer);
    this.lumenSubtitlesRoot = ReactDOM.createRoot(this.lumenSubtitlesContainer);
    this.renderLumenSubtitles();

    this.mines = new DataMines(this.world.scene, (x, z) => getTerrainHeight(x, z), this.vaultManager, (id) => this.strikeCostIn(id));
    this.applyTokenizerWeight();
    this.world.scene.add(this.arena.group);
    this.world.scene.add(this.gate.group);
    void import('@na/ui/xray/gateCore.js').then(({ loadOpenLocks }) => {
      this.gateLocks = loadOpenLocks();
      this.gate.setOpenLocks(this.gateLocks.length);
    });
    this.minimap = new Minimap(this.hud.root, this.shardWorld.worldState.regions, [
      ...MINES.map((m) => ({ x: m.x, z: m.z, label: m.name, color: m.hex })),
      { x: -180, z: -120, label: 'The Loom', color: '#34D399' },
      { x: 12, z: 18, label: 'Oracle Stone', color: '#A78BFA' },
      { x: 16, z: -4, label: 'Tokenizer Forge', color: '#ff8a3c' },
      { ...REFINERY_SITE, label: 'Refinery', color: '#7ee0c0' },
      { x: 30, z: 30, label: 'Sentence Door', color: '#64ffc8' },
      { x: REACTOR_SITE.x, z: REACTOR_SITE.z, label: 'Attention Reactor', color: '#b58cff' },
      { x: 0, z: 0, label: 'The Forge', color: '#a78bfa' }
    ]);
    void listPlayerModels().then((models) => {
      this.adoptModels(models);
      const saved = localStorage.getItem('na_player_palette') as PlayerPaletteId | null;
      if (saved && PLAYER_PALETTES[saved]) this.applyPalette(saved);
    });

    this.codexContainer = document.createElement('div');
    this.codexContainer.id = 'app-codex-container';
    this.uiContainer.appendChild(this.codexContainer);
    this.codexRoot = ReactDOM.createRoot(this.codexContainer);

    this.oracleContainer = document.createElement('div');
    this.oracleContainer.id = 'app-oracle-container';
    this.uiContainer.appendChild(this.oracleContainer);
    this.oracleRoot = ReactDOM.createRoot(this.oracleContainer);

    this.loomContainer = document.createElement('div');
    this.loomContainer.id = 'app-loom-container';
    this.uiContainer.appendChild(this.loomContainer);
    this.loomRoot = ReactDOM.createRoot(this.loomContainer);

    // Setup diegetic Oracle Stone in Open World
    this.world.setupOracleStone(new THREE.Vector3(12, 1.2, 18));

    // Setup diegetic Loom Structure in Region 1: The Fen
    this.world.setupLoomStructure(new THREE.Vector3(-180, 14.5, -120));

    // Attach global debug, benchmark, and photo spot APIs
    if (typeof window !== 'undefined') {
      (window as any).fillVaultDebug = (count = 20) => {
        const added = this.vaultManager.fillRandomShards(count, this.shardWorld.worldState.shards);
        console.log(`[NeuroArena Debug] Filled vault with ${added} random shards.`);
        return added;
      };
      (window as any).vault = this.vaultManager;
      (window as any).worldState = this.shardWorld.worldState;
      (window as any).__tutorialDirector = this.director;
      (window as any).toggleLoom = (open?: boolean) => this.toggleLoom(open);
      (window as any).loom = this.world.loomStructure;
      (window as any).__skipToStep = (stepId: TutorialStepId) => {
        this.director.advanceToStep(stepId);
      };
      (window as any).__game = this;
      (window as any).THREE = THREE;
      (window as any).__photoSpots = PHOTO_SPOTS;
      (window as any).__setPhotoSpot = (spotId: string, qualityTier?: QualityTier) => {
        return this.setPhotoSpot(spotId, qualityTier);
      };
      (window as any).__openUIScreen = (screenId: string) => {
        return this.openUIScreen(screenId);
      };
      (window as any).__openCharacterDev = () => {
        return this.openCharacterDev();
      };
      (window as any).__getPhotoSpotStats = () => {
        return this.world.getFullStats();
      };
      (window as any).__gate = () => ({ open: this.gateLocks, near: this.gate.isNear(this.player.position) });
      (window as any).__reactor = () => ({
        phase: this.arena.phase, round: this.arena.round, fighting: Boolean(this.fight), goal: this.arena.goal && { x: this.arena.goal.x, z: this.arena.goal.z },
        puzzle: this.fight && this.arena.puzzle, pylons: (this.arena as any).pylons?.map((q: any) => ({ x: q.base.x, z: q.base.z })),
        center: { x: this.arena.center.x, z: this.arena.center.z }, hauntings: this.hauntings
      });
      (window as any).__forge = () => ({ ...this.mines.progress, stamina: this.mines.stamina, forged: this.forged?.vocabSize ?? null, speed: this.player.baseSpeed });
      (window as any).__game_mine = (id: string) => MINES.find((m) => m.id === id);
      (window as any).__mines = () => MINES.map((m) => ({ id: m.id, name: m.name, x: m.x, z: m.z }));
      (window as any).__mineCrystal = (id: string) => {
        const site = (this.mines as any).sites[MINES.findIndex((m) => m.id === id)];
        const c = site.crystals.find((k: any) => k.strength > 0 && k.grown >= 1);
        return { x: c.position.x, z: c.position.z + 1.2 };
      };
      (window as any).__setQualityTier = (tier: QualityTier) => {
        this.world.setQualityTier(tier);
        this.feel?.setQuality(tier);
        this.characters?.setQualityTier(tier);
      };
    }

    // 5. Populate World
    this.spawnTerminals();

    // 6. Setup Input Handlers
    this.setupKeybindings();

    // Auto-open capability report if specified in URL (#capability or ?report)
    if (window.location.hash === '#capability' || window.location.search.includes('report')) {
      setTimeout(() => this.openReport(), 250);
    }
    if (window.location.hash.includes('character-dev')) {
      setTimeout(() => this.openCharacterDev(), 250);
    }

    // 7. Asynchronously initialize WebGPURenderer & Load 2 km Terrain
    this.onBootProgress?.(55, 'Scattering the pages');
    this.ready = this.initGame();
    this.shippedAssetsReady = this.ready.then(() => new Promise<void>(resolve => setTimeout(resolve, 0))).then(startShippedAssets);
  }

  private async initGame(): Promise<void> {
    try {
      // 1. Read the cached hardware profile without running the GPU benchmark.
      const profile = await detectDeviceProfile({ skipBenchmark: true, powerPreference: resolvePowerPreference(getPreferredGpuSetting()) });
      this.deviceProfile = profile;
      (window as any).__deviceProfile = profile;
      // Some browsers announce WebGPU without a usable graphics card behind it.
      if (profile.trainingBackend === 'cpu-wasm' && resolveTrainerOverride() !== 'cpu') markWebGpuUnusable();

      if (profile.prefersReducedMotion) {
        this.director.setAccessibilitySettings({ reducedMotion: true });
      }

      // Restore FPS counter visibility preference
      try {
        const savedFps = localStorage.getItem('na_show_diagnostics_v1');
        this.showFpsCounter = savedFps === 'true';
      } catch {}
      this.statsOverlay?.setVisible(this.showFpsCounter);

      this.adaptiveQuality = new AdaptiveQuality(profile.recommendedTier, (nextTier) => {
        this.activeTier = nextTier;
        this.world.setQualityTier(nextTier);
        this.feel?.setQuality(nextTier);
        this.characters?.setQualityTier(nextTier);
        this.statsOverlay?.selectTier(this.adaptiveQuality?.getMode() ?? nextTier);
        this.renderLumenSubtitles();
      }, undefined, (scale) => this.world.setResolutionScale(scale));
      this.adaptiveQuality.setCeiling(tierCeiling(profile));
      this.activeTier = this.adaptiveQuality.getCurrentTier();
      console.info(formatDeviceProfileOneLine(profile, this.activeTier));

      await this.world.init(profile.softwareRendering);
      if (this.world.gpuInfo.isFallback) {
        this.adaptiveQuality.setCeiling('ultra-low');
        this.activeTier = this.adaptiveQuality.getCurrentTier();
      }
      void this.selectAvatar(this.avatarChoice);
      this.onBootProgress?.(75, 'Lighting the sky');
      await this.world.loadTerrain(this.activeTier);
      this.onBootProgress?.(90, 'Growing the grass');
      this.statsOverlay?.selectTier(this.adaptiveQuality.getMode());
      this.renderLumenSubtitles();

      // Snap entities to terrain elevation
      this.groundEntitiesOnTerrain();
    } catch (err) {
      throw err;
    }

    this.updateHUD();
    if (!this.world.terrain) throw new Error('Starting terrain failed to initialize');
    await new Promise<void>(resolve => {
      const waitForGround = () => {
        if (!this.world.terrain) return;
        this.world.updateCamera(this.player);
        this.world.update(0, this.player.position);
        this.world.render();
        if (this.world.terrain.hasGroundAt(this.player.position.x, this.player.position.z)) {
          this.controllable = true;
          performance.mark('na-controllable');
          if (this.shardWorld.worldState.shards.some(shard => this.shardWorld.isShardHarvestable(shard))) performance.mark('na-first-harvestable');
          resolve();
          requestAnimationFrame(this.animate);
        } else requestAnimationFrame(waitForGround);
      };
      requestAnimationFrame(waitForGround);
    });
    // Load optional screens and retain the existing diagnostics namespace in idle slices.
    const prefetch = [loadWorkbench, loadObservatoryModal, loadCodexModal, loadOracleModal, loadLoomModal, loadLabModal, loadForgeModal, loadRefineryModal,
      () => (window as any).__loadMLCore()];
    const schedulePrefetch = () => {
      const load = prefetch.shift();
      if (!load) return;
      const run = () => {
        void Promise.resolve(load()).catch(() => {}).finally(schedulePrefetch);
      };
      if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 15000 });
      else setTimeout(run, 1000);
    };
    setTimeout(schedulePrefetch, 10000);
    if (!this.world.gpuInfo.isFallback && !this.deviceProfile?.benchmarkCached && this.adaptiveQuality?.getMode() === 'auto') {
      const benchmark = () => void detectDeviceProfile({ powerPreference: resolvePowerPreference(getPreferredGpuSetting()) }).then(profile => {
        this.deviceProfile = profile;
        (window as any).__deviceProfile = profile;
        this.adaptiveQuality?.setRecommendation(profile.recommendedTier);
      }).catch(err => console.warn('Deferred GPU benchmark failed:', err));
      if ('requestIdleCallback' in window) requestIdleCallback(benchmark, { timeout: 8000 });
      else setTimeout(benchmark, 1000);
    }
  }

  private groundEntitiesOnTerrain(): void {
    if (!this.world.terrain) return;
    const terrain = this.world.terrain;

    // The streamed terrain and initial shard placement use the same analytic height sampler.
    // Ground player at starting position
    const startY = terrain.getHeight(this.player.position.x, this.player.position.z);
    this.player.position.y = startY;

    // Ground terminals
    for (const term of this.terminals) {
      const y = terrain.getHeight(term.group.position.x, term.group.position.z);
      term.group.position.y = y;
    }

    for (const landmark of [this.world.oracleStone?.group, this.world.loomStructure?.group]) {
      if (landmark) landmark.position.y = terrain.getHeight(landmark.position.x, landmark.position.z);
    }
  }

  public toggleFreeFly(): void {
    const isFree = this.world.toggleFreeFly();
    if (isFree) {
      this.world.freeFlyCamera.camera.position.set(
        this.player.position.x,
        this.player.position.y + 12,
        this.player.position.z + 18
      );
    }
  }

  private spawnTerminals(): void {
    this.terminals.push(
      new WorldTerminal('forge', 'the Forge', 'Build and train models', new THREE.Vector3(0, 0, 0), 0xa78bfa),
      new WorldTerminal('vault', 'the Vault', 'Read and sort your pages', new THREE.Vector3(-14, 0, 12), 0x22d3ee),
      new WorldTerminal('anvil', 'the Tokenizer Forge', 'Melt pages into pieces', new THREE.Vector3(16, 0, -4), 0xff8a3c),
      new WorldTerminal('refinery', 'the Refinery', 'Filter noise, copies and poison', new THREE.Vector3(REFINERY_SITE.x, 0, REFINERY_SITE.z), 0x7ee0c0),
      new WorldTerminal('reactor', 'the Attention Reactor', 'Practise wiring attention', new THREE.Vector3(REACTOR_SITE.x, 0, REACTOR_SITE.z), 0xb58cff)
    );
    for (const terminal of this.terminals) this.world.scene.add(terminal.group);
  }

  private captionSound(sound: string): void {
    if (getInterfaceSettings().captions) this.notifications.captionSound(sound);
  }

  private toggleMute(): void {
    const muted = !this.audio.isMuted();
    this.audio.setMuted(muted);
  }

  public get isTitlePreviewLive(): boolean {
    const recommended = this.deviceProfile?.recommendedTier;
    return this.titlePreview && (recommended === 'medium' || recommended === 'high');
  }

  public pauseTitlePreview(paused: boolean): void {
    this.titleStudioActive = paused;
  }

  public selectAvatar(choice: AvatarId): Promise<void> {
    this.avatarChoice = choice;
    const path = gameplayAvatarModel(choice, this.activeTier, this.world.gpuInfo.isFallback);
    if (this.pendingAvatar?.path === path) return this.pendingAvatar.promise;
    const promise = this.player.loadCharacterModel(path, this.world.renderer).then(async loaded => {
      if (!loaded && this.pendingAvatar?.path === path && !this.player.characterModel) {
        await this.player.loadCharacterModel('/models/character.glb');
      }
    });
    this.pendingAvatar = { path, promise };
    return promise;
  }

  public enterFromTitle(fromStudio = false): void {
    const wasPreview = this.titlePreview;
    this.titlePreview = false;
    this.uiContainer.inert = false;
    if (wasPreview) this.world.targetCameraAngleY = 0;
    if (fromStudio && !this.calmMotion()) {
      this.arrivalProgress = 0;
      this.world.cameraDistance = 5.4;
    }
  }

  private showAvatarTraining(state: AvatarTrainingState): void {
    this.avatarTraining = state;
    this.player.setAvatarTraining(state);
    this.campScene?.trainingProjection.setState(state);
  }

  private openNavigation(surface: Surface, setting?: string, back: Surface | null = null): void {
    if (!this.controllable) return;
    if (surface !== 'commands' && !(surface === 'settings' && back === 'commands')) this.closeAllModals();
    this.releaseMovementKeys();
    this.navigation = surface;
    this.navigationBack = back;
    this.navigationSetting = setting;
    this.robotContainer.hidden = true;
    if (!this.navigationRoot) {
      const container = document.createElement('div');
      container.id = 'app-navigation';
      this.uiContainer.appendChild(container);
      this.navigationRoot = ReactDOM.createRoot(container);
    }
    this.audio.playUIOpen();
    this.renderNavigation();
  }

  private renderNavigation(): void {
    const surface = this.navigation;
    if (!surface || !this.navigationRoot) return;
    const locked: Partial<Record<Tool, MessageKey>> = {};
    if (!ONLINE_URL) locked.rankings = 'offline';
    if (!this.ownModels.length) locked.xray = 'trainFirst';
    else if (!this.gate.isNear(this.player.position, 9)) locked.xray = 'door';
    if (this.activeNearbyTerminal?.type !== 'reactor') locked.reactor = 'atReactor';
    this.navigationRoot.render(React.createElement(Navigation, {
      key: surface,
      surface,
      setting: this.navigationSetting,
      locked,
      onClose: () => this.backFromNavigation(),
      onPick: target => this.pickNavigation(target),
      worldSettings: surface === 'settings' ? translate => React.createElement(WorldPreferences, { ...this.lumenProps(), translate }) : undefined
    }));
  }

  private dismissNavigation(): void {
    if (!this.navigation) return;
    this.navigation = null;
    this.navigationBack = null;
    this.navigationSetting = undefined;
    this.navigationRoot?.render(null);
  }

  private backFromNavigation(): void {
    if (this.navigationBack) {
      this.openNavigation(this.navigationBack);
      return;
    }
    this.dismissNavigation();
    this.audio.playUIClose();
    if (!this.isCampActive && !this.isPanelOpen()) {
      this.robotContainer.hidden = false;
      requestAnimationFrame(() => this.hud.hubButton.focus({ preventScroll: true }));
    }
  }

  private pickNavigation(target: NavigationTarget): void {
    if (target === 'settings' || target.startsWith('setting:')) {
      this.openNavigation('settings', target === 'settings' ? undefined : target.slice(8), this.navigation);
      return;
    }
    this.dismissNavigation();
    if (target.startsWith('codex:')) {
      this.toggleCodex(true, target.slice(6) as CodexConceptId);
      return;
    }
    switch (target) {
      case 'vault': this.toggleVault(true); break;
      case 'refinery': this.toggleRefinery(true); break;
      case 'map': this.minimap.toggle(true); break;
      case 'workbench': this.openWorkbench(); break;
      case 'forge': this.toggleForge(true); break;
      case 'lab': this.toggleLab(true); break;
      case 'oracle': this.toggleOracle(true); break;
      case 'loom': this.toggleLoom(true); break;
      case 'observatory': this.openObservatory(); break;
      case 'codex': this.toggleCodex(true); break;
      case 'reactor': if (this.activeNearbyTerminal?.type === 'reactor') this.startFight(null); break;
      case 'xray': void this.openXray(); break;
      case 'challenges': this.toggleLab(true, 'guess'); break;
      case 'rankings': this.toggleRankings(true); break;
      case 'share': this.toggleLab(true, this.ownModels.length ? 'battle' : 'guess'); break;
      case 'lens':
        this.shardWorld.toggleScanMode();
        this.director.handleEvent(tutorialEvents.lensUsed());
        break;
      case 'sweep': this.shardWorld.triggerSweepNet(this.player.position); break;
      case 'bit': this.openChat(BIT); break;
      case 'controls': this.hud.toggleHelp(true); break;
    }
  }

  /** True while a full-screen panel has the player's attention, so the world stops listening. */
  private isPanelOpen(): boolean {
    return (
      this.navigation !== null || this.capabilityModal.isOpen || this.isVaultOpen || this.isCodexOpen || this.isObservatoryOpen || this.isOracleOpen ||
      this.isLoomOpen || this.isLabOpen || this.isForgeOpen || this.isRefineryOpen || this.chatWith !== null || this.isLiveDuelOpen || this.isRankingsOpen || this.isXrayOpen || this.isWorkbenchOpen || this.isBenchmarkOpen || this.isCharacterDevOpen || this.hud.isHelpOpen
    );
  }

  private releaseMovementKeys(): void {
    Object.assign(this.player.controls, { forward: false, backward: false, left: false, right: false, sprint: false, jump: false });
    this.shardWorld.isHoldingE = false;
  }

  private setupKeybindings(): void {
    window.addEventListener('blur', () => {
      this.releaseMovementKeys();
      clearTimeout(this.hubHold);
      this.hubHold = 0;
    });
    window.addEventListener('keyup', e => {
      if (e.code !== 'Tab' || !this.hubHold) return;
      clearTimeout(this.hubHold);
      this.hubHold = 0;
      this.openNavigation('hub');
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.saveOnlineQuietly(); });
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !this.controllable || this.titlePreview || e.isComposing) return;
      if (e.isTrusted && document.documentElement.dataset.uiInput === 'gamepad') document.documentElement.dataset.uiInput = 'keyboard';
      if (e.code === 'KeyK' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.navigation === 'commands' ? this.backFromNavigation() : this.openNavigation('commands');
        return;
      }
      if (e.code === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
        (!document.activeElement || document.activeElement === document.body) && !this.isPanelOpen() && !this.isCampActive) {
        e.preventDefault();
        if (!e.repeat) this.hubHold = window.setTimeout(() => {
          this.hubHold = 0;
          this.openNavigation('radial');
        }, 350);
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'Escape') {
        if (this.minimap.isOpen) this.minimap.toggle(false);
        else if (this.navigation) this.backFromNavigation();
        else if (this.isPanelOpen()) this.closeAllModals();
        else if (this.isCampActive) this.exitCamp();
        return;
      }

      // Panels: the same key opens and closes, and opening one closes the others.
      const panels: Record<string, () => void> = {
        [KEYMAP.workbench.code]: () => (this.isWorkbenchOpen ? this.closeWorkbench() : this.openWorkbench()),
        [KEYMAP.vault.code]: () => this.toggleVault(),
        [KEYMAP.codex.code]: () => this.toggleCodex(),
        [KEYMAP.oracle.code]: () => this.toggleOracle(),
        [KEYMAP.observatory.code]: () => (this.isObservatoryOpen ? this.closeObservatory() : this.openObservatory()),
        [KEYMAP.loom.code]: () => this.toggleLoom(),
        [KEYMAP.lab.code]: () => this.toggleLab(),
        [KEYMAP.refinery.code]: () => this.toggleRefinery(),
        [KEYMAP.rankings.code]: () => this.toggleRankings(),
        [KEYMAP.chat.code]: () => (this.chatWith ? this.closeChat() : this.openChat(BIT)),
        [KEYMAP.xray.code]: () => (this.isXrayOpen ? this.closeXray() : this.openXray()),
        KeyH: () => {
          // Help lives inside the HUD, which is hidden behind panels and in the Camp.
          if (this.isCampActive) return;
          const open = !this.hud.isHelpOpen;
          this.closeAllModals();
          this.hud.toggleHelp(open);
        },
        KeyM: () => this.toggleMute()
      };
      if (this.navigation) return;
      if (!e.repeat && !e.shiftKey && panels[e.code]) {
        e.preventDefault();
        this.releaseMovementKeys();
        panels[e.code]();
        return;
      }
      if (this.isPanelOpen() || this.isCampActive) return;
      if ((e.code === 'Space' || e.code === 'Enter') && e.target instanceof Element && e.target.closest('button,summary,[role="button"]')) return;

      if (!e.repeat) {
        if (e.code === 'KeyN') return this.minimap.toggle();
        if (e.code === KEYMAP.art_style.code) return this.nextArtStyle();
        if (e.code === 'KeyP') return this.toggleFreeFly();
        if (e.code === KEYMAP.debug_panel.code) return this.toggleDebugPanel();
        if (e.shiftKey && e.code === 'KeyK') return this.openCharacterDev();
        if (e.shiftKey && e.code === 'KeyU') return this.openBenchmark();
        if (e.code === KEYMAP.lens.code) {
          this.shardWorld.toggleScanMode();
          this.director.handleEvent(tutorialEvents.lensUsed());
          return;
        }
        if (e.code === KEYMAP.sweep_net.code) {
          this.shardWorld.triggerSweepNet(this.player.position);
          return;
        }
        if (e.code === KEYMAP.harvest.code) {
          this.shardWorld.isHoldingE = true;
          this.handleInteraction();
          return;
        }
      }

      // Player Movement controls (when not in free-fly)
      if (!this.world.isFreeFly) {
        switch (e.code) {
          case KEYMAP.move_forward.code:
          case 'ArrowUp':
            this.player.controls.forward = true;
            break;
          case KEYMAP.move_backward.code:
          case 'ArrowDown':
            this.player.controls.backward = true;
            break;
          case KEYMAP.move_left.code:
          case 'ArrowLeft':
            this.player.controls.left = true;
            break;
          case KEYMAP.move_right.code:
          case 'ArrowRight':
            this.player.controls.right = true;
            break;
          case 'ShiftLeft':
          case 'ShiftRight':
            this.player.controls.sprint = true;
            break;
          case KEYMAP.jump.code:
            e.preventDefault();
            this.player.controls.jump = true;
            break;
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === KEYMAP.harvest.code) {
        this.shardWorld.isHoldingE = false;
      }

      switch (e.code) {
        case KEYMAP.move_forward.code:
        case 'ArrowUp':
          this.player.controls.forward = false;
          break;
        case KEYMAP.move_backward.code:
        case 'ArrowDown':
          this.player.controls.backward = false;
          break;
        case KEYMAP.move_left.code:
        case 'ArrowLeft':
          this.player.controls.left = false;
          break;
        case KEYMAP.move_right.code:
        case 'ArrowRight':
          this.player.controls.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.player.controls.sprint = false;
          break;
        case KEYMAP.jump.code:
          this.player.controls.jump = false;
          break;
      }
    });
  }

  private handleInteraction(): void {
    if (this.lastInteractionState.targetShard) return; // holding E collects the page
    if (this.lastPromptPoint) setPanelOrigin(innerWidth * this.lastPromptPoint.x / 100, innerHeight * this.lastPromptPoint.y / 100);

    if (this.arena.active) {
      const event = this.arena.interact(this.player.position);
      if (event) this.onArenaEvent(event);
      return;
    }
    const ghost = this.ghostHere();
    if (ghost) {
      this.startFight(ghost);
      return;
    }

    // Same order as the prompt on screen: a fight, a ghost, a person, a crystal, then places.
    if (this.gate.isNear(this.player.position)) {
      this.openXray();
      return;
    }

    const npc = this.characters.nearestNpc(this.player.position);
    if (npc) {
      const line = this.npcLine.get(npc.archetype) ?? 0;
      this.npcLine.set(npc.archetype, (line + 1) % npc.lines.length);
      this.audio.playTerminalInteract();
      // With a voice of their own they answer; without one they say what they always say.
      if (this.companions.mind.wanted) this.openChat({ id: npc.archetype, name: npc.descriptor.name, opening: npc.lines[line], character: `You are ${npc.descriptor.name}, a wise figure in the game NeuroArena. You like to say: "${npc.lines[0]}"` });
      else this.hud.say(npc.descriptor.name, npc.lines[line]);
      return;
    }

    const hit = this.mines.strike(this.player.position);
    if (hit) {
      if (hit.tired) {
        this.audio.playErrorHum();
        this.hud.say(hit.mine.name, `You are out of breath. A strike here costs ${hit.cost} stamina; it comes back while you rest. A tokenizer forged for this kind of text makes every strike cheaper.`);
      } else if (hit.full) {
        this.audio.playErrorHum();
        this.hud.say(hit.mine.name, 'Your Vault is full. Discard some pages at the Vault, then come back.');
      } else if (hit.broke) {
        this.audio.playCrystalStrike(true);
        this.feel.nudge(0.3);
        if (!this.calmMotion()) this.player.holdImpactPose();
        this.companions.did('mine');
        this.pagesSinceTraining++;
        const mined = this.vaultManager.getState().entries.at(-1);
        if (mined) this.feel.collect({ x: this.player.position.x, y: this.player.position.y + 1, z: this.player.position.z }, mined.text, this.activeTokenizer);
        this.director.handleEvent(tutorialEvents.crystalMined());
        this.characters.companion.emit({ type: 'shard_harvested' });
        const { keptCount, tokens } = this.vaultManager.getState().stats;
        this.director.handleEvent(tutorialEvents.harvested(keptCount, tokens));
        if (hit.faulty && !this.faultPointedOut) {
          this.faultPointedOut = true;
          this.hud.say(hit.mine.name, `Something is wrong with this one. Read it at the Refinery (${KEYMAP.refinery.keyLabel}) before a model learns it.`);
        }
        if (hit.emptied) this.hud.say(hit.mine.name, 'This mine is empty. You have everything it had to give.');
      } else {
        this.audio.playCrystalStrike(false);
      }
      return;
    }

    if (this.world.loomStructure?.isPlayerNearby) {
      this.toggleLoom(true);
    } else if (this.world.oracleStone?.isPlayerNearby) {
      this.toggleOracle(true);
    } else if (this.activeNearbyTerminal) {
      this.audio.playTerminalInteract();
      if (this.activeNearbyTerminal.type === 'forge') this.openWorkbench();
      else if (this.activeNearbyTerminal.type === 'anvil') this.toggleForge(true);
      else if (this.activeNearbyTerminal.type === 'refinery') this.toggleRefinery(true);
      else if (this.activeNearbyTerminal.type === 'reactor') this.startFight(null);
      else this.toggleVault(true);
    }
  }

  private openReport(): void {
    this.closeAllModals();
    this.capabilityModal.open({
      activeGpuName: this.world.gpuInfo?.name,
      activeBackend: this.world.gpuInfo?.backend
    });
  }

  public openWorkbench(): void {
    this.closeAllModals();
    this.audio.playUIOpen();
    this.isWorkbenchOpen = true;
    this.director.handleEvent(tutorialEvents.workbenchOpened());

    if (!this.workbenchContainer) {
      this.workbenchContainer = document.createElement('div');
      this.workbenchContainer.id = 'app-workbench-modal-container';
      this.workbenchContainer.style.position = 'fixed';
      this.workbenchContainer.style.inset = '0';
      this.workbenchContainer.style.zIndex = '150';
      this.uiContainer.appendChild(this.workbenchContainer);
      this.workbenchRoot = ReactDOM.createRoot(this.workbenchContainer);
    }

    this.workbenchContainer.style.display = 'block';
    this.workbenchRoot!.render(
      React.createElement(Workbench, {
        vaultManager: this.vaultManager,
        openedAt: Date.now(),
        onClose: () => this.closeWorkbench(),
        onStartCamp: (runtime: any, graph: any) => this.enterCamp(runtime, graph),
        forgedTokenizer: this.forged?.json,
        onInspectNode: (kind: string) => this.director.handleEvent(tutorialEvents.nodeInspected(kind)),
        onOpenObservatory: () => this.openObservatory()
      })
    );
  }

  public closeWorkbench(): void {
    if (this.isWorkbenchOpen) {
      this.audio.playUIClose();
    }
    if (this.workbenchContainer) {
      this.workbenchContainer.style.display = 'none';
    }
    this.isWorkbenchOpen = false;
  }

  public openObservatory(): void {
    this.closeAllModals();
    this.director.handleEvent(tutorialEvents.observatoryEntered());
    this.hasOpenedObservatory = true;
    const mine = this.playerModels.find((m) => m.id === this.oracleModelId) ?? this.ownModels[0];
    this.audio.playUIOpen();
    this.isObservatoryOpen = true;

    if (!this.observatoryContainer) {
      this.observatoryContainer = document.createElement('div');
      this.observatoryContainer.id = 'app-observatory-modal-container';
      this.observatoryContainer.style.position = 'fixed';
      this.observatoryContainer.style.inset = '0';
      this.observatoryContainer.style.zIndex = '200';
      this.uiContainer.appendChild(this.observatoryContainer);
      this.observatoryRoot = ReactDOM.createRoot(this.observatoryContainer);
    }

    this.observatoryContainer.style.display = 'block';
    this.observatoryRoot!.render(
      React.createElement(ObservatoryModal, {
        isOpen: true,
        onClose: () => this.closeObservatory(),
        customModel: mine ? toTinyGPT(mine) : null,
        customModelName: mine ? `${mine.name} (yours)` : undefined,
        bpeTokenizer: (mine ? ByteBPE.fromJSON(mine.tokenizerJson) : this.shippedBpe) || this.activeRuntime?.tokenizer || null,
        compatibilityMode: this.isCompatibilityMode()
      })
    );
  }

  public closeObservatory(): void {
    if (this.isObservatoryOpen) {
      this.audio.playUIClose();
    }
    if (this.observatoryContainer) {
      this.observatoryContainer.style.display = 'none';
    }
    this.isObservatoryOpen = false;
  }

  public openBenchmark(): void {
    this.closeAllModals();
    this.audio.playUIOpen();
    this.isBenchmarkOpen = true;

    if (!this.benchmarkContainer) {
      this.benchmarkContainer = document.createElement('div');
      this.benchmarkContainer.id = 'app-benchmark-modal-container';
      this.benchmarkContainer.style.position = 'fixed';
      this.benchmarkContainer.style.inset = '0';
      this.benchmarkContainer.style.zIndex = '220';
      this.uiContainer.appendChild(this.benchmarkContainer);
      this.benchmarkRoot = ReactDOM.createRoot(this.benchmarkContainer);
    }

    this.benchmarkContainer.style.display = 'block';
    this.benchmarkRoot!.render(
      React.createElement(BenchmarkModal, {
        isOpen: true,
        onClose: () => this.closeBenchmark(),
        harness: this.benchmarkHarness,
        currentTier: this.activeTier
      })
    );
  }

  public closeBenchmark(): void {
    if (this.isBenchmarkOpen) {
      this.audio.playUIClose();
    }
    if (this.benchmarkContainer) {
      this.benchmarkContainer.style.display = 'none';
    }
    this.isBenchmarkOpen = false;
  }

  public openCharacterDev(): void {
    this.closeAllModals();
    this.audio.playUIOpen();
    this.isCharacterDevOpen = true;

    if (!this.characterDevContainer) {
      this.characterDevContainer = document.createElement('div');
      this.characterDevContainer.id = 'app-character-dev-modal-container';
      this.characterDevContainer.style.position = 'fixed';
      this.characterDevContainer.style.inset = '0';
      this.characterDevContainer.style.zIndex = '220';
      this.uiContainer.appendChild(this.characterDevContainer);
      this.characterDevRoot = ReactDOM.createRoot(this.characterDevContainer);
    }

    this.characterDevContainer.style.display = 'block';
    this.characterDevRoot!.render(
      React.createElement(CharacterDevModal, {
        isOpen: true,
        onClose: () => this.closeCharacterDev(),
        player: this.player
      })
    );
  }

  public closeCharacterDev(): void {
    if (this.isCharacterDevOpen) {
      this.audio.playUIClose();
    }
    if (this.characterDevContainer) {
      this.characterDevContainer.style.display = 'none';
    }
    this.isCharacterDevOpen = false;
  }

  public enterCamp(runtime: RealRuntime, graph: any): void {
    this.closeWorkbench();
    this.closeAllModals();
    this.activeRuntime = runtime;
    this.activeRuntime.setDeviceContext(this.activeTier, this.deviceProfile?.batterySaverHint ?? false);
    this.director.handleEvent(tutorialEvents.trainingStarted());

    const modelNode = graph?.nodes?.find((n: any) => n.kind === 'model');
    if (modelNode?.data?.preset === 'Pebble' || modelNode?.data?.preset === 'Spark') this.director.handleEvent(tutorialEvents.sprintStarted());
    const nLayers = modelNode?.data?.nLayers ?? 3;

    if (this.campScene) {
      this.campScene.dispose();
    }

    this.campScene = new CampScene(nLayers, (fraction: number, _delayMs: number) => {
      // TrainingClient.setThrottle: 1.0 is full speed, fraction is amount yielded to rendering
      runtime.setThrottle(1.0 - fraction);
    });
    this.campScene.enterCamp(nLayers);
    this.showAvatarTraining({ phase: 'training' });

    // Setup overlay container if needed
    if (!this.campOverlayContainer) {
      this.campOverlayContainer = document.createElement('div');
      this.campOverlayContainer.id = 'app-camp-overlay-container';
      this.campOverlayContainer.style.position = 'fixed';
      this.campOverlayContainer.style.inset = '0';
      this.campOverlayContainer.style.zIndex = '140';
      this.campOverlayContainer.style.pointerEvents = 'none';
      this.uiContainer.appendChild(this.campOverlayContainer);
      this.campOverlayRoot = ReactDOM.createRoot(this.campOverlayContainer);
    }
    this.campOverlayContainer.style.display = 'block';

    if (this.campUnsubscribe) {
      this.campUnsubscribe();
    }

    this.latestStepStats = null;
    this.latestSample = null;
    this.isTrainingCompleted = false;
    this.playerPausedTraining = false;

    this.feel.trainingStarted();
    this.companions.did('train');
    this.pagesSinceTraining = 0;
    let bestValSeen = Infinity;
    let firstLoss = 0;
    const runtimeTokenizerId: string = (runtime as any).tokenizerId || SHIPPED_TOKENIZER_ID;
    const runtimeCharsPerTok: number = (runtime as any).charsPerTokenVal || CORPUS_PROVENANCE.charsPerToken.val;
    const runtimeGates = (runtime as any).liveGates;

    let liveBigramLoss: number;
    let liveTrigramLoss: number;
    let gateTokenizerId = SHIPPED_TOKENIZER_ID;

    if (runtimeGates && runtimeGates.tokenizerId === runtimeTokenizerId) {
      liveBigramLoss = runtimeGates.bigramTok;
      liveTrigramLoss = runtimeGates.trigramTok;
      gateTokenizerId = runtimeGates.tokenizerId;
    } else if (this.shippedBpe && this.shippedValTokens) {
      const activeTok = (runtime as any).tokenizer && (runtime as any).tokenizer.vocabSize > 0
        ? (runtime as any).tokenizer
        : this.shippedBpe;
      const activeVal = (runtime as any).valTokens && (runtime as any).valTokens.length >= 100
        ? (runtime as any).valTokens
        : this.shippedValTokens;
      const vaultTokensForCamp = (runtime as any).trainTokens && (runtime as any).trainTokens.length >= 100
        ? (runtime as any).trainTokens
        : this.vaultManager.vaultToTokenStream(activeTok).trainTokens;
      gateTokenizerId = (runtime as any).tokenizerId || SHIPPED_TOKENIZER_ID;
      if (vaultTokensForCamp && vaultTokensForCamp.length >= 100) {
        const engine = new NGramEngine(activeTok, activeTok.vocabSize);
        engine.build(vaultTokensForCamp, 3);
        liveBigramLoss = engine.valLoss(2, activeVal, runtimeCharsPerTok, 'kn').valLossPerToken;
        liveTrigramLoss = engine.valLoss(3, activeVal, runtimeCharsPerTok, 'kn').valLossPerToken;
      } else {
        liveBigramLoss = NGRAM_CANONICAL_GATES.bigram;
        liveTrigramLoss = NGRAM_CANONICAL_GATES.trigram;
      }
    } else {
      liveBigramLoss = NGRAM_CANONICAL_GATES.bigram;
      liveTrigramLoss = NGRAM_CANONICAL_GATES.trigram;
    }

    assertSameTokenizerForGate(runtimeTokenizerId, gateTokenizerId, 'Camp Beat-5 gate');
    this.campScene?.setVaultBaselines(liveBigramLoss, liveTrigramLoss);
    const notifiedBaselines = new Set<string>();
    let lastCheckpointNotice = -Infinity;
    let noticedCheckpoint = 0;

    this.campUnsubscribe = runtime.subscribe({
      onStep: (stats) => {
        this.latestStepStats = stats;
        this.feel.trainingStep(stats, 2048);
        this.campScene?.onTrainingStep(stats);
        if (firstLoss === 0) firstLoss = stats.trainLoss;
        if (stats.trainLoss > 0 && stats.trainLoss < firstLoss - 0.4) this.director.handleEvent(tutorialEvents.lossImproved(stats.step));

        const companion = this.characters.companion;
        if (stats.valLoss > 0 && stats.valLoss < bestValSeen) {
          companion.emit({ type: 'loss_drop', delta: Number.isFinite(bestValSeen) ? bestValSeen - stats.valLoss : 0 });
          bestValSeen = stats.valLoss;
          for (const [name, baseline] of [['bigram', liveBigramLoss], ['trigram', liveTrigramLoss]] as const) {
            if (bestValSeen >= baseline || notifiedBaselines.has(name)) continue;
            notifiedBaselines.add(name);
            this.notifications.show(`Validation loss is below the ${name} baseline.`, 'healthy');
            this.audio.playUISuccess();
          }
        } else if (stats.valLoss > bestValSeen + 0.12) {
          companion.emit({ type: 'overfitting', gap: stats.valLoss - bestValSeen });
        } else if (stats.tokensPerSec > 0) {
          companion.emit({ type: 'training_tick', stepsPerSec: stats.tokensPerSec / 2048 });
        }
        this.showAvatarTraining({
          phase: this.playerPausedTraining ? 'paused' : 'training',
          tokensPerSecond: stats.tokensPerSec, loss: stats.trainLoss, validated: bestValSeen < liveBigramLoss
        });
        if (runtime.bestStep > noticedCheckpoint && performance.now() - lastCheckpointNotice >= 3500) {
          noticedCheckpoint = runtime.bestStep;
          lastCheckpointNotice = performance.now();
          this.notifications.show(`New best checkpoint at step ${noticedCheckpoint.toLocaleString('en-US')}.`, 'checkpoint');
          this.audio.playUISuccess();
        }
      },
      onSample: (sample) => {
        this.latestSample = sample;
        this.campScene?.onSampleGenerated(sample);
      },
      onFinding: (finding) => {
        this.campScene?.onDiagnosticsFindings([finding]);
        this.director.handleEvent(tutorialEvents.troubleSeen(finding.id));
        this.characters.companion.emit(finding.id === 'train-val-leakage' ? { type: 'leakage_detected', score: 1 } : { type: 'loss_spike', delta: 1 });
        if (finding.id === 'train-val-leakage') {
          this.notifications.show('Possible validation leakage. Check the data split in Mentor’s notes.', 'divergence');
          this.audio.playUIWarning();
        }
      },
      onDiagnostics: (findings) => {
        this.campScene?.onDiagnosticsFindings(findings);
      },
      onStateChange: (state, error) => {
        this.playerPausedTraining = state === 'paused';
        const phase = state === 'running' ? 'training' : state === 'completed' ? 'finished' : state === 'paused' ? 'paused' : 'collecting';
        this.showAvatarTraining(phase === 'collecting' ? { phase } : { ...this.avatarTraining, phase });
        if (state === 'paused') this.feel.trainingPaused();
        if (state === 'error') {
          this.feel.trainingEnded(true);
          this.setFocusTraining(false);
          this.trainingPausedForFrames = false;
          this.updateTrainingControls();
          if (this.isCampActive) {
            this.closeAllModals();
            this.exitCamp();
          }
          const divergence = /diverg|non.finite|gradient.*explod/i.test(error ?? '');
          const fix = divergence ? 'Loss became unstable. Lower the learning rate in the Workbench and try again.' : `${error ?? 'Something went wrong.'} Open the Workbench to try again.`;
          this.notifications.show(divergence ? 'Training paused by instability' : 'Training stopped', 'divergence');
          this.audio.playUIWarning();
          this.hud.say('Training stopped', fix);
        }
        if (state === 'completed') {
          this.isTrainingCompleted = true;
          this.feel.trainingEnded(false);
          this.notifications.show('Training finished. Your best model is ready.', 'checkpoint');
          this.audio.playUISuccess();
          const trained = runtime.playerModel;
          if (trained) this.companions.mind.remember(`The player trained the model ${trained.name} on ${trained.pages} pages. Its loss on unseen plays was ${trained.bestValLoss.toFixed(2)}.`);
          if (trained?.bigramLoss && trained.bestValLoss < trained.bigramLoss) this.feel.passed('Beats counting!');
          this.setFocusTraining(false);
          this.trainingPausedForFrames = false;
          this.updateTrainingControls();
          this.campScene?.onTrainingFinished();
          this.renderCampOverlay();
          if (runtime.playerModel) this.adoptModels([runtime.playerModel, ...this.playerModels], true);
          this.characters.companion.emit({ type: 'checkpoint_saved' });
          this.director.handleEvent(tutorialEvents.modelTrained(bestValSeen, liveBigramLoss, runtime.playerModel?.trainTokens ?? 0));
          void this.hearFirstWords();
          setTimeout(() => void this.saveOnlineQuietly(), 5000); // once the model is stored
        }
      }
    });

    this.isCampActive = true;
    this.portalStartedAt = performance.now();
    this.portalHandoffAt = -Infinity;
    this.shardHudContainer.hidden = true;
    this.renderCampOverlay();
  }

  public exitCamp(): void {
    if (!this.isCampActive) return;

    this.isCampActive = false;
    this.portalStartedAt = performance.now();
    this.portalHandoffAt = -Infinity;
    this.shardHudContainer.hidden = false;
    // Walking out with a finished model: one ring of light runs out over the world.
    if (this.isTrainingCompleted) setTimeout(() => this.world.pulseGrid(), 900);
    if (this.campScene) {
      this.campScene.audio.stop();
    }
    if (this.campOverlayContainer) {
      this.campOverlayContainer.style.display = 'none';
    }
  }

  /** Lets the finished model speak for itself on the completion screen (and warms up the Oracle). */
  private async hearFirstWords(): Promise<void> {
    this.latestSample = null;
    try {
      const generator = await this.getSpeakingGenerator();
      let output = '';
      for await (const t of generator.generate('ROMEO.\n', { temperature: 0.8, topK: 12, topP: 0.92, maxTokens: 60, seed: 7 })) output += t.token;
      this.latestSample = { checkpointStep: this.playerModels[0]?.bestStep ?? 0, prompt: 'ROMEO.\n', output };
    } catch (err) {
      console.warn('The new model could not be sampled:', err);
    }
    this.renderCampOverlay();
  }

  private renderCampOverlay(): void {
    if (!this.isCampActive || !this.campScene || !this.campOverlayRoot) return;

    const mine = this.activeRuntime?.playerModel;
    this.campOverlayRoot.render(
      React.createElement(CampOverlay, {
        cameraMode: this.campScene.cameraMode,
        fpsSetting: this.campScene.fpsSetting,
        isMuted: this.campScene.audio.getIsMuted(),
        throttleState: this.campScene.getThrottleState(),
        step: this.latestStepStats?.step,
        maxSteps: this.latestStepStats?.maxSteps,
        trainLoss: this.latestStepStats?.trainLoss,
        valLoss: this.latestStepStats?.valLoss,
        etaSeconds: this.latestStepStats?.etaSeconds,
        tokensPerSec: this.latestStepStats?.tokensPerSec,
        history: this.activeRuntime?.getHistory(),
        bestStep: this.activeRuntime?.bestStep,
        bestLoss: this.activeRuntime?.bestValLoss,
        paused: this.playerPausedTraining,
        onPause: () => this.activeRuntime?.pause(),
        onResume: () => {
          this.trainingPausedForFrames = false;
          this.activeRuntime?.resume();
        },
        onStop: () => {
          this.activeRuntime?.stop();
          this.setFocusTraining(false);
          this.trainingPausedForFrames = false;
          this.feel.trainingEnded(false);
          this.exitCamp();
          this.notifications.show('Training stopped. Your pages are still in the Vault.', 'data');
        },
        onOverheat: (on: boolean) => {
          this.activeRuntime?.setOverheated(on);
          this.feel.rig(on);
        },
        onRigSound: (kind: 'spark' | 'vent' | 'overheat' | 'cooled') => {
          if (kind === 'spark' || kind === 'vent') this.director.handleEvent(tutorialEvents.rigTended());
          if (kind === 'spark') this.audio.playCrystalStrike(false);
          else if (kind === 'vent') this.audio.playForgeMelt();
          else if (kind === 'overheat') this.audio.playErrorHum();
          else this.audio.playCodexDiscovery();
        },
        mascot: React.createElement(LiveMascot, { store: this.feel.mascot, size: 110, bubble: 'right' }),
        landscape: React.createElement(LandscapeLive, { points: this.feel.losses, maxSteps: this.latestStepStats?.maxSteps ?? 1, done: this.isTrainingCompleted }),
        finalSample: this.latestSample || undefined,
        findings: this.campScene.mentorsNotes?.getFindings() || [],
        isCompleted: this.isTrainingCompleted,
        notice: this.activeRuntime?.fallbackReason ? 'Training moved to the processor: the graphics card could not be used, so a small model is training with WebAssembly instead.' : undefined,
        result: this.isTrainingCompleted && mine ? {
          name: mine.name, params: mine.params, pages: mine.pages, tokens: mine.trainTokens, bestValLoss: mine.bestValLoss,
          bestStep: mine.bestStep, steps: mine.steps, bigramLoss: mine.bigramLoss, finalValLoss: this.latestStepStats?.valLoss ?? mine.bestValLoss
        } : undefined,
        onNameModel: (name: string) => mine && this.renameModel(mine, name),
        onReturnToWorld: () => this.exitCamp(),
        onChangeCameraMode: (mode: CameraMode) => this.campScene?.setCameraMode(mode),
        onChangeFpsSetting: (target: FpsTargetSetting) => this.campScene?.setFpsTarget(target),
        onToggleMute: () => {
          if (this.campScene?.audio) {
            this.campScene.audio.setMuted(!this.campScene.audio.getIsMuted());
          }
        },
        onOpenOracle: () => this.toggleOracle(true),
        onOpenLab: () => this.toggleLab(true, 'guess'),
        onOpenAutopsy: () => {
          this.exitCamp();
          this.openWorkbench();
        }
      })
    );
  }

  public toggleDebugPanel(open?: boolean): void {
    this.isDebugPanelOpen = open !== undefined ? open : !this.isDebugPanelOpen;
    this.renderDebugPanel();
  }

  private renderDebugPanel(): void {
    if (!this.world.environment) return;
    this.debugRoot.render(
      React.createElement(EnvironmentDebugPanel, {
        environment: this.world.environment,
        isOpen: this.isDebugPanelOpen,
        onClose: () => this.toggleDebugPanel(false),
        onQualityChange: (tier: QualityTier) => {
          this.world.setQualityTier(tier);
          this.feel?.setQuality(tier);
          this.characters?.setQualityTier(tier);
          this.statsOverlay.selectTier(tier);
        },
        onOpenBenchmark: () => this.openBenchmark()
      })
    );
  }

  private closeAllModals(): void {
    this.dismissNavigation();
    this.closeWorkbench();
    this.closeObservatory();
    this.closeBenchmark();
    this.closeCharacterDev();
    this.capabilityModal.close();
    this.hud.toggleHelp(false);
    this.minimap?.toggle(false);
    if (this.isDebugPanelOpen) {
      this.toggleDebugPanel(false);
    }
    if (this.isVaultOpen) {
      this.toggleVault(false);
    }
    if (this.isCodexOpen) {
      this.toggleCodex(false);
    }
    if (this.isOracleOpen) {
      this.toggleOracle(false);
    }
    if (this.isLoomOpen) {
      this.toggleLoom(false);
    }
    if (this.isLabOpen) this.toggleLab(false);
    if (this.isForgeOpen) this.toggleForge(false);
    if (this.isRefineryOpen) this.toggleRefinery(false);
    if (this.isRankingsOpen) this.toggleRankings(false);
    if (this.chatWith) this.closeChat();
    if (this.isLiveDuelOpen) this.toggleLiveDuel(false);
    if (this.isXrayOpen) this.closeXray();
  }

  public setPhotoSpot(spotId: string, qualityTier?: QualityTier): void {
    const spot = PHOTO_SPOTS[spotId];
    if (!spot) {
      console.warn(`[PhotoSpot] Unknown spot ID: ${spotId}`);
      return;
    }
    if (qualityTier) {
      this.world.setQualityTier(qualityTier);
      this.feel?.setQuality(qualityTier);
      this.characters?.setQualityTier(qualityTier);
    }
    this.closeAllModals();
    this.world.isFreeFly = true;

    const terrain = this.world.terrain;
    const getH = (x: number, z: number) => (terrain ? terrain.getHeight(x, z) : 15);

    const camGround = getH(spot.camPos[0], spot.camPos[2]);
    const camY = Math.max(spot.camPos[1], camGround + 3.5);

    const playerGround = getH(spot.playerPos[0], spot.playerPos[2]);
    const playerY = Math.max(spot.playerPos[1], playerGround);

    const lookGround = getH(spot.lookAt[0], spot.lookAt[2]);
    const lookY = Math.max(spot.lookAt[1], lookGround + 1.8);

    this.world.camera.position.set(spot.camPos[0], camY, spot.camPos[2]);
    this.world.camera.lookAt(new THREE.Vector3(spot.lookAt[0], lookY, spot.lookAt[2]));
    if (this.world.freeFlyCamera?.camera) {
      this.world.freeFlyCamera.camera.position.set(spot.camPos[0], camY, spot.camPos[2]);
      this.world.freeFlyCamera.camera.lookAt(new THREE.Vector3(spot.lookAt[0], lookY, spot.lookAt[2]));
    }
    this.player.position.set(spot.playerPos[0], playerY, spot.playerPos[2]);
    this.world.environment.timeOfDay.setTime(spot.timeHours);
    this.world.environment.timeOfDay.isPaused = true;

    // Force chunk loading and environmental update
    if (this.world.terrain) {
      this.world.terrain.update(this.world.camera.position, performance.now() * 0.001, this.player.position);
    }
    this.world.environment.update(0.016, performance.now() * 0.001, this.player.position);
    this.world.render();
  }

  public openUIScreen(screenId: string): void {
    this.closeAllModals();
    if (screenId === 'hud') {
      this.updateHUD();
    } else if (screenId === 'vault') {
      this.toggleVault(true);
    } else if (screenId === 'workbench') {
      this.openWorkbench();
    } else if (screenId === 'camp') {
      void import('@na/ui/workbench/RealRuntime.js').then(({ RealRuntime }) => {
        this.enterCamp(new RealRuntime({ vaultManager: this.vaultManager }), null);
      });
    } else if (screenId === 'codex') {
      this.toggleCodex(true, 'attention');
    } else if (screenId === 'observatory') {
      this.openObservatory();
    } else if (screenId === 'benchmark') {
      this.openBenchmark();
    } else if (screenId === 'character' || screenId === 'character-dev') {
      this.openCharacterDev();
    } else if (screenId === 'oracle') {
      this.toggleOracle(true);
    }
  }

  public toggleVault(open?: boolean): void {
    const nextState = open !== undefined ? open : !this.isVaultOpen;
    if (nextState && !this.isVaultOpen) this.closeAllModals();
    if (nextState !== this.isVaultOpen) {
      if (nextState) this.audio.playUIOpen();
      else this.audio.playUIClose();
    }
    this.isVaultOpen = nextState;
    this.renderShardHUD();
  }

  public toggleCodex(open?: boolean, entryId?: CodexConceptId): void {
    const nextState = open !== undefined ? open : !this.isCodexOpen;
    if (nextState && !this.isCodexOpen) this.closeAllModals();
    if (nextState !== this.isCodexOpen) {
      if (nextState) this.audio.playUIOpen();
      else this.audio.playUIClose();
    }
    this.isCodexOpen = nextState;
    if (nextState) this.codexInitialEntry = entryId;
    if (this.isCodexOpen) {
      this.director.handleEvent(tutorialEvents.codexOpened());
    }
    this.renderCodex();
  }

  private renderCodex(): void {
    this.codexRoot.render(
      React.createElement(CodexModal, {
        isOpen: this.isCodexOpen,
        initialEntryId: this.codexInitialEntry,
        onEntryOpened: this.recordCodexPage,
        completedStepIds: this.director.getState().progress.completedStepIds,
        onClose: () => this.toggleCodex(false)
      })
    );
  }

  private recordCodexPage = (id: CodexConceptId): void => {
    if (this.openedCodexPages.has(id)) return;
    this.openedCodexPages.add(id);
    try { localStorage.setItem('na_opened_codex_pages', JSON.stringify([...this.openedCodexPages])); } catch {}
  };

  private isCompatibilityMode(): boolean {
    const hwBackend = this.deviceProfile?.trainingBackend ?? 'webgpu';
    const override = resolveTrainerOverride();
    return selectEffectiveTrainerBackend(hwBackend, override) === 'cpu-wasm';
  }

  /** Makes models available to the Oracle and Observatory. The newest one speaks first. */
  private adoptModels(models: PlayerModel[], selectNewest = this.playerModels.length === 0): void {
    this.playerModels = models.filter((m, i) => models.findIndex((o) => o.id === m.id) === i);
    if (selectNewest && this.playerModels.length > 0) this.oracleModelId = this.playerModels[0].id;
    this.characters.companion.emit({ type: 'evolve', stage: this.ownModels.length === 0 ? 'pebble' : this.ownModels.some((m) => m.bigramLoss && m.bestValLoss < m.bigramLoss) ? 'elder_s' : 'scout' });
    if (this.isOracleOpen) this.renderOracle();
    if (this.isLabOpen) this.renderLab();
    this.refreshHauntings();
  }

  /** Models this player trained; friends' models can speak but never count as progress. */
  private get ownModels(): PlayerModel[] {
    return this.playerModels.filter((m) => !m.imported);
  }

  private async saveModelFile(id: string): Promise<void> {
    const model = this.playerModels.find((m) => m.id === id) ?? await this.companions.speaker(id);
    if (!model) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([encodePlayerModel(model) as Uint8Array<ArrayBuffer>]));
    link.download = `${model.name.replace(/[^\w-]+/g, '_')}.napm`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** Loads a model file and returns its id. Only the player's own backups come back as their own work. */
  private async loadModelFile(file: File): Promise<string> {
    const model = decodePlayerModel(new Uint8Array(await file.arrayBuffer()));
    model.imported = model.owner !== getPlayerId();
    const known = this.playerModels.find((m) => m.id === model.id);
    if (known && !known.imported) return known.id;
    await savePlayerModel(model);
    this.forgetGenerator(model.id);
    this.adoptModels([...this.playerModels.filter((m) => m.id !== model.id), model].sort((a, b) => b.trainedAt - a.trainedAt), false);
    return model.id;
  }

  private async continueLine(modelId: string, prompt: string, seed: number): Promise<string> {
    const generator = await this.getSpeakingGenerator(modelId);
    let text = '';
    for await (const t of generator.generate(prompt, { temperature: 0.8, topK: 40, topP: 0.92, maxTokens: 36, seed })) text += t.token;
    return text;
  }

  private async getSpeakingGenerator(modelId = this.oracleModelId): Promise<TextGenerator> {
    const mine = this.playerModels.find((m) => m.id === modelId) ?? (modelId ? await this.companions.speaker(modelId) : null);
    if (!mine) return this.getElderGenerator();
    let generator = this.playerGenerators.get(mine.id);
    if (!generator) {
      generator = createPlayerGenerator(mine, this.isCompatibilityMode(), () => this.getSpeechGpu());
      generator.catch(() => this.playerGenerators.delete(mine.id)); // let the next attempt start clean
    }
    // Most recent last. Keeping one spare lets a model finish its line after the player picks another.
    this.playerGenerators.delete(mine.id);
    this.playerGenerators.set(mine.id, generator);
    for (const id of [...this.playerGenerators.keys()].slice(0, -2)) this.forgetGenerator(id);
    return generator;
  }

  private forgetGenerator(id: string): void {
    const generator = this.playerGenerators.get(id);
    this.playerGenerators.delete(id);
    generator?.then((g) => g.destroy?.(), () => {});
  }

  private getSpeechGpu(): Promise<GpuContext> {
    if (!this.speechGpu) {
      const forget = () => {
        this.speechGpu = null;
        this.elder = null;
        this.playerGenerators.clear();
      };
      this.speechGpu = GpuContext.create(forget);
      this.speechGpu.catch(forget);
    }
    return this.speechGpu;
  }

  /** What the Oracle's beams are computed from: the weights of the model that speaks. */
  private elderSource: AttentionSource | null = null;
  private loadAttentionSource = async (id: string): Promise<AttentionSource | null> => {
    const mine = this.playerModels.find((m) => m.id === id) ?? await this.companions.speaker(id);
    if (mine) return { config: mine.config, weights: mine.weights, tokenizer: ByteBPE.fromJSON(mine.tokenizerJson) };
    await this.getElderGenerator();
    return this.elderSource;
  };

  /** The shipped Elder: full size on WebGPU, the 287 KB Elder Pebble on the CPU. */
  private async getElderGenerator(): Promise<TextGenerator> {
    if (this.elder) return this.elder;
    const ml = await import('@na/ml-core');
    await this.shippedAssetsReady;
    const tokenizer = this.shippedBpe;
    if (!tokenizer) throw new Error('The tokenizer could not be downloaded. Check your connection and try again.');
    if (this.isCompatibilityMode()) {
      const { manifest, weights } = await ml.loadElderPebbleCheckpoint();
      this.elder = new ml.CpuOracleGenerator(manifest.config, weights, tokenizer);
      this.elderSource = { config: manifest.config, weights, tokenizer };
    } else {
      const [context, { manifest, weights }] = await Promise.all([this.getSpeechGpu(), ml.loadElderCheckpoint('/assets/elder_preset_s.bin')]);
      this.elder = new ml.GpuKvModel(context, manifest.config, weights, tokenizer);
      this.elderSource = { config: manifest.config, weights, tokenizer };
    }
    return this.elder;
  }

  public toggleOracle(open?: boolean): void {
    const nextState = open !== undefined ? open : !this.isOracleOpen;
    if (nextState !== this.isOracleOpen) {
      if (nextState) {
        this.closeAllModals();
        this.audio.playOracleCommune();
      } else {
        this.audio.playUIClose();
      }
    }
    this.isOracleOpen = nextState;
    this.renderOracle();
  }

  private renameModel(model: PlayerModel, name: string): void {
    if (model.name === name) return;
    model.name = name;
    void savePlayerModel(model).catch((err) => console.warn('Could not save the new name:', err));
    if (this.isOracleOpen) this.renderOracle();
  }

  private describeModel(m: PlayerModel): string {
    const versus = m.bigramLoss ? `, ${m.bestValLoss < m.bigramLoss ? 'beats' : 'behind'} counting (${m.bigramLoss.toFixed(2)})` : '';
    return `${Math.round(m.params / 1000)}k weights, ${m.pages} pages, ${Math.round(m.trainTokens / 1000)}k tokens, loss ${m.bestValLoss.toFixed(2)}${versus}`;
  }

  private renderOracle(): void {
    const speakingElder = !this.playerModels.some((m) => m.id === this.oracleModelId) && !this.companions.adapters.some((a) => a.id === this.oracleModelId);
    this.oracleRoot.render(
      React.createElement(OracleModal, {
        isOpen: this.isOracleOpen,
        models: [
          ...this.playerModels.map((m) => ({ id: m.id, name: m.imported ? `${m.name} (friend)` : m.name, detail: this.describeModel(m), mine: true })),
          ...this.companions.adapters.map((a) => ({ id: a.id, name: a.name, detail: `The Elder with an adapter from ${a.pages} pages: loss on such pages ${a.before.toFixed(2)} → ${a.after.toFixed(2)}`, mine: true })),
          { id: ELDER_ID, name: 'The Elder', detail: this.isCompatibilityMode() ? '270k weights, made by the game (287 KB download)' : '941k weights, trained on 40 plays, made by the game', mine: false }
        ],
        activeModelId: speakingElder ? ELDER_ID : this.oracleModelId,
        onSelectModel: (id: string) => {
          this.oracleModelId = id;
          this.renderOracle();
        },
        onRenameModel: (id: string, name: string) => {
          const model = this.playerModels.find((m) => m.id === id);
          if (model) this.renameModel(model, name);
          else void this.companions.rename(id, name);
        },
        onExportModel: (id: string) => {
          void this.saveModelFile(id);
        },
        onImportModel: async (file: File) => {
          this.oracleModelId = await this.loadModelFile(file);
          this.renderOracle();
        },
        onDeleteModel: (id: string) => {
          this.forgetGenerator(id);
          if (this.companions.adapters.some((a) => a.id === id)) return this.forgetLesson(id);
          void deletePlayerModel(id).catch((err) => console.warn('Could not delete the model:', err));
          this.adoptModels(this.playerModels.filter((m) => m.id !== id), this.oracleModelId === id);
        },
        onClose: () => this.toggleOracle(false),
        onOpenCodex: (entryId?: string) => this.toggleCodex(true, entryId as CodexConceptId),
        onPrompted: () => {
          this.companions.did('talk');
          this.director.handleEvent(tutorialEvents.modelPrompted());
        },
        onForkBranch: () => {
          this.audio.playOracleBranchFork();
          this.director.getTelemetry().recordOracleBranchFork();
        },
        teach: this.isOracleOpen ? React.createElement(TeachPanel, {
          pages: this.vaultManager.getState().stats.keptCount,
          adapters: this.companions.adapters,
          onTeach: (report, signal) => this.companions.teach(report, signal),
          onSpeak: (id: string) => {
            this.oracleModelId = id;
            this.renderOracle();
          },
          onDelete: (id: string) => this.forgetLesson(id)
        }) : undefined,
        loadAttentionSource: this.loadAttentionSource,
        onGenerateLive: async (promptText, options, onToken, signal) => {
          const model = await this.getSpeakingGenerator();
          for await (const tokenStep of model.generate(promptText, { ...options, signal })) {
            if (signal?.aborted) break;
            onToken(tokenStep as any);
          }
        }
      })
    );
  }

  public toggleLoom(open?: boolean): void {
    const nextState = open !== undefined ? open : !this.isLoomOpen;
    if (nextState && !this.isLoomOpen) this.closeAllModals();
    if (nextState !== this.isLoomOpen) {
      if (nextState) {
        this.audio.playUIOpen();
        this.director.handleEvent(tutorialEvents.loomOpened());
      } else {
        this.audio.playUIClose();
      }
    }
    this.isLoomOpen = nextState;
    if (this.isLoomOpen && (!this.shippedBpe || !this.shippedValTokens)) {
      this.shippedAssetsReady.then(() => {
        if (this.isLoomOpen) this.renderLoom();
      });
    }
    this.renderLoom();
  }

  /** The tokenizer every strike and training run uses. */
  private get activeTokenizer(): ByteBPE | null {
    if (!this.forged) return this.shippedBpe;
    try {
      this.forgedBpe ??= ByteBPE.fromJSON(this.forged.json);
      return this.forgedBpe;
    } catch {
      return this.shippedBpe;
    }
  }

  /** Stamina per strike: longer sequences are more work, so it depends on how well the tokenizer cuts this mine's text. */
  public strikeCostIn(id: MineId): number {
    const cached = this.strikeCosts.get(id);
    if (cached !== undefined) return cached;
    const bpe = this.activeTokenizer;
    if (!bpe) return strikeCost(0.45, false);
    const text = mineTexts(id).slice(0, 6).join('\n\n');
    const cost = strikeCost(bpe.encode(text).length / Math.max(1, text.length), Boolean(this.hauntingOf(id)));
    this.strikeCosts.set(id, cost);
    return cost;
  }

  /** A bigger vocabulary is a heavier pack. */
  private applyTokenizerWeight(): void {
    this.player.baseSpeed = 10 * packSpeed(this.forged?.vocabSize ?? 1024);
    this.strikeCosts.clear();
  }

  /** Measures the player's newest model on each mine's language. */
  private refreshHauntings(): void {
    this.strikeCosts.clear(); // costs depend on hauntings, which are about to change
    const model = this.ownModels[0];
    if (!model || !this.shippedBpe || !this.shippedValTokens) {
      this.hauntings = [];
      this.hauntedBy = null;
      return;
    }
    if (this.hauntedBy !== model.id) this.hauntings = []; // the last model's ghosts are not this one's
    void this.examBits(model).then((bits) => {
      if (this.ownModels[0]?.id !== model.id) return; // a newer model took over meanwhile
      this.hauntings = hauntingsFrom(bits, model.id, this.mines.progress.banished);
      this.hauntedBy = model.id;
      if (!this.hauntings.some((h) => h.haunted)) this.director.handleEvent(tutorialEvents.minesClear());
    }).catch((err) => {
      console.warn('Could not measure the model for ghosts:', err);
      this.hauntings = [];
    }).finally(() => this.strikeCosts.clear());
  }

  /** Held-out text that no page of the world contains. */
  private unseenPlays(): string {
    return this.shippedBpe!.decode(this.shippedValTokens!.subarray(...UNSEEN_PLAYS));
  }

  private exams = new Map<string, Promise<ExamBits>>();

  /** Each model is measured once, in a worker. */
  private examBits(model: PlayerModel): Promise<ExamBits> {
    let exam = this.exams.get(model.id);
    if (!exam) {
      exam = this.shippedAssetsReady.then(() => {
        if (!this.shippedBpe || !this.shippedValTokens) throw new Error('The test text could not be loaded.');
        return examine(model, this.unseenPlays());
      });
      exam.catch(() => this.exams.delete(model.id)); // try again next time
      this.exams.set(model.id, exam);
    }
    return exam;
  }

  private hauntingOf(id: MineId): Haunting | undefined {
    return this.hauntings.find((h) => h.mine === id && h.haunted);
  }

  /** The waiting ghost within reach, if any. */
  private ghostHere(): MineDef | null {
    if (this.arena.active) return null;
    const p = this.player.position;
    return MINES.find((m) => this.hauntingOf(m.id) && (p.x - m.arena.x) ** 2 + (p.z - m.arena.z) ** 2 < 6 * 6) ?? null;
  }

  /** Practice at the Reactor when `mine` is null; otherwise the ghost haunting that mine. */
  public startFight(mine: MineDef | null): void {
    const at = mine ? mine.arena : REACTOR_SITE;
    const puzzles = drawPuzzles(3, mine?.id ?? null);
    this.fight = { mine, modelId: this.hauntedBy, puzzles };
    this.companions.did('fight');
    this.arena.begin(puzzles, at.x, at.z, (x, z) => getTerrainHeight(x, z));
    this.audio.playOracleCommune();
    this.hud.say(mine ? 'Hallucination ghost' : 'Attention Reactor',
      "Each sentence has one amber word, the query. Take its beam, connect it to the earlier word that answers it (the key), and carry that word's value back into the ghost. Keep moving: its noise knocks beams out of your hands.");
    if (mine && this.fight.modelId) void this.hallucinate(mine, this.fight.modelId);
  }

  /** The ghost speaks with the player's own model, in a language it barely knows. */
  private async hallucinate(mine: MineDef, modelId: string): Promise<void> {
    try {
      const generator = await this.getSpeakingGenerator(modelId);
      let text = '';
      for await (const t of generator.generate(mine.ghostPrompt, { temperature: 0.9, topK: 40, maxTokens: 30, seed: 5 })) text += t.token;
      const h = this.hauntingOf(mine.id);
      if (this.fight?.mine === mine && h) {
        this.hud.say('The ghost speaks with your model', `"${(mine.ghostPrompt + text).replace(/\s+/g, ' ').trim().slice(0, 150)}…" Your model needs ${h.bits.toFixed(1)} bits per letter here: at every letter it is as unsure as if choosing between ${Math.round(perplexityOf(h.bits))}, so it makes things up.`);
      }
    } catch (err) {
      console.warn('The ghost could not speak:', err);
    }
  }

  private onArenaEvent(event: ArenaEvent): void {
    const fight = this.fight;
    if (!fight) return;
    const puzzle = fight.puzzles[this.arena.round];
    if (event === 'took-query') this.audio.playBeam('query');
    else if (event === 'connected') {
      this.audio.playBeam('key');
      this.audio.playBeam('value');
    } else if (event === 'hit') {
      this.audio.playGhostHit();
      this.hud.say('Noise', "The ghost's noise knocked the beam out of your hands. Take the query again, and keep moving.");
    } else if (event === 'wrong-key') {
      this.audio.playErrorHum();
      this.hud.say('That key does not answer', `${puzzle?.ask ?? ''} Attention can reach any earlier word, but only one carries what this query needs.`);
    } else if (event === 'layer-lost') {
      this.audio.playGhostLayer(false);
      this.hud.say('A layer of the ghost falls away', fight.puzzles[this.arena.round - 1]?.why ?? '');
    } else if (event === 'won') this.winFight(fight);
  }

  private winFight(fight: { mine: MineDef | null; modelId: string | null }): void {
    const p = this.mines.progress;
    this.fight = null;
    this.audio.playGhostLayer(true);
    this.characters.companion.emit({ type: 'checkpoint_saved' });
    if (fight.mine && fight.modelId) {
      p.banished[fight.mine.id] = fight.modelId;
      p.ingots += INGOTS.ghost;
      p.ghosts++;
      this.director.handleEvent(tutorialEvents.ghostBanished());
      saveMinesProgress(p);
      this.refreshHauntings();
      this.companions.mind.remember(`The player banished the hallucination ghost of ${fight.mine.name}.`);
      this.hud.say('Banished', `+${INGOTS.ghost} ingots. The ghost leaves this model alone, but it will haunt any new model that still finds ${fight.mine.what.toLowerCase()} this hard. Mine crystals here and train again to keep it away for good.`);
    } else {
      p.ingots += INGOTS.practice;
      p.practice++;
      this.director.handleEvent(tutorialEvents.reactorPracticed());
      saveMinesProgress(p);
      this.hud.say('Practice complete', `+${INGOTS.practice} ingots. Every word in a language model does this in every layer: ask, find the word that answers, and take its value.`);
    }
  }

  /** Runs the arena; the fight ends if the player walks away. */
  private updateArena(dt: number, time: number): void {
    const p = this.player.position;
    if (this.arena.active) {
      const event = this.arena.update(dt, time, p);
      if (event) this.onArenaEvent(event);
      if (this.fight && (p.x - this.arena.center.x) ** 2 + (p.z - this.arena.center.z) ** 2 > 26 * 26) {
        this.arena.stop();
        this.fight = null;
        this.hud.say('You left the fight', 'The ghost is still there. Come back and face it when you are ready.');
      }
      return;
    }
    if (this.fight) this.fight = null; // won or abandoned
    // Show the nearest waiting ghost.
    const waiting = MINES.filter((m) => this.hauntingOf(m.id)).map((m) => ({ m, d: (p.x - m.arena.x) ** 2 + (p.z - m.arena.z) ** 2 })).sort((a, b) => a.d - b.d)[0];
    if (waiting && waiting.d < 160 * 160) {
      this.wailIn -= dt;
      if (this.wailIn <= 0) {
        this.wailIn = 5 + Math.random() * 4;
        const near = Math.max(0, 1 - Math.sqrt(waiting.d) / 60);
        this.audio.playGhostWail(near);
        if (near > 0.01) this.captionSound('A ghost wails nearby');
      }
      this.arena.haunt(waiting.m.arena.x, waiting.m.arena.z, (x, z) => getTerrainHeight(x, z));
      this.arena.update(dt, time, p);
    } else if (this.arena.group.visible) this.arena.stop();
  }

  /** The player's own model tries the next lock while the goggles show its attention. */
  public async openXray(): Promise<void> {
    if (this.isXrayOpen) return;
    if (!this.gate.isNear(this.player.position, 9)) {
      this.hud.say('X-Ray Goggles', 'The goggles work at the Sentence Door, south-east of the clearing. Press N for the map.');
      return;
    }
    const model = this.ownModels[0];
    if (!model) {
      this.hud.say('Sentence Door', 'The door answers only to a model you trained yourself. Collect pages and train one at the Workbench.');
      return;
    }
    const [{ GATE_LOCKS, readLock }, ml] = await Promise.all([import('@na/ui/xray/gateCore.js'), import('@na/ml-core')]);
    const index = GATE_LOCKS.findIndex((_, i) => !this.gateLocks.includes(i));
    const lockIndex = index < 0 ? GATE_LOCKS.length - 1 : index; // an open door can be read again
    const lock = GATE_LOCKS[lockIndex];
    const reading = readLock(ml.toTinyGPT(model), ml.ByteBPE.fromJSON(model.tokenizerJson), lock);
    this.closeAllModals();
    this.isXrayOpen = true;
    this.audio.playOracleCommune();
    if (!this.xrayRoot) {
      const container = document.createElement('div');
      container.id = 'app-xray-container';
      this.uiContainer.appendChild(container);
      this.xrayRoot = ReactDOM.createRoot(container);
    }
    this.xrayRoot.render(React.createElement(XRayGoggles, {
      key: `${lockIndex}-${model.id}-${Date.now()}`,
      lock, lockIndex, reading, modelName: model.name,
      pace: this.director.getAccessibilitySettings().reducedMotion ? 0 : 650,
      onClose: () => this.closeXray(),
      onDone: (open: boolean) => void this.lockTried(lockIndex, open)
    }));
  }

  private async lockTried(lockIndex: number, open: boolean): Promise<void> {
    this.director.handleEvent(tutorialEvents.gogglesUsed(open));
    if (!open) {
      this.audio.playErrorHum();
      return;
    }
    if (this.gateLocks.includes(lockIndex)) return;
    this.feel.passed(`Lock ${lockIndex + 1} open!`);
    const { saveOpenLocks } = await import('@na/ui/xray/gateCore.js');
    this.gateLocks = [...this.gateLocks, lockIndex];
    saveOpenLocks(this.gateLocks);
    this.gate.setOpenLocks(this.gateLocks.length);
    this.mines.progress.ingots += 5;
    saveMinesProgress(this.mines.progress);
    if (this.gateLocks.length >= 3) this.audio.playGhostLayer(true);
    else this.audio.playGhostLayer(false);
  }

  public closeXray(): void {
    if (!this.isXrayOpen) return;
    this.isXrayOpen = false;
    this.xrayRoot?.render(null);
    this.audio.playUIClose();
  }

  public toggleForge(open = !this.isForgeOpen): void {
    if (open !== this.isForgeOpen) {
      if (open) {
        this.closeAllModals();
        this.audio.playUIOpen();
      } else this.audio.playUIClose();
    }
    this.isForgeOpen = open;
    if (open && !this.shippedBpe) void this.shippedAssetsReady.then(() => { if (this.isForgeOpen) this.renderForge(); });
    this.renderForge();
  }

  private renderForge(): void {
    if (!this.forgeRoot) {
      if (!this.isForgeOpen) return;
      const container = document.createElement('div');
      container.id = 'app-forge-container';
      this.uiContainer.appendChild(container);
      this.forgeRoot = ReactDOM.createRoot(container);
    }
    const p = this.mines.progress;
    this.forgeRoot.render(
      React.createElement(ForgeModal, {
        isOpen: this.isForgeOpen,
        onClose: () => this.toggleForge(false),
        standard: this.shippedBpe,
        pages: this.vaultManager.getState().entries.filter((e) => e.status === 'keep').map((e) => e.text),
        samples: [
          { label: 'Plays', text: mineTexts('forest').slice(0, 6).join('\n\n') },
          { label: 'Python', text: mineTexts('swamp').slice(0, 6).join('\n\n') },
          { label: 'Encyclopedia', text: mineTexts('ruins').slice(0, 6).join('\n\n') }
        ],
        ingots: p.ingots,
        anvilLevel: p.anvilLevel,
        limits: ANVIL_LIMITS,
        costs: ANVIL_COSTS,
        sizes: FORGE_SIZES,
        active: this.forged,
        strikeCost: (ppc: number) => strikeCost(ppc, false),
        packSpeed,
        onForged: () => {
          this.audio.playForgeMelt();
          this.companions.did('forge');
          this.director.handleEvent(tutorialEvents.tokenizerForged());
        },
        onUpgrade: () => {
          if (!upgradeAnvil(p)) return;
          saveMinesProgress(p);
          this.audio.playTrainingSuccess();
          this.renderForge();
        },
        onUse: (forged: { json: string; vocabSize: number; pages: number } | null) => {
          this.forged = forged;
          this.forgedBpe = null;
          saveForgedTokenizer(forged);
          this.applyTokenizerWeight();
          this.audio.playCodexDiscovery();
          this.renderForge();
        }
      })
    );
  }

  public toggleRefinery(open = !this.isRefineryOpen): void {
    if (open !== this.isRefineryOpen) {
      if (open) {
        this.closeAllModals();
        this.audio.playUIOpen();
      } else this.audio.playUIClose();
    }
    this.isRefineryOpen = open;
    this.renderRefinery();
  }

  private renderRefinery(): void {
    if (!this.refineryRoot) {
      if (!this.isRefineryOpen) return;
      const container = document.createElement('div');
      container.id = 'app-refinery-container';
      this.uiContainer.appendChild(container);
      this.refineryRoot = ReactDOM.createRoot(container);
    }
    const { entries } = this.vaultManager.getState();
    const assay = this.isRefineryOpen ? assayCrystals(entries) : [];
    this.refineryRoot.render(
      React.createElement(RefineryModal, {
        isOpen: this.isRefineryOpen,
        onClose: () => this.toggleRefinery(false),
        pipeline: this.pipeline,
        onChange: (pipeline) => {
          this.pipeline = pipeline;
          savePipeline(pipeline);
          this.renderRefinery();
        },
        items: this.isRefineryOpen ? this.vaultManager.refineryItems(this.pipeline.scope) : [],
        assay,
        canUndo: entries.some((e) => e.rawText !== undefined || e.refinedBy),
        onRun: (outcomes) => {
          this.vaultManager.applyRefinery(outcomes, (id) => this.pipeline.filters.find((f) => f.id === id)?.name ?? 'the Deduplicator');
          const fixed = assayCrystals(this.vaultManager.getState().entries).filter((c) => c.fault && c.result === 'sound');
          const earned = this.vaultManager.claimPurified(fixed.map((c) => c.id));
          if (earned > 0) {
            this.mines.progress.purified += earned;
            this.mines.progress.ingots += earned * INGOTS.purified;
            saveMinesProgress(this.mines.progress);
            this.audio.playCodexDiscovery();
          } else this.audio.playUITick();
          this.companions.did('refine');
          if (earned > 0) this.companions.mind.remember(`The player cleaned ${earned} faulty crystals at the Refinery.`);
          this.director.handleEvent(tutorialEvents.refineryRun());
          this.renderRefinery();
          return earned * INGOTS.purified;
        },
        onUndo: () => {
          this.vaultManager.undoRefinery();
          this.renderRefinery();
        }
      })
    );
  }

  // ------------------------------------------------------------ Companions and other players

  public companions!: Companions;
  public readonly live = new LiveClient();
  private otherPlayers!: OtherPlayers;
  private pagesSinceTraining = 0;
  private chatWith: Persona | null = null;
  private chatRoot: ReactDOM.Root | null = null;
  private isLiveDuelOpen = false;
  private liveDuelRoot: ReactDOM.Root | null = null;

  private playerState() {
    const { entries, stats } = this.vaultManager.getState();
    return {
      pages: stats.keptCount, capacity: stats.maxCapacity, dirty: assayCrystals(entries).filter((c) => c.result === 'dirty').length, models: this.ownModels.length, newPages: this.pagesSinceTraining,
      ingots: this.mines.progress.ingots, stamina: this.mines.stamina / MAX_STAMINA, haunted: this.hauntings.filter((h) => h.haunted).length, minutes: performance.now() / 60_000
    };
  }

  private situation(): string {
    const s = this.playerState();
    const [newest] = this.ownModels;
    return `The player has ${s.pages} pages${s.dirty > 0 ? `, ${s.dirty} of them faulty crystals` : ''} and ${s.models === 0 ? 'has not trained a model yet' : `${s.models} trained model${s.models > 1 ? 's' : ''}. The newest, ${newest.name}, has a loss of ${newest.bestValLoss.toFixed(2)}`}.`;
  }

  /** The Elder's plain weights. Asking for the one that speaks here also warms it up. */
  private async elderWeights(base?: LoraBase): Promise<ElderWeights> {
    const here: LoraBase = this.isCompatibilityMode() ? 'elder-pebble' : 'elder-s';
    if (!base || base === here) {
      await this.getElderGenerator();
      return { base: here, ...this.elderSource! };
    }
    await this.shippedAssetsReady;
    const { manifest, weights } = base === 'elder-s' ? await loadElderCheckpoint('/assets/elder_preset_s.bin') : await loadElderPebbleCheckpoint();
    return { base, config: manifest.config, weights, tokenizer: this.shippedBpe! };
  }

  private forgetLesson(id: string): void {
    if (this.oracleModelId === id) this.oracleModelId = this.playerModels[0]?.id ?? ELDER_ID;
    this.forgetGenerator(id);
    void this.companions.forgetLesson(id).catch((err) => console.warn('Could not delete the lesson:', err));
    this.renderOracle();
  }

  private mountPanel(id: string): ReactDOM.Root {
    const container = document.createElement('div');
    container.id = `app-${id}-container`;
    this.uiContainer.appendChild(container);
    return ReactDOM.createRoot(container);
  }

  public openChat(persona: Persona): void {
    this.closeAllModals();
    this.audio.playUIOpen();
    this.chatWith = persona;
    this.chatRoot ??= this.mountPanel('chat');
    this.chatRoot.render(React.createElement(ChatPanel, {
      key: persona.id, mind: this.companions.mind, persona, situation: () => this.situation(), habits: () => this.companions.habits, onClose: this.closeChat,
      portrait: React.createElement(LiveMascot, { store: this.feel.mascot, size: 130, quiet: true })
    }));
  }
  private closeChat = (): void => {
    this.chatWith = null;
    this.audio.playUIClose();
    this.chatRoot?.render(null);
  };

  public toggleLiveDuel(open: boolean): void {
    if (open) this.closeAllModals();
    this.isLiveDuelOpen = open;
    this.liveDuelRoot ??= this.mountPanel('live-duel');
    this.liveDuelRoot.render(open ? React.createElement(LiveDuel, {
      live: this.live, onClose: this.closeLiveDuel,
      loadKit: async () => {
        await this.shippedAssetsReady;
        const { model, name } = await this.loadLabModel();
        return { bpe: this.shippedBpe!, unseen: this.shippedValTokens!, model, modelName: name };
      },
      makeRounds: (kit) => {
        const rng = new Xoshiro128StarStar(Date.now() >>> 0);
        const rounds: Array<{ at: number; options: number[] }> = [];
        for (let tries = 0; rounds.length < 8 && tries < 80; tries++) {
          const r = makeGuessRound(kit.model, kit.bpe, kit.unseen, rng);
          if (r) rounds.push({ at: r.at, options: r.options.map((o) => o.id) });
        }
        return rounds;
      }
    }) : null);
  }
  private closeLiveDuel = (): void => this.toggleLiveDuel(false);

  public toggleRankings(open = !this.isRankingsOpen): void {
    if (open && !ONLINE_URL) {
      this.hud.say('Rankings', 'This copy of the game has no online service. To compare models with a friend, send your model file or a challenge from the Lab.');
      return;
    }
    if (open !== this.isRankingsOpen) {
      if (open) {
        this.closeAllModals();
        this.audio.playUIOpen();
      } else this.audio.playUIClose();
    }
    this.isRankingsOpen = open;
    if (!this.rankingsRoot) {
      if (!open) return;
      const container = document.createElement('div');
      container.id = 'app-rankings-container';
      this.uiContainer.appendChild(container);
      this.rankingsRoot = ReactDOM.createRoot(container);
    }
    this.rankingsRoot.render(open ? React.createElement(RankingsModal, {
      onClose: this.closeRankings,
      models: this.ownModels,
      measure: (id: string) => this.examBits(this.ownModels.find((m) => m.id === id)!),
      scores: { purified: this.mines.progress.purified, ghosts: this.mines.progress.ghosts },
      shared: React.createElement(SharedWorld, { live: this.live, onDuel: () => this.toggleLiveDuel(true) }),
      onLoaded: () => window.location.reload() // the world in memory still holds the old pages
    }) : null);
  }

  private closeRankings = (): void => this.toggleRankings(false);

  /** Every reaction the player sees or hears: token blocks, popups, shake, robot, hum. */
  public feel!: GameFeel;
  private readonly robotContainer = document.createElement('div');
  private autosaving = false;
  /** The revision this browser held when another computer's save turned up. Saving resumes once the player has chosen. */
  private conflictAt: number | null = null;
  private lastAutosave = 0;

  /** Keeps the online save current for players with an account: after a training run, and when they look away. */
  private async saveOnlineQuietly(): Promise<void> {
    const account = loadAccount();
    if (!ONLINE_URL || !account || this.autosaving || account.revision === this.conflictAt || performance.now() - this.lastAutosave < 60_000) return;
    this.autosaving = true;
    try {
      await saveOnline();
      this.lastAutosave = performance.now();
      this.conflictAt = null;
    } catch (err) {
      if (err instanceof OnlineError && err.status === 409) {
        this.conflictAt = account.revision;
        this.hud.say('Online save', `Your online save comes from another computer, so this one no longer replaces it. Choose which to keep under Rankings (${KEYMAP.rankings.keyLabel}).`);
      } else console.warn('The online save has to wait:', err);
    }
    this.autosaving = false;
  }

  private setArtStyle(id: ArtStyleId): void {
    this.world.setArtStyle(id);
    try { localStorage.setItem(ART_STYLE_KEY, id); } catch {}
    this.renderLumenSubtitles();
  }

  private nextArtStyle(): void {
    const next = ART_STYLES[(ART_STYLES.findIndex((s) => s.id === this.world.artStyle) + 1) % ART_STYLES.length];
    this.setArtStyle(next.id);
    this.audio.playUITick();
    this.showRegionBanner(next.label, 'Art style');
  }

  public toggleLab(open = !this.isLabOpen, tab?: LabTab): void {
    if (open !== this.isLabOpen) {
      if (open) {
        this.closeAllModals();
        this.audio.playUIOpen();
      } else this.audio.playUIClose();
    }
    this.isLabOpen = open;
    this.labTab = tab;
    if (open && !this.shippedValTokens) void this.shippedAssetsReady.then(() => { if (this.isLabOpen) this.renderLab(); });
    this.renderLab();
  }

  private loadLabModel = async () => {
    const ml = await import('@na/ml-core');
    // The Lab's lines are cut with the shipped tokenizer, so only models that speak it can take part.
    const mine = this.ownModels.find((m) => m.tokenizerId === SHIPPED_TOKENIZER_ID);
    if (mine) return { model: ml.toTinyGPT(mine), name: mine.name, mine: true };
    const { manifest, weights } = await ml.loadElderPebbleCheckpoint();
    const model = new ml.TinyGPT(manifest.config, 1);
    model.params.set(weights);
    return { model, name: 'Pebble', mine: false };
  };

  private renderLab(): void {
    if (!this.labRoot) {
      if (!this.isLabOpen) return;
      const container = document.createElement('div');
      container.id = 'app-lab-container';
      this.uiContainer.appendChild(container);
      this.labRoot = ReactDOM.createRoot(container);
    }
    this.labRoot.render(
      React.createElement(LabModal, {
        isOpen: this.isLabOpen,
        initialTab: this.labTab,
        onClose: () => this.toggleLab(false),
        tokenizer: this.shippedBpe,
        unseen: this.shippedValTokens,
        loadModel: this.loadLabModel,
        landscapeStation: this.isLabOpen ? React.createElement(React.Fragment, null,
          React.createElement(LandscapeLab, { onSolved: () => this.feel.passed('Deepest valley!') }),
          React.createElement('h4', null, 'The valley your own model found'),
          React.createElement(MyLandscape, { model: this.ownModels[0] ?? null, unseenTokens: () => ByteBPE.fromJSON(this.ownModels[0].tokenizerJson).encode(this.unseenPlays()) })
        ) : undefined,
        worldPages: this.shardWorld.worldState.shards,
        models: this.playerModels,
        battle: {
          models: [
            ...this.playerModels.map((m) => ({ id: m.id, name: m.name, loss: m.bestValLoss, tokenizerId: m.tokenizerId, imported: m.imported })),
            { id: ELDER_ID, name: 'The Elder' }
          ],
          onSpeak: (id: string, prompt: string, seed: number) => this.continueLine(id, prompt, seed),
          onLoadFriend: (file: File) => this.loadModelFile(file),
          onSaveModel: (id: string) => this.saveModelFile(id)
        },
        onStationDone: (_id, all) => {
          this.companions.did('learn');
          if (all) this.audio.playTrainingSuccess();
          else this.audio.playCodexDiscovery();
          this.characters.companion.emit({ type: 'checkpoint_saved' });
        },
        onGo: (where) => {
          this.toggleLab(false);
          if (where === 'workbench') this.openWorkbench();
          else if (where === 'oracle') this.toggleOracle(true);
          else if (where === 'observatory') this.openObservatory();
        }
      })
    );
  }

  private renderLoom(): void {
    // Lock Loom strictly to the canonical shipped bpe1024-v2 tokenizer and General VAL
    let vaultTokens: Uint16Array | Uint32Array | undefined;
    let liveUnigramLoss: number = NGRAM_CANONICAL_GATES.unigram;

    if (this.shippedBpe && this.shippedValTokens) {
      const keptText = this.vaultManager.getState().entries
        .filter((e) => e.status === 'keep')
        .map((e) => e.text)
        .join('\n\n');
      if (keptText.length > 0) {
        vaultTokens = this.shippedBpe.encode(keptText);
        if (vaultTokens.length >= 100) {
          const engine = new NGramEngine(this.shippedBpe, 1024);
          engine.build(vaultTokens, 1);
          liveUnigramLoss = engine.valLoss(1, this.shippedValTokens, CORPUS_PROVENANCE.charsPerToken.val, 'kn').valLossPerToken;
        }
      }
    }

    this.loomRoot.render(
      React.createElement(LoomModal, {
        isOpen: this.isLoomOpen,
        onClose: () => this.toggleLoom(false),
        vaultTokens,
        tokenizerId: SHIPPED_TOKENIZER_ID,
        charsPerTokenVal: CORPUS_PROVENANCE.charsPerToken.val,
        unigramLoss: liveUnigramLoss,
        compatibilityMode: this.isCompatibilityMode(),
        liveTrainCurve: (this.activeRuntime as any)?.getLatestValCurve?.() || undefined,
        liveModelLabel: this.isCompatibilityMode() ? 'Pebble-3L (137k, CPU/WASM)' : 'Scout (446k, WebGPU)',
        onBeatBigramGate: (valLoss: number) => {
          this.audio.playTrainingSuccess();
          this.director.handleEvent(tutorialEvents.bigramWoven(valLoss, liveUnigramLoss));
        },
        onTrigramFrayed: () => {
          this.audio.playErrorHum();
          this.director.handleEvent(tutorialEvents.contextFrayed());
        }
      })
    );
  }

  private applyPalette(id: PlayerPaletteId): void {
    this.activePlayerPalette = id;
    this.player.setSuitColor(id === 'scholar_teal' ? null : PLAYER_PALETTES[id].palette.accent);
  }

  /** Every colour is earned by something the player learned to do. */
  private isPaletteUnlocked(id: PlayerPaletteId): boolean {
    const done = this.director.getState().progress.completedStepIds;
    switch (id) {
      case 'scholar_teal': return true;
      case 'ridge_amber': return done.includes('tutorial_cache_sweep');
      case 'hollow_violet': return done.includes('fen_observatory_unlocked') || this.hasOpenedObservatory;
      case 'fen_sage': return this.ownModels.some((m) => m.bigramLoss !== undefined && m.bestValLoss < m.bigramLoss);
      case 'shore_coral': return new LeakQuestManager().getState().completed;
      case 'verdict_gold': return localStorage.getItem('na_verdict_history_v1') !== null;
    }
  }

  private renderLumenSubtitles(): void {
    this.lumenSubtitlesRoot.render(React.createElement(LumenSubtitles, {
      director: this.director,
      compact: this.panelWasOpen || this.isCampActive,
      onOpenSettings: () => this.openNavigation('settings')
    }));
    if (this.navigation === 'settings') this.renderNavigation();
  }

  private lumenProps(): LumenSubtitlesProps {
    const aqState = this.adaptiveQuality?.getState();
    const curTier = aqState?.currentTier ?? this.activeTier;
    const hwBackend = this.deviceProfile?.trainingBackend ?? 'webgpu';
    const trainerOverride = resolveTrainerOverride();
    const effectiveBackend = selectEffectiveTrainerBackend(hwBackend, trainerOverride);
    const budget = getTrainingBudget(effectiveBackend, curTier);
    return {
        director: this.director,
        onExportTelemetry: () => this.director.getTelemetry().downloadTelemetryReport(),
        artStyles: { value: this.world.artStyle, options: ART_STYLES, onPick: (id: string) => this.setArtStyle(id as ArtStyleId) },
        looks: {
          value: this.activePlayerPalette,
          options: Object.values(PLAYER_PALETTES).map((p) => ({ id: p.id, label: p.label, hint: p.unlockHint, unlocked: this.isPaletteUnlocked(p.id) })),
          onPick: (id: string) => {
            this.applyPalette(id as PlayerPaletteId);
            try { localStorage.setItem('na_player_palette', id); } catch {}
            this.renderLumenSubtitles();
          }
        },
        accessories: {
          value: this.activeAccessory,
          options: accessoryOptions(this.openedCodexPages),
          onPick: (id) => {
            const accessory = resolveAccessory(id, this.openedCodexPages);
            if (accessory !== id) return;
            this.activeAccessory = accessory;
            this.player.setAccessory(accessory);
            try { localStorage.setItem('na_player_accessory', accessory); } catch {}
            this.renderLumenSubtitles();
          }
        },
        performanceSettings: {
          currentTier: curTier,
          overrideMode: aqState?.mode ?? 'auto',
          recommendedTier: this.deviceProfile?.recommendedTier ?? this.activeTier,
          showFpsCounter: this.showFpsCounter,
          trainingBackend: effectiveBackend,
          trainerOverride,
          estimatedRunSec: budget.estimatedRunSec,
          onChangeOverride: (mode: AdaptiveQualityMode) => {
            if (this.adaptiveQuality) {
              this.adaptiveQuality.setMode(mode);
              this.activeTier = this.adaptiveQuality.getCurrentTier();
            } else if (mode !== 'auto') {
              this.activeTier = mode;
              this.world.setQualityTier(mode);
              this.feel?.setQuality(mode);
              this.characters?.setQualityTier(mode);
            }
            this.activeRuntime?.setDeviceContext(this.activeTier, this.deviceProfile?.batterySaverHint ?? false);
            this.statsOverlay?.selectTier(mode);
            this.renderLumenSubtitles();
          },
          onChangeTrainerOverride: (mode: 'auto' | 'webgpu' | 'cpu') => {
            setTrainerOverride(mode);
            this.renderLumenSubtitles();
          },
          onToggleFpsCounter: (show: boolean) => {
            this.showFpsCounter = show;
            try { localStorage.setItem('na_show_diagnostics_v1', String(show)); } catch {}
            this.statsOverlay?.setVisible(show);
            this.renderLumenSubtitles();
          }
        }
    };
  }

  private renderShardHUD(): void {
    const interaction = this.lastInteractionState;
    const targetPoint = interaction.targetShard ? this.projectPrompt(interaction.targetShard.position, .2) : undefined;
    const vaultState = this.vaultManager.getState();
    const values = [interaction.targetShard, Math.round(interaction.holdProgress), interaction.isHolding,
      interaction.scanResult, interaction.isScanMode, interaction.isSweeping, Math.round(interaction.sweepProgress),
      interaction.sweepCooldown.toFixed(1), interaction.sweepCandidatesCount, interaction.activeRule,
      interaction.allRules.length, interaction.lastSweepSummary, interaction.selectedToolId,
      this.shardWorld.activeSignalKey, vaultState.stats.fingerprint, this.isVaultOpen, targetPoint?.x, targetPoint?.y, document.documentElement.dataset.uiInput];
    if (!this.isVaultOpen && values.every((value, index) => Object.is(value, this.lastShardHudValues[index]))) return;
    this.lastShardHudValues = values;
    this.shardHudRoot.render(
      React.createElement(ShardHUD, {
        interaction: this.lastInteractionState,
        targetPoint,
        gamepad: document.documentElement.dataset.uiInput === 'gamepad',
        vault: this.vaultManager,
        vaultState,
        worldState: this.shardWorld.worldState,
        isVaultOpen: this.isVaultOpen,
        onCloseVault: () => this.toggleVault(false),
        onOpenVault: () => this.toggleVault(true),
        onOpenWorkbench: () => this.openWorkbench(),
        activeSignalKey: this.shardWorld.activeSignalKey,
        onChangeSignalKey: (key) => {
          this.shardWorld.activeSignalKey = key;
        },
        onTriggerSweep: () => {
          this.shardWorld.triggerSweepNet(this.player.position);
        },
        onCancelSweep: () => {
          this.shardWorld.cancelSweep();
        },
        onSetLensRule: (rule) => {
          this.shardWorld.setLensRule(rule);
        },
        onSaveLensRule: (rule) => {
          this.shardWorld.saveLensRule(rule);
        },
        onHarvestHold: holding => { this.shardWorld.isHoldingE = holding && !this.isPanelOpen(); },
        onDiscard: () => this.director.handleEvent(tutorialEvents.discarded())
      })
    );
  }

  private showRegionBanner(regionName: string, kicker = 'Entering region'): void {
    if (!this.regionBannerEl) {
      this.regionBannerEl = document.createElement('div');
      this.regionBannerEl.style.cssText = `
        position: absolute;
        top: 76px;
        left: 50%;
        transform: translateX(-50%) translateY(-10px);
        pointer-events: none;
        z-index: 120;
        text-align: center;
        opacity: 0;
        transition: opacity 0.5s cubic-bezier(0.2, 0.0, 0, 1.0), transform 0.5s cubic-bezier(0.2, 0.0, 0, 1.0);
      `;
      this.uiContainer.appendChild(this.regionBannerEl);
    }

    this.regionBannerEl.innerHTML = `
      <div style="
        background: var(--na-surface, rgba(7, 10, 15, 0.88));
        backdrop-filter: blur(14px);
        border: 1px solid var(--na-line-strong, #36414F);
        border-radius: var(--na-radius-md, 8px);
        padding: 8px 24px;
        box-shadow: 0 12px 32px var(--na-overlay, rgba(0, 0, 0, 0.6));
      ">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.16em; color: var(--na-accent-cool, #A78BFA); font-family: var(--na-font-mono, monospace);">
          ${kicker}
        </div>
        <div style="font-family: var(--na-font-display, serif); font-size: 19px; font-weight: 600; color: var(--na-text, #E6EDF3); margin-top: 2px;">
          ${regionName}
        </div>
      </div>
    `;

    clearTimeout(this.regionBannerTimeout);
    requestAnimationFrame(() => {
      if (this.regionBannerEl) {
        this.regionBannerEl.style.opacity = '1';
        this.regionBannerEl.style.transform = 'translateX(-50%) translateY(0px)';
      }
    });

    this.regionBannerTimeout = setTimeout(() => {
      if (this.regionBannerEl) {
        this.regionBannerEl.style.opacity = '0';
        this.regionBannerEl.style.transform = 'translateX(-50%) translateY(-10px)';
      }
    }, 3200);
  }

  private projectPrompt(position: { x: number; y: number; z: number }, height = 1.5) {
    const v = this.promptProjection.set(position.x, position.y + height, position.z).project(this.world.camera);
    if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return;
    return { x: Math.round(Math.max(24, Math.min(76, (v.x + 1) * 50))), y: Math.round(Math.max(25, Math.min(70, (1 - v.y) * 50))) };
  }

  private updateHUD(): void {
    const { stats } = this.vaultManager.getState();
    const region = this.shardWorld.worldState.regions.find((r) => r.id === this.currentActiveBiomeId);
    const { x, z } = this.player.position;
    const inside = region && Math.hypot(x - region.center.x, z - region.center.z) < region.radius;
    const atClearing = Math.hypot(x, z - 10) < 60;
    const hour = Math.floor(this.world.environment.timeOfDay.timeHours);
    const partOfDay = hour < 5 || hour >= 20 ? 'Night' : hour < 11 ? 'Morning' : hour < 16 ? 'Afternoon' : 'Evening';

    let prompt: Parameters<HUD['update']>[0]['prompt'] = null;
    const fightPrompt = this.arena.active ? this.arena.prompt(this.player.position) : this.ghostHere() ? 'Face the hallucination ghost' : null;
    const crystal = this.mines.prompt(this.player.position);
    if (!this.lastInteractionState.targetShard && !this.lastInteractionState.isSweeping && !this.isPanelOpen()) {
      const npc = this.characters.nearestNpc(this.player.position);
      if (this.arena.active || fightPrompt) prompt = fightPrompt ? { key: 'E', text: fightPrompt } : null;
      else if (this.gate.isNear(this.player.position)) prompt = { key: 'X', point: this.projectPrompt(this.gate.group.position), text: this.gateLocks.length >= 3 ? 'The door is open. Look again with the X-Ray Goggles' : 'Put on the X-Ray Goggles and let your model try the lock' };
      else if (npc) prompt = { key: 'E', point: this.projectPrompt({ x: npc.homePos[0], y: npc.homePos[1], z: npc.homePos[2] }), text: `Talk to ${npc.descriptor.name}` };
      else if (crystal) prompt = { key: 'E', text: crystal };
      else if (this.world.loomStructure?.isPlayerNearby) prompt = { key: 'E', point: this.projectPrompt(this.world.loomStructure.group.position), text: 'Use the Loom' };
      else if (this.world.oracleStone?.isPlayerNearby) prompt = { key: 'E', point: this.projectPrompt(this.world.oracleStone.group.position), text: 'Speak with the Oracle' };
      else if (this.activeNearbyTerminal) prompt = { key: 'E', point: this.projectPrompt(this.activeNearbyTerminal.group.position), text: `Open ${this.activeNearbyTerminal.title}` };
    }
    this.lastPromptPoint = prompt?.point;
    if (prompt && document.documentElement.dataset.uiInput === 'gamepad') prompt.glyph = 'X';

    const mine = this.mines.mineAt(this.player.position);
    const newest = this.ownModels[0];
    this.hud.update({
      place: this.fight ? (this.fight.mine ? 'Hallucination ghost' : 'Attention Reactor') : mine ? mine.name : atClearing ? 'The Clearing' : inside ? region.name : 'The Wilds',
      placeDetail: this.fight ? `Sentence ${this.arena.round + 1} of ${this.fight.puzzles.length}: ${this.fight.puzzles[this.arena.round]?.ask ?? ''}`
        : mine ? `${this.hauntingOf(mine.id) ? 'Haunted. ' : ''}${this.mines.remaining(mine.id)} crystals left. Stamina ${Math.floor(this.mines.stamina)} of ${MAX_STAMINA}` : partOfDay,
      pages: stats.count,
      capacity: this.vaultManager.getCapacityTier().maxPages,
      tokens: stats.tokens,
      model: this.activeRuntime?.isRunning() ? 'Training…' : newest ? newest.name : 'None yet',
      bestLoss: newest?.bestValLoss,
      stamina: this.mines.stamina / MAX_STAMINA,
      prompt
    });

    const arenaGoal = this.arena.active ? this.arena.goal : null;
    const goal = arenaGoal ? { x: arenaGoal.x, z: arenaGoal.z } : this.getGoal();
    this.minimap.update(x, z, this.player.group.rotation.y, goal);
    this.lumen.pointAt(goal ? [goal.x, this.world.terrain!.getHeight(goal.x, goal.z) + 1.5, goal.z] : null);
  }

  /** World position of what the current guide step asks for. */
  private getGoal(): { x: number; z: number } | null {
    switch (this.director.getState().target) {
      case 'nearest-page': return this.shardWorld.nearestPage(this.player.position.x, this.player.position.z);
      case 'starter-cache': return STARTER_CACHE;
      case 'oracle': return { x: 12, z: 18 };
      case 'loom': return { x: -180, z: -120 };
      case 'mine': {
        const { x, z } = this.player.position;
        const [near] = [...MINES].sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2));
        return near;
      }
      case 'refinery': return REFINERY_SITE;
      case 'forge': return { x: 16, z: -4 };
      case 'reactor': return REACTOR_SITE;
      case 'ghost': return MINES.find((m) => this.hauntingOf(m.id))?.arena ?? null;
      case 'door': return { x: this.gate.x, z: this.gate.z };
      default: return null;
    }
  }

  public setFocusTraining(enabled: boolean): void {
    if (this.focusTraining === enabled) return;
    this.focusTraining = enabled;
    this.trainingSlowSec = 0;
    this.world.setQualityTier(enabled ? 'ultra-low' : this.activeTier);
    this.feel?.setQuality(enabled ? 'ultra-low' : this.activeTier);
    this.characters?.setQualityTier(enabled ? 'ultra-low' : this.activeTier);
    if (enabled) this.campScene?.setFpsTarget('30');
    this.activeRuntime?.setRenderDutyCycle(0);
    if (enabled) this.activeRuntime?.setThrottle(1);
    this.updateTrainingControls();
  }

  private updateTrainingControls(): void {
    if (!this.trainingControls) {
      const controls = document.createElement('div');
      controls.className = 'na-hud-panel';
      controls.style.cssText = 'position:fixed;left:112px;top:92px;z-index:160;padding:8px;pointer-events:auto;display:none';
      const focus = document.createElement('button');
      focus.className = 'na-chip';
      focus.addEventListener('click', () => this.setFocusTraining(!this.focusTraining));
      const resume = document.createElement('button');
      resume.className = 'na-chip';
      resume.textContent = 'Resume training';
      resume.addEventListener('click', () => {
        this.trainingPausedForFrames = false;
        this.trainingSlowSec = 0;
        this.activeRuntime?.resume();
        this.updateTrainingControls();
      });
      const message = document.createElement('p');
      message.textContent = 'Training is paused to keep the game responsive. Your progress is saved in this session.';
      controls.append(focus, message, resume);
      this.uiContainer.appendChild(controls);
      this.trainingControls = controls;
    }
    const [focus, message, resume] = Array.from(this.trainingControls.children) as HTMLElement[];
    this.trainingControls.style.display = (this.activeRuntime?.isRunning() && !this.isCampActive) || this.trainingPausedForFrames || this.focusTraining ? 'block' : 'none';
    focus.textContent = this.focusTraining ? 'Focus on training: on (30 fps)' : 'Focus on training: off';
    focus.setAttribute('aria-pressed', String(this.focusTraining));
    message.hidden = resume.hidden = !this.trainingPausedForFrames;
  }

  private calmMotion(): boolean {
    return getInterfaceSettings().reducedMotion || this.systemReducedMotion.matches;
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);

    const frameStart = performance.now();
    if (this.focusTraining && frameStart < this.nextFocusFrame) return;
    if (this.focusTraining) this.nextFocusFrame = frameStart + 1000 / 31;
    const rawDelta = this.clock.getDelta();
    const dt = Math.min(0.1, rawDelta);
    const time = this.clock.elapsedTime;
    if (this.titlePreview) {
      if (!this.titleStudioActive && this.isTitlePreviewLive && !document.hidden && !getInterfaceSettings().reducedMotion && frameStart >= this.nextTitleFrame) {
        this.nextTitleFrame = frameStart + 50;
        this.world.targetCameraAngleY = .18 + Math.sin(time * .15) * .14;
        this.world.updateCamera(this.player, 0.05);
        this.world.update(.05, this.player.position);
        this.characters.update(.05, this.player.position, this.world.camera.position, (x, z) => this.world.terrain!.getHeight(x, z));
        this.world.render();
      }
      return;
    }

    const { postProcessing: post, features } = this.world.environment;
    const portalAge = frameStart - this.portalStartedAt;
    const calm = this.calmMotion();
    const canCross = !calm && features.postProcessing && post.isSupported && portalAge < 900;
    const covering = canCross && this.displayedCamp !== this.isCampActive && portalAge < 140;
    if (!covering && this.displayedCamp !== this.isCampActive) {
      this.displayedCamp = this.isCampActive;
      this.portalHandoffAt = canCross ? frameStart : -Infinity;
    }
    const reveal = canCross ? Math.max(0, 1 - (frameStart - this.portalHandoffAt) / 340) : 0;
    const portalCover = covering ? portalAge / 140 : reveal;
    const crossing = covering || reveal > 0;
    post.setMotionEffects(THREE.MathUtils.smoothstep(portalCover, 0, 1), !calm && !this.isCampActive && this.player.state === 'run', dt);
    if (covering) {
      // Keep the outgoing scene on screen until the fog fully covers the cut.
      if (this.displayedCamp && this.campScene) post.renderScene(this.campScene.scene, this.campScene.camera);
      else this.world.render();
      this.renderedFrames++;
      return;
    }
    if (!this.displayedCamp && this.campScene) {
      this.campScene.dispose();
      this.campScene = null;
    }
    const overlayDue = frameStart >= this.nextOverlayAt;
    if (overlayDue) {
      this.nextOverlayAt = frameStart + 100;
      void this.selectAvatar(this.avatarChoice);
      if (document.documentElement.dataset.uiTier !== this.activeTier) document.documentElement.dataset.uiTier = this.activeTier;
      this.interfaceGamepad.update(frameStart, this.uiContainer,
        () => this.navigation ? this.backFromNavigation() : this.openNavigation('radial'),
        () => (document.activeElement ?? window).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })),
        holding => {
          this.shardWorld.isHoldingE = holding && !this.isPanelOpen() && !this.isCampActive;
          if (this.shardWorld.isHoldingE) this.handleInteraction();
        });
      if (this.activeRuntime || this.trainingControls) this.updateTrainingControls();
    }

    // World HUD steps aside for full-screen panels and the Camp; Lumen shrinks to one line.
    const panelOpen = this.isPanelOpen() || this.isCampActive;
    if (panelOpen !== this.panelWasOpen) {
      this.panelWasOpen = panelOpen;
      this.feel.quiet = this.robotContainer.hidden = panelOpen;
      const helpOnly = this.hud.isHelpOpen && !this.isCampActive;
      this.hud.setVisible(!panelOpen || helpOnly);
      this.shardHudContainer.classList.toggle('na-panel-open', panelOpen);
      this.renderLumenSubtitles();
    }

    // If The Camp is active, render Camp scene with 30fps budget & auto-throttling
    if (this.isCampActive && this.campScene) {
      const nowMs = performance.now();
      if (this.campScene.shouldRenderFrame(nowMs) || crossing) {
        this.campScene.update(dt);
        const { scene, camera } = this.campScene;
        this.feel.shaken(camera, dt, () => {
          if (crossing || (features.postProcessing && (post.isStyled || post.config.enableBloom))) post.renderScene(scene, camera);
          else this.world.renderer.render(scene, camera);
        });
        this.renderedFrames++;
      }
      // Not tied to 3D frames: at 30 fps the two rarely coincide, and the overlay (step count, rig) froze.
      if (overlayDue) this.renderCampOverlay();
      return;
    }

    // Ground sampling function on CPU
    const groundFn = (x: number, z: number) =>
      this.world.terrain ? this.world.terrain.getHeight(x, z) : getTerrainHeight(x, z);

    // 1. Update Player (when not in modal and not in free-fly)
    if (!this.isPanelOpen() && !this.world.isFreeFly) {
      const { x, z } = this.player.position;
      this.player.calmAvatar = calm;
      this.player.update(dt, this.world.cameraAngleY, groundFn, this.world.environment.queryFoliage(x, z, 6));
      const c = this.player.controls;
      if (c.forward || c.backward || c.left || c.right) this.director.handleEvent(tutorialEvents.moved());
    }
    if (this.arrivalProgress < 1) {
      this.arrivalProgress = calm ? 1 : Math.min(1, this.arrivalProgress + dt * 1.34);
      this.world.cameraDistance = THREE.MathUtils.lerp(5.4, 12, THREE.MathUtils.smoothstep(this.arrivalProgress, 0, 1));
    }
    this.world.updateCamera(this.player, dt);

    // 2. Update characters & Lumen Spirit
    const sky = this.world.environment.timeOfDay.getState();
    this.characters.setLighting(sky);
    this.characters.update(dt, this.player.position, this.world.camera.position, groundFn);
    this.player.setLanternGlow(1 - THREE.MathUtils.smoothstep(sky.sunDirection.y, -0.1, 0.2));
    this.lumen.update(time, this.player.position);
    const tutState = this.director.getState();
    this.lumen.setMood(tutState.lumenMood);

    // Region 1 / Fen arrival proximity detection
    const distToFen = Math.hypot(this.player.position.x - (-180), this.player.position.z - (-120));
    if (distToFen <= 50) {
      this.director.handleEvent(tutorialEvents.fenReached());
    }

    // 3. Update ShardWorld instanced markers & interactions
    const prevTargetShard = this.lastInteractionState?.targetShard;
    this.lastInteractionState = this.shardWorld.update(dt, time, this.player.position);
    if (!prevTargetShard && this.lastInteractionState.targetShard) {
      this.audio.playShardResonate();
      this.captionSound('A page hums close by');
      this.characters?.companion.emit({ type: 'near_shard', distance: this.lastInteractionState.targetDistance });
    }
    if (overlayDue) this.renderShardHUD();

    // Dynamic spatial biome soundscape cross-fade
    let activeBiome = 'meadow_of_verse';
    let minD = Infinity;
    for (const reg of this.shardWorld.worldState.regions) {
      const dx = this.player.position.x - reg.center.x;
      const dz = this.player.position.z - reg.center.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < reg.radius && dist < minD) {
        minD = dist;
        activeBiome = reg.id;
      }
    }
    const inMine = this.mines.mineAt(this.player.position);
    this.audio.setBiome(inMine ? `mine-${inMine.id}` : activeBiome);

    // Surface region entry notification banner when crossing biome borders
    if (activeBiome !== this.currentActiveBiomeId) {
      const prev = this.currentActiveBiomeId;
      this.currentActiveBiomeId = activeBiome;
      if (prev !== '') {
        const matchingReg = this.shardWorld.worldState.regions.find((r) => r.id === activeBiome);
        if (matchingReg) {
          this.showRegionBanner(matchingReg.name);
        }
      }
    }

    // Subtle proximity harmonic shimmer when near an uncollected neural shard
    if (this.lastInteractionState.targetShard && this.lastInteractionState.targetDistance <= 6.5) {
      this.shardHumTimer += dt;
      if (this.shardHumTimer >= 2.4) {
        this.shardHumTimer = 0;
        const shardPos = this.lastInteractionState.targetShard.position;
        this.world.camera.updateMatrixWorld();
        this.audioRight.setFromMatrixColumn(this.world.camera.matrixWorld, 0);
        this.audio.playSpatialChime(this.player.position, shardPos, 740, this.audioRight);
      }
    } else {
      this.shardHumTimer = Math.max(0, this.shardHumTimer - dt);
    }

    // Subtle resonant celestial hum when near the Oracle Stone
    if (this.world.oracleStone?.isPlayerNearby) {
      this.oracleHumTimer += dt;
      if (this.oracleHumTimer >= 3.2) {
        this.oracleHumTimer = 0;
        this.audio.playOracleHum();
        this.captionSound('The Oracle hums');
      }
    } else {
      this.oracleHumTimer = Math.max(0, this.oracleHumTimer - dt);
    }

    const drawDistance = this.world.terrain?.getQualityConfig().drawDistance ?? 820;
    const cameraPos = this.world.camera.position;
    const propVisible = (position: THREE.Vector3) => {
      const dx = position.x - cameraPos.x;
      const dz = position.z - cameraPos.z;
      return dx * dx + dz * dz <= drawDistance * drawDistance || position.distanceToSquared(this.player.position) < 12 * 12;
    };
    this.updateArena(dt, time);
    this.gate.update(dt);

    // Data Mines: crystals regrow while the player is near, and the first arrival says what lives here.
    this.mines.update(dt, time, this.player.position);
    const here = this.mines.mineAt(this.player.position);
    if ((here?.id ?? '') !== this.currentMine) {
      this.currentMine = here?.id ?? '';
      if (here) {
        this.showRegionBanner(here.name, 'Data mine');
        this.director.handleEvent(tutorialEvents.mineVisited());
        const haunt = this.hauntingOf(here.id);
        if (haunt) this.hud.say(here.name, `A hallucination ghost haunts this mine: your model needs ${haunt.bits.toFixed(1)} bits per letter to read ${here.what.toLowerCase()}. Every strike costs more stamina until you face it at the mine's edge.`);
        else if (this.mines.visit(here.id)) {
          this.companions.mind.remember(`The player discovered ${here.name}.`);
          this.hud.say(here.name, `${here.what} grow here as crystals. Press E three times to break one, and its text goes to your Vault.`);
        }
      }
    }

    // 4. Update Terminals
    this.activeNearbyTerminal = null;
    for (const term of this.terminals) {
      term.group.visible = propVisible(term.group.position) && !(term.type === 'reactor' && this.fight !== null && !this.fight.mine);
      if (!term.group.visible) continue;
      const isNearby = term.update(time, this.player.position);
      if (isNearby) {
        this.activeNearbyTerminal = term;
      }
    }

    // 5. Update World environment, streamed chunks, and render
    const frameMs = rawDelta * 1000;
    if (this.adaptiveQuality && !this.focusTraining) {
      this.adaptiveQuality.update(rawDelta, frameMs);
      if (this.activeRuntime?.isRunning()) {
        const fps = this.adaptiveQuality.getState().rollingFps;
        const fpsFloor = 30 * 0.75;
        this.trainingSlowSec = fps < fpsFloor ? this.trainingSlowSec + rawDelta : 0;
        if (this.trainingSlowSec >= 2 && this.adaptiveQuality.lowerForTraining()) this.trainingSlowSec = 0;
        this.activeRuntime.setRenderDutyCycle(this.trainingSlowSec >= 2 ? 25 : 0);
        if (this.trainingSlowSec >= 12) {
          this.trainingPausedForFrames = true;
          this.activeRuntime.pause();
          this.updateTrainingControls();
        }
      } else {
        this.trainingSlowSec = 0;
      }
    }
    this.world.update(dt, this.player.position);
    this.live.walk(this.player.position.x, this.player.position.z, this.player.group.rotation.y, this.player.controls.forward || this.player.controls.backward || this.player.controls.left || this.player.controls.right);
    this.otherPlayers.update(dt, time);
    this.feel.update(dt, this.player.position, this.player.group.rotation.y);
    this.feel.shaken(this.world.camera, dt, () => this.world.render());
    this.renderedFrames++;
    this.adaptiveQuality?.recordMainThreadCost(performance.now() - frameStart);

    // 6. Update Diagnostics Stats Overlay
    if (overlayDue && this.statsOverlay) {
      const fullStats = this.world.getFullStats();
      const camPos = this.world.camera.position;
      const groundAlt = groundFn(camPos.x, camPos.z);
      const aq = this.adaptiveQuality?.getState();
      const fo = this.deviceProfile?.forcedOverrides;
      const ovParts: string[] = [];
      if (fo?.tier) ovParts.push(`tier=${fo.tier}`);
      if (fo?.renderer) ovParts.push(`renderer=${fo.renderer}`);
      if (fo?.trainer) ovParts.push(`trainer=${fo.trainer}`);
      this.statsOverlay.update({
        ...fullStats,
        cameraPos: { x: camPos.x, y: camPos.y, z: camPos.z },
        groundHeight: groundAlt,
        forcedOverridesLabel: ovParts.length > 0 ? ovParts.join(' · ') : undefined,
        governorStatus: aq
          ? `Quality: ${aq.currentTier.toUpperCase()} (${aq.mode === 'auto' ? 'Auto' : 'Manual'} · p50 ${aq.rollingP50Ms}ms)`
          : `Quality: ${this.activeTier.toUpperCase()} (Manual)`
      });
    }

    // 7. Update HUD
    if (overlayDue) this.updateHUD();
  };
}

// Bootstrap application: route /workbench, /ui-lab, or standard open-world game
const isWorkbenchRoute = () =>
  window.location.pathname.startsWith('/workbench') ||
  window.location.hash.startsWith('#/workbench') ||
  window.location.search.includes('workbench');

const isUILabRoute = () =>
  window.location.pathname.startsWith('/ui-lab') ||
  window.location.hash.startsWith('#/ui-lab') ||
  window.location.search.includes('ui-lab');

const isBenchRoute = () =>
  window.location.pathname.startsWith('/bench-world') ||
  window.location.hash.startsWith('#/bench-world') ||
  window.location.search.includes('bench-world');

export async function initApp(onBootProgress?: (percent: number, label: string) => void, titlePreview = false) {
  if (isWorkbenchRoute()) {
    const canvasContainer = document.getElementById('app-canvas-container');
    if (canvasContainer) {
      canvasContainer.style.display = 'none';
    }

    const uiContainer = document.getElementById('app-ui-container');
    if (uiContainer) {
      uiContainer.style.position = 'fixed';
      uiContainer.style.inset = '0';
      uiContainer.style.width = '100vw';
      uiContainer.style.height = '100vh';
      uiContainer.style.overflow = 'hidden';
      uiContainer.style.pointerEvents = 'auto';
      uiContainer.style.margin = '0';
      uiContainer.style.padding = '0';
      document.body.style.overflow = 'hidden';

      const root = ReactDOM.createRoot(uiContainer);
      let campScene: CampScene | null = null;
      let renderer: THREE.WebGPURenderer | null = null;
      let isCampActive = false;
      let overlayContainer: HTMLElement | null = null;
      let overlayRoot: ReactDOM.Root | null = null;

      root.render(React.createElement(Workbench, {
        vaultManager: new VaultManager(),
        onStartCamp: async (runtime: any, graph: any) => {
          if (!canvasContainer) return;
          canvasContainer.style.display = 'block';

          if (!renderer) {
            renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
            await renderer.init();
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.setSize(window.innerWidth, window.innerHeight);
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
            canvasContainer.appendChild(renderer.domElement);
          }

          const modelNode = graph?.nodes?.find((n: any) => n.kind === 'model');
          const nLayers = modelNode?.data?.nLayers ?? 3;
          campScene = new CampScene(nLayers, (fraction: number) => {
            runtime.setThrottle(1.0 - fraction);
          });
          campScene.enterCamp(nLayers);
          campScene.trainingProjection.setState({ phase: 'training' });

          uiContainer.style.display = 'none';

          if (!overlayContainer) {
            overlayContainer = document.createElement('div');
            overlayContainer.id = 'camp-standalone-overlay';
            overlayContainer.style.position = 'fixed';
            overlayContainer.style.inset = '0';
            overlayContainer.style.zIndex = '140';
            overlayContainer.style.pointerEvents = 'none';
            document.body.appendChild(overlayContainer);
            overlayRoot = ReactDOM.createRoot(overlayContainer);
          }
          overlayContainer.style.display = 'block';

          let latestStats: any = null;
          let latestSample: any = null;
          let isCompleted = false;

          const leaveCamp = () => {
            isCampActive = false;
            campScene?.dispose();
            campScene = null;
            if (overlayContainer) overlayContainer.style.display = 'none';
            canvasContainer.style.display = 'none';
            uiContainer.style.display = 'block';
          };

          const renderOverlay = () => {
            if (!overlayRoot || !campScene) return;
            overlayRoot.render(React.createElement(CampOverlay, {
              cameraMode: campScene.cameraMode,
              fpsSetting: campScene.fpsSetting,
              isMuted: campScene.audio.getIsMuted(),
              throttleState: campScene.getThrottleState(),
              step: latestStats?.step,
              maxSteps: latestStats?.maxSteps,
              trainLoss: latestStats?.trainLoss,
              valLoss: latestStats?.valLoss,
              finalSample: latestSample || undefined,
              findings: campScene.mentorsNotes?.getFindings() || [],
              isCompleted,
              onReturnToWorld: leaveCamp,
              onChangeCameraMode: (m: CameraMode) => campScene?.setCameraMode(m),
              onChangeFpsSetting: (t: FpsTargetSetting) => campScene?.setFpsTarget(t),
              onToggleMute: () => {
                if (campScene?.audio) {
                  campScene.audio.setMuted(!campScene.audio.getIsMuted());
                }
              },
              onOpenAutopsy: leaveCamp
            }));
          };

          runtime.subscribe({
            onStep: (s: any) => {
              latestStats = s;
              campScene?.onTrainingStep(s);
              campScene?.trainingProjection.setState({ phase: 'training', loss: s.trainLoss, tokensPerSecond: s.tokensPerSec });
            },
            onSample: (sm: any) => { latestSample = sm; campScene?.onSampleGenerated(sm); },
            onFinding: (f: any) => { campScene?.onDiagnosticsFindings([f]); },
            onDiagnostics: (fs: any) => { campScene?.onDiagnosticsFindings(fs); },
            onStateChange: (st: string) => {
              if (st === 'paused') campScene?.trainingProjection.setState({ phase: 'paused', loss: latestStats?.trainLoss });
              if (st === 'completed') {
                isCompleted = true;
                campScene?.onTrainingFinished();
                campScene?.trainingProjection.setState({ phase: 'finished', loss: latestStats?.trainLoss });
                renderOverlay();
              }
            }
          });

          isCampActive = true;
          renderOverlay();

          let lastTime = performance.now();
          const loop = () => {
            if (isCampActive && campScene && renderer) {
              requestAnimationFrame(loop);
              const now = performance.now();
              const loopDt = Math.min(0.1, (now - lastTime) / 1000);
              lastTime = now;
              if (campScene.shouldRenderFrame(now)) {
                campScene.update(loopDt);
                renderer.render(campScene.scene, campScene.camera);
                renderOverlay();
              }
            }
          };
          requestAnimationFrame(loop);
        }
      }));
    }
  } else if (isUILabRoute()) {
    const canvasContainer = document.getElementById('app-canvas-container');
    if (canvasContainer) {
      canvasContainer.style.display = 'none';
    }

    const uiContainer = document.getElementById('app-ui-container');
    if (uiContainer) {
      uiContainer.style.position = 'static';
      uiContainer.style.width = '100%';
      uiContainer.style.height = 'auto';
      uiContainer.style.minHeight = '100vh';
      uiContainer.style.overflow = 'auto';
      uiContainer.style.pointerEvents = 'auto';
      document.body.style.overflow = 'auto';

      const root = ReactDOM.createRoot(uiContainer);
      root.render(React.createElement(UILabGallery));
    }
  } else {
    try {
      onBootProgress?.(48, 'Opening the first books');
      const [trainRes, valRes, austenRes] = await Promise.all([
        fetch('/data/starter_train_500p.txt'),
        fetch('/data/starter_val_text.txt'),
        fetch('/data/pride_and_prejudice.txt')
      ]);
      const [trainTxt, valTxt, austenTxt] = await Promise.all([
        trainRes.text(),
        valRes.text(),
        austenRes.text()
      ]);
      setRuntimeTrainCorpus(trainTxt);
      setRuntimeAuxiliaryCorpora(valTxt, austenTxt);
      console.log('[NeuroArena] Instantiating NeuroArenaGame...');
      const game = new NeuroArenaGame(onBootProgress, titlePreview);
      (window as any).__game = game;
      (window as any).__openBenchmark = () => game.openBenchmark();
      (window as any).__benchmarkHarness = (game as any).benchmarkHarness;
      console.log('[NeuroArena] NeuroArenaGame instantiated successfully.');

      if (isBenchRoute()) {
        setTimeout(() => {
          game.openBenchmark();
        }, 400);
      }
      await game.ready;
      return game;
    } catch (err) {
      console.error('[NeuroArena] Fatal instantiation error:', err);
      throw err;
    }
  }
}

