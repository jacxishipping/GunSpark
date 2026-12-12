// Procedural Web Audio API synthesizer for studio mechanics and Virtual Range acoustics

export interface ShotAcousticProfile {
  platformId?: string;
  muzzleId?: string | null;
  recoilRating?: number;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private softClipCurve: Float32Array<ArrayBuffer> | null = null;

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

  private getSoftClipCurve(): Float32Array<ArrayBuffer> {
    if (this.softClipCurve) return this.softClipCurve;
    const samples = 1024;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    this.softClipCurve = curve;
    return curve;
  }

  private createRawWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playVirtualShotBlast(
    enabled: boolean,
    volume = 0.5,
    profile: ShotAcousticProfile = {}
  ): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.05, volume));
    const isRimfire = profile.platformId === 'rimfire';
    const isFullsize = profile.platformId === 'fullsize';
    const hasDualComp = Boolean(profile.muzzleId?.includes('comp'));
    const hasLinearShroud = Boolean(profile.muzzleId?.includes('linear'));
    const recoilScale =
      typeof profile.recoilRating === 'number'
        ? 0.86 + ((100 - profile.recoilRating) / 100) * 0.34
        : 1.0;

    // Slight organic per-shot pitch & timbre variation so rapid strings sound alive
    const pitchJitter = 0.96 + Math.random() * 0.08;
    const filterJitter = 0.93 + Math.random() * 0.14;

    // Master shot bus -> soft saturation -> dynamics compressor -> destination
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1.05 * v, now);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getSoftClipCurve();
    shaper.oversample = '2x';

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-10, now);
    comp.knee.setValueAtTime(8, now);
    comp.ratio.setValueAtTime(6, now);
    comp.attack.setValueAtTime(0.001, now);
    comp.release.setValueAtTime(0.12, now);

    bus.connect(shaper);
    shaper.connect(comp);
    comp.connect(ctx.destination);

    // 1. Razor-sharp supersonic muzzle crack transient (0 - 28ms, raw white noise)
    const crackDur = isRimfire ? 0.022 : 0.03;
    const crackNoise = ctx.createBufferSource();
    crackNoise.buffer = this.createRawWhiteNoiseBuffer(ctx, crackDur);

    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    const crackStartHz = (isRimfire ? 3600 : hasDualComp ? 3800 : 2950) * filterJitter;
    crackFilter.frequency.setValueAtTime(crackStartHz, now);
    crackFilter.frequency.exponentialRampToValueAtTime(crackStartHz * 0.44, now + crackDur);
    crackFilter.Q.setValueAtTime(hasDualComp ? 1.65 : 1.0, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.0001, now);
    crackGain.gain.linearRampToValueAtTime((isRimfire ? 0.72 : 1.08) * recoilScale, now + 0.001);
    crackGain.gain.exponentialRampToValueAtTime(0.0001, now + crackDur);

    crackNoise.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(bus);
    crackNoise.start(now);
    crackNoise.stop(now + crackDur + 0.006);

    // 2. Concussive mid-range gunshot blast body (0 - 130ms)
    const blastDur = isRimfire ? 0.082 : 0.132;
    const blastNoise = ctx.createBufferSource();
    blastNoise.buffer = this.createRawWhiteNoiseBuffer(ctx, blastDur);

    const blastLp = ctx.createBiquadFilter();
    blastLp.type = 'lowpass';
    const blastStartHz = (hasLinearShroud ? 2400 : isRimfire ? 3800 : 3300) * filterJitter;
    blastLp.frequency.setValueAtTime(blastStartHz, now);
    blastLp.frequency.exponentialRampToValueAtTime(isRimfire ? 520 : 275, now + blastDur);
    blastLp.Q.setValueAtTime(1.35, now);

    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.0001, now);
    blastGain.gain.linearRampToValueAtTime((isRimfire ? 0.52 : 0.9) * recoilScale, now + 0.0022);
    blastGain.gain.exponentialRampToValueAtTime(0.0001, now + blastDur);

    blastNoise.connect(blastLp);
    blastLp.connect(blastGain);
    blastGain.connect(bus);
    blastNoise.start(now);
    blastNoise.stop(now + blastDur + 0.01);

    // 3. Sub-bass recoil blast chest thump (0 - 125ms)
    const punchDur = isRimfire ? 0.068 : 0.125;
    const punchOsc = ctx.createOscillator();
    punchOsc.type = 'triangle';
    const startFreq = (isRimfire ? 255 : isFullsize ? 172 : 192) * pitchJitter;
    const endFreq = isRimfire ? 64 : isFullsize ? 30 : 36;
    punchOsc.frequency.setValueAtTime(startFreq, now);
    punchOsc.frequency.exponentialRampToValueAtTime(endFreq, now + punchDur * 0.78);

    const punchSub = ctx.createOscillator();
    punchSub.type = 'sine';
    punchSub.frequency.setValueAtTime(startFreq * 0.65, now);
    punchSub.frequency.exponentialRampToValueAtTime(Math.max(28, endFreq * 0.85), now + punchDur);

    const punchGain = ctx.createGain();
    punchGain.gain.setValueAtTime(0.0001, now);
    punchGain.gain.linearRampToValueAtTime((isRimfire ? 0.38 : 0.78) * recoilScale, now + 0.0025);
    punchGain.gain.exponentialRampToValueAtTime(0.0001, now + punchDur);

    punchOsc.connect(punchGain);
    punchSub.connect(punchGain);
    punchGain.connect(bus);
    punchOsc.start(now);
    punchSub.start(now);
    punchOsc.stop(now + punchDur + 0.01);
    punchSub.stop(now + punchDur + 0.01);

    // 4. Optional compensator side-port snap bark
    if (hasDualComp) {
      const compDur = 0.038;
      const compNoise = ctx.createBufferSource();
      compNoise.buffer = this.createRawWhiteNoiseBuffer(ctx, compDur);

      const compBp = ctx.createBiquadFilter();
      compBp.type = 'bandpass';
      compBp.frequency.setValueAtTime(4200 * filterJitter, now + 0.003);
      compBp.Q.setValueAtTime(2.4, now + 0.003);

      const compGain = ctx.createGain();
      compGain.gain.setValueAtTime(0.0001, now + 0.003);
      compGain.gain.linearRampToValueAtTime(0.48, now + 0.005);
      compGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.003 + compDur);

      compNoise.connect(compBp);
      compBp.connect(compGain);
      compGain.connect(bus);
      compNoise.start(now + 0.003);
      compNoise.stop(now + 0.003 + compDur + 0.006);
    }

    // 5. Indoor studio range hall reverberation tail & early wall bounce (14ms - 360ms)
    const tailDur = isRimfire ? 0.24 : 0.36;
    const tailNoise = ctx.createBufferSource();
    tailNoise.buffer = this.createNoiseBuffer(ctx, tailDur);

    const tailLp = ctx.createBiquadFilter();
    tailLp.type = 'lowpass';
    tailLp.frequency.setValueAtTime(1550 * filterJitter, now + 0.015);
    tailLp.frequency.exponentialRampToValueAtTime(320, now + 0.015 + tailDur);

    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.0001, now + 0.012);
    tailGain.gain.linearRampToValueAtTime(isRimfire ? 0.16 : 0.28, now + 0.03);
    tailGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015 + tailDur);

    tailNoise.connect(tailLp);
    tailLp.connect(tailGain);
    tailGain.connect(bus);
    tailNoise.start(now + 0.012);
    tailNoise.stop(now + 0.02 + tailDur);

    // 6. Mechanical slide blowback rearward stop + forward return into battery
    // Timed directly with the 3D pistol's 155ms procedural slide cycle
    this.scheduleMechanicalClick(ctx, now + 0.038, 2450 * pitchJitter, 1080, 0.08 * v, 0.024);
    this.scheduleMechanicalClick(ctx, now + 0.145, 1880 * pitchJitter, 760, 0.1 * v, 0.028);

    // 7. Subtle metallic brass floor bounce micro-ping
    const brassT = now + 0.32 + Math.random() * 0.05;
    [5900, 7650].forEach((freq, idx) => {
      const bOsc = ctx.createOscillator();
      const bGain = ctx.createGain();
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(freq * pitchJitter, brassT + idx * 0.085);
      bGain.gain.setValueAtTime(0.0001, brassT + idx * 0.085);
      bGain.gain.linearRampToValueAtTime((0.026 - idx * 0.009) * v, brassT + idx * 0.085 + 0.002);
      bGain.gain.exponentialRampToValueAtTime(0.0001, brassT + idx * 0.085 + 0.045);
      bOsc.connect(bGain);
      bGain.connect(ctx.destination);
      bOsc.start(brassT + idx * 0.085);
      bOsc.stop(brassT + idx * 0.085 + 0.055);
    });
  }

  public playVirtualPulse(enabled: boolean, volume = 0.5): void {
    this.playVirtualShotBlast(enabled, volume);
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

  public playSlideLockCheck(enabled: boolean, volume = 0.5, lockingOpen = true): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.05, volume));

    if (lockingOpen) {
      // 1. Initial chamber-hood unlocking detent tick
      this.scheduleMechanicalClick(ctx, now, 1950, 820, 0.095 * v, 0.024);

      // 2. Smooth dual-layer machined steel rail slide draw (spring tension rising)
      this.scheduleMechanicalSlide(ctx, now + 0.015, 0.23, 880, 2450, 2.8, 0.135 * v);
      this.scheduleMechanicalSlide(ctx, now + 0.022, 0.215, 2250, 4100, 4.5, 0.055 * v);

      // 3. Rear overtravel guide-rod buffer contact
      this.scheduleMechanicalClick(ctx, now + 0.245, 580, 210, 0.11 * v, 0.038);

      // 4. Crisp slide-stop notch engagement lock click as slide seats onto lever
      this.scheduleMechanicalClick(ctx, now + 0.325, 2950, 1280, 0.13 * v, 0.028);
      this.scheduleMechanicalClick(ctx, now + 0.333, 4150, 2350, 0.062 * v, 0.018);
    } else {
      // 1. Slide-stop thumb lever release snap
      this.scheduleMechanicalClick(ctx, now, 3150, 1520, 0.105 * v, 0.022);

      // 2. High-energy forward steel rail return glide
      this.scheduleMechanicalSlide(ctx, now + 0.014, 0.105, 2650, 920, 2.6, 0.145 * v);
      this.scheduleMechanicalSlide(ctx, now + 0.018, 0.095, 4200, 1850, 4.0, 0.06 * v);

      // 3. Authoritative two-stage return-to-battery lockup clack
      this.scheduleMechanicalClick(ctx, now + 0.118, 420, 145, 0.165 * v, 0.048);
      this.scheduleMechanicalClick(ctx, now + 0.125, 2180, 840, 0.135 * v, 0.032);
      this.scheduleMechanicalClick(ctx, now + 0.132, 3650, 1920, 0.055 * v, 0.018);
    }
  }

  public playMagDropCheck(enabled: boolean, volume = 0.5, dropping = true): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.05, volume));

    if (dropping) {
      // 1. Crisp polymer/steel magazine release button detent click
      this.scheduleMechanicalClick(ctx, now, 2850, 1320, 0.115 * v, 0.022);
      // 2. Smooth downward magwell slide friction
      this.scheduleMechanicalSlide(ctx, now + 0.018, 0.175, 1450, 620, 2.4, 0.11 * v);
      // 3. Subtle free-drop metallic settle tick
      this.scheduleMechanicalClick(ctx, now + 0.21, 980, 390, 0.07 * v, 0.03);
    } else {
      // 1. Upward magazine insertion glide into grip magwell
      this.scheduleMechanicalSlide(ctx, now, 0.13, 680, 1650, 2.5, 0.105 * v);
      // 2. Firm palm-seat thud & positive mag-catch latch click
      this.scheduleMechanicalClick(ctx, now + 0.125, 360, 125, 0.155 * v, 0.045);
      this.scheduleMechanicalClick(ctx, now + 0.136, 2650, 1180, 0.13 * v, 0.024);
      this.scheduleMechanicalClick(ctx, now + 0.145, 3900, 2100, 0.055 * v, 0.016);
    }
  }

  public playRangeBuzzer(enabled: boolean, volume = 0.5): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.08, volume));
    const dur = 0.32;

    const osc = ctx.createOscillator();
    const harm = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    harm.type = 'sine';
    osc.frequency.setValueAtTime(1920, now);
    harm.frequency.setValueAtTime(3840, now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16 * v, now + 0.008);
    gain.gain.setValueAtTime(0.15 * v, now + dur - 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(lp);
    harm.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    harm.start(now);
    osc.stop(now + dur + 0.01);
    harm.stop(now + dur + 0.01);
  }

  public playParEndBeep(enabled: boolean, volume = 0.5): void {
    if (!enabled || volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const v = Math.min(1, Math.max(0.08, volume));
    [0, 0.16].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1440, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.14 * v, now + offset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.12);
    });
  }
}

export const studioAudio = new StudioAudioEngine();
