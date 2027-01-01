import * as THREE from 'three/webgpu';

export type AvatarTrainingState = {
  phase: 'collecting' | 'training' | 'paused' | 'finished';
  tokensPerSecond?: number;
  loss?: number;
  validated?: boolean;
};

export class AvatarTelemetry {
  public readonly group = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  private readonly status = new THREE.SpriteMaterial({
    map: this.texture, transparent: true, depthWrite: false, toneMapped: false,
  });
  private readonly display = new THREE.Sprite(this.status);
  private readonly lossHistory: number[] = [];
  private lastDraw = -Infinity;
  private lastPhase: AvatarTrainingState['phase'] = 'collecting';

  constructor() {
    this.canvas.width = 320;
    this.canvas.height = 132;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.display.scale.set(0.67, 0.276, 1);
    this.display.position.set(0.07, 0.18, 0);
    this.group.add(this.display);
    this.group.visible = false;
  }

  public setState(state: AvatarTrainingState, now = performance.now()): void {
    this.group.visible = state.phase !== 'collecting';
    if (!this.group.visible) {
      this.lossHistory.length = 0;
      this.lastPhase = state.phase;
      return;
    }
    if (state.phase === this.lastPhase && now - this.lastDraw < 165) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    this.lastDraw = now;
    this.lastPhase = state.phase;
    if (state.phase === 'training' && Number.isFinite(state.loss) && state.loss! > 0) {
      this.lossHistory.push(state.loss!);
      if (this.lossHistory.length > 28) this.lossHistory.shift();
    }
    const tint = state.validated ? '#ffd887' : state.phase === 'paused' ? '#8fabc0' : '#74f4f1';
    ctx.clearRect(0, 0, 320, 132);
    ctx.fillStyle = 'rgba(7, 20, 32, 0.87)';
    ctx.fillRect(1, 1, 318, 130);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 316, 128);
    ctx.fillStyle = tint;
    ctx.font = '600 21px monospace';
    ctx.fillText(state.phase === 'paused' ? 'Paused' : state.phase === 'finished' ? 'Training complete' : 'Training', 14, 34);
    ctx.fillStyle = '#e7f4fa';
    ctx.font = '17px monospace';
    const rate = Math.round(state.tokensPerSecond ?? 0);
    const loss = Number.isFinite(state.loss) && state.loss! > 0 ? 'Loss ' + state.loss!.toFixed(2) : 'Loss pending';
    ctx.fillText(loss, 14, 60);
    if (state.phase === 'training') ctx.fillText(rate.toLocaleString() + ' tok/s', 17, 111);
    if (this.lossHistory.length > 1) {
      const low = Math.min(...this.lossHistory);
      const spread = Math.max(0.08, Math.max(...this.lossHistory) - low);
      ctx.strokeStyle = tint;
      ctx.beginPath();
      this.lossHistory.forEach((sample, i) => {
        const x = 168 + i * 134 / (this.lossHistory.length - 1);
        const y = 113 - (sample - low) * 51 / spread;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    this.texture.needsUpdate = true;
  }
}
