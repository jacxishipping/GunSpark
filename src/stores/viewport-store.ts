import { create } from 'zustand';
import type { SlotCategory } from '../types/component';
import type { CameraPreset, VisualMode } from '../types/simulation';

export type CatalogSortOption = 'featured' | 'price-asc' | 'price-desc' | 'weight-asc';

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

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setActiveCategoryFilter: (activeCategoryFilter) => set({ activeCategoryFilter }),
  setSortBy: (sortBy) => set({ sortBy }),
}));
