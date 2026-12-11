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

export class StudioMaterialPool {
  private slotMaterials: Map<SlotCategory, SlotMaterialSet> = new Map();
  private lensMaterial: THREE.MeshPhysicalMaterial;
  private accentRedDotMaterial: THREE.MeshStandardMaterial;
  private brushedBump: THREE.CanvasTexture;
  private stippleBump: THREE.CanvasTexture;
  private allPooledMaterials: Set<THREE.Material> = new Set();

  constructor(maxAnisotropy = 4) {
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

  public syncMaterials(params: {
    globalFinish: FinishId;
    slotFinishes: Partial<Record<SlotCategory, FinishId>>;
    visualMode: VisualMode;
    selectedSlot: SlotCategory | null;
    hoveredSlot: SlotCategory | null;
    previewSlot: SlotCategory | null;
  }): void {
    const { globalFinish, slotFinishes, visualMode, selectedSlot, hoveredSlot, previewSlot } =
      params;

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

      set.primary.color.set(finish.colorHex);
      set.primary.metalness = isFramePolymer ? 0.22 : finish.metalness;
      set.primary.roughness = isFramePolymer ? 0.62 : finish.roughness;
      set.primary.clearcoat = isFramePolymer ? 0.05 : finish.clearcoat;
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
    this.allPooledMaterials.forEach((m) => m.dispose());
    this.allPooledMaterials.clear();
    this.slotMaterials.clear();
  }
}
