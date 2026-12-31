// Mono input is resampled by the 16 kHz AudioContext. Send 80 ms at a time.
class FrameCollector extends AudioWorkletProcessor {
  constructor() {
    super();
    this.data = new Float32Array(1280);
    this.used = 0;
  }
  process(inputs) {
    const samples = inputs[0][0];
    if (!samples) return true;
    for (const s of samples) {
      this.data[this.used++] = s;
      if (this.used === this.data.length) {
        this.port.postMessage(this.data, [this.data.buffer]);
        this.data = new Float32Array(1280);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('quickasr-frames', FrameCollector);
