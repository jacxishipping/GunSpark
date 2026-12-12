import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  ExternalLink,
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
import type {
  ActiveReconstructedModel,
  ImageTo3DBlueprint,
  ImageTo3DDetailPreset,
  ReconstructedViewImage,
} from '../../types/image-to-3d';
import { Mini3DBuildPreview } from '../three/mini-3d-preview';
import { Reconstructed3DPreview } from '../three/reconstructed-3d-preview';
import {
  compressViewImagesForStorage,
  MultiAnglePhotoUploader,
  type UploadedAnglePhoto,
} from '../ui/multi-angle-photo-uploader';
import { useScanProgress, type ScanStage } from '../ui/photo-laser-scan-overlay';

const VAULT_SCAN_STAGES: ScanStage[] = [
  { threshold: 0, label: 'Scanning multi-angle profiles...' },
  { threshold: 25, label: 'Cross-referencing depth & PBR zones...' },
  { threshold: 56, label: 'Sculpting dual-sided 3D mesh...' },
  { threshold: 82, label: 'Calibrating Vault & Studio specs...' },
];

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

  const [photos, setPhotos] = useState<UploadedAnglePhoto[]>([]);
  const [viewImages, setViewImages] = useState<ReconstructedViewImage[]>([]);
  const [userNotes, setUserNotes] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<GeneratedVaultDraft | null>(null);
  const [serialNumber, setSerialNumber] = useState('');
  const [blueprint3d, setBlueprint3d] = useState<ImageTo3DBlueprint | null>(null);
  const [model3dUsed, setModel3dUsed] = useState('gemini-4-hydrogen');
  const [detailPreset, setDetailPreset] = useState<ImageTo3DDetailPreset>('photoreal-studio');
  const [reliefMultiplier, setReliefMultiplier] = useState<number>(1.0);
  const [previewTab, setPreviewTab] = useState<'real3d' | 'modular'>('real3d');
  const scan = useScanProgress(analyzing, VAULT_SCAN_STAGES);

  const resetAll = () => {
    setPhotos([]);
    setViewImages([]);
    setUserNotes('');
    setDraft(null);
    setBlueprint3d(null);
    setDetailPreset('photoreal-studio');
    setReliefMultiplier(1.0);
    setPreviewTab('real3d');
    setSerialNumber('');
    setError(null);
    setAnalyzing(false);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetAll();
    }
    onOpenChange(nextOpen);
  };

  const handlePhotosChange = (next: UploadedAnglePhoto[]) => {
    setPhotos(next);
    setDraft(null);
    setBlueprint3d(null);
    setViewImages([]);
  };

  const handleAnalyze = async () => {
    if (photos.length === 0) return;
    setAnalyzing(true);
    setError(null);

    const requestImages = photos.map((p) => ({
      imageBase64: p.base64,
      mimeType: p.mimeType,
      viewAngle: p.viewAngle,
    }));

    try {
      const [vaultResult, reconResult] = await Promise.allSettled([
        fetch('/api/ai/vault-from-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: requestImages,
            notes: userNotes.trim() || undefined,
          }),
        }).then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            draft?: GeneratedVaultDraft;
            error?: string;
          };
          if (!res.ok || !data.draft) {
            throw new Error(data.error || 'Could not identify firearm details from these photos.');
          }
          return data.draft;
        }),
        fetch('/api/ai/image-to-3d', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: requestImages,
            detailPreset,
            notes: userNotes.trim() || undefined,
          }),
        }).then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            blueprint?: ImageTo3DBlueprint;
            model?: string;
            error?: string;
          };
          if (!res.ok || !data.blueprint) {
            throw new Error(data.error || '3D blueprint reconstruction failed.');
          }
          return {
            blueprint: data.blueprint,
            model: data.model || 'gemini-4-hydrogen',
          };
        }),
      ]);

      const reconData = reconResult.status === 'fulfilled' ? reconResult.value : null;
      let vaultDraft = vaultResult.status === 'fulfilled' ? vaultResult.value : null;

      if (!vaultDraft && reconData) {
        const bp = reconData.blueprint;
        const plat = PLATFORMS[bp.recommendedPlatformId];
        const fallbackEquipped = {} as Record<SlotCategory, string | null>;
        for (const slot of ALL_SLOTS) {
          fallbackEquipped[slot] = plat.defaultEquipped[slot] ?? null;
        }
        vaultDraft = {
          nickname: bp.title,
          manufacturer: bp.manufacturer,
          modelName: bp.modelName,
          caliber: bp.recommendedPlatformId === 'rimfire' ? '.22 LR' : '9mm Luger',
          condition: 'Excellent',
          status: 'stored',
          estimatedValue: 750,
          storageLocation: VAULT_LOCATIONS[0],
          notes: bp.summary,
          platformId: bp.recommendedPlatformId,
          globalFinish: bp.suggestedGlobalFinish,
          equipped: fallbackEquipped,
          slotFinishes: {},
          detectedSummary: bp.summary,
          confidence: bp.confidence,
        };
      }

      if (!vaultDraft) {
        const errMsg =
          vaultResult.status === 'rejected' && vaultResult.reason instanceof Error
            ? vaultResult.reason.message
            : 'Could not identify firearm or build 3D geometry from these photos.';
        throw new Error(errMsg);
      }

      const compressedViews = await compressViewImagesForStorage(photos, 760);
      setViewImages(compressedViews);
      setDraft(vaultDraft);
      setBlueprint3d(reconData?.blueprint ?? null);
      setModel3dUsed(reconData?.model ?? 'gemini-4-hydrogen');
      setPreviewTab(reconData ? 'real3d' : 'modular');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStore = async (openInStudio: boolean) => {
    if (!draft) return;
    const primaryIdx = blueprint3d?.primaryViewIndex ?? 0;
    const primaryRaw = photos[primaryIdx]?.dataUrl ?? photos[0]?.dataUrl ?? null;
    const thumbnail = primaryRaw ? await createCompressedThumbnail(primaryRaw) : null;
    const today = new Date().toISOString().slice(0, 10);

    const compressedViews =
      viewImages.length > 0 ? viewImages : await compressViewImagesForStorage(photos, 760);
    const reconSourceUrl =
      compressedViews[primaryIdx]?.dataUrl ?? thumbnail ?? compressedViews[0]?.dataUrl ?? null;

    const reconstructedModel: ActiveReconstructedModel | null =
      blueprint3d && reconSourceUrl
        ? {
            id: `recon-${Date.now().toString(36)}`,
            title: draft.nickname.trim() || blueprint3d.title,
            imageDataUrl: reconSourceUrl,
            viewImages: compressedViews,
            detailPreset,
            reliefMultiplier,
            blueprint: blueprint3d,
            modelUsed: model3dUsed,
            createdAt: new Date().toISOString(),
          }
        : null;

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
      reconstructedModel,
      platformId: draft.platformId,
      globalFinish: draft.globalFinish,
      equipped: draft.equipped,
      slotFinishes: draft.slotFinishes,
    });

    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Created ${saved.nickname} from ${Math.max(1, compressedViews.length)} photo${compressedViews.length === 1 ? '' : 's'}`,
      description: reconstructedModel
        ? `Stored in ${saved.storageLocation} with Multi-View Real 3D reconstruction.`
        : `Stored in ${saved.storageLocation} with matched 3D Studio configuration.`,
      tone: 'success',
    });

    handleClose(false);
    if (openInStudio) {
      onCreatedAndOpenStudio?.(saved);
    }
  };

  const primaryViewUrl =
    viewImages[blueprint3d?.primaryViewIndex ?? 0]?.dataUrl ??
    photos[blueprint3d?.primaryViewIndex ?? 0]?.dataUrl ??
    photos[0]?.dataUrl ??
    null;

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
                  Create Gun from Multi-Angle Photos
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Upload 1–4 angles of your firearm to reconstruct a dual-sided Real 3D model, match
                  parts, and store it in your Gun Vault.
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
            {!draft ? (
              <div className="space-y-4">
                <MultiAnglePhotoUploader
                  photos={photos}
                  onChange={handlePhotosChange}
                  onError={setError}
                  scanning={analyzing}
                  scanProgress={scan.progress}
                  scanStageLabel={scan.stageLabel}
                  helperText="Upload Primary Side + Opposite Side + Top / Front views (1–4 photos) to produce authentic dual-sided 3D Vault builds."
                />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      3D Sculpt Profile
                    </label>
                    <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
                      {(
                        [
                          { id: 'photoreal-studio', label: 'Photoreal 3D' },
                          { id: 'high-relief', label: 'High-Relief Sculpt' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={analyzing}
                          onClick={() => setDetailPreset(opt.id)}
                          className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            detailPreset === opt.id
                              ? 'bg-white text-[#111827] shadow-xs'
                              : 'text-[#64748B] hover:text-[#111827]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#111827]">
                      Optional Notes{' '}
                      <span className="font-normal text-[#64748B]">
                        (caliber, optic, or parts)
                      </span>
                    </label>
                    <input
                      type="text"
                      maxLength={280}
                      value={userNotes}
                      onChange={(e) => setUserNotes(e.target.value)}
                      placeholder="e.g. Compact 9mm with threaded barrel, red dot"
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>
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
                    disabled={photos.length === 0 || analyzing}
                    onClick={() => void handleAnalyze()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Building Real 3D ({photos.length} view{photos.length === 1 ? '' : 's'})...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        {photos.length > 1
                          ? `Analyze ${photos.length} Views & Build 3D`
                          : 'Analyze & Build Real 3D'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* Step 2: Review Extracted Vault Record + Multi-View Real 3D Reconstruction */
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Uploaded Multi-Angle Reference Strip */}
                  <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#111827]">
                        Reference Angles ({photos.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(null);
                          setBlueprint3d(null);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Edit Photos
                      </button>
                    </div>
                    {primaryViewUrl && (
                      <div className="flex h-32 w-full items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-1.5">
                        <img
                          src={primaryViewUrl}
                          alt={draft.nickname}
                          referrerPolicy="no-referrer"
                          className="max-h-full w-auto object-contain"
                        />
                      </div>
                    )}
                    {photos.length > 1 && (
                      <div className="mt-1.5 grid grid-cols-4 gap-1">
                        {photos.map((p) => (
                          <div
                            key={p.id}
                            className="h-10 overflow-hidden rounded border border-[#E5E7EB] bg-white p-0.5"
                            title={p.viewAngle}
                          >
                            <img
                              src={p.dataUrl}
                              alt={p.viewAngle}
                              className="h-full w-full object-contain"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[#475569]">
                      {draft.detectedSummary}
                    </p>
                  </div>

                  {/* Interactive Real 3D Photo Reconstruction / Modular Fallback */}
                  <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 rounded-md bg-[#E2E8F0]/70 p-0.5">
                        {blueprint3d && (
                          <button
                            type="button"
                            onClick={() => setPreviewTab('real3d')}
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                              previewTab === 'real3d'
                                ? 'bg-white text-[#4F46E5] shadow-xs'
                                : 'text-[#64748B] hover:text-[#111827]'
                            }`}
                          >
                            Real 3D Mesh
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewTab('modular')}
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            previewTab === 'modular' || !blueprint3d
                              ? 'bg-white text-[#111827] shadow-xs'
                              : 'text-[#64748B] hover:text-[#111827]'
                          }`}
                        >
                          Modular Match
                        </button>
                      </div>
                      <span className="font-mono text-[11px] font-medium text-[#4F46E5] tabular-nums">
                        {Math.round(draft.confidence * 100)}% · {PLATFORMS[draft.platformId].code}
                      </span>
                    </div>
                    {previewTab === 'real3d' && blueprint3d && primaryViewUrl ? (
                      <Reconstructed3DPreview
                        imageDataUrl={primaryViewUrl}
                        viewImages={viewImages}
                        blueprint={blueprint3d}
                        detailPreset={detailPreset}
                        reliefMultiplier={reliefMultiplier}
                        className="h-44 w-full"
                      />
                    ) : (
                      <Mini3DBuildPreview
                        platformId={draft.platformId}
                        equipped={draft.equipped}
                        globalFinish={draft.globalFinish}
                        slotFinishes={draft.slotFinishes}
                        caption={`${PLATFORMS[draft.platformId].code} · ${getFinishById(draft.globalFinish).shortName}`}
                        className="h-44 w-full"
                      />
                    )}
                    {previewTab === 'real3d' && blueprint3d ? (
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <label
                          htmlFor="vault-img-relief"
                          className="shrink-0 text-[10px] font-medium text-[#475569]"
                        >
                          3D Relief ({reliefMultiplier.toFixed(1)}x)
                        </label>
                        <input
                          id="vault-img-relief"
                          type="range"
                          min={0.6}
                          max={1.6}
                          step={0.1}
                          value={reliefMultiplier}
                          onChange={(e) => setReliefMultiplier(Number(e.target.value))}
                          className="h-1.5 flex-1 cursor-pointer accent-[#4F46E5]"
                        />
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] text-[#64748B]">
                        Updates live as you change platform or primary finish below.
                      </p>
                    )}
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
