import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TutorialDirector } from '../packages/game-core/src/tutorial/director.ts';
import { TUTORIAL_STEPS } from '../packages/game-core/src/tutorial/tutorialSteps.ts';
import { tutorialEvents as e } from '../packages/game-core/src/tutorial/events.ts';
import { LUMEN_DIALOGUE } from '../packages/game-core/src/tutorial/lumenLines.ts';

const walkthrough = [
  e.moved(), e.harvested(3, 3400), e.lensUsed(), e.swept(52, 56000), e.discarded(), e.workbenchOpened(), e.nodeInspected('dataset'),
  e.nodeInspected('tokenizer'), e.trainingStarted(), e.lossImproved(100), e.modelTrained(4.84, 4.94, 54000), e.modelPrompted(), e.codexOpened(),
  e.fenReached(), e.harvested(160, 170000), e.bigramWoven(4.52, 5.76), e.contextFrayed(), e.modelTrained(4.3, 4.52, 170000), e.observatoryEntered(),
  e.mineVisited(), e.crystalMined(), e.refineryRun(), e.tokenizerForged(), e.reactorPracticed(), e.ghostBanished(),
  e.sprintStarted(), e.rigTended(), e.gogglesUsed(false)
];

test('playing in order visits every step and finishes', () => {
  const director = new TutorialDirector();
  walkthrough.forEach((event, i) => {
    assert.equal(director.getState().currentStep.id, TUTORIAL_STEPS[i].id);
    director.handleEvent(event);
  });
  assert.ok(director.getState().progress.finished);
  assert.equal(director.getState().progress.completedStepIds.length, TUTORIAL_STEPS.length);
});

test('things done early count when their step comes up', () => {
  const director = new TutorialDirector();
  for (const event of [e.workbenchOpened(), e.nodeInspected('tokenizer'), e.lensUsed()]) director.handleEvent(event);
  for (const event of [e.moved(), e.harvested(3, 3000), e.swept(40, 40000), e.discarded()]) director.handleEvent(event);
  assert.equal(director.getState().currentStep.id, 'first_run');
});

test('weak evidence does not complete a step', () => {
  const director = new TutorialDirector();
  director.handleEvent(e.moved());
  director.handleEvent(e.harvested(2, 2000));
  director.handleEvent(e.swept(0, 0));
  assert.equal(director.getState().currentStep.id, 'first_harvest');
  director.advanceToStep('workbench_train_scout');
  director.handleEvent(e.modelTrained(4.84, 4.94, 54000)); // beats counting, but on a small vault
  director.handleEvent(e.modelTrained(4.7, 4.5, 170000)); // big vault, but counting still wins
  assert.equal(director.getState().currentStep.id, 'workbench_train_scout');
});

test('every section can be skipped to the end', () => {
  const director = new TutorialDirector();
  for (let i = 0; i < TUTORIAL_STEPS.length && !director.getState().progress.finished; i++) director.skipSection(director.getState().currentStep.section);
  assert.ok(director.getState().progress.finished);
});

test('the running game sends every event a step waits for', () => {
  const game = readFileSync('apps/game/src/gameWorldBootstrap.ts', 'utf8');
  const typeOf = Object.fromEntries(Object.entries(e).map(([name, build]) => [(build as (...a: unknown[]) => { type: string })().type, name]));
  for (const step of TUTORIAL_STEPS) {
    const types = [step.completeOn].flat();
    assert.ok(types.some((t) => game.includes(`tutorialEvents.${typeOf[t]}(`)), `${step.id} waits for ${types}, which the game never sends`);
  }
});

test('Lumen has a line and a hint for every step, with all keys filled in', () => {
  const director = new TutorialDirector();
  for (const step of TUTORIAL_STEPS) {
    assert.ok(LUMEN_DIALOGUE[step.id]?.text && LUMEN_DIALOGUE[step.id].hint, step.id);
    director.advanceToStep(step.id);
    assert.doesNotMatch(director.getState().activeSubtitles, /[{}]/, step.id);
  }
});

test('a model that no ghost haunts finishes the hunt without a fight', () => {
  const director = new TutorialDirector();
  director.handleEvent(e.minesClear()); // measured early, while the player was elsewhere
  director.advanceToStep('reactor_practice');
  director.handleEvent(e.reactorPracticed());
  assert.equal(director.getState().currentStep.id, 'sprint_run', 'the hunt was skipped because no ghost haunts the model');
});
