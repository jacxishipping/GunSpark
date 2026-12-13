import { auth, authFetch } from './firebase';
import { clearAppLocalStorage } from './storage-wipe';
import { useBuildStore } from '../stores/build-store';
import { useCatalogStore } from '../stores/catalog-store';
import { useCustomizationStore } from '../stores/customization-store';
import { useFinishStore } from '../stores/finish-store';
import { usePreferencesStore } from '../stores/preferences-store';
import { useRangeBagStore } from '../stores/range-bag-store';
import { useRangeStore } from '../stores/range-store';
import { useVaultLogisticsStore } from '../stores/vault-logistics-store';
import { useVaultStore } from '../stores/vault-store';
import { useViewportStore } from '../stores/viewport-store';

export async function deleteAllAppData(): Promise<{ cloudCleared: boolean }> {
  let cloudCleared = false;
  if (auth.currentUser) {
    const res = await authFetch('/api/user/data', { method: 'DELETE' });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error || 'Failed to delete cloud account data.');
    }
    cloudCleared = true;
  }

  clearAppLocalStorage();

  useBuildStore.getState().clearAllBuilds({ skipCloud: true });
  useVaultStore.getState().clearAllFirearms({ skipCloud: true });
  useVaultLogisticsStore.getState().clearAllLogistics({ skipCloud: true });
  useRangeBagStore.getState().clearAllBags();
  useCatalogStore.getState().clearAllComponents({ skipCloud: true });
  useFinishStore.getState().clearAllFinishes({ skipCloud: true });
  useRangeStore.getState().clearAllRangeData();
  useViewportStore.getState().clearReconstructedModel();
  useCustomizationStore.getState().resetAppearance();
  usePreferencesStore.getState().resetPreferences();

  return { cloudCleared };
}
