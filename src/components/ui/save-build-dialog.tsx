import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useBuildStore } from '../../stores/build-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useVaultStore } from '../../stores/vault-store';
import { VAULT_LOCATIONS } from '../../types/vault';
import { captureStudioSnapshot } from '../three/viewport-capture';

interface SaveBuildDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SaveBuildDialog: React.FC<SaveBuildDialogProps> = ({ open, onOpenChange }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildId = useCustomizationStore((s) => s.activeBuildId);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);
  const setActiveBuildMeta = useCustomizationStore((s) => s.setActiveBuildMeta);

  const saveBuild = useBuildStore((s) => s.saveBuild);
  const saveVaultFirearm = useVaultStore((s) => s.saveFirearm);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [name, setName] = useState(activeBuildName);
  const [notes, setNotes] = useState('');
  const [saveAsNew, setSaveAsNew] = useState(!activeBuildId);
  const [alsoStoreInVault, setAlsoStoreInVault] = useState(true);

  useEffect(() => {
    if (open) {
      setName(activeBuildName || `${PLATFORMS[platformId].code} Custom Build`);
      setSaveAsNew(!activeBuildId);
    }
  }, [open, activeBuildName, activeBuildId, platformId]);

  const stats = calculateBuildStatistics({
    platformId,
    globalFinish,
    equipped,
    slotFinishes,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const saved = saveBuild({
      id: saveAsNew ? null : activeBuildId,
      name: trimmed,
      notes: notes.trim() || undefined,
      platformId,
      globalFinish,
      equipped,
      slotFinishes,
    });

    setActiveBuildMeta(saved.id, saved.name);

    if (alsoStoreInVault) {
      const snap = captureStudioSnapshot();
      const today = new Date().toISOString().slice(0, 10);
      saveVaultFirearm({
        nickname: trimmed,
        manufacturer: 'True Precision',
        modelName: PLATFORMS[platformId].name,
        caliber: platformId === 'rimfire' ? '.22 LR' : '9mm Luger',
        storageLocation: VAULT_LOCATIONS[0],
        status: 'stored',
        condition: 'Factory New',
        roundCount: 0,
        purchasePrice: Math.round(stats.totalMsrp),
        acquiredDate: today,
        lastCleanedAt: today,
        notes: notes.trim() || undefined,
        thumbnailDataUrl: snap && snap.length <= 2_700_000 ? snap : null,
        platformId,
        globalFinish,
        equipped,
        slotFinishes,
      });
    }

    pushToast({
      title: alsoStoreInVault ? 'Saved to Builds & Gun Vault' : 'Build saved to library',
      description: `${saved.name} (${formatCurrency(stats.totalMsrp)})`,
      tone: 'success',
    });
    setNotes('');
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-base font-semibold text-[#111827]">
                Save Configuration
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                {PLATFORMS[platformId].name} · {formatCurrency(stats.totalMsrp)} ·{' '}
                {formatWeight(stats.totalWeightOz, unitSystem)}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="build-name-input"
                className="block text-xs font-medium text-[#111827]"
              >
                Build Name
              </label>
              <input
                id="build-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                placeholder="e.g. TP-19 Copper Studio Spec"
                className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#6366F1] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="build-notes-input"
                className="block text-xs font-medium text-[#111827]"
              >
                Notes (optional)
              </label>
              <textarea
                id="build-notes-input"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={240}
                placeholder="Finish pairings or styling notes..."
                className="mt-1.5 w-full resize-none rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#6366F1] focus:outline-none"
              />
            </div>

            {activeBuildId && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#64748B]">
                <input
                  type="checkbox"
                  checked={saveAsNew}
                  onChange={(e) => setSaveAsNew(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#6366F1] focus:ring-[#6366F1]"
                />
                Save as a separate new build entry
              </label>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#111827]">
              <input
                type="checkbox"
                checked={alsoStoreInVault}
                onChange={(e) => setAlsoStoreInVault(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#6366F1] focus:ring-[#6366F1]"
              />
              Also store this firearm in my Gun Vault
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                className="rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5]"
              >
                {saveAsNew || !activeBuildId ? 'Save Build' : 'Update Build'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
