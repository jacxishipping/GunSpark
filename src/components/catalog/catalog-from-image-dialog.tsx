import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Check,
  ExternalLink,
  ImagePlus,
  Layers,
  Loader2,
  PackagePlus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { FINISH_LIST } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { DEFAULT_VARIANT_BY_SLOT, VALID_VARIANTS_BY_SLOT } from '../../lib/catalog/import-catalog';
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
import type { FinishId, PlatformId } from '../../types/platform';
import { Mini3DBuildPreview } from '../three/mini-3d-preview';

interface CatalogFromImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'breakdown' | 'single'>('breakdown');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [notes, setNotes] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<string | null>(null);
  const [generated, setGenerated] = useState<CatalogComponent[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewCompId, setPreviewCompId] = useState<string | null>(null);

  const resetAll = () => {
    setPreviewDataUrl(null);
    setImageBase64(null);
    setNotes('');
    setSummary(null);
    setGenerated([]);
    setSelectedIds(new Set());
    setPreviewCompId(null);
    setError(null);
    setGenerating(false);
    setImporting(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetAll();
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
      setGenerated([]);
      setSummary(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const handleGenerate = async () => {
    if (!imageBase64) return;
    setGenerating(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/catalog-from-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType,
          mode,
          notes: notes.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        summary?: string;
        components?: CatalogComponent[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.components) || data.components.length === 0) {
        throw new Error(data.error || 'Could not extract components from this image.');
      }
      setSummary(data.summary ?? null);
      setGenerated(data.components);
      setSelectedIds(new Set(data.components.map((c) => c.id)));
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
                  Upload a single part photo or a complete firearm photo to extract modular 3D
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

            {generated.length === 0 ? (
              <div className="space-y-4">
                {/* Extraction Mode Switch */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#111827]">Extraction Mode</span>
                  <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
                    <button
                      type="button"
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
                      onClick={() => setMode('single')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        mode === 'single'
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Single Component Photo
                    </button>
                  </div>
                </div>

                {/* Dropzone */}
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
                        alt="Uploaded part or build reference"
                        referrerPolicy="no-referrer"
                        className="max-h-56 w-auto rounded-lg border border-[#E5E7EB] bg-white object-contain p-1.5"
                      />
                      <span className="text-xs font-medium text-[#4F46E5]">
                        Click or drop another image to replace
                      </span>
                    </div>
                  ) : (
                    <>
                      <ImagePlus className="h-8 w-8 text-[#6366F1]" />
                      <p className="mt-2.5 text-sm font-semibold text-[#111827]">
                        Drop a component or full-build photo here, or click to browse
                      </p>
                      <p className="mt-1 text-xs text-[#64748B]">
                        {mode === 'breakdown'
                          ? 'Extracts Slide, Barrel, Optic, Muzzle, Trigger, Magazine, Frame & Accessories in one pass'
                          : 'Generates a single detailed part card with specs, material, finish, and 3D shape'}
                      </p>
                    </>
                  )}
                </div>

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
                    disabled={!imageBase64 || generating}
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
                        Generate Components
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
                            Source Image
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setGenerated([]);
                              setSummary(null);
                              setPreviewCompId(null);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] hover:underline"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Reset
                          </button>
                        </div>
                        {previewDataUrl && (
                          <img
                            src={previewDataUrl}
                            alt="Analyzed source photo"
                            referrerPolicy="no-referrer"
                            className="h-36 w-full rounded-lg border border-[#E5E7EB] bg-white object-contain p-1.5"
                          />
                        )}
                        <p className="mt-2 text-[11px] font-semibold text-[#111827]">
                          {generated.length} Component{generated.length === 1 ? '' : 's'} Extracted
                        </p>
                        {summary && (
                          <p className="mt-0.5 line-clamp-3 text-[11px] leading-snug text-[#64748B]">
                            {summary}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#111827]">
                            Live 3D Component Preview
                          </span>
                          {activePreview && (
                            <span className="font-mono text-[10px] font-medium text-[#4F46E5]">
                              Focusing: {SLOT_LABELS[activePreview.category].short} ·{' '}
                              {activePreview.name.slice(0, 26)}
                            </span>
                          )}
                        </div>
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
