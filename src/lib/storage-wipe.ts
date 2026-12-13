export const ALL_APP_STORAGE_KEYS = [
  'true_precision_3d_pro_builds_v1',
  'true_precision_3d_pro_gun_vault_v1',
  'tp3d_vault_ammo_v1',
  'tp3d_vault_maintenance_v1',
  'tp3d_vault_range_bags_v1',
  'true_precision_3d_pro_custom_catalog_v1',
  'true_precision_3d_pro_custom_finishes_v1',
  'tp3d_range_drill_pbs_v1',
  'true_precision_3d_pro_prefs_v1',
] as const;

const WIPE_SENTINEL_KEY = 'tp3d_data_wiped_v1';

let wipeCheckedThisLoad = false;

export function clearAppLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of ALL_APP_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
    window.localStorage.setItem(WIPE_SENTINEL_KEY, '1');
  } catch {
    // Ignore storage errors gracefully
  }
}

export function ensureInitialDataWiped(): void {
  if (wipeCheckedThisLoad || typeof window === 'undefined') return;
  wipeCheckedThisLoad = true;
  try {
    if (window.localStorage.getItem(WIPE_SENTINEL_KEY) !== '1') {
      clearAppLocalStorage();
    }
  } catch {
    // Ignore storage errors gracefully
  }
}
