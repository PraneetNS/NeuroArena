/** LoRA on the graphics card: the full backward pass, then three small passes of lora.wgsl. */
import { GpuContext } from '../gpu/context.js';
import { GpuModel } from '../gpu/model.js';
import loraShader from '../gpu/shaders/lora.wgsl?raw';
import type { GPTConfig } from '../types.js';
import type { LoraLayout } from './lora.js';

export class GpuLora {
  private readonly model: GpuModel;
  private readonly adapter: GPUBuffer;
  private readonly adamUniform: GPUBuffer;
  private readonly adamGroup: GPUBindGroup;
  private readonly passes: Array<{ project: Array<[GPUBindGroup, number]>; merge: [GPUBindGroup, number] }> = [];
  private readonly pipelines: Record<'project_a' | 'project_b' | 'merge', GPUComputePipeline>;
  private steps = 0;

  constructor(private readonly context: GpuContext, config: GPTConfig, base: Float32Array, start: Float32Array, private readonly layout: LoraLayout, B: number, T: number) {
    const { device } = context;
    this.model = new GpuModel(context, config, base, B, T);
    const storage = (size: number, label: string, data?: Float32Array): GPUBuffer => {
      const buffer = device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      if (data) device.queue.writeBuffer(buffer, 0, data as unknown as BufferSource);
      return buffer;
    };
    const bytes = layout.size * 4;
    const frozen = storage(base.length * 4, 'loraBase', base);
    this.adapter = storage(bytes, 'loraAdapter', start);
    const grads = storage(bytes, 'loraGrads');
    this.adamUniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const module = device.createShaderModule({ label: 'lora', code: loraShader });
    const make = (entryPoint: string): GPUComputePipeline => device.createComputePipeline({ label: `lora_${entryPoint}`, layout: 'auto', compute: { module, entryPoint } });
    this.pipelines = { project_a: make('project_a'), project_b: make('project_b'), merge: make('merge') };
    for (const p of layout.parts) {
      const uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const data = new ArrayBuffer(32);
      new Uint32Array(data).set([p.weight, p.rows, p.cols, layout.rank, p.a, p.b]);
      new Float32Array(data)[6] = layout.scale;
      device.queue.writeBuffer(uniform, 0, data);
      const group = (pipeline: GPUComputePipeline, source: GPUBuffer, result: GPUBuffer): GPUBindGroup => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [uniform, this.adapter, source, result].map((buffer, binding) => ({ binding, resource: { buffer } }))
      });
      this.passes.push({
        project: [
          [group(this.pipelines.project_a, this.model.gradsBuffer, grads), Math.ceil((p.rows * layout.rank) / 64)],
          [group(this.pipelines.project_b, this.model.gradsBuffer, grads), Math.ceil((p.cols * layout.rank) / 64)]
        ],
        merge: [group(this.pipelines.merge, frozen, this.model.paramsBuffer), Math.ceil((p.rows * p.cols) / 64)]
      });
    }
    this.adamGroup = device.createBindGroup({
      layout: this.model.pipelines.adamw.getBindGroupLayout(0),
      entries: [this.adapter, grads, storage(bytes, 'loraM'), storage(bytes, 'loraV'), storage(bytes, 'loraNoDecay'), this.model.normClipBuffer, this.adamUniform]
        .map((buffer, binding) => ({ binding, resource: { buffer } }))
    });
    const encoder = device.createCommandEncoder();
    this.encodeMerge(encoder);
    device.queue.submit([encoder.finish()]);
  }

  private encodeMerge(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({ label: 'LoraMerge' });
    pass.setPipeline(this.pipelines.merge);
    for (const { merge: [group, count] } of this.passes) { pass.setBindGroup(0, group); pass.dispatchWorkgroups(count); }
    pass.end();
  }

  public step(inputs: Uint16Array, targets: Uint16Array, lr: number): void {
    const { device } = this.context;
    this.steps++;
    device.queue.writeBuffer(this.model.inputIdsBuffer, 0, Uint32Array.from(inputs));
    device.queue.writeBuffer(this.model.targetsBuffer, 0, Uint32Array.from(targets));
    const uniform = new ArrayBuffer(32);
    new Float32Array(uniform).set([lr, 0.9, 0.95, 1e-8, 0, 1 / (1 - 0.9 ** this.steps), 1 / (1 - 0.95 ** this.steps)]);
    new Uint32Array(uniform)[7] = this.layout.size;
    device.queue.writeBuffer(this.adamUniform, 0, uniform);

    const encoder = device.createCommandEncoder({ label: 'LoraStep' });
    this.model.encodeGradients(encoder, 1);
    let pass = encoder.beginComputePass({ label: 'LoraProject' });
    for (const [i, entry] of (['project_a', 'project_b'] as const).entries()) {
      pass.setPipeline(this.pipelines[entry]);
      for (const { project } of this.passes) { pass.setBindGroup(0, project[i][0]); pass.dispatchWorkgroups(project[i][1]); }
    }
    pass.end();
    pass = encoder.beginComputePass({ label: 'LoraAdam' });
    pass.setPipeline(this.model.pipelines.adamw);
    pass.setBindGroup(0, this.adamGroup);
    pass.dispatchWorkgroups(Math.ceil(this.layout.size / 256));
    pass.end();
    this.encodeMerge(encoder);
    device.queue.submit([encoder.finish()]);
  }

  public async loss(inputs: Uint16Array, targets: Uint16Array): Promise<number> {
    const { loss } = await this.model.forward(inputs, targets);
    return loss ?? NaN;
  }

  /** Waits until the card has caught up. */
  public settled(): Promise<undefined> { return this.context.device.queue.onSubmittedWorkDone(); }
  public read(): Promise<Float32Array> { return this.context.readBufferFloat32(this.adapter, this.layout.size); }
}
