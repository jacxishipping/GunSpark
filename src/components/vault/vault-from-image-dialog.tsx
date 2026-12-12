import React, { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  ExternalLink,
  ImagePlus,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { FINISH_LIST, getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS, PLATFORM_LIST } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useVaultStore } from '../../stores/vault-store';
import { ALL_SLOTS, SLOT_LABELS, type SlotCategory } from '../../types/component';
import type { FinishId, PlatformId } from '../../types/platform';
import {
  COMMON_CALIBERS,
  VAULT_LOCATIONS,
  type VaultFirearm,
  type VaultFirearmCondition,
  type VaultFirearmStatus,
} from '../../types/vault';
import { Mini3DBuildPreview } from '../three/mini-3d-preview';

interface VaultFromImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreatedAndOpenStudio?: (item: VaultFirearm) => void;
}

interface GeneratedVaultDraft {
  nickname: string;
  manufacturer: string;
  modelName: string;
  caliber: string;
  condition: VaultFirearmCondition;
  status: VaultFirearmStatus;
  estimatedValue: number;
  storageLocation: string;
  notes: string;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  detectedSummary: string;
  confidence: number;
}

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read selected image.'));
    };
    reader.onerror = () => reject(new Error('Failed to load image file.'));
    reader.readAsDataURL(file);
  });
}

function createCompressedThumbnail(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 820;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', 0.84);
      resolve(compressed.length <= 2_600_000 ? compressed : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const VaultFromImageDialog: React.FC<VaultFromImageDialogProps> = ({
  open,
  onOpenChange,
  onCreatedAndOpenStudio,
}) => {
  const saveFirearm = useVaultStore((s) => s.saveFirearm);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [userNotes, setUserNotes] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<GeneratedVaultDraft | null>(null);
  const [serialNumber, setSerialNumber] = useState('');

  const resetAll = () => {
    setPreviewDataUrl(null);
    setImageBase64(null);
    setUserNotes('');
    setDraft(null);
    setSerialNumber('');
    setError(null);
    setAnalyzing(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetAll();
    }
    onOpenChange(nextOpen);
  };

  const handleSelectedFile = async (file: File) => {
    setError(null);
    if (!ALLOWED_MIMES.has(file.type)) {
      setError('Please upload a PNG, JPEG, or WebP photograph.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Image exceeds the 6 MB upload limit.');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) throw new Error('Invalid image encoding.');
      setPreviewDataUrl(dataUrl);
      setImageBase64(dataUrl.slice(commaIdx + 1));
      setMimeType(file.type);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read image.');
    }
  };

  const handleAnalyze = async () => {
    if (!imageBase64) return;
    setAnalyzing(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/vault-from-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType,
          notes: userNotes.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        draft?: GeneratedVaultDraft;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        throw new Error(data.error || 'Could not identify firearm details from this photo.');
      }
      setDraft(data.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStore = async (openInStudio: boolean) => {
    if (!draft) return;
    const thumbnail = previewDataUrl ? await createCompressedThumbnail(previewDataUrl) : null;
    const today = new Date().toISOString().slice(0, 10);

    const saved = saveFirearm({
      nickname: draft.nickname.trim() || `${draft.manufacturer} ${draft.modelName}`.trim(),
      manufacturer: draft.manufacturer.trim() || 'Custom',
      modelName: draft.modelName.trim() || PLATFORMS[draft.platformId].code,
      caliber: draft.caliber.trim() || '9mm Luger',
      serialNumber: serialNumber.trim() || undefined,
      storageLocation: draft.storageLocation.trim() || VAULT_LOCATIONS[0],
      status: draft.status,
      condition: draft.condition,
      roundCount: 0,
      purchasePrice: Math.max(0, Math.round(draft.estimatedValue || 0)),
      acquiredDate: today,
      notes: draft.notes.trim() || undefined,
      isFavorite: false,
      thumbnailDataUrl: thumbnail,
      platformId: draft.platformId,
      globalFinish: draft.globalFinish,
      equipped: draft.equipped,
      slotFinishes: draft.slotFinishes,
    });

    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Created ${saved.nickname} from image`,
      description: `Stored in ${saved.storageLocation} with matched 3D Studio configuration.`,
      tone: 'success',
    });

    handleClose(false);
    if (openInStudio) {
      onCreatedAndOpenStudio?.(saved);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleClose}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[95vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl focus:outline-none">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <Dialog.Title className="text-sm font-semibold text-[#111827]">
                  Create Gun from Image
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Upload a firearm photo to automatically identify specs, match 3D Studio parts, and
                  store it in your Gun Vault.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="studio-scroll flex-1 overflow-y-auto p-5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleSelectedFile(file);
              }}
              className="hidden"
            />

            {!draft ? (
              <div className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleSelectedFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                    isDragging
                      ? 'border-[#6366F1] bg-[#EEF2FF]/60'
                      : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]'
                  }`}
                >
                  {previewDataUrl ? (
                    <div className="flex flex-col items-center gap-3">
                      <img
                        src={previewDataUrl}
                        alt="Uploaded firearm preview"
                        referrerPolicy="no-referrer"
                        className="max-h-56 w-auto rounded-lg border border-[#E5E7EB] bg-white object-contain p-1.5"
                      />
                      <span className="text-xs font-medium text-[#4F46E5]">
                        Click or drop another photo to replace
                      </span>
                    </div>
                  ) : (
                    <>
                      <ImagePlus className="h-8 w-8 text-[#6366F1]" />
                      <p className="mt-2.5 text-sm font-semibold text-[#111827]">
                        Drop a firearm photo here, or click to browse
                      </p>
                      <p className="mt-1 text-xs text-[#64748B]">
                        PNG, JPEG, or WebP up to 6 MB · Side profile photos produce the sharpest 3D
                        component matching
                      </p>
                    </>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">
                    Optional Notes{' '}
                    <span className="font-normal text-[#64748B]">
                      (caliber, optic model, or aftermarket parts)
                    </span>
                  </label>
                  <input
                    type="text"
                    maxLength={280}
                    value={userNotes}
                    onChange={(e) => setUserNotes(e.target.value)}
                    placeholder="e.g. Compact 9mm with threaded barrel, micro red dot, and tungsten finish"
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                    >
                      Cancel
                    </button>
                  </Dialog.Close>
                  <button
                    type="button"
                    disabled={!imageBase64 || analyzing}
                    onClick={() => void handleAnalyze()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Analyzing Photo...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Analyze &amp; Build Gun
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* Step 2: Review Extracted Vault Record + Matched 3D Configuration */
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Uploaded Reference Photo */}
                  <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#111827]">
                        Reference Photo
                      </span>
                      <button
                        type="button"
                        onClick={() => setDraft(null)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Replace
                      </button>
                    </div>
                    {previewDataUrl && (
                      <div className="flex h-44 w-full items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-2">
                        <img
                          src={previewDataUrl}
                          alt={draft.nickname}
                          referrerPolicy="no-referrer"
                          className="max-h-full w-auto object-contain"
                        />
                      </div>
                    )}
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[#475569]">
                      {draft.detectedSummary}
                    </p>
                  </div>

                  {/* Interactive Live 3D Match Preview */}
                  <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#111827]">
                        Live 3D Assembly Match
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#4F46E5] tabular-nums">
                        {Math.round(draft.confidence * 100)}% · {PLATFORMS[draft.platformId].code}
                      </span>
                    </div>
                    <Mini3DBuildPreview
                      platformId={draft.platformId}
                      equipped={draft.equipped}
                      globalFinish={draft.globalFinish}
                      slotFinishes={draft.slotFinishes}
                      caption={`${PLATFORMS[draft.platformId].code} · ${getFinishById(draft.globalFinish).shortName}`}
                      className="h-44 w-full"
                    />
                    <p className="mt-2 text-[11px] text-[#64748B]">
                      Updates live as you change platform or primary finish below.
                    </p>
                  </div>
                </div>

                {/* Editable Vault Metadata */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Vault Nickname
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={draft.nickname}
                      onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Manufacturer
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={draft.manufacturer}
                      onChange={(e) => setDraft({ ...draft, manufacturer: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">Model</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={draft.modelName}
                      onChange={(e) => setDraft({ ...draft, modelName: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">Caliber</label>
                    <input
                      type="text"
                      list="vault-img-calibers"
                      maxLength={32}
                      value={draft.caliber}
                      onChange={(e) => setDraft({ ...draft, caliber: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                    <datalist id="vault-img-calibers">
                      {COMMON_CALIBERS.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Serial Number <span className="font-normal text-[#64748B]">(optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={48}
                      value={serialNumber}
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="Masked by default"
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      3D Chassis Platform
                    </label>
                    <select
                      value={draft.platformId}
                      onChange={(e) =>
                        setDraft({ ...draft, platformId: e.target.value as PlatformId })
                      }
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    >
                      {PLATFORM_LIST.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.familyLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Primary Finish
                    </label>
                    <select
                      value={draft.globalFinish}
                      onChange={(e) =>
                        setDraft({ ...draft, globalFinish: e.target.value as FinishId })
                      }
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    >
                      {FINISH_LIST.map((fin) => (
                        <option key={fin.id} value={fin.id}>
                          {fin.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Safe Location
                    </label>
                    <input
                      type="text"
                      list="vault-img-locations"
                      maxLength={64}
                      value={draft.storageLocation}
                      onChange={(e) => setDraft({ ...draft, storageLocation: e.target.value })}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                    />
                    <datalist id="vault-img-locations">
                      {VAULT_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Estimated Value (USD)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={250000}
                      value={draft.estimatedValue}
                      onChange={(e) =>
                        setDraft({ ...draft, estimatedValue: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Matched 3D Studio Components */}
                <div className="border-t border-[#E5E7EB] pt-3.5">
                  <p className="text-xs font-semibold text-[#111827]">
                    Matched 3D Studio Parts (Renders in 3D Safe &amp; Studio)
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                    {ALL_SLOTS.map((slot) => {
                      const compId = draft.equipped[slot];
                      const comp = compId ? COMPONENT_BY_ID[compId] : null;
                      const slotFin = draft.slotFinishes[slot];
                      return (
                        <div
                          key={slot}
                          className="flex items-center justify-between border-b border-[#F1F5F9] py-1"
                        >
                          <span className="font-mono text-[11px] text-[#64748B]">
                            {SLOT_LABELS[slot].short}
                          </span>
                          <span className="truncate pl-2 text-right font-medium text-[#111827]">
                            {comp ? comp.name : '— None'}
                            {slotFin ? (
                              <span className="ml-1 font-normal text-[#64748B]">
                                · {getFinishById(slotFin).shortName}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                  <button
                    type="button"
                    onClick={() => handleClose(false)}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStore(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#4F46E5] bg-white px-4 py-2 text-xs font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Store in Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStore(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Store &amp; Open in 3D Studio
                  </button>
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
