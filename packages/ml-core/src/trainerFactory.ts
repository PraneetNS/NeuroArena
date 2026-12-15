/**
 * Backend Factory: selects `GpuTrainerBackend` or `CpuWasmTrainer` from
 * `DeviceProfile.trainingBackend` and the `?trainer=webgpu|cpu|auto` override.
 */

import {
  ITrainerBackend,
  TrainerOverride,
  resolveTrainerOverride,
  selectEffectiveTrainerBackend
} from './trainerBackend.js';
import { GpuTrainerBackend } from './gpu/gpuTrainerBackend.js';
import { CpuWasmTrainer } from './cpu/cpuWasmTrainer.js';

export interface TrainerFactoryOptions {
  deviceTrainingBackend: 'webgpu' | 'cpu-wasm' | 'none';
  override?: TrainerOverride;
  maxCpuThreads?: number;
}

export function createTrainerBackend(options: TrainerFactoryOptions): ITrainerBackend {
  const effective = selectEffectiveTrainerBackend(
    options.deviceTrainingBackend,
    options.override ?? resolveTrainerOverride()
  );
  if (effective === 'webgpu') {
    return new GpuTrainerBackend();
  }
  if (effective === 'cpu-wasm') {
    return new CpuWasmTrainer({ maxThreads: options.maxCpuThreads });
  }
  throw new Error('No supported training backend available (neither WebGPU nor WebAssembly).');
}
