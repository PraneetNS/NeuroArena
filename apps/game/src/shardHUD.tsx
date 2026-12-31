import React, { useState } from 'react';
import { ShardInteractionState } from './shardWorld.js';
import { VaultState, VaultManager, WorldState, LensRule, DEFAULT_LENS_RULES } from '@na/game-core';
import { ProgressRing, VaultPanel, Button } from '@na/ui';
import { KeyHint } from '@na/ui/components/KeyHint.js';
import { CloseButton, ModalFrame } from '@na/ui/components/ModalFrame.js';
import { Segments } from '@na/ui/components/Segments.js';
import { Reveal } from '@na/ui/components/Reveal.js';
import { MotionRoot } from '@na/ui/motion/index.js';

export interface ShardHUDProps {
  interaction: ShardInteractionState;
  targetPoint?: { x: number; y: number };
  gamepad?: boolean;
  vault: VaultManager;
  vaultState: VaultState;
  worldState: WorldState;
  isVaultOpen: boolean;
  onCloseVault: () => void;
  onOpenVault?: () => void;
  onOpenWorkbench?: () => void;
  activeSignalKey: 'surpriseScore' | 'repetitionScore' | 'nonAlphabeticRatio' | 'uppercaseRatio' | 'dictionaryHitRate';
  onChangeSignalKey: (key: 'surpriseScore' | 'repetitionScore' | 'nonAlphabeticRatio' | 'uppercaseRatio' | 'dictionaryHitRate') => void;
  onTriggerSweep?: () => void;
  onCancelSweep?: () => void;
  onSetLensRule?: (rule: LensRule) => void;
  onSaveLensRule?: (rule: LensRule) => void;
  onHarvestHold?: (holding: boolean) => void;
  /** Fired when the player marks a page as discarded or removes it. */
  onDiscard?: () => void;
}

export const ShardHUD: React.FC<ShardHUDProps> = ({
  interaction,
  targetPoint,
  gamepad,
  vault,
  vaultState,
  worldState,
  isVaultOpen,
  onCloseVault,
  onOpenVault,
  onOpenWorkbench,
  activeSignalKey,
  onChangeSignalKey,
  onTriggerSweep,
  onCancelSweep: _onCancelSweep,
  onSetLensRule,
  onSaveLensRule,
  onHarvestHold,
  onDiscard
}) => {
  const {
    targetShard,
    holdProgress,
    isHolding,
    scanResult,
    isScanMode,
    isSweeping,
    sweepProgress,
    sweepCooldown,
    sweepCandidatesCount,
    activeRule,
    allRules,
    lastSweepSummary
  } = interaction;

  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [customRule, setCustomRule] = useState<LensRule>(activeRule || DEFAULT_LENS_RULES[0]);
  const [newRuleName, setNewRuleName] = useState('My rule');

  const limits: Array<[key: 'minDictionaryHitRate' | 'maxNonAlphaRatio' | 'maxRepetitionScore', label: string, sign: string, min: number, max: number, usual: number]> = [
    ['minDictionaryHitRate', 'Real words', 'at least', 0.5, 1, 0.9],
    ['maxNonAlphaRatio', 'Symbols and digits', 'at most', 0.05, 0.6, 0.3],
    ['maxRepetitionScore', 'Text you already have', 'at most', 0.1, 0.8, 0.4]
  ];
  const share = (n: number): string => `${(n * 100).toFixed(0)}%`;
  const signals = scanResult?.signals;

  return (
    <MotionRoot>
      <div className="na-shard-hud">
        {targetShard && !isSweeping && (
          <div className="na-hud-panel na-tool-card" data-anchored={Boolean(targetPoint)} style={targetPoint ? {
            '--na-anchor-x': `${targetPoint.x}%`, '--na-anchor-y': `${targetPoint.y}%`
          } as React.CSSProperties : undefined}>
            <ProgressRing value={holdProgress} size={46} strokeWidth={4} showLabel={isHolding && holdProgress > 0} />
            <div>
              <b>{isHolding ? 'Collecting…' : <>Hold <KeyHint binding="harvest" gamepad={gamepad} /> to harvest</>}</b>
              <q>{targetShard.text.replace(/\s+/g, ' ').slice(0, 60)}</q>
            </div>
            <Button className="na-touch-harvest" variant="primary"
              onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); onHarvestHold?.(true); }}
              onLostPointerCapture={() => onHarvestHold?.(false)}
              onPointerUp={() => onHarvestHold?.(false)}
              onPointerCancel={() => onHarvestHold?.(false)}
              onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') onHarvestHold?.(true); }}
              onKeyUp={() => onHarvestHold?.(false)}
              onBlur={() => onHarvestHold?.(false)}
            >Hold to harvest</Button>
          </div>
        )}
        {isSweeping && (
          <div className="na-hud-panel na-tool-card">
            <ProgressRing value={sweepProgress} size={60} strokeWidth={5} showLabel />
            <div>
              <b>Sweeping {sweepCandidatesCount} pages</b>
              <span>Keeping what passes “{activeRule?.name || 'Clean English'}”. Stand still: moving cancels the sweep.</span>
            </div>
          </div>
        )}

        {(targetShard || isScanMode || isSweeping || sweepCooldown > 0) && <div className="na-hud-panel na-sweep-dock">
          <div><span>Sweep Net keeps</span>{activeRule?.name || 'Clean English'}</div>
          <Button size="sm" variant="ghost" onClick={() => setIsRuleModalOpen(true)} title="Choose what the Sweep Net keeps">Rules</Button>
          <Button size="sm" variant={sweepCooldown > 0 ? 'secondary' : 'primary'} disabled={sweepCooldown > 0 || isSweeping} onClick={() => onTriggerSweep?.()}>
            {sweepCooldown > 0 ? `${sweepCooldown.toFixed(1)} s` : 'Sweep [F]'}
          </Button>
        </div>}

        <Reveal show={Boolean(lastSweepSummary) && !isScanMode} from="top" className="na-hud-panel na-sweep-report" role="status">
          {lastSweepSummary && <>
            <header>Sweep complete <b>+{lastSweepSummary.collected}</b></header>
            <dl className="na-readings">
              <div><dt>Tokens gained</dt><dd>{lastSweepSummary.tokens.toLocaleString('en-US')}</dd></div>
              <div><dt>Left behind by your rule</dt><dd>{lastSweepSummary.skipped}</dd></div>
            </dl>
            <div className="na-sweep-actions">
              <Button size="sm" onClick={onOpenVault}>Vault</Button>
              {lastSweepSummary.collected > 0 && <Button size="sm" variant="primary" onClick={onOpenWorkbench}>Open Workbench</Button>}
            </div>
          </>}
        </Reveal>
        <Reveal show={isScanMode} from="top" className="na-hud-panel na-lens-bar">
          <b>Lens</b>
          <Segments
            label="What the Lens shows" value={activeSignalKey} onPick={onChangeSignalKey}
            options={[['surpriseScore', 'Surprise'], ['repetitionScore', 'Repetition'], ['dictionaryHitRate', 'Real words'], ['nonAlphabeticRatio', 'Symbols'], ['uppercaseRatio', 'Capitals']]}
          />
        </Reveal>
        <Reveal show={isScanMode && Boolean(signals)} from="right" className="na-hud-panel na-lens-card">
          {scanResult && signals && <>
            <header><b>{scanResult.shardId}</b></header>
            <dl className="na-readings">
              {([
                ['surpriseScore', 'Surprise', signals.surpriseScore.toFixed(2)], ['repetitionScore', 'Already in your Vault', share(signals.repetitionScore)],
                ['dictionaryHitRate', 'Real words', share(signals.dictionaryHitRate)], ['nonAlphabeticRatio', 'Symbols and digits', share(signals.nonAlphabeticRatio)],
                ['uppercaseRatio', 'Capitals', share(signals.uppercaseRatio)], ['avgWordLength', 'Letters per word', signals.avgWordLength.toFixed(1)]
              ] as const).map(([key, name, value]) => <div key={key} data-peak={key === activeSignalKey}><dt>{name}</dt><dd>{value}</dd></div>)}
            </dl>
            <blockquote>{scanResult.preview}</blockquote>
          </>}
        </Reveal>
      </div>

      <ModalFrame isOpen={isRuleModalOpen} onClose={() => setIsRuleModalOpen(false)} panel="rules" label="Sweep Net rules">
        <header className="na-panel-head">
          <div><h2>What the Sweep Net keeps</h2><p>It judges only what the Lens can measure, so some junk still gets through.</p></div>
          <span className="na-push" />
          <CloseButton onClick={() => setIsRuleModalOpen(false)} />
        </header>
        <div className="na-dialog-body na-rules">
          <div className="na-lab-row">
            {(allRules || DEFAULT_LENS_RULES).map((r) => (
              <button key={r.id || r.name} className="na-chip" aria-pressed={activeRule?.id === r.id} onClick={() => { onSetLensRule?.(r); setCustomRule({ ...r }); }}>{r.name}</button>
            ))}
          </div>
          {limits.map(([key, label, sign, min, max, usual]) => (
            <label key={key}>
              <span>{label}</span><b>{sign} {share(customRule[key] ?? usual)}</b>
              <input className="na-slider-input" type="range" min={min} max={max} step={0.05} value={customRule[key] ?? usual} onChange={(e) => setCustomRule({ ...customRule, [key]: parseFloat(e.target.value) })} />
            </label>
          ))}
          <div className="na-lab-row">
            <input className="na-lab-input" aria-label="Name of the rule" value={newRuleName} maxLength={40} onChange={(e) => setNewRuleName(e.target.value)} />
            <Button
              variant="primary"
              onClick={() => {
                const saved = { ...customRule, id: newRuleName.toLowerCase().replace(/\s+/g, '_'), name: newRuleName };
                onSaveLensRule?.(saved);
                onSetLensRule?.(saved);
                setIsRuleModalOpen(false);
              }}
            >Save and use</Button>
          </div>
        </div>
      </ModalFrame>

      <VaultPanel
        isOpen={isVaultOpen}
        onClose={onCloseVault}
        vaultState={vaultState}
        worldVersionNotice={vault.worldVersionNotice}
        onToggleStatus={(shardId) => {
          vault.toggleStatus(shardId);
          if (vault.getState().entries.find((e) => e.shardId === shardId)?.status === 'discard') onDiscard?.();
        }}
        onRemoveEntry={(shardId) => {
          vault.removeEntry(shardId);
          onDiscard?.();
        }}
        onKeepAll={() => vault.keepAll()}
        onDiscardAll={() => vault.discardAll()}
        onRevealTags={() => vault.revealAllTags()}
        onFillDebug={(import.meta as any).env?.DEV ? (count) => vault.fillRandomShards(count, worldState.shards) : undefined}
        onImportJson={(json) => vault.importFromJson(json)}
      />
    </MotionRoot>
  );
};
