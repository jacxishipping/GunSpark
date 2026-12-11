import { onAuthStateChanged, type User } from 'firebase/auth';
import { create } from 'zustand';
import { auth, logOut, signInWithGoogle } from '../lib/firebase';
import { useBuildStore } from './build-store';
import { useCatalogStore } from './catalog-store';
import { useFinishStore } from './finish-store';
import { usePreferencesStore } from './preferences-store';
import { useVaultLogisticsStore } from './vault-logistics-store';
import { useVaultStore } from './vault-store';

interface AuthStoreState {
  user: User | null;
  loading: boolean;
  signingIn: boolean;
  initialized: boolean;
  init: () => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

let unsubscribeAuth: (() => void) | null = null;

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: null,
  loading: true,
  signingIn: false,
  initialized: false,

  init: () => {
    if (get().initialized) return;
    set({ initialized: true });

    if (unsubscribeAuth) {
      unsubscribeAuth();
    }

    unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      set({ user: firebaseUser, loading: false });
      if (firebaseUser) {
        void useBuildStore.getState().syncFromCloud();
        void useCatalogStore.getState().syncFromCloud();
        void useFinishStore.getState().syncFromCloud();
        void useVaultStore.getState().syncFromCloud();
        void useVaultLogisticsStore.getState().syncFromCloud();
      }
    });
  },

  signIn: async () => {
    set({ signingIn: true });
    try {
      const cred = await signInWithGoogle();
      set({ user: cred.user, signingIn: false });
      usePreferencesStore.getState().pushToast({
        title: `Signed in as ${cred.user.displayName || cred.user.email || 'Account'}`,
        description:
          'Your Gun Vault, builds, custom catalog, finishes, and range sessions now sync to your account.',
        tone: 'success',
      });
      await Promise.all([
        useBuildStore.getState().syncFromCloud(),
        useCatalogStore.getState().syncFromCloud(),
        useFinishStore.getState().syncFromCloud(),
        useVaultStore.getState().syncFromCloud(),
        useVaultLogisticsStore.getState().syncFromCloud(),
      ]);
    } catch (error: unknown) {
      set({ signingIn: false });
      const code = (error as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      usePreferencesStore.getState().pushToast({
        title: 'Sign-in unavailable',
        description:
          error instanceof Error ? error.message : 'Unable to complete Google sign-in.',
        tone: 'error',
      });
    }
  },

  signOut: async () => {
    try {
      await logOut();
      set({ user: null });
      usePreferencesStore.getState().pushToast({
        title: 'Signed out',
        description: 'Switched back to local browser storage.',
        tone: 'info',
      });
    } catch (error: unknown) {
      usePreferencesStore.getState().pushToast({
        title: 'Sign-out failed',
        description: error instanceof Error ? error.message : 'Please try again.',
        tone: 'error',
      });
    }
  },
}));
