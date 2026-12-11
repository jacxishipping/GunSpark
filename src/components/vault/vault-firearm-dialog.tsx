import React, { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Camera, ImagePlus, ShieldCheck, Trash2, X } from 'lucide-react';
import { PLATFORMS, PLATFORM_LIST } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useVaultStore } from '../../stores/vault-store';
import type { PlatformId } from '../../types/platform';
import {
  COMMON_CALIBERS,
  VAULT_LOCATIONS,
  VAULT_STATUS_LABELS,
  type VaultFirearm,
  type VaultFirearmCondition,
  type VaultFirearmStatus,
} from '../../types/vault';
import { captureStudioSnapshot } from '../three/viewport-capture';

interface VaultFirearmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingFirearm?: VaultFirearm | null;
  seedFromActiveStudio?: boolean;
  onStored?: (firearm: VaultFirearm) => void;
}

const ALLOWED_PHOTO_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

function readPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read photo.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to load image file.'));
    reader.readAsDataURL(file);
  });
}

export const VaultFirearmDialog: React.FC<VaultFirearmDialogProps> = ({
  open,
  onOpenChange,
  editingFirearm = null,
  seedFromActiveStudio = false,
  onStored,
}) => {
  const studioPlatformId = useCustomizationStore((s) => s.platformId);
  const studioGlobalFinish = useCustomizationStore((s) => s.globalFinish);
  const studioEquipped = useCustomizationStore((s) => s.equipped);
  const studioSlotFinishes = useCustomizationStore((s) => s.slotFinishes);

  const saveFirearm = useVaultStore((s) => s.saveFirearm);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [nickname, setNickname] = useState('');
  const [manufacturer, setManufacturer] = useState('True Precision');
  const [modelName, setModelName] = useState('');
  const [caliber, setCaliber] = useState<string>('9mm Luger');
  const [serialNumber, setSerialNumber] = useState('');
  const [storageLocation, setStorageLocation] = useState<string>(VAULT_LOCATIONS[0]);
  const [status, setStatus] = useState<VaultFirearmStatus>('stored');
  const [condition, setCondition] = useState<VaultFirearmCondition>('Excellent');
  const [roundCount, setRoundCount] = useState('0');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [acquiredDate, setAcquiredDate] = useState('');
  const [lastCleanedAt, setLastCleanedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [platformId, setPlatformId] = useState<PlatformId>('compact');
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhotoError(null);

    if (editingFirearm) {
      setNickname(editingFirearm.nickname);
      setManufacturer(editingFirearm.manufacturer);
      setModelName(editingFirearm.modelName);
      setCaliber(editingFirearm.caliber);
      setSerialNumber(editingFirearm.serialNumber ?? '');
      setStorageLocation(editingFirearm.storageLocation);
      setStatus(editingFirearm.status);
      setCondition(editingFirearm.condition);
      setRoundCount(String(editingFirearm.roundCount));
      setPurchasePrice(
        editingFirearm.purchasePrice !== undefined ? String(editingFirearm.purchasePrice) : ''
      );
      setAcquiredDate(editingFirearm.acquiredDate ?? '');
      setLastCleanedAt(editingFirearm.lastCleanedAt ?? '');
      setNotes(editingFirearm.notes ?? '');
      setPlatformId(editingFirearm.platformId);
      setThumbnailDataUrl(editingFirearm.thumbnailDataUrl ?? null);
      return;
    }

    const activePlatform = PLATFORMS[studioPlatformId];
    const stats = calculateBuildStatistics({
      platformId: studioPlatformId,
      globalFinish: studioGlobalFinish,
      equipped: studioEquipped,
      slotFinishes: studioSlotFinishes,
    });
    const today = new Date().toISOString().slice(0, 10);

    if (seedFromActiveStudio) {
      setNickname(`${activePlatform.code} Studio Build`);
      setManufacturer('True Precision');
      setModelName(activePlatform.name);
      setCaliber(studioPlatformId === 'rimfire' ? '.22 LR' : '9mm Luger');
      setSerialNumber('');
      setStorageLocation(VAULT_LOCATIONS[0]);
      setStatus('stored');
      setCondition('Factory New');
      setRoundCount('0');
      setPurchasePrice(String(Math.round(stats.totalMsrp)));
      setAcquiredDate(today);
      setLastCleanedAt(today);
      setNotes('');
      setPlatformId(studioPlatformId);
      // Capture current 3D viewport image if Studio is mounted
      const snapshot = captureStudioSnapshot();
      setThumbnailDataUrl(snapshot && snapshot.length <= 2_700_000 ? snapshot : null);
    } else {
      setNickname('');
      setManufacturer('');
      setModelName('');
      setCaliber('9mm Luger');
      setSerialNumber('');
      setStorageLocation(VAULT_LOCATIONS[0]);
      setStatus('stored');
      setCondition('Excellent');
      setRoundCount('0');
      setPurchasePrice('');
      setAcquiredDate(today);
      setLastCleanedAt('');
      setNotes('');
      setPlatformId(studioPlatformId);
      setThumbnailDataUrl(null);
    }
  }, [
    open,
    editingFirearm,
    seedFromActiveStudio,
    studioPlatformId,
    studioGlobalFinish,
    studioEquipped,
    studioSlotFinishes,
  ]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    if (!ALLOWED_PHOTO_MIMES.has(file.type)) {
      setPhotoError('Please choose a PNG, JPEG, or WebP photo.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Photo must be under 2 MB.');
      return;
    }
    try {
      const dataUrl = await readPhotoFile(file);
      setThumbnailDataUrl(dataUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const handleCaptureStudio = () => {
    const snap = captureStudioSnapshot();
    if (!snap) {
      pushToast({
        title: 'Studio viewport inactive',
        description: 'Open the 3D Studio tab to capture a live 3D snapshot, or upload a photo.',
        tone: 'info',
      });
      return;
    }
    if (snap.length > 2_700_000) {
      pushToast({
        title: 'Snapshot too large',
        description: 'Upload a compressed photo or use the vector silhouette preview.',
        tone: 'warning',
      });
      return;
    }
    setThumbnailDataUrl(snap);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNickname = nickname.trim() || `${manufacturer.trim()} ${modelName.trim()}`.trim();
    if (!cleanNickname) return;

    const useStudioParts = Boolean(seedFromActiveStudio && !editingFirearm);
    const chosenPlatform = useStudioParts
      ? studioPlatformId
      : editingFirearm
        ? platformId
        : platformId;

    const saved = saveFirearm({
      id: editingFirearm?.id,
      nickname: cleanNickname,
      manufacturer: manufacturer.trim() || 'Custom',
      modelName: modelName.trim() || PLATFORMS[chosenPlatform].code,
      caliber: caliber.trim() || '9mm Luger',
      serialNumber: serialNumber.trim() || undefined,
      storageLocation: storageLocation.trim() || VAULT_LOCATIONS[0],
      status,
      condition,
      roundCount: Math.max(0, parseInt(roundCount, 10) || 0),
      purchasePrice: purchasePrice.trim()
        ? Math.max(0, parseInt(purchasePrice, 10) || 0)
        : undefined,
      acquiredDate: acquiredDate || undefined,
      lastCleanedAt: lastCleanedAt || undefined,
      notes: notes.trim() || undefined,
      isFavorite: editingFirearm?.isFavorite ?? false,
      thumbnailDataUrl,
      platformId: chosenPlatform,
      globalFinish: editingFirearm
        ? editingFirearm.globalFinish
        : useStudioParts
          ? studioGlobalFinish
          : PLATFORMS[chosenPlatform].defaultFinish,
      equipped: editingFirearm
        ? editingFirearm.equipped
        : useStudioParts
          ? studioEquipped
          : (PLATFORMS[chosenPlatform].defaultEquipped as VaultFirearm['equipped']),
      slotFinishes: editingFirearm
        ? editingFirearm.slotFinishes
        : useStudioParts
          ? studioSlotFinishes
          : {},
    });

    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: editingFirearm ? `Updated ${saved.nickname}` : `Stored ${saved.nickname} in Gun Vault`,
      description: `Assigned to ${saved.storageLocation}.`,
      tone: 'success',
    });
    onStored?.(saved);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/40" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <Dialog.Title className="text-sm font-semibold text-[#111827]">
                  {editingFirearm
                    ? 'Edit Vault Record'
                    : seedFromActiveStudio
                      ? 'Store Active Studio Gun in Vault'
                      : 'Add Firearm to Gun Vault'}
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  {seedFromActiveStudio && !editingFirearm
                    ? 'Captures your current 3D configuration, finishes, and specifications for safe storage.'
                    : 'Record storage location, caliber, serial number, round count, and maintenance history.'}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="studio-scroll flex-1 overflow-y-auto p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Vault Nickname
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="e.g. TP-19 Night Carry or Glock 23 Duty"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Manufacturer
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  placeholder="e.g. Glock, True Precision, Sig Sauer"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">Model</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="e.g. Glock 23 Gen 4, TP-19 Compact"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">Caliber</label>
                <input
                  type="text"
                  list="vault-caliber-options"
                  required
                  maxLength={32}
                  value={caliber}
                  onChange={(e) => setCaliber(e.target.value)}
                  placeholder="9mm Luger"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
                <datalist id="vault-caliber-options">
                  {COMMON_CALIBERS.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Serial Number <span className="font-normal text-[#64748B]">(masked by default)</span>
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="Optional · e.g. TP19-8842"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Safe / Rack Location
                </label>
                <input
                  type="text"
                  list="vault-location-options"
                  required
                  maxLength={64}
                  value={storageLocation}
                  onChange={(e) => setStorageLocation(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
                <datalist id="vault-location-options">
                  {VAULT_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Vault Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as VaultFirearmStatus)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  {(Object.keys(VAULT_STATUS_LABELS) as VaultFirearmStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {VAULT_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  3D Studio Chassis Match
                </label>
                <select
                  value={platformId}
                  disabled={seedFromActiveStudio && !editingFirearm}
                  onChange={(e) => setPlatformId(e.target.value as PlatformId)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
                >
                  {PLATFORM_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.familyLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">Condition</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as VaultFirearmCondition)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  <option value="Factory New">Factory New</option>
                  <option value="Excellent">Excellent</option>
                  <option value="Good">Good</option>
                  <option value="Needs Service">Needs Service</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Round Count
                </label>
                <input
                  type="number"
                  min={0}
                  max={500000}
                  value={roundCount}
                  onChange={(e) => setRoundCount(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Estimated Value (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  max={250000}
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] tabular-nums placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Acquired Date
                </label>
                <input
                  type="date"
                  value={acquiredDate}
                  onChange={(e) => setAcquiredDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Last Cleaned
                </label>
                <input
                  type="date"
                  value={lastCleanedAt}
                  onChange={(e) => setLastCleanedAt(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              {/* Photo / 3D Snapshot */}
              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-[#111827]">
                    Vault Thumbnail <span className="font-normal text-[#64748B]">(optional)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <ImagePlus className="h-3 w-3" />
                      Upload Photo
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureStudio}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <Camera className="h-3 w-3" />
                      Capture 3D View
                    </button>
                    {thumbnailDataUrl && (
                      <button
                        type="button"
                        onClick={() => setThumbnailDataUrl(null)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {thumbnailDataUrl ? (
                  <div className="flex h-32 items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2">
                    <img
                      src={thumbnailDataUrl}
                      alt="Vault firearm thumbnail preview"
                      referrerPolicy="no-referrer"
                      className="max-h-full w-auto rounded object-contain"
                    />
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2.5 text-[11px] text-[#64748B]">
                    No custom photo selected — the vault card will render a color-matched technical
                    silhouette of this configuration.
                  </p>
                )}
                {photoError && <p className="mt-1 text-[11px] text-[#DC2626]">{photoError}</p>}
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Setup &amp; Maintenance Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Zero distance, optic battery date, recoil spring weight, or safe notes..."
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                className="rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA]"
              >
                {editingFirearm ? 'Save Changes' : 'Store in Vault'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
