import { create } from 'zustand';
import { COMPONENT_BY_ID } from '../lib/catalog/components';
import { PLATFORMS } from '../lib/catalog/platforms';
import { PRESETS } from '../lib/catalog/presets';
import { ALL_SLOTS, SLOT_LABELS, type SlotCategory } from '../types/component';
import type { PresetId, SavedBuild } from '../types/build';
import type { FinishId, PlatformId } from '../types/platform';

function createDefaultEquipped(platformId: PlatformId): Record<SlotCategory, string | null> {
  const defaults = PLATFORMS[platformId].defaultEquipped;
  const result = {} as Record<SlotCategory, string | null>;
  for (const slot of ALL_SLOTS) {
    result[slot] = defaults[slot] ?? null;
  }
  return result;
}

export type CerakotePatternId =
  | 'none'
  | 'multicam-slate'
  | 'hex-tactical'
  | 'battle-worn'
  | 'carbon-weave';

export type SlideEngravingFont = 'sans' | 'serif' | 'mono';

export type StipplePatternId =
  | 'factory'
  | 'micro-dot'
  | 'basketweave'
  | 'sunburst'
  | 'competition-aggressive';

export type FrameUndercutId = 'standard' | 'single-undercut' | 'double-undercut';

interface CustomizationState {
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  cerakotePattern: CerakotePatternId;
  cerakoteSecondaryHex: string;
  cerakoteSlots: SlotCategory[];
  slideEngravingText: string;
  slideEngravingFont: SlideEngravingFont;
  stipplePattern: StipplePatternId;
  frameUndercut: FrameUndercutId;
  flaredMagwell: boolean;
  previewComponentId: string | null;
  activePresetId: PresetId | null;
  activeBuildId: string | null;
  activeBuildName: string;

  // Actions
  setPlatform: (platformId: PlatformId) => void;
  equipComponent: (componentId: string) => void;
  removeSlot: (slot: SlotCategory) => void;
  setPreviewComponent: (componentId: string | null) => void;
  setSlotFinish: (slot: SlotCategory, finishId: FinishId) => void;
  setGlobalFinish: (finishId: FinishId) => void;
  setCerakotePattern: (pattern: CerakotePatternId) => void;
  setCerakoteSecondaryHex: (hex: string) => void;
  toggleCerakoteSlot: (slot: SlotCategory) => void;
  setSlideEngravingText: (text: string) => void;
  setSlideEngravingFont: (font: SlideEngravingFont) => void;
  setStipplePattern: (pattern: StipplePatternId) => void;
  setFrameUndercut: (undercut: FrameUndercutId) => void;
  setFlaredMagwell: (enabled: boolean) => void;
  applyPreset: (presetId: PresetId) => void;
  resetAppearance: () => void;
  loadSavedBuild: (build: SavedBuild) => void;
  setActiveBuildMeta: (id: string | null, name: string) => void;
}

const initialPlatform: PlatformId = 'compact';
const initialPreset = PRESETS['edc-style'];

export const useCustomizationStore = create<CustomizationState>((set, get) => ({
  platformId: initialPlatform,
  globalFinish: initialPreset.globalFinish,
  equipped: { ...initialPreset.slotsByPlatform[initialPlatform].equipped },
  slotFinishes: { ...initialPreset.slotsByPlatform[initialPlatform].finishes },
  cerakotePattern: 'none',
  cerakoteSecondaryHex: '#64748B',
  cerakoteSlots: ['SLIDE', 'FRAME'],
  slideEngravingText: '',
  slideEngravingFont: 'sans',
  stipplePattern: 'factory',
  frameUndercut: 'standard',
  flaredMagwell: false,
  previewComponentId: null,
  activePresetId: 'edc-style',
  activeBuildId: null,
  activeBuildName: 'TP-19 Studio Build',

  setPlatform: (platformId) => {
    const platform = PLATFORMS[platformId];
    set({
      platformId,
      globalFinish: platform.defaultFinish,
      equipped: createDefaultEquipped(platformId),
      slotFinishes: {
        BARREL: platformId === 'rimfire' ? 'satin-stainless' : 'gold-tin',
      },
      previewComponentId: null,
      activePresetId: null,
      activeBuildId: null,
      activeBuildName: `${platform.code} Custom Build`,
    });
  },

  equipComponent: (componentId) => {
    const comp = COMPONENT_BY_ID[componentId];
    if (!comp) return;
    const { platformId, equipped, slotFinishes } = get();
    if (!comp.compatiblePlatforms.includes(platformId)) return;

    set({
      equipped: {
        ...equipped,
        [comp.category]: comp.id,
      },
      slotFinishes: {
        ...slotFinishes,
        [comp.category]: slotFinishes[comp.category] ?? comp.defaultFinish,
      },
      previewComponentId: null,
      activePresetId: null,
    });
  },

  removeSlot: (slot) => {
    const { platformId, equipped } = get();
    // Required structural slots revert to factory default instead of vanishing completely
    if (SLOT_LABELS[slot].required) {
      const factoryId = PLATFORMS[platformId].defaultEquipped[slot] ?? null;
      set({
        equipped: {
          ...equipped,
          [slot]: factoryId,
        },
        activePresetId: null,
      });
      return;
    }

    set({
      equipped: {
        ...equipped,
        [slot]: null,
      },
      activePresetId: null,
    });
  },

  setPreviewComponent: (componentId) => set({ previewComponentId: componentId }),

  setSlotFinish: (slot, finishId) =>
    set((state) => ({
      slotFinishes: {
        ...state.slotFinishes,
        [slot]: finishId,
      },
      activePresetId: null,
    })),

  setGlobalFinish: (finishId) =>
    set({
      globalFinish: finishId,
      slotFinishes: {},
      activePresetId: null,
    }),

  setCerakotePattern: (cerakotePattern) => set({ cerakotePattern }),
  setCerakoteSecondaryHex: (cerakoteSecondaryHex) => set({ cerakoteSecondaryHex }),
  toggleCerakoteSlot: (slot) =>
    set((state) => {
      const exists = state.cerakoteSlots.includes(slot);
      return {
        cerakoteSlots: exists
          ? state.cerakoteSlots.filter((s) => s !== slot)
          : [...state.cerakoteSlots, slot],
      };
    }),
  setSlideEngravingText: (slideEngravingText) =>
    set({ slideEngravingText: slideEngravingText.slice(0, 22) }),
  setSlideEngravingFont: (slideEngravingFont) => set({ slideEngravingFont }),
  setStipplePattern: (stipplePattern) => set({ stipplePattern }),
  setFrameUndercut: (frameUndercut) => set({ frameUndercut }),
  setFlaredMagwell: (flaredMagwell) => set({ flaredMagwell }),

  applyPreset: (presetId) => {
    const preset = PRESETS[presetId];
    const { platformId } = get();
    const config = preset.slotsByPlatform[platformId];
    set({
      globalFinish: preset.globalFinish,
      equipped: { ...config.equipped },
      slotFinishes: { ...config.finishes },
      previewComponentId: null,
      activePresetId: presetId,
    });
  },

  resetAppearance: () => {
    const { platformId } = get();
    const platform = PLATFORMS[platformId];
    set({
      globalFinish: platform.defaultFinish,
      equipped: createDefaultEquipped(platformId),
      slotFinishes: {},
      cerakotePattern: 'none',
      cerakoteSecondaryHex: '#64748B',
      cerakoteSlots: ['SLIDE', 'FRAME'],
      slideEngravingText: '',
      slideEngravingFont: 'sans',
      stipplePattern: 'factory',
      frameUndercut: 'standard',
      flaredMagwell: false,
      previewComponentId: null,
      activePresetId: 'classic',
    });
  },

  loadSavedBuild: (build) => {
    set({
      platformId: build.platformId,
      globalFinish: build.globalFinish,
      equipped: { ...build.equipped },
      slotFinishes: { ...build.slotFinishes },
      previewComponentId: null,
      activePresetId: build.presetOrigin ?? null,
      activeBuildId: build.id,
      activeBuildName: build.name,
    });
  },

  setActiveBuildMeta: (id, name) => set({ activeBuildId: id, activeBuildName: name }),
}));
