import { create } from 'zustand';
import { ensureInitialDataWiped } from '../lib/storage-wipe';
import type { RenderQuality } from '../types/simulation';

const PREFS_STORAGE_KEY = 'true_precision_3d_pro_prefs_v1';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface PersistedPreferences {
  renderQuality: RenderQuality;
  audioEnabled: boolean;
  audioVolume: number;
  showGroundGrid: boolean;
  autoRotate: boolean;
  smoothCamera: boolean;
  unitSystem: 'imperial' | 'metric';
}

const DEFAULT_PREFS: PersistedPreferences = {
  renderQuality: 'high',
  audioEnabled: true,
  audioVolume: 0.55,
  showGroundGrid: true,
  autoRotate: false,
  smoothCamera: true,
  unitSystem: 'imperial',
};

function loadPreferences(): PersistedPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  ensureInitialDataWiped();
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePreferences(prefs: PersistedPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

interface PreferencesState extends PersistedPreferences {
  toasts: ToastMessage[];
  setRenderQuality: (q: RenderQuality) => void;
  setAudioEnabled: (v: boolean) => void;
  setAudioVolume: (v: number) => void;
  setShowGroundGrid: (v: boolean) => void;
  setAutoRotate: (v: boolean) => void;
  setSmoothCamera: (v: boolean) => void;
  setUnitSystem: (u: 'imperial' | 'metric') => void;
  resetPreferences: () => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const initialPrefs = loadPreferences();

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  ...initialPrefs,
  toasts: [],

  setRenderQuality: (renderQuality) => {
    set({ renderQuality });
    savePreferences({ ...extractPrefs(get()), renderQuality });
  },
  setAudioEnabled: (audioEnabled) => {
    set({ audioEnabled });
    savePreferences({ ...extractPrefs(get()), audioEnabled });
  },
  setAudioVolume: (audioVolume) => {
    set({ audioVolume });
    savePreferences({ ...extractPrefs(get()), audioVolume });
  },
  setShowGroundGrid: (showGroundGrid) => {
    set({ showGroundGrid });
    savePreferences({ ...extractPrefs(get()), showGroundGrid });
  },
  setAutoRotate: (autoRotate) => {
    set({ autoRotate });
    savePreferences({ ...extractPrefs(get()), autoRotate });
  },
  setSmoothCamera: (smoothCamera) => {
    set({ smoothCamera });
    savePreferences({ ...extractPrefs(get()), smoothCamera });
  },
  setUnitSystem: (unitSystem) => {
    set({ unitSystem });
    savePreferences({ ...extractPrefs(get()), unitSystem });
  },
  resetPreferences: () => {
    set({ ...DEFAULT_PREFS });
    savePreferences(DEFAULT_PREFS);
  },

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { ...toast, id }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 3400);
    }
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

function extractPrefs(s: PreferencesState): PersistedPreferences {
  return {
    renderQuality: s.renderQuality,
    audioEnabled: s.audioEnabled,
    audioVolume: s.audioVolume,
    showGroundGrid: s.showGroundGrid,
    autoRotate: s.autoRotate,
    smoothCamera: s.smoothCamera,
    unitSystem: s.unitSystem,
  };
}
