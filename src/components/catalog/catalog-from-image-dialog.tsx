import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Box,
  Check,
  ExternalLink,
  Layers,
  Loader2,
  PackagePlus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { FINISH_LIST } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import {
  DEFAULT_VARIANT_BY_SLOT,
  MAX_MODEL_DATA_URL_LENGTH,
  VALID_VARIANTS_BY_SLOT,
} from '../../lib/catalog/import-catalog';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import {
  ALL_SLOTS,
  SLOT_LABELS,
  type CatalogComponent,
  type GeometryVariant,
  type SlotCategory,
} from '../../types/component';
import type { ImageTo3DBlueprint, ReconstructedViewImage } from '../../types/image-to-3d';
import type { FinishId, PlatformId } from '../../types/platform';
import {
  buildReconstructed3DModel,
  exportGroupToGlbDataUrl,
} from '../three/image-to-3d-builder';
import { Mini3DBuildPreview } from '../three/mini-3d-preview';
import { Reconstructed3DPreview } from '../three/reconstructed-3d-preview';
import {
  compressViewImagesForStorage,
  MultiAnglePhotoUploader,
  type UploadedAnglePhoto,
} from '../ui/multi-angle-photo-uploader';
import { useScanProgress, type ScanStage } from '../ui/photo-laser-scan-overlay';

const CATALOG_SCAN_STAGES: ScanStage[] = [
  { threshold: 0, label: 'Scanning multi-angle silhouettes...' },
  { threshold: 25, label: 'Isolating modular slots & geometry...' },
  { threshold: 56, label: 'Sculpting PBR finish & 3D mesh...' },
  { threshold: 82, label: 'Generating catalog specs...' },
];

interface CatalogFromImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function slugifyFileName(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'custom-component';
}

export const CatalogFromImageDialog: React.FC<CatalogFromImageDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const navigate = useNavigate();
  const importComponents = useCatalogStore((s) => s.importComponents);
  const platformId = useCustomizationStore((s) => s.platformId);
  const setPlatform = useCustomizationStore((s) => s.setPlatform);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const clearReconstructedModel = useViewportStore((s) => s.clearReconstructedModel);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [mode, setMode] = useState<'breakdown' | 'single'>('breakdown');
  const [photos, setPhotos] = useState<UploadedAnglePhoto[]>([]);
  const [viewImages, setViewImages] = useState<ReconstructedViewImage[]>([]);
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<string | null>(null);
  const [generated, setGenerated] = useState<CatalogComponent[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewCompId, setPreviewCompId] = useState<string | null>(null);
  const [singleRecon, setSingleRecon] = useState<{
    blueprint: ImageTo3DBlueprint;
    imageDataUrl: string;
    viewImages: ReconstructedViewImage[];
  } | null>(null);
  const [previewTab, setPreviewTab] = useState<'real3d' | 'mounted'>('mounted');
  const scan = useScanProgress(generating, CATALOG_SCAN_STAGES);

  const resetAll = () => {
    setPhotos([]);
    setViewImages([]);
    setNotes('');
    setSummary(null);
    setGenerated([]);
    setSelectedIds(new Set());
    setPreviewCompId(null);
    setSingleRecon(null);
    setPreviewTab('mounted');
    setError(null);
    setGenerating(false);
    setImporting(false);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetAll();
    onOpenChange(nextOpen);
  };

  const handlePhotosChange = (next: UploadedAnglePhoto[]) => {
    setPhotos(next);
    setGenerated([]);
    setSummary(null);
    setViewImages([]);
    setSingleRecon(null);
  };

  const handleGenerate = async () => {
    if (photos.length === 0) return;
    setGenerating(true);
    setError(null);

    const requestImages = photos.map((p) => ({
      imageBase64: p.base64,
      mimeType: p.mimeType,
      viewAngle: p.viewAngle,
    }));

    try {
      const catalogPromise = fetch('/api/ai/catalog-from-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: requestImages,
          mode,
          notes: notes.trim() || undefined,
        }),
      }).then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          summary?: string;
          components?: CatalogComponent[];
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.components) || data.components.length === 0) {
          throw new Error(data.error || 'Could not extract components from these photos.');
        }
        return data;
      });

      const reconPromise =
        mode === 'single'
          ? fetch('/api/ai/image-to-3d', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                images: requestImages,
                detailPreset: 'photoreal-studio',
                notes: notes.trim() || undefined,
              }),
            }).then(async (res) => {
              const data = (await res.json().catch(() => ({}))) as {
                blueprint?: ImageTo3DBlueprint;
                error?: string;
              };
              if (!res.ok || !data.blueprint) {
                throw new Error(data.error || '3D mesh reconstruction failed.');
              }
              return data.blueprint;
            })
          : Promise.resolve(null);

      const [catalogResult, reconResult] = await Promise.allSettled([
        catalogPromise,
        reconPromise,
      ]);

      if (catalogResult.status === 'rejected') {
        throw catalogResult.reason instanceof Error
          ? catalogResult.reason
          : new Error('Component generation failed.');
      }

      const data = catalogResult.value;
      const components = data.components ?? [];
      const compressedViews = await compressViewImagesForStorage(
        photos,
        mode === 'single' ? 560 : 480
      );

      let nextSingleRecon: {
        blueprint: ImageTo3DBlueprint;
        imageDataUrl: string;
        viewImages: ReconstructedViewImage[];
      } | null = null;
      let finalComponents = components;

      if (mode === 'single' && reconResult.status === 'fulfilled' && reconResult.value) {
        const reconBlueprint = reconResult.value;
        const pIdx =
          typeof reconBlueprint.primaryViewIndex === 'number' &&
          reconBlueprint.primaryViewIndex >= 0 &&
          reconBlueprint.primaryViewIndex < compressedViews.length
            ? reconBlueprint.primaryViewIndex
            : 0;
        const primaryUrl = compressedViews[pIdx]?.dataUrl ?? photos[0].dataUrl;
        nextSingleRecon = {
          blueprint: reconBlueprint,
          imageDataUrl: primaryUrl,
          viewImages: compressedViews,
        };

        let builtModel: Awaited<ReturnType<typeof buildReconstructed3DModel>> | null = null;
        try {
          builtModel = await buildReconstructed3DModel({
            imageDataUrl: primaryUrl,
            viewImages: compressedViews,
            blueprint: reconBlueprint,
            detailPreset: 'photoreal-studio',
            compactAsset: true,
          });
          const glbDataUrl = await exportGroupToGlbDataUrl(builtModel.root);
          if (glbDataUrl.length <= MAX_MODEL_DATA_URL_LENGTH) {
            finalComponents = components.map((comp) => ({
              ...comp,
              modelDataUrl: glbDataUrl,
              modelFileName: `${slugifyFileName(comp.name)}.glb`,
            }));
          }
        } catch {
          // If .GLB baking fails, still save the catalog spec cleanly with parametric slot geometry
        } finally {
          builtModel?.dispose();
        }
      }

      setViewImages(compressedViews);
      setSingleRecon(nextSingleRecon);
      setPreviewTab(nextSingleRecon ? 'real3d' : 'mounted');
      setSummary(data.summary ?? null);
      setGenerated(finalComponents);
      setSelectedIds(new Set(finalComponents.map((c) => c.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Component generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateComponent = (id: string, patch: Partial<CatalogComponent>) => {
    setGenerated((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextCat = patch.category ?? item.category;
        const nextVariant =
          patch.category && patch.category !== item.category
            ? DEFAULT_VARIANT_BY_SLOT[patch.category]
            : (patch.geometryVariant ?? item.geometryVariant);
        return {
          ...item,
          ...patch,
          category: nextCat,
          geometryVariant: nextVariant,
        };
      })
    );
  };

  const handleImport = async (equipInStudio: boolean) => {
    const chosen = generated.filter((c) => selectedIds.has(c.id));
    if (chosen.length === 0) return;

    setImporting(true);
    try {
      const count = await importComponents(chosen);
      pushToast({
        title: `Generated ${count} catalog component${count === 1 ? '' : 's'}`,
        description: equipInStudio
          ? 'Added to your catalog and equipped in the 3D Studio.'
          : 'Saved to your Catalog and available immediately in 3D Studio & Smart Match.',
        tone: 'success',
      });

      if (equipInStudio) {
        clearReconstructedModel();
        const first = chosen[0];
        if (first && !first.compatiblePlatforms.includes(platformId)) {
          const nextPlat = first.compatiblePlatforms[0];
          if (nextPlat) setPlatform(nextPlat);
        }
        // Equip each distinct slot extracted from the image
        const seenSlots = new Set<SlotCategory>();
        for (const comp of chosen) {
          if (!seenSlots.has(comp.category)) {
            equipComponent(comp.id);
            seenSlots.add(comp.category);
          }
        }
        if (first) {
          selectSlot(first.category, first.id);
        }
        handleClose(false);
        navigate('/');
        return;
      }

      handleClose(false);
    } finally {
      setImporting(false);
    }
  };

  const selectedCount = generated.filter((c) => selectedIds.has(c.id)).length;

  return (
    <Dialog.Root open={open} onOpenChange={handleClose}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[95vw] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl focus:outline-none">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <Dialog.Title className="text-sm font-semibold text-[#111827]">
                  Generate Catalog Components from Image
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Upload 1 to 4 angle photos of a part or complete firearm to extract modular 3D
                  catalog components automatically.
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
            {generated.length === 0 ? (
              <div className="space-y-4">
                {/* Extraction Mode Switch */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#111827]">Extraction Mode</span>
                  <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => setMode('breakdown')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        mode === 'breakdown'
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Multi-Part Breakdown
                    </button>
                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => setMode('single')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        mode === 'single'
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Single Component (+ Real 3D .GLB)
                    </button>
                  </div>
                </div>

                {/* Multi-Angle Photo Uploader */}
                <MultiAnglePhotoUploader
                  photos={photos}
                  onChange={handlePhotosChange}
                  onError={setError}
                  scanning={generating}
                  scanProgress={scan.progress}
                  scanStageLabel={scan.stageLabel}
                  helperText={
                    mode === 'breakdown'
                      ? 'Add left/right/top angles of a full firearm to extract Slide, Barrel, Optic, Muzzle, Trigger, Magazine & Frame accurately'
                      : 'Add Primary Side + Opposite Side + Top/3-4 angles to generate specs AND sculpt a real dual-sided .GLB 3D mesh'
                  }
                />

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">
                    Optional Product Context{' '}
                    <span className="font-normal text-[#64748B]">
                      (brand, material, or target platform)
                    </span>
                  </label>
                  <input
                    type="text"
                    maxLength={280}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Billet aluminum compensator and fluted gold barrel for TP-19 Compact"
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
                    disabled={photos.length === 0 || generating}
                    onClick={() => void handleGenerate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Generating Components...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Generate from {photos.length || 1} Angle{photos.length === 1 ? '' : 's'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* Step 2: Review & Edit Generated Catalog Components with Live 3D Preview */
              <div className="space-y-4">
                {(() => {
                  const activePreview =
                    generated.find((g) => g.id === previewCompId) ?? generated[0];
                  const previewPlatform: PlatformId =
                    activePreview?.compatiblePlatforms[0] ?? 'compact';
                  const baseDefaults = PLATFORMS[previewPlatform].defaultEquipped;
                  const previewEquipped = {} as Record<SlotCategory, string | null>;
                  for (const slot of ALL_SLOTS) {
                    previewEquipped[slot] = baseDefaults[slot] ?? null;
                  }
                  const variantOverrides: Partial<Record<SlotCategory, GeometryVariant>> = {};
                  const slotFinishes: Partial<Record<SlotCategory, FinishId>> = {};
                  for (const item of generated) {
                    if (selectedIds.has(item.id) || item.id === activePreview?.id) {
                      variantOverrides[item.category] = item.geometryVariant;
                      slotFinishes[item.category] = item.defaultFinish;
                    }
                  }
                  return (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[220px_1fr]">
                      <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-[#111827]">
                            Source Views ({viewImages.length || photos.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setGenerated([]);
                              setSummary(null);
                              setPreviewCompId(null);
                              setSingleRecon(null);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] hover:underline"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Reset
                          </button>
                        </div>
                        {photos[0]?.dataUrl && (
                          <img
                            src={photos[0].dataUrl}
                            alt="Analyzed primary reference"
                            referrerPolicy="no-referrer"
                            className="h-32 w-full rounded-lg border border-[#E5E7EB] bg-white object-contain p-1.5"
                          />
                        )}
                        {viewImages.length > 1 && (
                          <div className="mt-1.5 grid grid-cols-4 gap-1">
                            {viewImages.map((v, i) => (
                              <img
                                key={i}
                                src={v.dataUrl}
                                alt={v.label ?? v.viewAngle}
                                className="h-10 w-full rounded border border-[#E5E7EB] bg-white object-contain p-0.5"
                              />
                            ))}
                          </div>
                        )}
                        <p className="mt-2 text-[11px] font-semibold text-[#111827]">
                          {generated.length} Component{generated.length === 1 ? '' : 's'} Extracted
                        </p>
                        {generated[0]?.modelDataUrl && (
                          <span className="mt-1 inline-flex w-fit items-center gap-1 rounded bg-[#EEF2FF] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5]">
                            <Box className="h-3 w-3" />
                            Real 3D .GLB Attached
                          </span>
                        )}
                        {summary && (
                          <p className="mt-1 line-clamp-3 text-[11px] leading-snug text-[#64748B]">
                            {summary}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#111827]">
                            Live 3D Component Preview
                          </span>
                          {singleRecon ? (
                            <div className="flex items-center gap-1 rounded-md bg-white p-0.5 ring-1 ring-[#E5E7EB]">
                              <button
                                type="button"
                                onClick={() => setPreviewTab('real3d')}
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  previewTab === 'real3d'
                                    ? 'bg-[#4F46E5] text-white'
                                    : 'text-[#64748B] hover:text-[#111827]'
                                }`}
                              >
                                Real 3D Mesh (.GLB)
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewTab('mounted')}
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  previewTab === 'mounted'
                                    ? 'bg-[#4F46E5] text-white'
                                    : 'text-[#64748B] hover:text-[#111827]'
                                }`}
                              >
                                Mounted on Pistol
                              </button>
                            </div>
                          ) : (
                            activePreview && (
                              <span className="font-mono text-[10px] font-medium text-[#4F46E5]">
                                Focusing: {SLOT_LABELS[activePreview.category].short} ·{' '}
                                {activePreview.name.slice(0, 26)}
                              </span>
                            )
                          )}
                        </div>
                        {singleRecon && previewTab === 'real3d' ? (
                          <Reconstructed3DPreview
                            imageDataUrl={singleRecon.imageDataUrl}
                            viewImages={singleRecon.viewImages}
                            blueprint={singleRecon.blueprint}
                            detailPreset="photoreal-studio"
                            className="h-44 w-full"
                          />
                        ) : (
                          <Mini3DBuildPreview
                            platformId={previewPlatform}
                            equipped={previewEquipped}
                            globalFinish="black-nitride"
                            slotFinishes={slotFinishes}
                            variantOverrides={variantOverrides}
                            highlightSlot={activePreview?.category ?? null}
                            caption={
                              activePreview
                                ? `${SLOT_LABELS[activePreview.category].short} · ${activePreview.geometryVariant}`
                                : undefined
                            }
                            className="h-44 w-full"
                          />
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-medium text-[#64748B]">Inspect part:</span>
                          {generated.map((item) => {
                            const focused = activePreview?.id === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => setPreviewCompId(item.id)}
                                className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                  focused
                                    ? 'border-[#6366F1] bg-[#4F46E5] text-white'
                                    : 'border-[#E5E7EB] bg-white text-[#475569] hover:border-[#CBD5E1]'
                                }`}
                              >
                                {SLOT_LABELS[item.category].short}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-3">
                  {generated.map((comp) => {
                    const checked = selectedIds.has(comp.id);
                    return (
                      <div
                        key={comp.id}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          checked
                            ? 'border-[#C7D2FE] bg-white'
                            : 'border-[#E5E7EB] bg-[#F8FAFC]/70 opacity-65'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            onClick={() => toggleSelect(comp.id)}
                            aria-label={`Select ${comp.name}`}
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                              checked
                                ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                                : 'border-[#CBD5E1] bg-white'
                            }`}
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </button>

                          <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-6">
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-medium text-[#64748B]">
                                Component Name
                              </label>
                              <input
                                type="text"
                                value={comp.name}
                                onChange={(e) => updateComponent(comp.id, { name: e.target.value })}
                                className="mt-0.5 w-full rounded-md border border-[#E5E7EB] px-2 py-1 text-xs font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-medium text-[#64748B]">
                                Slot
                              </label>
                              <select
                                value={comp.category}
                                onChange={(e) =>
                                  updateComponent(comp.id, {
                                    category: e.target.value as SlotCategory,
                                  })
                                }
                                className="mt-0.5 w-full rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-xs text-[#111827]"
                              >
                                {ALL_SLOTS.map((slot) => (
                                  <option key={slot} value={slot}>
                                    {SLOT_LABELS[slot].short}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] font-medium text-[#64748B]">
                                Finish
                              </label>
                              <select
                                value={comp.defaultFinish}
                                onChange={(e) =>
                                  updateComponent(comp.id, {
                                    defaultFinish: e.target.value as FinishId,
                                  })
                                }
                                className="mt-0.5 w-full rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-xs text-[#111827]"
                              >
                                {FINISH_LIST.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.shortName}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] font-medium text-[#64748B]">
                                Price ($)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={50000}
                                value={comp.price}
                                onChange={(e) =>
                                  updateComponent(comp.id, {
                                    price: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="mt-0.5 w-full rounded-md border border-[#E5E7EB] px-2 py-1 font-mono text-xs text-[#111827] tabular-nums"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-medium text-[#64748B]">
                                3D Shape
                              </label>
                              <select
                                value={comp.geometryVariant}
                                onChange={(e) =>
                                  updateComponent(comp.id, {
                                    geometryVariant: e.target.value as GeometryVariant,
                                  })
                                }
                                className="mt-0.5 w-full rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-[#111827]"
                              >
                                {VALID_VARIANTS_BY_SLOT[comp.category].map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="sm:col-span-6">
                              <p className="text-[11px] text-[#64748B]">
                                <span className="font-mono text-[#475569]">{comp.sku}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{comp.material}</span>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono tabular-nums">{comp.weightOz} oz</span>
                                <span aria-hidden="true"> · </span>
                                <span>{comp.description}</span>
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-4">
                  <span className="text-xs text-[#64748B] tabular-nums">
                    {selectedCount} of {generated.length} selected
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleClose(false)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={selectedCount === 0 || importing}
                      onClick={() => void handleImport(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#4F46E5] bg-white px-4 py-2 text-xs font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF] disabled:opacity-50"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      {importing ? 'Saving...' : `Add ${selectedCount} to Catalog`}
                    </button>
                    <button
                      type="button"
                      disabled={selectedCount === 0 || importing}
                      onClick={() => void handleImport(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Add &amp; Equip in 3D Studio
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
