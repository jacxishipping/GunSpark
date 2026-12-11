// Procedural Web Audio API synthesizer for subtle studio clicks and arcade range feedback

class StudioAudioEngine {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playEquipClick(enabled: boolean, volume = 0.5): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);

    gain.gain.setValueAtTime(0.08 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playVirtualPulse(enabled: boolean, volume = 0.5): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Crisp pneumatic/arcade transient
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    oscGain.gain.setValueAtTime(0.22 * volume, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.09);

    osc.connect(filter);
    filter.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);

    // Filtered white noise air burst
    const bufferSize = Math.floor(ctx.sampleRate * 0.07);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.setValueAtTime(1.1, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.26 * volume, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  public playSteelPing(enabled: boolean, volume = 0.5): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.04;
    const partials = [1480, 2210, 3190];
    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const amp = (0.14 / (idx + 1)) * volume;
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42 - idx * 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    });
  }

  public playPaperThud(enabled: boolean, volume = 0.5): void {
    if (!enabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.03;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.05);
    gain.gain.setValueAtTime(0.11 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Lightly smoothed noise for realistic brushed-metal rail texture
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.35 + white * 0.65;
      data[i] = prev;
    }
    return buffer;
  }

  private scheduleMechanicalClick(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    durationSec = 0.032
  ): void {
    // Crisp metallic detent body
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + durationSec);

    oscGain.gain.setValueAtTime(0.0001, startTime);
    oscGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0025);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.008);

    // High-frequency steel snap transient
    const snapDur = 0.012;
    const snap = ctx.createBufferSource();
    snap.buffer = this.createNoiseBuffer(ctx, snapDur);

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(Math.min(5200, freqStart * 1.45), startTime);
    hp.Q.setValueAtTime(2.6, startTime);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.0001, startTime);
    snapGain.gain.linearRampToValueAtTime(peakGain * 0.85, startTime + 0.0015);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, startTime + snapDur);

    snap.connect(hp);
    hp.connect(snapGain);
    snapGain.connect(ctx.destination);
    snap.start(startTime);
    snap.stop(startTime + snapDur + 0.005);
  }

  private scheduleMechanicalSlide(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    freqStart: number,
    freqEnd: number,
    q: number,
    peakGain: number
  ): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, durationSec + 0.02);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freqStart, startTime);
    bp.frequency.exponentialRampToValueAtTime(Math.max(120, freqEnd), startTime + durationSec);
    bp.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSec * 0.24);
    gain.gain.linearRampToValueAtTime(peakGain * 0.72, startTime + durationSec * 0.74);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(startTime);
    noise.stop(startTime + durationSec + 0.015);
  }

  public playExplodedToggle(enabled: boolean, volume = 0.5, expanding = true): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.05, volume));

    if (expanding) {
      // 1. Initial release latch click
      this.scheduleMechanicalClick(ctx, now, 2250, 960, 0.1 * v, 0.028);

      // 2. Dual-layer precision rail slide (upward sweep as components glide outward)
      this.scheduleMechanicalSlide(ctx, now + 0.018, 0.245, 680, 2150, 2.5, 0.13 * v);
      this.scheduleMechanicalSlide(ctx, now + 0.026, 0.225, 1850, 3900, 4.4, 0.055 * v);

      // 3. Mid-travel subtle mechanical detent tick
      this.scheduleMechanicalClick(ctx, now + 0.125, 2750, 1450, 0.042 * v, 0.018);

      // 4. Crisp final stop-detent lock click as parts reach exploded offset
      this.scheduleMechanicalClick(ctx, now + 0.25, 1780, 740, 0.115 * v, 0.036);
      this.scheduleMechanicalClick(ctx, now + 0.258, 3250, 1900, 0.055 * v, 0.02);
    } else {
      // 1. Retract rail slide (downward sweep as parts glide back together)
      this.scheduleMechanicalSlide(ctx, now, 0.195, 2100, 640, 2.5, 0.125 * v);
      this.scheduleMechanicalSlide(ctx, now + 0.008, 0.18, 3450, 1420, 4.2, 0.05 * v);

      // 2. Subtle mid-travel guide rail click
      this.scheduleMechanicalClick(ctx, now + 0.088, 2200, 1180, 0.038 * v, 0.016);

      // 3. Solid two-stage mechanical seating thock + steel latch click
      this.scheduleMechanicalClick(ctx, now + 0.188, 340, 130, 0.13 * v, 0.045);
      this.scheduleMechanicalClick(ctx, now + 0.198, 2050, 860, 0.11 * v, 0.03);
    }
  }

  public playXRayToggle(enabled: boolean, volume = 0.5, activating = true): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.05, volume));

    if (activating) {
      // 1. Crisp aperture detent release click
      this.scheduleMechanicalClick(ctx, now, 2950, 1380, 0.095 * v, 0.024);

      // 2. Precision optical shutter slide
      this.scheduleMechanicalSlide(ctx, now + 0.014, 0.135, 1150, 3150, 3.4, 0.095 * v);

      // 3. Subtle diagnostic glass-prism shimmer
      const shimmer = ctx.createOscillator();
      const shimmerGain = ctx.createGain();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(1180, now + 0.015);
      shimmer.frequency.exponentialRampToValueAtTime(1720, now + 0.145);
      shimmerGain.gain.setValueAtTime(0.0001, now + 0.015);
      shimmerGain.gain.linearRampToValueAtTime(0.028 * v, now + 0.055);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(ctx.destination);
      shimmer.start(now + 0.015);
      shimmer.stop(now + 0.17);

      // 4. Micro-lock engagement click
      this.scheduleMechanicalClick(ctx, now + 0.142, 2480, 1220, 0.085 * v, 0.024);
    } else {
      // 1. Subtle release tick
      this.scheduleMechanicalClick(ctx, now, 1950, 980, 0.06 * v, 0.02);

      // 2. Closing shutter slide
      this.scheduleMechanicalSlide(ctx, now + 0.01, 0.115, 2750, 940, 3.2, 0.09 * v);

      // 3. Seated mechanical shutter click
      this.scheduleMechanicalClick(ctx, now + 0.118, 1520, 520, 0.1 * v, 0.032);
    }
  }
}

export const studioAudio = new StudioAudioEngine();
