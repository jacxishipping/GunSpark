import * as THREE from 'three';
import { getFinishById } from '../../lib/catalog/finishes';
import { ALL_SLOTS, type SlotCategory } from '../../types/component';
import type { FinishId } from '../../types/platform';
import type { VisualMode } from '../../types/simulation';
import { createBrushedMetalBumpTexture, createGripStippleBumpTexture } from './webgl-utils';

export interface SlotMaterialSet {
  primary: THREE.MeshPhysicalMaterial;
  secondary: THREE.MeshStandardMaterial;
  grip: THREE.MeshStandardMaterial;
}

export type CerakotePatternMode =
  | 'none'
  | 'multicam-slate'
  | 'hex-tactical'
  | 'battle-worn'
  | 'carbon-weave';

function createCerakotePatternTexture(
  pattern: Exclude<CerakotePatternMode, 'none'>,
  baseHex: string,
  secondaryHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const baseColor = new THREE.Color(baseHex);
  const accentColor = new THREE.Color(secondaryHex);
  const midColor = baseColor.clone().lerp(accentColor, 0.48);
  const darkColor = baseColor.clone().multiplyScalar(0.65);

  ctx.fillStyle = `#${baseColor.getHexString()}`;
  ctx.fillRect(0, 0, size, size);

  if (pattern === 'multicam-slate') {
    // Organic layered tactical Cerakote splinter/camo patches
    const blobs = [
      { x: 35, y: 40, rx: 56, ry: 28, rot: 0.4, c: `#${accentColor.getHexString()}` },
      { x: 180, y: 75, rx: 64, ry: 32, rot: -0.5, c: `#${midColor.getHexString()}` },
      { x: 110, y: 165, rx: 58, ry: 30, rot: 0.25, c: `#${accentColor.getHexString()}` },
      { x: 220, y: 210, rx: 52, ry: 26, rot: -0.35, c: `#${darkColor.getHexString()}` },
      { x: 45, y: 220, rx: 46, ry: 22, rot: 0.7, c: `#${midColor.getHexString()}` },
      { x: 145, y: 25, rx: 38, ry: 18, rot: -0.2, c: `#${darkColor.getHexString()}` },
      { x: 80, y: 110, rx: 32, ry: 16, rot: 0.9, c: `#${darkColor.getHexString()}` },
    ];
    for (const b of blobs) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.fillStyle = b.c;
      ctx.beginPath();
      ctx.ellipse(0, 0, b.rx, b.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (pattern === 'hex-tactical') {
    // Precision CNC hexagonal honeycomb Cerakote mask
    const r = 18;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    ctx.lineWidth = 2.2;
    let idx = 0;
    for (let row = -1; row < size / dy + 2; row++) {
      for (let col = -1; col < size / dx + 2; col++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i;
          const vx = cx + (r - 1.5) * Math.cos(ang);
          const vy = cy + (r - 1.5) * Math.sin(ang);
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        idx++;
        if (idx % 5 === 0) {
          ctx.fillStyle = `#${accentColor.getHexString()}`;
          ctx.fill();
        } else if (idx % 3 === 0) {
          ctx.fillStyle = `#${midColor.getHexString()}`;
          ctx.fill();
        }
        ctx.strokeStyle = `#${darkColor.getHexString()}`;
        ctx.stroke();
      }
    }
  } else if (pattern === 'battle-worn') {
    // Brushed metallic edge distressing and high-contrast wear streaks
    ctx.fillStyle = `#${accentColor.getHexString()}`;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(0, 0, size, size);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 240; i++) {
      const y = (i * 37) % size;
      const x = (i * 83) % size;
      const len = 18 + (i % 54);
      ctx.strokeStyle = i % 3 === 0 ? '#CBD5E1' : `#${darkColor.getHexString()}`;
      ctx.globalAlpha = i % 3 === 0 ? 0.34 : 0.42;
      ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + ((i % 7) - 3) * 0.8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'carbon-weave') {
    // 2x2 twill carbon fiber micro-weave
    const cell = 16;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const even = ((x / cell) + (y / cell)) % 2 === 0;
        const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        if (even) {
          grad.addColorStop(0, `#${darkColor.getHexString()}`);
          grad.addColorStop(0.5, `#${accentColor.getHexString()}`);
          grad.addColorStop(1, `#${darkColor.getHexString()}`);
        } else {
          grad.addColorStop(0, `#${baseColor.getHexString()}`);
          grad.addColorStop(0.5, `#${midColor.getHexString()}`);
          grad.addColorStop(1, `#${darkColor.getHexString()}`);
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cell - 1, cell - 1);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 2.4);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export class StudioMaterialPool {
  private slotMaterials: Map<SlotCategory, SlotMaterialSet> = new Map();
  private lensMaterial: THREE.MeshPhysicalMaterial;
  private accentRedDotMaterial: THREE.MeshStandardMaterial;
  private brushedBump: THREE.CanvasTexture;
  private stippleBump: THREE.CanvasTexture;
  private maxAnisotropy: number;
  private patternTextureCache: Map<string, THREE.CanvasTexture> = new Map();
  private allPooledMaterials: Set<THREE.Material> = new Set();

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
    this.brushedBump = createBrushedMetalBumpTexture(maxAnisotropy);
    this.stippleBump = createGripStippleBumpTexture(maxAnisotropy);

    this.lensMaterial = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#6366F1'),
      metalness: 0.1,
      roughness: 0.08,
      transparent: true,
      opacity: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      ior: 1.52,
      depthWrite: false,
    });
    this.allPooledMaterials.add(this.lensMaterial);

    this.accentRedDotMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4F46E5'),
      emissive: new THREE.Color('#6366F1'),
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.allPooledMaterials.add(this.accentRedDotMaterial);

    for (const slot of ALL_SLOTS) {
      const primary = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#232831'),
        metalness: 0.8,
        roughness: 0.28,
        bumpMap: this.brushedBump,
        bumpScale: 0.004,
        clearcoat: 0.2,
        clearcoatRoughness: 0.2,
        envMapIntensity: 1.2,
      });

      const secondary = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#334155'),
        metalness: 0.45,
        roughness: 0.56,
        envMapIntensity: 0.9,
      });

      const grip = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#2A303B'),
        metalness: 0.14,
        roughness: 0.78,
        bumpMap: this.stippleBump,
        bumpScale: 0.014,
        envMapIntensity: 0.75,
      });

      this.slotMaterials.set(slot, { primary, secondary, grip });
      this.allPooledMaterials.add(primary);
      this.allPooledMaterials.add(secondary);
      this.allPooledMaterials.add(grip);
    }
  }

  public getSlotMaterials(slot: SlotCategory): SlotMaterialSet {
    return this.slotMaterials.get(slot)!;
  }

  public getLensMaterial(): THREE.MeshPhysicalMaterial {
    return this.lensMaterial;
  }

  public getAccentDotMaterial(): THREE.MeshStandardMaterial {
    return this.accentRedDotMaterial;
  }

  public getProtectedMaterialSet(): Set<THREE.Material> {
    return this.allPooledMaterials;
  }

  private getPatternTexture(
    pattern: Exclude<CerakotePatternMode, 'none'>,
    baseHex: string,
    secondaryHex: string
  ): THREE.CanvasTexture {
    const key = `${pattern}|${baseHex.toLowerCase()}|${secondaryHex.toLowerCase()}`;
    const existing = this.patternTextureCache.get(key);
    if (existing) return existing;

    // Cap cache size to prevent GPU memory growth
    if (this.patternTextureCache.size > 24) {
      const firstKey = this.patternTextureCache.keys().next().value;
      if (firstKey) {
        this.patternTextureCache.get(firstKey)?.dispose();
        this.patternTextureCache.delete(firstKey);
      }
    }
    const created = createCerakotePatternTexture(
      pattern,
      baseHex,
      secondaryHex,
      this.maxAnisotropy
    );
    this.patternTextureCache.set(key, created);
    return created;
  }

  public syncMaterials(params: {
    globalFinish: FinishId;
    slotFinishes: Partial<Record<SlotCategory, FinishId>>;
    visualMode: VisualMode;
    selectedSlot: SlotCategory | null;
    hoveredSlot: SlotCategory | null;
    previewSlot: SlotCategory | null;
    cerakotePattern?: CerakotePatternMode;
    cerakoteSecondaryHex?: string;
    cerakoteSlots?: SlotCategory[];
  }): void {
    const {
      globalFinish,
      slotFinishes,
      visualMode,
      selectedSlot,
      hoveredSlot,
      previewSlot,
      cerakotePattern = 'none',
      cerakoteSecondaryHex = '#64748B',
      cerakoteSlots = [],
    } = params;

    const isXray = visualMode === 'xray';
    const isSimplified = visualMode === 'simplified';

    for (const slot of ALL_SLOTS) {
      const set = this.slotMaterials.get(slot)!;
      const finishId = slotFinishes[slot] ?? globalFinish;
      const finish = getFinishById(finishId);
      const isSelected = selectedSlot === slot;
      const isHovered = hoveredSlot === slot;
      const isPreview = previewSlot === slot;

      const highlightHex = isPreview
        ? '#4F46E5'
        : isSelected
          ? '#6366F1'
          : isHovered
            ? '#818CF8'
            : '#000000';
      const highlightIntensity = isPreview ? 0.38 : isSelected ? 0.26 : isHovered ? 0.15 : 0;

      if (isXray) {
        set.primary.map = null;
        set.primary.color.set(isSelected ? '#6366F1' : '#94A3B8');
        set.primary.metalness = 0.1;
        set.primary.roughness = 0.35;
        set.primary.transparent = true;
        set.primary.opacity = isSelected ? 0.42 : 0.22;
        set.primary.wireframe = false;
        set.primary.depthWrite = false;
        set.primary.iridescence = 0;
        set.primary.emissive.set(isSelected ? '#6366F1' : '#334155');
        set.primary.emissiveIntensity = isSelected ? 0.45 : 0.12;
        set.primary.needsUpdate = true;

        set.secondary.color.set('#CBD5E1');
        set.secondary.transparent = true;
        set.secondary.opacity = 0.2;
        set.secondary.depthWrite = false;
        set.secondary.emissive.set('#475569');
        set.secondary.emissiveIntensity = 0.12;
        set.secondary.needsUpdate = true;

        set.grip.color.set('#94A3B8');
        set.grip.transparent = true;
        set.grip.opacity = 0.18;
        set.grip.depthWrite = false;
        set.grip.emissive.set(isSelected ? '#6366F1' : '#334155');
        set.grip.emissiveIntensity = isSelected ? 0.35 : 0.08;
        set.grip.needsUpdate = true;
        continue;
      }

      if (isSimplified) {
        // Matte architectural CAD clay mode for silhouette evaluation
        const clayShade =
          slot === 'BARREL' || slot === 'TRIGGER'
            ? '#CBD5E1'
            : slot === 'FRAME'
              ? '#E2E8F0'
              : '#D4DBE6';
        set.primary.map = null;
        set.primary.color.set(clayShade);
        set.primary.metalness = 0.05;
        set.primary.roughness = 0.84;
        set.primary.clearcoat = 0;
        set.primary.iridescence = 0;
        set.primary.transparent = false;
        set.primary.opacity = 1;
        set.primary.depthWrite = true;
        set.primary.emissive.set(highlightHex);
        set.primary.emissiveIntensity = highlightIntensity;
        set.primary.needsUpdate = true;

        set.secondary.color.set('#B8C2D1');
        set.secondary.metalness = 0.05;
        set.secondary.roughness = 0.88;
        set.secondary.transparent = false;
        set.secondary.opacity = 1;
        set.secondary.depthWrite = true;
        set.secondary.emissive.set(highlightHex);
        set.secondary.emissiveIntensity = highlightIntensity * 0.7;
        set.secondary.needsUpdate = true;

        set.grip.color.set('#CBD5E1');
        set.grip.metalness = 0.02;
        set.grip.roughness = 0.92;
        set.grip.transparent = false;
        set.grip.opacity = 1;
        set.grip.depthWrite = true;
        set.grip.emissive.set(highlightHex);
        set.grip.emissiveIntensity = highlightIntensity * 0.7;
        set.grip.needsUpdate = true;
        continue;
      }

      // Classic & Exploded full PBR mode
      const isFramePolymer = slot === 'FRAME' && finishId === 'black-nitride';
      const applyPattern = cerakotePattern !== 'none' && cerakoteSlots.includes(slot);

      if (applyPattern) {
        set.primary.map = this.getPatternTexture(
          cerakotePattern,
          finish.colorHex,
          cerakoteSecondaryHex
        );
        set.primary.color.set('#FFFFFF');
      } else {
        set.primary.map = null;
        set.primary.color.set(finish.colorHex);
      }

      set.primary.metalness =
        applyPattern && cerakotePattern === 'carbon-weave'
          ? 0.45
          : isFramePolymer
            ? 0.22
            : finish.metalness;
      set.primary.roughness =
        applyPattern && cerakotePattern === 'carbon-weave'
          ? 0.34
          : isFramePolymer
            ? 0.62
            : finish.roughness;
      set.primary.clearcoat =
        applyPattern && cerakotePattern === 'carbon-weave'
          ? 0.65
          : isFramePolymer
            ? 0.05
            : finish.clearcoat;
      set.primary.clearcoatRoughness = finish.clearcoatRoughness;
      set.primary.anisotropy = isFramePolymer ? 0 : finish.anisotropy;
      set.primary.iridescence = isFramePolymer ? 0 : finish.iridescence;
      set.primary.iridescenceIOR = finish.iridescenceIOR;
      set.primary.iridescenceThicknessRange = [180, 540];
      set.primary.envMapIntensity = finish.envMapIntensity;
      set.primary.transparent = isPreview;
      set.primary.opacity = isPreview ? 0.88 : 1;
      set.primary.depthWrite = true;
      set.primary.emissive.set(highlightHex);
      set.primary.emissiveIntensity = highlightIntensity;
      set.primary.needsUpdate = true;

      // Secondary accent contrast (varied roughness >= 0.25 from primary for tactile realism)
      set.secondary.color.set(finishId === 'satin-stainless' ? '#475569' : '#1E242E');
      set.secondary.metalness = 0.52;
      set.secondary.roughness = 0.54;
      set.secondary.transparent = false;
      set.secondary.opacity = 1;
      set.secondary.depthWrite = true;
      set.secondary.emissive.set(highlightHex);
      set.secondary.emissiveIntensity = highlightIntensity * 0.65;
      set.secondary.needsUpdate = true;

      // Stippled polymer grip contrast
      set.grip.color.set(
        finishId === 'satin-stainless'
          ? '#3B4250'
          : finishId === 'copper-ticn'
            ? '#332824'
            : '#252B36'
      );
      set.grip.metalness = 0.12;
      set.grip.roughness = 0.82;
      set.grip.transparent = false;
      set.grip.opacity = 1;
      set.grip.depthWrite = true;
      set.grip.emissive.set(highlightHex);
      set.grip.emissiveIntensity = highlightIntensity * 0.6;
      set.grip.needsUpdate = true;
    }

    this.lensMaterial.opacity = isXray ? 0.16 : 0.38;
  }

  public dispose(): void {
    this.brushedBump.dispose();
    this.stippleBump.dispose();
    this.patternTextureCache.forEach((tex) => tex.dispose());
    this.patternTextureCache.clear();
    this.allPooledMaterials.forEach((m) => m.dispose());
    this.allPooledMaterials.clear();
    this.slotMaterials.clear();
  }
}
