import { create } from 'zustand';
import type { SlotCategory } from '../types/component';
import type { ActiveReconstructedModel } from '../types/image-to-3d';
import type { CameraPreset, VisualMode } from '../types/simulation';

export type CatalogSortOption = 'featured' | 'price-asc' | 'price-desc' | 'weight-asc';

export type StudioLightingMode = 'studio' | 'low-light';

interface ViewportState {
  cameraPreset: CameraPreset;
  cameraTransitionNonce: number;
  visualMode: VisualMode;
  selectedSlot: SlotCategory | null;
  hoveredSlot: SlotCategory | null;
  inspectedComponentId: string | null;
  focusSlotNonce: number;
  zenMode: boolean;
  showCadCallouts: boolean;
  slideLocked: boolean;
  slideLockActionNonce: number;
  magDropped: boolean;
  magDropActionNonce: number;
  lightingMode: StudioLightingMode;
  weaponLightOn: boolean;
  isRecordingTurntable: boolean;
  reconstructedModel: ActiveReconstructedModel | null;
  imageTo3DOpen: boolean;

  // Catalog filter state
  searchQuery: string;
  activeCategoryFilter: SlotCategory | 'ALL';
  sortBy: CatalogSortOption;

  // Actions
  setCameraPreset: (preset: CameraPreset) => void;
  resetCamera: () => void;
  setVisualMode: (mode: VisualMode) => void;
  selectSlot: (slot: SlotCategory | null, componentId?: string | null) => void;
  setHoveredSlot: (slot: SlotCategory | null) => void;
  focusSlotInViewport: (slot: SlotCategory) => void;
  toggleZenMode: () => void;
  toggleCadCallouts: () => void;
  toggleSlideLock: () => void;
  setSlideLock: (locked: boolean) => void;
  toggleMagDrop: () => void;
  setMagDropped: (dropped: boolean) => void;
  toggleLightingMode: () => void;
  setLightingMode: (mode: StudioLightingMode) => void;
  toggleWeaponLight: () => void;
  setWeaponLightOn: (on: boolean) => void;
  setIsRecordingTurntable: (recording: boolean) => void;
  setReconstructedModel: (model: ActiveReconstructedModel | null) => void;
  clearReconstructedModel: () => void;
  setImageTo3DOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setActiveCategoryFilter: (cat: SlotCategory | 'ALL') => void;
  setSortBy: (sort: CatalogSortOption) => void;
}

export const useViewportStore = create<ViewportState>((set) => ({
  cameraPreset: 'iso',
  cameraTransitionNonce: 0,
  visualMode: 'classic',
  selectedSlot: 'BARREL',
  hoveredSlot: null,
  inspectedComponentId: null,
  focusSlotNonce: 0,
  zenMode: false,
  showCadCallouts: false,
  slideLocked: false,
  slideLockActionNonce: 0,
  magDropped: false,
  magDropActionNonce: 0,
  lightingMode: 'studio',
  weaponLightOn: true,
  isRecordingTurntable: false,
  reconstructedModel: null,
  imageTo3DOpen: false,

  searchQuery: '',
  activeCategoryFilter: 'ALL',
  sortBy: 'featured',

  setCameraPreset: (preset) =>
    set((s) => ({
      cameraPreset: preset,
      cameraTransitionNonce: s.cameraTransitionNonce + 1,
    })),

  resetCamera: () =>
    set((s) => ({
      cameraPreset: 'iso',
      cameraTransitionNonce: s.cameraTransitionNonce + 1,
    })),

  setVisualMode: (mode) => set({ visualMode: mode }),

  selectSlot: (slot, componentId = null) =>
    set({
      selectedSlot: slot,
      inspectedComponentId: componentId,
    }),

  setHoveredSlot: (slot) => set({ hoveredSlot: slot }),

  focusSlotInViewport: (slot) =>
    set((s) => ({
      selectedSlot: slot,
      cameraPreset: 'detail',
      focusSlotNonce: s.focusSlotNonce + 1,
    })),

  toggleZenMode: () => set((s) => ({ zenMode: !s.zenMode })),
  toggleCadCallouts: () => set((s) => ({ showCadCallouts: !s.showCadCallouts })),

  toggleSlideLock: () =>
    set((s) => ({
      slideLocked: !s.slideLocked,
      slideLockActionNonce: s.slideLockActionNonce + 1,
    })),

  setSlideLock: (locked) =>
    set((s) => ({
      slideLocked: locked,
      slideLockActionNonce: s.slideLockActionNonce + 1,
    })),

  toggleMagDrop: () =>
    set((s) => ({
      magDropped: !s.magDropped,
      magDropActionNonce: s.magDropActionNonce + 1,
    })),

  setMagDropped: (dropped) =>
    set((s) => ({
      magDropped: dropped,
      magDropActionNonce: s.magDropActionNonce + 1,
    })),

  toggleLightingMode: () =>
    set((s) => ({
      lightingMode: s.lightingMode === 'studio' ? 'low-light' : 'studio',
    })),

  setLightingMode: (lightingMode) => set({ lightingMode }),
  toggleWeaponLight: () => set((s) => ({ weaponLightOn: !s.weaponLightOn })),
  setWeaponLightOn: (weaponLightOn) => set({ weaponLightOn }),
  setIsRecordingTurntable: (isRecordingTurntable) => set({ isRecordingTurntable }),

  setReconstructedModel: (reconstructedModel) =>
    set((s) => ({
      reconstructedModel,
      cameraPreset: 'iso',
      cameraTransitionNonce: s.cameraTransitionNonce + 1,
    })),

  clearReconstructedModel: () => set({ reconstructedModel: null }),
  setImageTo3DOpen: (imageTo3DOpen) => set({ imageTo3DOpen }),

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setActiveCategoryFilter: (activeCategoryFilter) => set({ activeCategoryFilter }),
  setSortBy: (sortBy) => set({ sortBy }),
}));
