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
  NeuralShard,
  ShardData,
  WorldTerminal,
  CompanionDrone,
  LumenCompanion,
  WorldCharacterManager,
  PLAYER_PALETTES,
  PlayerPaletteId,
  QualityTier,
  CampScene,
  CameraMode,
  FpsTargetSetting,
  getTerrainHeight,
  BenchmarkHarness,
  QualityGovernor,
  detectDeviceProfile,
  formatDeviceProfileOneLine,
  AdaptiveQuality,
  DeviceProfile,
  AdaptiveQualityMode
} from '@na/engine';
import { Tokenizer, Dataset, TinyGPT, PRESET_CORPORA, ByteBPE, loadShippedBrowserAssets, fetchValidatedAsset, SHIPPED_TOKENIZER_ID, CORPUS_PROVENANCE, NGramEngine, NGRAM_CANONICAL_GATES, assertSameTokenizerForGate, resolveTrainerOverride, selectEffectiveTrainerBackend, getTrainingBudget, setTrainerOverride } from '@na/ml-core';
import type { RealRuntime } from '@na/ui/workbench/RealRuntime.js';

(window as any).__THREE = THREE;
(window as any).__CampScene = CampScene;
(window as any).__loadMLCore = () => import('@na/ml-core').then(core => {
  (window as any).__mlCore = core;
  return core;
});
import {
  HUD,
  DataCuratorModal,
  TrainingDashboard,
  ChatTerminalModal,
  HarvestedShardInfo,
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
import { VaultManager, Shard, TutorialDirector, TutorialBot, TutorialStepId, CodexConceptId, KEYMAP, DEFAULT_LENS_RULES, setRuntimeTrainCorpus, setRuntimeAuxiliaryCorpora } from '@na/game-core';
import { ShardWorld, ShardInteractionState } from './shardWorld.js';
import { ShardHUD } from './shardHUD.js';

function lazyScreen<P extends object>(load: () => Promise<{ default: React.ComponentType<P> }>): React.FC<P> {
  const Screen = React.lazy(load);
  return (props) => React.createElement(React.Suspense, {
    fallback: React.createElement('div', { className: 'glass-panel', role: 'status' }, 'Loading�')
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
  private companion: CompanionDrone;
  public characters!: WorldCharacterManager;
  public activePlayerPalette: PlayerPaletteId = 'scholar_teal';

  private shards: NeuralShard[] = [];
  private terminals: WorldTerminal[] = [];

  private tokenizer: Tokenizer;
  private dataset: Dataset;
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
  private codexInitialEntry: CodexConceptId = 'token';
  private oracleContainer: HTMLElement;
  private oracleRoot: ReactDOM.Root;
  private isOracleOpen = false;
  private loomContainer: HTMLElement;
  private loomRoot: ReactDOM.Root;
  private isLoomOpen = false;
  private oracleKvModel: any = null;
  private oracleManifest: any = null;
  private oracleTokenizer: any = null;
  private isOraclePrewarmed = false;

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
  private curatorModal: DataCuratorModal;
  private forgeModal: TrainingDashboard;
  private chatModal: ChatTerminalModal;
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
  private qualityGovernor: QualityGovernor | null = null;
  private deviceProfile: DeviceProfile | null = null;
  private adaptiveQuality: AdaptiveQuality | null = null;
  private activeTier: QualityTier = 'high';
  private showFpsCounter = true;

  private characterDevContainer: HTMLElement | null = null;
  private characterDevRoot: ReactDOM.Root | null = null;
  private isCharacterDevOpen = false;

  // The Camp State & Subsystems
  private campScene: CampScene | null = null;
  public isCampActive = false;
  private activeRuntime: RealRuntime | null = null;
  private campOverlayContainer: HTMLElement | null = null;
  private campOverlayRoot: ReactDOM.Root | null = null;
  private campCinematicOverlay: HTMLElement | null = null;
  private campUnsubscribe: (() => void) | null = null;
  private latestStepStats: any = null;
  private latestSample: any = null;
  private isTrainingCompleted = false;

  private collectedShards: HarvestedShardInfo[] = [];
  private activeNearbyTerminal: WorldTerminal | null = null;
  private activeNearbyShard: NeuralShard | null = null;
  private currentSector = 'The Emerald Valley';
  private questStep = 1;

  private clock = new THREE.Clock();

  constructor(private onBootProgress?: (percent: number, label: string) => void) {
    this.canvasContainer = document.getElementById('app-canvas-container')!;
    this.uiContainer = document.getElementById('app-ui-container')!;

    // 1. Initialize Engine & Audio with Persisted Preferred GPU
    const preferredGpu = getPreferredGpuSetting();
    const targetPowerPreference = resolvePowerPreference(preferredGpu);
    this.world = new World(this.canvasContainer, { powerPreference: targetPowerPreference, initialTier: 'ultra-low' });
    this.player = new Player();
    this.world.scene.add(this.player.group);

    this.audio = new SoundEngine();
    this.player.onFootstep = () => {
      const y = this.player.position.y;
      let surface: 'grass' | 'sand' | 'rock' | 'water' = 'grass';
      if (y <= 1.0) surface = 'water';
      else if (y < 2.8) surface = 'sand';
      else if (y > 20.0) surface = 'rock';
      this.audio.playFootstep(surface);
    };

    // User gesture handler to initiate ambient soundscape
    const startAudio = () => {
      this.audio.startAmbientLoop();
      window.removeEventListener('pointerdown', startAudio);
      window.removeEventListener('keydown', startAudio);
    };
    window.addEventListener('pointerdown', startAudio, { once: true });
    window.addEventListener('keydown', startAudio, { once: true });
    this.companion = new CompanionDrone();
    this.world.scene.add(this.companion.group);
    const charGroundFn = (x: number, z: number) =>
      this.world.terrain ? this.world.terrain.getHeight(x, z) : getTerrainHeight(x, z);
    this.characters = new WorldCharacterManager(this.activeTier, charGroundFn, (cue) => this.audio.playCompanionCue(cue));
    this.world.scene.add(this.characters.group);

    // 2. Initialize ML Core & eagerly lock canonical shipped bpe1024-v2 + General VAL
    this.tokenizer = new Tokenizer();
    this.dataset = new Dataset(this.tokenizer, PRESET_CORPORA.companion);
    this.tokenizer.buildVocab(this.dataset.rawText);
    const startShippedAssets = () => loadShippedBrowserAssets()
      .then(({ tokenizer, valTokens }) => {
        this.shippedBpe = tokenizer;
        this.shippedValTokens = valTokens;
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
      onCurator: () => this.openCurator(),
      onForge: () => this.openForge(),
      onChat: () => this.openChat(),
      onReport: () => this.openReport(),
      onAudioToggle: () => {
        const nextMute = !this.audio.isMuted();
        this.audio.setMuted(nextMute);
        this.hud.setAudioMuted(nextMute);
      }
    });

    this.debugContainer = document.createElement('div');
    this.debugContainer.id = 'app-debug-container';
    this.uiContainer.appendChild(this.debugContainer);
    this.debugRoot = ReactDOM.createRoot(this.debugContainer);

    this.qualityGovernor = new QualityGovernor(this.world, 'high');
    this.benchmarkHarness = new BenchmarkHarness(this.world, this.player);

    this.statsOverlay = new TerrainStatsOverlay(this.uiContainer, {
      onQualityChange: (tier: QualityTier | 'auto') => {
        if (this.adaptiveQuality) {
          this.adaptiveQuality.setMode(tier);
          this.activeTier = this.adaptiveQuality.getCurrentTier();
      this.characters?.setQualityTier(this.activeTier);
        } else if (tier === 'auto') {
          this.qualityGovernor?.enable();
        } else {
          this.qualityGovernor?.disable();
          this.activeTier = tier;
          this.world.setQualityTier(tier);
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

    this.curatorModal = new DataCuratorModal(this.uiContainer, this.tokenizer, (newCorpus) => {
      this.dataset.setText(newCorpus);
      if (this.questStep === 2) this.questStep = 3;
      this.updateHUD();
    });

    this.forgeModal = new TrainingDashboard(this.uiContainer, this.tokenizer, this.dataset, {
      onAwaken: (trainedModel: TinyGPT) => {
        this.awakenCompanion(trainedModel);
      },
      onStepSound: () => this.audio.playTrainingStep()
    });

    this.chatModal = new ChatTerminalModal(this.uiContainer, this.tokenizer, {
      onSpeakInWorld: (speech: string) => {
        this.companion.say(speech);
      },
      onTokenSound: () => this.audio.playTokenTick()
    });

    // 4. Initialize Vault Manager and Shard World
    this.vaultManager = new VaultManager();
    this.shardHudContainer = document.createElement('div');
    this.shardHudContainer.id = 'app-shard-hud-container';
    this.uiContainer.appendChild(this.shardHudContainer);
    this.shardHudRoot = ReactDOM.createRoot(this.shardHudContainer);

    let syncTimeout: any = null;
    const syncVaultToDataset = () => {
      const stream = this.vaultManager.vaultToTokenStream(this.tokenizer);
      this.dataset.setText(stream.rawText);
      if (typeof (this.tokenizer as any).buildVocab === 'function') {
        this.tokenizer.buildVocab(this.dataset.rawText);
      }
      this.curatorModal.setHarvestedShards(
        this.vaultManager.getState().entries.map(e => ({
          id: e.shardId,
          title: `Shard ${e.shardId}`,
          category: 'dataset',
          sector: e.regionId || 'Unknown',
          text: e.text
        }))
      );
    };

    this.shardWorld = new ShardWorld(
      this.world.scene,
      this.vaultManager,
      (x, z) => getTerrainHeight(x, z),
      (shard: Shard) => {
        this.audio.playShardCollect();
        // Debounce vocabulary sync across multi-shard sweeps
        clearTimeout(syncTimeout);
        syncTimeout = setTimeout(syncVaultToDataset, 100);
        this.updateHUD();
        this.director.handleEvent({
          type: 'shard_harvested',
          payload: { keptCount: this.vaultManager.getState().stats.count, shardId: shard.id }
        });
      }
    );

    // 5. Initialize Lumen Companion & Tutorial Director
    this.lumen = new LumenCompanion();
    this.world.scene.add(this.lumen.group);

    this.director = new TutorialDirector();
    this.lumenSubtitlesContainer = document.createElement('div');
    this.lumenSubtitlesContainer.id = 'app-lumen-subtitles-container';
    this.uiContainer.appendChild(this.lumenSubtitlesContainer);
    this.lumenSubtitlesRoot = ReactDOM.createRoot(this.lumenSubtitlesContainer);
    this.renderLumenSubtitles();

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
        const stream = this.vaultManager.vaultToTokenStream(this.tokenizer);
        this.dataset.setText(stream.rawText);
        this.tokenizer.buildVocab(this.dataset.rawText);
        this.updateHUD();
        console.log(`[NeuroArena Debug] Filled vault with ${added} random shards.`);
        return added;
      };
      (window as any).vault = this.vaultManager;
      (window as any).worldState = this.shardWorld.worldState;
      (window as any).__tutorialDirector = this.director;
      (window as any).__tutorialBot = new TutorialBot(this.director);
      (window as any).toggleLoom = (open?: boolean) => this.toggleLoom(open);
      (window as any).loom = this.world.loomStructure;
      (window as any).__runTutorialBot = async (fuzzMode = false) => {
        if (fuzzMode) {
          const fuzzReport = await (window as any).__tutorialBot.runFuzzMode(50);
          console.log('[TutorialBot Fuzz Report (50 Deviations)]', fuzzReport);
          return fuzzReport;
        }
        const report = await (window as any).__tutorialBot.runFullTutorialHeadless();
        console.log('[TutorialBot Walkthrough Report]', report);
        return report;
      };
      (window as any).__skipToStep = (stepId: TutorialStepId) => {
        this.director.advanceToStep(stepId);
      };
      (window as any).__game = this;
      (window as any).THREE = THREE;
      (window as any).__photoSpots = PHOTO_SPOTS;
      (window as any).__setPlayerPalette = (paletteId: PlayerPaletteId) => {
        const pDef = PLAYER_PALETTES[paletteId];
        if (!pDef) return false;
        this.activePlayerPalette = paletteId;
        this.characters?.companion.emit({ type: 'cosmetic', accessory: paletteId === 'hollow_violet' ? 'scarf' : 'none' });
        return true;
      };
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
      (window as any).__setQualityTier = (tier: QualityTier) => {
        this.world.setQualityTier(tier);
          this.characters?.setQualityTier(tier);
      };
    }

    // 5. Populate World
    this.spawnTerminals();
    this.spawnShards();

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
    this.onBootProgress?.(55, 'World and HUD initialized');
    this.ready = this.initGame();
    this.shippedAssetsReady = this.ready.then(() => new Promise<void>(resolve => setTimeout(resolve, 0))).then(startShippedAssets);
  }

  private async initGame(): Promise<void> {
    try {
      // 1. Read the cached hardware profile without running the GPU benchmark.
      const profile = await detectDeviceProfile({ skipBenchmark: true, powerPreference: resolvePowerPreference(getPreferredGpuSetting()) });
      this.deviceProfile = profile;
      (window as any).__deviceProfile = profile;

      if (profile.prefersReducedMotion) {
        this.director.setAccessibilitySettings({ reducedMotion: true });
      }

      // Restore FPS counter visibility preference
      try {
        const savedFps = localStorage.getItem('na_show_fps_v1');
        if (savedFps !== null) this.showFpsCounter = savedFps !== 'false';
      } catch {}
      this.statsOverlay?.setVisible(this.showFpsCounter);

      this.adaptiveQuality = new AdaptiveQuality(profile.recommendedTier, (nextTier) => {
        this.activeTier = nextTier;
        this.world.setQualityTier(nextTier);
        this.characters?.setQualityTier(nextTier);
        this.statsOverlay?.selectTier(this.adaptiveQuality?.getMode() ?? nextTier);
        this.renderLumenSubtitles();
      });
      this.activeTier = this.adaptiveQuality.getCurrentTier();
      console.info(formatDeviceProfileOneLine(profile, this.activeTier));

      await this.world.init();
      this.onBootProgress?.(75, 'Graphics renderer ready');
      await this.world.loadTerrain(this.activeTier);
      this.onBootProgress?.(90, 'Streaming the starting terrain');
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
    const prefetch = [loadWorkbench, loadObservatoryModal, loadCodexModal, loadOracleModal, loadLoomModal,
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
    if (!this.deviceProfile?.benchmarkCached && this.adaptiveQuality?.getMode() === 'auto') {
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

    // Ground shards
    for (const shard of this.shards) {
      const y = terrain.getHeight(shard.group.position.x, shard.group.position.z);
      shard.group.position.y = y + 1.2;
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
    // 1. Central Neural Forge Terminal at origin
    const forgeTerminal = new WorldTerminal(
      'forge',
      'The Central Neural Forge',
      'Upload curated tokens, configure hyper-parameters, and execute backpropagation.',
      new THREE.Vector3(0, 0, 0),
      0xa855f7
    );
    this.terminals.push(forgeTerminal);
    this.world.scene.add(forgeTerminal.group);

    // 2. Data Curator Terminal
    const curatorTerminal = new WorldTerminal(
      'curator',
      'Archival Databank',
      'Inspect harvested shards and analyze token frequencies.',
      new THREE.Vector3(-14, 0, 12),
      0x00f3ff
    );
    this.terminals.push(curatorTerminal);
    this.world.scene.add(curatorTerminal.group);

    // 3. Archivist NPC Station
    const archivistTerminal = new WorldTerminal(
      'archivist',
      'Archivist Turing',
      'Guide to the inner mechanics of multi-head attention and transformer loss.',
      new THREE.Vector3(14, 0, 12),
      0xf59e0b
    );
    this.terminals.push(archivistTerminal);
    this.world.scene.add(archivistTerminal.group);
  }

  private spawnShards(): void {
    const shardDefs: Array<{ data: ShardData; pos: THREE.Vector3 }> = [
      {
        data: {
          id: 'shard-1',
          title: 'Dialogue Fragment I',
          category: 'dialogue',
          sector: 'Dialogue Citadel',
          text: '[PLAYER]: Hello world! Are you conscious?\n[COMPANION]: I am computing token representations inside your browser memory.'
        },
        pos: new THREE.Vector3(-22, 1.2, -18)
      },
      {
        data: {
          id: 'shard-2',
          title: 'Dialogue Fragment II',
          category: 'dialogue',
          sector: 'Dialogue Citadel',
          text: '[PLAYER]: What is your name?\n[COMPANION]: I am your neural companion, born from gradient descent and self-attention.'
        },
        pos: new THREE.Vector3(-32, 1.2, -26)
      },
      {
        data: {
          id: 'shard-3',
          title: 'Cyberpunk Lore I',
          category: 'lore',
          sector: 'Ancient Ruins',
          text: 'The central networks fell silent when the mainframes vanished. Only local weights persisted in the silicon sands.'
        },
        pos: new THREE.Vector3(26, 1.2, -20)
      },
      {
        data: {
          id: 'shard-4',
          title: 'Cyberpunk Lore II',
          category: 'lore',
          sector: 'Ancient Ruins',
          text: 'Within the deep layers of the decoder blocks, residual pathways whispered memories of pre-training.'
        },
        pos: new THREE.Vector3(36, 1.2, -32)
      },
      {
        data: {
          id: 'shard-5',
          title: 'Logic Shard I',
          category: 'logic',
          sector: 'Logic Valley',
          text: 'function selfAttention(Q, K, V) {\n  const scores = matmul(Q, transpose(K)) / sqrt(d);\n  return matmul(softmax(scores), V);\n}'
        },
        pos: new THREE.Vector3(-18, 1.2, 28)
      },
      {
        data: {
          id: 'shard-6',
          title: 'Logic Shard II',
          category: 'logic',
          sector: 'Logic Valley',
          text: 'AdamW separates $L_2$ weight penalty from stochastic gradient variance: theta = theta - lr * (m_hat / (sqrt(v_hat) + eps) + decay * theta);'
        },
        pos: new THREE.Vector3(22, 1.2, 30)
      }
    ];

    for (const def of shardDefs) {
      const shard = new NeuralShard(def.data, def.pos);
      this.shards.push(shard);
      this.world.scene.add(shard.group);
    }
  }

  private setupKeybindings(): void {
    window.addEventListener('keydown', (e) => {
      // Dev Free-Fly Camera toggle with Shift+KeyF or KeyP (avoids conflict with Sweep Net on KeyF)
      if ((e.shiftKey && e.code === 'KeyF') || e.code === 'KeyP') {
        this.toggleFreeFly();
        return;
      }

      // Master Audio Mute toggle on KeyM
      if (e.code === 'KeyM') {
        const nextMute = !this.audio.isMuted();
        this.audio.setMuted(nextMute);
        this.hud.setAudioMuted(nextMute);
        return;
      }

      // Workbench toggle on KeyB (matches KEYMAP.workbench)
      if (e.code === KEYMAP.workbench.code) {
        e.preventDefault();
        if (this.isWorkbenchOpen) {
          this.closeWorkbench();
        } else {
          this.openWorkbench();
        }
        return;
      }

      // Shard Vault toggle on KeyV (matches KEYMAP.vault)
      if (e.code === KEYMAP.vault.code) {
        e.preventDefault();
        this.toggleVault();
        return;
      }

      // Lens Scanner toggle on KeyQ (matches KEYMAP.lens)
      if (e.code === KEYMAP.lens.code) {
        this.shardWorld.toggleScanMode();
        this.director.handleEvent({ type: 'lens_scanned' });
        return;
      }

      // Sweep Net trigger on KeyF (matches KEYMAP.sweep_net)
      if (e.code === KEYMAP.sweep_net.code && !e.shiftKey) {
        this.shardWorld.triggerSweepNet(this.player.position);
        this.director.handleEvent({ type: 'cache_swept' });
        return;
      }

      // Codex Journal toggle on KeyJ (matches KEYMAP.codex)
      if (e.code === KEYMAP.codex.code) {
        this.toggleCodex();
        return;
      }

      // Oracle Stone toggle on KeyR (matches KEYMAP.oracle)
      if (e.code === KEYMAP.oracle.code) {
        this.toggleOracle();
        return;
      }

      // Neural Observatory toggle on KeyO (matches KEYMAP.observatory)
      if (e.code === KEYMAP.observatory.code) {
        if (this.isObservatoryOpen) {
          this.closeObservatory();
        } else {
          this.openObservatory();
        }
        return;
      }

      // The Loom toggle on KeyL (matches KEYMAP.loom)
      if (e.code === KEYMAP.loom.code) {
        this.toggleLoom();
        return;
      }

      // Character Dev Studio toggle on KeyK
      if (e.code === 'KeyK') {
        if (this.isCharacterDevOpen) {
          this.closeCharacterDev();
        } else {
          this.openCharacterDev();
        }
        return;
      }

      // Quality tier hotkeys: 0 = Auto Governor, 1 = Low, 2 = Medium, 3 = High
      if (e.code === 'Digit0') {
        this.statsOverlay.selectTier('auto');
        return;
      }
      if (e.code === 'Digit1') {
        this.statsOverlay.selectTier('low');
        return;
      }
      if (e.code === 'Digit2') {
        this.statsOverlay.selectTier('medium');
        return;
      }
      if (e.code === 'Digit3') {
        this.statsOverlay.selectTier('high');
        return;
      }

      // Benchmark modal hotkey
      if (e.code === 'KeyK' || (e.shiftKey && e.code === 'KeyB')) {
        if (this.isBenchmarkOpen) {
          this.closeBenchmark();
        } else {
          this.openBenchmark();
        }
        return;
      }

      const isModalOpen =
        this.curatorModal.isOpen ||
        this.forgeModal.isOpen ||
        this.chatModal.isOpen ||
        this.capabilityModal.isOpen ||
        this.isVaultOpen ||
        this.isCodexOpen ||
        this.isObservatoryOpen ||
        this.isOracleOpen ||
        this.isLoomOpen ||
        this.isWorkbenchOpen ||
        this.isBenchmarkOpen;

      if (isModalOpen) {
        if (e.code === KEYMAP.camp_exit.code) {
          this.closeAllModals();
        }
        return;
      }

      // Player Movement controls (when not in free-fly)
      if (!this.world.isFreeFly) {
        switch (e.code) {
          case KEYMAP.move_forward.code:
          case 'ArrowUp':
            this.player.controls.forward = true;
            this.director.handleEvent({ type: 'player_moved' });
            break;
          case KEYMAP.move_backward.code:
          case 'ArrowDown':
            this.player.controls.backward = true;
            this.director.handleEvent({ type: 'player_moved' });
            break;
          case KEYMAP.move_left.code:
          case 'ArrowLeft':
            this.player.controls.left = true;
            this.director.handleEvent({ type: 'player_moved' });
            break;
          case KEYMAP.move_right.code:
          case 'ArrowRight':
            this.player.controls.right = true;
            this.director.handleEvent({ type: 'player_moved' });
            break;
          case 'ShiftLeft':
          case 'ShiftRight':
            this.player.controls.sprint = true;
            break;
          case KEYMAP.jump.code:
            this.player.controls.jump = true;
            break;
        }
      }

      switch (e.code) {
        case KEYMAP.harvest.code:
          this.shardWorld.isHoldingE = true;
          this.handleInteraction();
          break;

        case 'KeyC':
          this.openCurator();
          break;

        case 'KeyT':
          this.openForge();
          break;

        case 'KeyX':
          this.openChat();
          break;

        case KEYMAP.debug_panel.code:
          this.toggleDebugPanel();
          break;

        case 'KeyU':
          window.location.href = '/ui-lab';
          break;

        case KEYMAP.camp_exit.code:
          if (this.isCampActive) {
            this.exitCamp();
          } else {
            this.closeAllModals();
          }
          break;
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
    if (this.world.loomStructure?.isPlayerNearby) {
      this.audio.playTerminalInteract();
      this.toggleLoom(true);
      return;
    }

    if (this.world.oracleStone?.isPlayerNearby) {
      this.audio.playOracleCommune();
      this.toggleOracle(true);
      return;
    }

    if (this.activeNearbyShard && !this.activeNearbyShard.isCollected) {
      this.collectShard(this.activeNearbyShard);
      return;
    }

    if (this.activeNearbyTerminal) {
      this.audio.playTerminalInteract();
      if (this.activeNearbyTerminal.type === 'forge') {
        this.openWorkbench();
      } else if (this.activeNearbyTerminal.type === 'curator') {
        this.openCurator();
      } else {
        this.openChat();
      }
    }
  }

  private collectShard(shard: NeuralShard): void {
    shard.isCollected = true;
    shard.group.visible = false;
    this.audio.playShardCollect();

    this.collectedShards.push({
      id: shard.data.id,
      title: shard.data.title,
      category: shard.data.category,
      sector: shard.data.sector,
      text: shard.data.text
    });

    // Ingest into dataset
    this.dataset.appendText(shard.data.text);
    this.tokenizer.buildVocab(this.dataset.rawText);
    this.curatorModal.setHarvestedShards(this.collectedShards);

    if (this.collectedShards.length >= 3 && this.questStep === 1) {
      this.questStep = 2;
    }

    this.updateHUD();
  }

  private awakenCompanion(trainedModel: TinyGPT): void {
    this.companion.awaken(this.player.position);
    this.chatModal.setModel(trainedModel);
    this.audio.playCompanionAwaken();
    this.questStep = 4;
    this.updateHUD();
    setTimeout(() => {
      this.openChat();
    }, 800);
  }

  private openReport(): void {
    this.closeAllModals();
    this.capabilityModal.open({
      activeGpuName: this.world.gpuInfo?.name,
      activeBackend: this.world.gpuInfo?.backend
    });
  }

  private openCurator(): void {
    this.closeAllModals();
    this.curatorModal.open();
  }

  private openForge(): void {
    this.closeAllModals();
    this.openWorkbench();
  }

  public openWorkbench(): void {
    this.closeAllModals();
    this.audio.playUIOpen();
    this.isWorkbenchOpen = true;
    this.director.handleEvent({ type: 'workbench_opened' });

    if (!this.workbenchContainer) {
      this.workbenchContainer = document.createElement('div');
      this.workbenchContainer.id = 'app-workbench-modal-container';
      this.workbenchContainer.style.position = 'fixed';
      this.workbenchContainer.style.inset = '0';
      this.workbenchContainer.style.zIndex = '150';
      this.workbenchContainer.style.backgroundColor = 'var(--na-surface)';
      this.uiContainer.appendChild(this.workbenchContainer);
      this.workbenchRoot = ReactDOM.createRoot(this.workbenchContainer);
    }

    this.workbenchContainer.style.display = 'block';
    this.workbenchRoot!.render(
      React.createElement(Workbench, {
        vaultManager: this.vaultManager,
        onClose: () => this.closeWorkbench(),
        onStartCamp: (runtime: any, graph: any) => this.enterCamp(runtime, graph),
        onOpenObservatory: (customModel: any) => this.openObservatory(customModel)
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

  public openObservatory(customModel?: any): void {
    this.closeAllModals();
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
        customModel: customModel || null,
        bpeTokenizer: this.shippedBpe || this.activeRuntime?.tokenizer || null,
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
    this.director.handleEvent({ type: 'training_started' });

    const modelNode = graph?.nodes?.find((n: any) => n.kind === 'model');
    const nLayers = modelNode?.data?.nLayers ?? 3;

    if (this.campScene) {
      this.campScene.dispose();
    }

    this.campScene = new CampScene(nLayers, (fraction: number, _delayMs: number) => {
      // TrainingClient.setThrottle: 1.0 is full speed, fraction is amount yielded to rendering
      runtime.setThrottle(1.0 - fraction);
    });
    this.campScene.enterCamp(nLayers);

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

    // Cinematic fade overlay (1.5s transition)
    if (!this.campCinematicOverlay) {
      this.campCinematicOverlay = document.createElement('div');
      this.campCinematicOverlay.id = 'app-camp-cinematic-overlay';
      this.campCinematicOverlay.style.position = 'fixed';
      this.campCinematicOverlay.style.inset = '0';
      this.campCinematicOverlay.style.zIndex = '145';
      this.campCinematicOverlay.style.backgroundColor = '#070a13';
      this.campCinematicOverlay.style.pointerEvents = 'none';
      this.campCinematicOverlay.style.transition = 'opacity 0.75s ease-in-out';
      this.campCinematicOverlay.style.opacity = '1';
      this.uiContainer.appendChild(this.campCinematicOverlay);
    } else {
      this.campCinematicOverlay.style.opacity = '1';
    }

    setTimeout(() => {
      if (this.campCinematicOverlay) {
        this.campCinematicOverlay.style.opacity = '0';
      }
    }, 100);

    if (this.campUnsubscribe) {
      this.campUnsubscribe();
    }

    this.latestStepStats = null;
    this.latestSample = null;
    this.isTrainingCompleted = false;

    let hasFiredBigramBeaten = false;
    let bestValSeen = Infinity;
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

    this.campUnsubscribe = runtime.subscribe({
      onStep: (stats) => {
        this.latestStepStats = stats;
        this.campScene?.onTrainingStep(stats);
        if (stats.valLoss > 0 && stats.valLoss < bestValSeen) {
          bestValSeen = stats.valLoss;
        }
        if (stats.valLoss > 0 && bestValSeen < liveBigramLoss && !hasFiredBigramBeaten) {
          hasFiredBigramBeaten = true;
          this.director.handleEvent({
            type: 'scout_trigram_beaten',
            payload: {
              valLoss: bestValSeen,
              targetBigramLoss: liveBigramLoss,
              targetTrigramLoss: liveTrigramLoss,
              tokenizerId: runtimeTokenizerId
            }
          });
        }
      },
      onSample: (sample) => {
        this.latestSample = sample;
        this.campScene?.onSampleGenerated(sample);
      },
      onFinding: (finding) => {
        this.campScene?.onDiagnosticsFindings([finding]);
        this.director.handleEvent({ type: 'divergence_observed', payload: finding });
      },
      onDiagnostics: (findings) => {
        this.campScene?.onDiagnosticsFindings(findings);
        if (findings && findings.length > 0) {
          this.director.handleEvent({ type: 'divergence_observed', payload: findings[0] });
        }
      },
      onStateChange: (state) => {
        if (state === 'completed') {
          this.isTrainingCompleted = true;
          this.setFocusTraining(false);
          this.trainingPausedForFrames = false;
          this.updateTrainingControls();
          this.campScene?.onTrainingFinished();
          this.renderCampOverlay();
          this.director.handleEvent({ type: 'model_trained', payload: this.latestStepStats });
          if (Number.isFinite(bestValSeen) && bestValSeen < liveBigramLoss && !hasFiredBigramBeaten) {
            hasFiredBigramBeaten = true;
            this.director.handleEvent({
              type: 'scout_trigram_beaten',
              payload: {
                valLoss: bestValSeen,
                targetBigramLoss: liveBigramLoss,
                targetTrigramLoss: liveTrigramLoss,
                tokenizerId: runtimeTokenizerId
              }
            });
          }
        }
      }
    });

    this.isCampActive = true;
    this.renderCampOverlay();
  }

  public exitCamp(): void {
    if (!this.isCampActive) return;

    if (this.campCinematicOverlay) {
      this.campCinematicOverlay.style.opacity = '1';
      setTimeout(() => {
        if (this.campCinematicOverlay) {
          this.campCinematicOverlay.style.opacity = '0';
        }
      }, 750);
    }

    this.isCampActive = false;
    if (this.campScene) {
      this.campScene.audio.stop();
    }
    if (this.campOverlayContainer) {
      this.campOverlayContainer.style.display = 'none';
    }
  }

  private renderCampOverlay(): void {
    if (!this.isCampActive || !this.campScene || !this.campOverlayRoot) return;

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
        finalSample: this.latestSample || undefined,
        findings: this.campScene.mentorsNotes?.getFindings() || [],
        isCompleted: this.isTrainingCompleted,
        onReturnToWorld: () => this.exitCamp(),
        onChangeCameraMode: (mode: CameraMode) => this.campScene?.setCameraMode(mode),
        onChangeFpsSetting: (target: FpsTargetSetting) => this.campScene?.setFpsTarget(target),
        onToggleMute: () => {
          if (this.campScene?.audio) {
            this.campScene.audio.setMuted(!this.campScene.audio.getIsMuted());
          }
        },
        onOpenOracle: () => this.toggleOracle(true),
        onOpenAutopsy: () => {
          this.exitCamp();
          this.openWorkbench();
        }
      })
    );
  }

  private openChat(): void {
    this.closeAllModals();
    this.chatModal.open();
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
          this.characters?.setQualityTier(tier);
          this.statsOverlay.selectTier(tier);
        },
        onOpenBenchmark: () => this.openBenchmark()
      })
    );
  }

  private closeAllModals(): void {
    this.closeWorkbench();
    this.closeObservatory();
    this.closeBenchmark();
    this.closeCharacterDev();
    this.capabilityModal.close();
    this.curatorModal.close();
    this.forgeModal.close();
    this.chatModal.close();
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
  }

  public setPhotoSpot(spotId: string, qualityTier?: QualityTier): void {
    const spot = PHOTO_SPOTS[spotId];
    if (!spot) {
      console.warn(`[PhotoSpot] Unknown spot ID: ${spotId}`);
      return;
    }
    if (qualityTier) {
      this.world.setQualityTier(qualityTier);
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
    if (nextState !== this.isVaultOpen) {
      if (nextState) this.audio.playUIOpen();
      else this.audio.playUIClose();
    }
    this.isVaultOpen = nextState;
    this.renderShardHUD();
  }

  public toggleCodex(open?: boolean, entryId?: CodexConceptId): void {
    const nextState = open !== undefined ? open : !this.isCodexOpen;
    if (nextState !== this.isCodexOpen) {
      if (nextState) this.audio.playUIOpen();
      else this.audio.playUIClose();
    }
    this.isCodexOpen = nextState;
    if (entryId) {
      this.codexInitialEntry = entryId;
    }
    if (this.isCodexOpen) {
      this.director.handleEvent({ type: 'codex_opened' });
    }
    this.renderCodex();
  }

  private renderCodex(): void {
    this.codexRoot.render(
      React.createElement(CodexModal, {
        isOpen: this.isCodexOpen,
        initialEntryId: this.codexInitialEntry,
        completedStepIds: this.director.getState().progress.completedStepIds,
        onClose: () => this.toggleCodex(false)
      })
    );
  }

  private isCompatibilityMode(): boolean {
    const hwBackend = this.deviceProfile?.trainingBackend ?? 'webgpu';
    const override = resolveTrainerOverride();
    return selectEffectiveTrainerBackend(hwBackend, override) === 'cpu-wasm';
  }

  private async getElderPebbleGenerator(): Promise<{ model: any; tokenizer: any }> {
    if (this.oracleKvModel && this.oracleTokenizer && (this.oracleManifest as any)?.preset === 'PebbleXL') {
      return { model: this.oracleKvModel, tokenizer: this.oracleTokenizer };
    }
    const { loadElderPebbleCheckpoint, CpuOracleGenerator } = await import('@na/ml-core');
    const [bpeRes, bundle] = await Promise.all([
      fetch('/data/bpe_1024.json').catch(() => null),
      loadElderPebbleCheckpoint()
    ]);
    const tok = bpeRes && bpeRes.ok ? ByteBPE.fromJSON(await bpeRes.text()) : new ByteBPE('bpe1024-v2');
    const cpuGen = new CpuOracleGenerator(bundle.manifest.config, bundle.weights, tok);
    this.oracleKvModel = cpuGen;
    this.oracleTokenizer = tok;
    this.oracleManifest = bundle.manifest;
    this.isOraclePrewarmed = true;
    if (this.isOracleOpen) this.renderOracle();
    return { model: cpuGen, tokenizer: tok };
  }

  private async getOracleGenerator(): Promise<{
    model: any;
    tokenizer: any;
  }> {
    if (this.isOraclePrewarmed && this.oracleKvModel && this.oracleTokenizer) {
      return { model: this.oracleKvModel, tokenizer: this.oracleTokenizer };
    }
    const { GpuContext, loadElderCheckpoint, GpuKvModel } = await import('@na/ml-core');
    const ctx = await GpuContext.create();
    const [bpeRes, elder] = await Promise.all([
      fetch('/data/bpe_1024.json').catch(() => null),
      loadElderCheckpoint('/assets/elder_preset_s.bin')
    ]);
    let tok: any;
    if (bpeRes && bpeRes.ok) {
      const bpeJson = await bpeRes.text();
      tok = ByteBPE.fromJSON(bpeJson);
    } else {
      tok = new ByteBPE('bpe1024-v2');
    }
    const kvModel = new GpuKvModel(ctx, elder.manifest.config, elder.weights, tok);
    // Pre-warm WebGPU pipelines with dummy 1-token step so first live generation has zero compilation latency
    await kvModel.step(10, 0);
    this.oracleKvModel = kvModel;
    this.oracleTokenizer = tok;
    this.oracleManifest = elder.manifest;
    this.isOraclePrewarmed = true;
    if (this.isOracleOpen) this.renderOracle();
    return { model: kvModel, tokenizer: tok };
  }

  public toggleOracle(open?: boolean): void {
    const nextState = open !== undefined ? open : !this.isOracleOpen;
    if (nextState !== this.isOracleOpen) {
      if (nextState) {
        this.audio.playOracleCommune();
        // In Compatibility Mode, wait for explicit "Use Elder Pebble" click (lazy download)
        if (!this.isCompatibilityMode()) {
          this.getOracleGenerator().catch((err) => console.warn('Oracle pre-warm error:', err));
        }
      } else {
        this.audio.playUIClose();
      }
    }
    this.isOracleOpen = nextState;
    this.renderOracle();
  }

  private renderOracle(): void {
    this.oracleRoot.render(
      React.createElement(OracleModal, {
        isOpen: this.isOracleOpen,
        checkpointManifest: this.oracleManifest,
        compatibilityMode: this.isCompatibilityMode(),
        elderPebbleLoaded: (this.oracleManifest as any)?.preset === 'PebbleXL',
        elderPebbleSizeLabel: '~287 KB INT8',
        onUseElderPebble: () => { this.getElderPebbleGenerator().catch((err) => console.warn('Elder Pebble load error:', err)); },
        onClose: () => this.toggleOracle(false),
        onOpenCodex: (entryId?: string) => this.toggleCodex(true, entryId as CodexConceptId),
        onForkBranch: () => {
          this.audio.playOracleBranchFork();
          this.director.getTelemetry().recordOracleBranchFork();
        },
        onGenerateLive: async (promptText, options, onToken, signal) => {
          const { model } = this.isCompatibilityMode() ? await this.getElderPebbleGenerator() : await this.getOracleGenerator();
          for await (const tokenStep of model.generate(promptText, {
            ...options,
            signal
          })) {
            if (signal?.aborted) break;
            onToken(tokenStep as any);
          }
        }
      })
    );
  }

  public toggleLoom(open?: boolean): void {
    const nextState = open !== undefined ? open : !this.isLoomOpen;
    if (nextState !== this.isLoomOpen) {
      if (nextState) {
        this.audio.playUIOpen();
        this.director.handleEvent({ type: 'loom_opened' });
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
          this.director.handleEvent({
            type: 'loom_bigram_beaten',
            payload: { valLoss, bigramLoss: valLoss, unigramLoss: liveUnigramLoss, tokenizerId: SHIPPED_TOKENIZER_ID }
          });
        },
        onTrigramFrayed: (unseenContext: string) => {
          this.audio.playErrorHum();
          this.director.handleEvent({
            type: 'loom_context_frayed',
            payload: { frayed: true, unseenContext, order: 3 }
          });
        }
      })
    );
  }

  private renderLumenSubtitles(): void {
    const aqState = this.adaptiveQuality?.getState();
    const curTier = aqState?.currentTier ?? this.activeTier;
    const hwBackend = this.deviceProfile?.trainingBackend ?? 'webgpu';
    const trainerOverride = resolveTrainerOverride();
    const effectiveBackend = selectEffectiveTrainerBackend(hwBackend, trainerOverride);
    const budget = getTrainingBudget(effectiveBackend, curTier);
    this.lumenSubtitlesRoot.render(
      React.createElement(LumenSubtitles, {
        director: this.director,
        onOpenCodex: (entryId?: string) => this.toggleCodex(true, entryId as CodexConceptId),
        onExportTelemetry: () => this.director.getTelemetry().downloadTelemetryReport(),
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
            try { localStorage.setItem('na_show_fps_v1', String(show)); } catch {}
            this.statsOverlay?.setVisible(show);
            this.renderLumenSubtitles();
          }
        }
      })
    );
  }

  private renderShardHUD(): void {
    const interaction = this.lastInteractionState;
    const vaultState = this.vaultManager.getState();
    const values = [interaction.targetShard, Math.round(interaction.holdProgress), interaction.isHolding,
      interaction.scanResult, interaction.isScanMode, interaction.isSweeping, Math.round(interaction.sweepProgress),
      interaction.sweepCooldown.toFixed(1), interaction.sweepCandidatesCount, interaction.activeRule,
      interaction.allRules.length, interaction.lastSweepSummary, interaction.selectedToolId,
      this.shardWorld.activeSignalKey, vaultState.stats.fingerprint, this.isVaultOpen];
    if (!this.isVaultOpen && values.every((value, index) => Object.is(value, this.lastShardHudValues[index]))) return;
    this.lastShardHudValues = values;
    this.shardHudRoot.render(
      React.createElement(ShardHUD, {
        interaction: this.lastInteractionState,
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
        onSelectTool: (toolId) => {
          this.shardWorld.setSelectedTool(toolId);
        },
        onToggleScan: () => {
          this.shardWorld.toggleScanMode();
        }
      })
    );
  }

  private showRegionBanner(regionName: string): void {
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
        background: var(--na-surface, rgba(14, 17, 22, 0.88));
        backdrop-filter: blur(14px);
        border: 1px solid var(--na-line-strong, #3A4657);
        border-radius: var(--na-radius-md, 8px);
        padding: 8px 24px;
        box-shadow: 0 12px 32px var(--na-overlay, rgba(0, 0, 0, 0.6));
      ">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.16em; color: var(--na-accent-cool, #4FB3A9); font-family: var(--na-font-mono, monospace);">
          ENTERING REGION
        </div>
        <div style="font-family: var(--na-font-display, serif); font-size: 19px; font-weight: 600; color: var(--na-text, #E8E4DA); margin-top: 2px;">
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

  private updateHUD(): void {
    const p = this.player.position;
    if (p.x < -18 && p.z < 0) this.currentSector = 'Dialogue Citadel';
    else if (p.x > 18 && p.z < 0) this.currentSector = 'Logic Plains';
    else if (p.z > 18) this.currentSector = 'Knowledge Vault';
    else this.currentSector = 'The Emerald Valley';

    const vaultStats = this.vaultManager.getState().stats;
    let prompt: string | null = null;
    if (this.lastInteractionState.targetShard) {
      prompt = `HOLD [E] (0.6s) TO HARVEST SHARD ${this.lastInteractionState.targetShard.id.toUpperCase()}`;
    } else if (this.activeNearbyShard && !this.activeNearbyShard.isCollected) {
      prompt = `PRESS [E] TO HARVEST ${this.activeNearbyShard.data.title.toUpperCase()}`;
    } else if (this.activeNearbyTerminal) {
      prompt = `PRESS [E] TO INTERACT WITH ${this.activeNearbyTerminal.title.toUpperCase()}`;
    }

    const modelStatus = this.companion.state === 'dormant' ? 'untrained' : 'awakened';

    this.hud.update({
      sector: this.currentSector,
      shardsCollected: vaultStats.count,
      totalShards: this.shardWorld.worldState.shards.length,
      tokensHarvested: vaultStats.tokens,
      modelStatus,
      questStep: this.questStep,
      interactionPrompt: prompt
    });
  }

  public setFocusTraining(enabled: boolean): void {
    if (this.focusTraining === enabled) return;
    this.focusTraining = enabled;
    this.trainingSlowSec = 0;
    this.world.setQualityTier(enabled ? 'ultra-low' : this.activeTier);
    this.characters?.setQualityTier(enabled ? 'ultra-low' : this.activeTier);
    if (enabled) this.campScene?.setFpsTarget('30');
    this.activeRuntime?.setRenderDutyCycle(0);
    if (enabled) this.activeRuntime?.setThrottle(1);
    this.updateTrainingControls();
  }

  private updateTrainingControls(): void {
    if (!this.trainingControls) {
      const controls = document.createElement('div');
      controls.className = 'glass-panel';
      controls.style.cssText = 'position:fixed;right:16px;top:134px;z-index:160;padding:8px;pointer-events:auto;display:none';
      const focus = document.createElement('button');
      focus.className = 'btn-cyber';
      focus.addEventListener('click', () => this.setFocusTraining(!this.focusTraining));
      const resume = document.createElement('button');
      resume.className = 'btn-cyber';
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
    this.trainingControls.style.display = this.activeRuntime?.isRunning() || this.trainingPausedForFrames || this.focusTraining ? 'block' : 'none';
    focus.textContent = this.focusTraining ? 'Focus Training: On � 30 FPS' : 'Focus Training: Off';
    focus.setAttribute('aria-pressed', String(this.focusTraining));
    message.hidden = resume.hidden = !this.trainingPausedForFrames;
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);

    const frameStart = performance.now();
    if (this.focusTraining && frameStart < this.nextFocusFrame) return;
    if (this.focusTraining) this.nextFocusFrame = frameStart + 1000 / 31;
    const rawDelta = this.clock.getDelta();
    const dt = Math.min(0.1, rawDelta);
    const time = this.clock.elapsedTime;
    const overlayDue = frameStart >= this.nextOverlayAt;
    if (overlayDue) {
      this.nextOverlayAt = frameStart + 100;
      if (this.activeRuntime || this.trainingControls) this.updateTrainingControls();
    }

    // If The Camp is active, render Camp scene with 30fps budget & auto-throttling
    if (this.isCampActive && this.campScene) {
      const nowMs = performance.now();
      if (this.campScene.shouldRenderFrame(nowMs)) {
        this.campScene.update(dt);
        this.world.renderer.render(this.campScene.scene, this.campScene.camera);
        this.renderedFrames++;
        if (overlayDue) this.renderCampOverlay();
      }
      return;
    }

    // Ground sampling function on CPU
    const groundFn = (x: number, z: number) =>
      this.world.terrain ? this.world.terrain.getHeight(x, z) : getTerrainHeight(x, z);

    // 1. Update Player (when not in modal and not in free-fly)
    const isModalOpen =
      this.curatorModal.isOpen ||
      this.forgeModal.isOpen ||
      this.chatModal.isOpen ||
      this.isVaultOpen ||
      this.isCodexOpen ||
      this.isObservatoryOpen ||
      this.isLoomOpen ||
      this.isBenchmarkOpen ||
      this.isCharacterDevOpen;
    if (!isModalOpen && !this.world.isFreeFly) {
      this.player.update(dt, this.world.cameraAngleY, groundFn);
    }
    this.world.updateCamera(this.player);

    // 2. Update Companion Drone & Lumen Spirit
    this.companion.update(time, this.player.position);
    if (this.characters) {
      this.characters.update(dt, this.player.position, this.world.camera.position, groundFn);
    }
    this.lumen.update(time, this.player.position);
    const tutState = this.director.getState();
    this.lumen.setMood(tutState.lumenMood);
    this.lumen.pointAt(tutState.lumenTargetPos || null);

    // Region 1 / Fen arrival proximity detection
    const distToFen = Math.hypot(this.player.position.x - (-180), this.player.position.z - (-120));
    if (distToFen <= 50) {
      this.director.handleEvent({ type: 'fen_arrived' });
    }

    // 3. Update ShardWorld instanced markers & interactions
    const prevTargetShard = this.lastInteractionState?.targetShard;
    this.lastInteractionState = this.shardWorld.update(dt, time, this.player.position);
    if (!prevTargetShard && this.lastInteractionState.targetShard) {
      this.audio.playShardResonate();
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
    this.audio.setBiome(activeBiome);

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
        this.audio.playSpatialChime(this.player.position, shardPos, 740);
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
    this.activeNearbyShard = null;
    for (const shard of this.shards) {
      shard.group.visible = !shard.isCollected && propVisible(shard.group.position);
      if (!shard.group.visible) continue;
      shard.update(time, this.player.position, (s) => this.collectShard(s));
      if (!shard.isCollected && shard.group.position.distanceTo(this.player.position) < 3.5) {
        this.activeNearbyShard = shard;
      }
    }

    // 4. Update Terminals
    this.activeNearbyTerminal = null;
    for (const term of this.terminals) {
      term.group.visible = propVisible(term.group.position);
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
    } else if (this.qualityGovernor?.isActive()) {
      this.qualityGovernor.update(dt, frameMs);
    }
    this.world.update(dt, this.player.position);
    this.world.render();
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
          : this.qualityGovernor?.isActive()
            ? this.qualityGovernor.getStatusString()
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

export async function initApp(onBootProgress?: (percent: number, label: string) => void) {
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
              onReturnToWorld: () => {
                isCampActive = false;
                campScene?.audio.stop();
                if (overlayContainer) overlayContainer.style.display = 'none';
                if (canvasContainer) canvasContainer.style.display = 'none';
                uiContainer.style.display = 'block';
              },
              onChangeCameraMode: (m: CameraMode) => campScene?.setCameraMode(m),
              onChangeFpsSetting: (t: FpsTargetSetting) => campScene?.setFpsTarget(t),
              onToggleMute: () => {
                if (campScene?.audio) {
                  campScene.audio.setMuted(!campScene.audio.getIsMuted());
                }
              },
              onOpenAutopsy: () => {
                isCampActive = false;
                campScene?.audio.stop();
                if (overlayContainer) overlayContainer.style.display = 'none';
                if (canvasContainer) canvasContainer.style.display = 'none';
                uiContainer.style.display = 'block';
              }
            }));
          };

          runtime.subscribe({
            onStep: (s: any) => { latestStats = s; campScene?.onTrainingStep(s); },
            onSample: (sm: any) => { latestSample = sm; campScene?.onSampleGenerated(sm); },
            onFinding: (f: any) => { campScene?.onDiagnosticsFindings([f]); },
            onDiagnostics: (fs: any) => { campScene?.onDiagnosticsFindings(fs); },
            onStateChange: (st: string) => {
              if (st === 'completed') {
                isCompleted = true;
                campScene?.onTrainingFinished();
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
      onBootProgress?.(48, 'Loading starter corpus...');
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
      const game = new NeuroArenaGame(onBootProgress);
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

