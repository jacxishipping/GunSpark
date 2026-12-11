import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Box,
  Check,
  Download,
  ExternalLink,
  FileJson2,
  FileSpreadsheet,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { VisualAnalysisDialog } from '../studio/visual-analysis-dialog';
import { CatalogFromImageDialog } from './catalog-from-image-dialog';
import { FINISH_LIST } from '../../lib/catalog/finishes';
import {
  DEFAULT_VARIANT_BY_SLOT,
  generateSampleCatalogCsv,
  generateSampleCatalogJson,
  parseCatalogCsv,
  parseCatalogJson,
  VALID_VARIANTS_BY_SLOT,
  validateAndEncodeModelFile,
} from '../../lib/catalog/import-catalog';
import { PLATFORM_LIST } from '../../lib/catalog/platforms';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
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

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const CatalogManagerPage: React.FC = () => {
  const navigate = useNavigate();
  const customComponents = useCatalogStore((s) => s.customComponents);
  const importComponents = useCatalogStore((s) => s.importComponents);
  const attachModelToComponent = useCatalogStore((s) => s.attachModelToComponent);
  const deleteComponent = useCatalogStore((s) => s.deleteComponent);

  const platformId = useCustomizationStore((s) => s.platformId);
  const setPlatform = useCustomizationStore((s) => s.setPlatform);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const selectSlot = useViewportStore((s) => s.selectSlot);

  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  // Bulk CSV/JSON staging state
  const [stagedItems, setStagedItems] = useState<CatalogComponent[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [stagedFileName, setStagedFileName] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [imageGenOpen, setImageGenOpen] = useState(false);
  const bulkInputRef = useRef<HTMLInputElement | null>(null);

  // Single custom item form state
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState<SlotCategory>('BARREL');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(['compact', 'fullsize']);
  const [price, setPrice] = useState('189');
  const [weightOz, setWeightOz] = useState('3.4');
  const [material, setMaterial] = useState('416R Stainless Steel');
  const [defaultFinish, setDefaultFinish] = useState<FinishId>('black-nitride');
  const [geometryVariant, setGeometryVariant] = useState<GeometryVariant>(
    DEFAULT_VARIANT_BY_SLOT.BARREL
  );
  const [description, setDescription] = useState('');
  const [modelFile, setModelFile] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingSingle, setSubmittingSingle] = useState(false);
  const singleModelInputRef = useRef<HTMLInputElement | null>(null);

  // Row model attachment ref
  const [attachingTargetId, setAttachingTargetId] = useState<string | null>(null);
  const rowModelInputRef = useRef<HTMLInputElement | null>(null);

  // Search filter for uploaded items
  const [filterQuery, setFilterQuery] = useState('');

  const filteredCustom = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return customComponents;
    return customComponents.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.sku.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.material.toLowerCase().includes(q)
    );
  }, [customComponents, filterQuery]);

  const handleBulkFile = async (file: File) => {
    setParseErrors([]);
    setStagedItems([]);
    setStagedFileName(file.name);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.json')) {
      setParseErrors(['Please upload a .csv or .json catalog file.']);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setParseErrors(['Spreadsheet file exceeds 2 MB. Split into batches of up to 100 products.']);
      return;
    }

    const text = await file.text();
    const res = lower.endsWith('.json') ? parseCatalogJson(text) : parseCatalogCsv(text);
    setStagedItems(res.items);
    setParseErrors(res.errors);
  };

  const handleConfirmBulkImport = async () => {
    if (stagedItems.length === 0) return;
    setImporting(true);
    try {
      const count = await importComponents(stagedItems);
      pushToast({
        title: `Imported ${count} catalog item${count === 1 ? '' : 's'}`,
        description: 'Available immediately in the 3D Studio and Smart Match.',
        tone: 'success',
      });
      setStagedItems([]);
      setParseErrors([]);
      setStagedFileName(null);
      if (bulkInputRef.current) bulkInputRef.current.value = '';
    } finally {
      setImporting(false);
    }
  };

  const togglePlatformChoice = (pid: PlatformId) => {
    setSelectedPlatforms((prev) => {
      if (prev.includes(pid)) {
        return prev.length > 1 ? prev.filter((p) => p !== pid) : prev;
      }
      return [...prev, pid];
    });
  };

  const handleCategoryChange = (nextCat: SlotCategory) => {
    setCategory(nextCat);
    setGeometryVariant(DEFAULT_VARIANT_BY_SLOT[nextCat]);
  };

  const handleSingleModelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    const res = await validateAndEncodeModelFile(file);
    e.target.value = '';
    if (res.error || !res.dataUrl || !res.fileName) {
      setFormError(res.error || 'Could not validate 3D model file.');
      return;
    }
    setModelFile({ dataUrl: res.dataUrl, fileName: res.fileName });
  };

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setFormError('Enter a product name (at least 2 characters).');
      return;
    }

    const parsedPrice = Number(price);
    const parsedWeight = Number(weightOz);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 50000) {
      setFormError('Enter a valid MSRP between $0 and $50,000.');
      return;
    }
    if (!Number.isFinite(parsedWeight) || parsedWeight < 0.1 || parsedWeight > 60) {
      setFormError('Enter a valid weight between 0.1 and 60 oz.');
      return;
    }

    const safeSlug = trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);

    const newItem: CatalogComponent = {
      id: `custom-${safeSlug || 'part'}-${Date.now().toString(36)}`,
      sku: sku.trim() || `CUST-${category.slice(0, 2)}-${Math.floor(100 + Math.random() * 900)}`,
      name: trimmedName.slice(0, 80),
      category,
      compatiblePlatforms: selectedPlatforms,
      description:
        description.trim().slice(0, 260) ||
        `Custom ${SLOT_LABELS[category].label.toLowerCase()} added via Catalog Manager.`,
      material: material.trim().slice(0, 80) || '6061-T6 Billet Aluminum',
      defaultFinish,
      price: Math.round(parsedPrice),
      weightOz: Number(parsedWeight.toFixed(1)),
      geometryVariant,
      modifiers: {
        recoilControlDelta: 3,
        virtualAccuracyDelta: 4,
        ergonomicsNote: modelFile ? 'Custom 3D GLB geometry attached' : 'Custom catalog item',
      },
      isCustom: true,
      modelDataUrl: modelFile?.dataUrl ?? null,
      modelFileName: modelFile?.fileName ?? null,
    };

    setSubmittingSingle(true);
    try {
      await importComponents([newItem]);
      pushToast({
        title: `Added ${newItem.name}`,
        description: modelFile
          ? `3D model (${modelFile.fileName}) attached and ready in Studio.`
          : 'Added to your component catalog.',
        tone: 'success',
      });
      setName('');
      setSku('');
      setDescription('');
      setModelFile(null);
    } finally {
      setSubmittingSingle(false);
    }
  };

  const handleRowModelSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = attachingTargetId;
    e.target.value = '';
    setAttachingTargetId(null);
    if (!file || !targetId) return;

    const res = await validateAndEncodeModelFile(file);
    if (res.error || !res.dataUrl || !res.fileName) {
      pushToast({
        title: '3D model rejected',
        description: res.error || 'Please upload a valid .glb or embedded .gltf file under 4 MB.',
        tone: 'error',
      });
      return;
    }

    await attachModelToComponent(targetId, res.dataUrl, res.fileName);
    pushToast({
      title: '3D model attached',
      description: `${res.fileName} will now render inside the 3D Studio viewport.`,
      tone: 'success',
    });
  };

  const handleOpenInStudio = (comp: CatalogComponent) => {
    if (!comp.compatiblePlatforms.includes(platformId)) {
      const targetPlat = comp.compatiblePlatforms[0];
      if (targetPlat) setPlatform(targetPlat);
    }
    equipComponent(comp.id);
    selectSlot(comp.category, comp.id);
    pushToast({
      title: `Equipped ${comp.name}`,
      description: 'Opened in the 3D Studio viewport.',
      tone: 'success',
    });
    navigate('/');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Catalog Manager</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Upload your own products via CSV or JSON, or attach custom 3D `.glb` / `.gltf` models to inspect in the Studio and rank in Smart Match.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImageGenOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#4338CA]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate from Image
          </button>
          <button
            type="button"
            onClick={() => setAnalysisOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3.5 py-2 text-xs font-medium text-[#4F46E5] whitespace-nowrap transition-colors hover:bg-[#E0E7FF]"
          >
            <FileJson2 className="h-3.5 w-3.5" />
            Analysis JSON
          </button>
          <button
            type="button"
            onClick={() =>
              downloadTextFile('true-precision-catalog-template.csv', generateSampleCatalogCsv(), 'text/csv')
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5 text-[#64748B]" />
            CSV Template
          </button>
          <button
            type="button"
            onClick={() =>
              downloadTextFile(
                'true-precision-catalog-template.json',
                generateSampleCatalogJson(),
                'application/json'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5 text-[#64748B]" />
            JSON Template
          </button>
        </div>
      </div>

      {/* Two-column Upload & Manual Creation Row */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Column 1: Bulk CSV / JSON Importer */}
        <section className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#6366F1]" />
            <h2 className="text-sm font-semibold text-[#111827]">Bulk Upload (CSV or JSON)</h2>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">
            Import up to 100 products at once. Required columns: <span className="font-mono text-[#111827]">name</span> and{' '}
            <span className="font-mono text-[#111827]">category</span> (BARREL, SLIDE, OPTIC, MUZZLE, RAIL, MAG, TRIGGER, FRAME, ACCESSORY).
          </p>

          <input
            ref={bulkInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleBulkFile(file);
            }}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleBulkFile(file);
            }}
            onClick={() => bulkInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                bulkInputRef.current?.click();
              }
            }}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
              isDraggingFile
                ? 'border-[#6366F1] bg-[#EEF2FF]/60'
                : 'border-[#E5E7EB] bg-[#F8FAFC] hover:border-[#CBD5E1]'
            }`}
          >
            <Upload className="h-6 w-6 text-[#6366F1]" />
            <p className="mt-2 text-xs font-semibold text-[#111827]">
              Drop your .csv or .json catalog here, or click to browse
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">
              {stagedFileName
                ? `Selected: ${stagedFileName}`
                : 'Supports CSV spreadsheets, JSON product arrays, and visual_object_analysis JSON records'}
            </p>
          </div>

          {parseErrors.length > 0 && (
            <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                Validation notices ({parseErrors.length})
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px]">
                {parseErrors.slice(0, 5).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {stagedItems.length > 0 && (
            <div className="mt-4 flex-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111827] tabular-nums">
                  Ready to import: {stagedItems.length} product{stagedItems.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleConfirmBulkImport()}
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  {importing ? 'Importing...' : `Import ${stagedItems.length} Items`}
                </button>
              </div>
              <div className="studio-scroll mt-3 max-h-44 space-y-1.5 overflow-y-auto">
                {stagedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[#111827]">{item.name}</span>
                      <span className="ml-2 text-[11px] text-[#64748B]">
                        {item.category} · {item.sku}
                      </span>
                    </div>
                    <span className="font-mono text-[#111827] tabular-nums">
                      {formatCurrency(item.price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Column 2: Add Single Product + 3D Model (.glb/.gltf) */}
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#6366F1]" />
              <h2 className="text-sm font-semibold text-[#111827]">
                Add Custom Component &amp; 3D Model
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setImageGenOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#E0E7FF]"
            >
              <Sparkles className="h-3 w-3" />
              Auto-Fill from Image
            </button>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">
            Create an individual catalog part manually, generate parts from a photo, or attach a `.glb` / `.gltf` mesh (up to 4 MB).
          </p>

          <form onSubmit={(e) => void handleCreateSingle(e)} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#111827]">Product Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={80}
                  placeholder="e.g. Carbon Fluted Match Barrel"
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#111827]">SKU (optional)</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  maxLength={40}
                  placeholder="MY-BR-101"
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-medium text-[#111827]">Slot Category</label>
                <select
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value as SlotCategory)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  {ALL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {SLOT_LABELS[slot].short}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#111827]">Base Finish</label>
                <select
                  value={defaultFinish}
                  onChange={(e) => setDefaultFinish(e.target.value as FinishId)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  {FINISH_LIST.map((fin) => (
                    <option key={fin.id} value={fin.id}>
                      {fin.shortName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#111827]">MSRP ($)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#111827]">Weight (oz)</label>
                <input
                  type="number"
                  min={0.1}
                  max={60}
                  step={0.1}
                  value={weightOz}
                  onChange={(e) => setWeightOz(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-[#111827]">Material</label>
                <input
                  type="text"
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                  maxLength={80}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#111827]">
                  Default 3D Shape (if no .GLB)
                </label>
                <select
                  value={geometryVariant}
                  onChange={(e) => setGeometryVariant(e.target.value as GeometryVariant)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  {VALID_VARIANTS_BY_SLOT[category].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#111827]">Compatible Platforms</label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PLATFORM_LIST.map((plat) => {
                  const active = selectedPlatforms.includes(plat.id);
                  return (
                    <button
                      key={plat.id}
                      type="button"
                      onClick={() => togglePlatformChoice(plat.id)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                          : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      {plat.code} · {plat.familyLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#111827]">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={260}
                placeholder="Concise visual & material overview (used by Smart Match)"
                className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <input
                  ref={singleModelInputRef}
                  type="file"
                  accept=".glb,.gltf"
                  onChange={(e) => void handleSingleModelUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => singleModelInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9]"
                >
                  <Box className="h-3.5 w-3.5 text-[#6366F1]" />
                  {modelFile ? modelFile.fileName : 'Attach 3D .GLB / .GLTF'}
                </button>
                {modelFile && (
                  <button
                    type="button"
                    onClick={() => setModelFile(null)}
                    className="text-[11px] text-[#64748B] underline hover:text-[#111827]"
                  >
                    Remove
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={submittingSingle}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                {submittingSingle ? 'Adding...' : 'Add to Catalog'}
              </button>
            </div>

            {formError && (
              <p className="text-xs text-[#DC2626]">{formError}</p>
            )}
          </form>
        </section>
      </div>

      {/* Uploaded Custom Catalog Table */}
      <section className="mt-8 rounded-xl border border-[#E5E7EB] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">
              Your Uploaded Catalog ({customComponents.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Attach custom `.glb` 3D meshes to any imported row, or equip items directly in the 3D Studio.
            </p>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter uploaded items..."
              className="w-52 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-1.5 pr-3 pl-8 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <input
          ref={rowModelInputRef}
          type="file"
          accept=".glb,.gltf"
          onChange={(e) => void handleRowModelSelected(e)}
          className="hidden"
        />

        {filteredCustom.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#111827]">No custom catalog items uploaded yet</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Download the CSV or JSON template above to bulk-import your products, or create your first custom part on the right.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {filteredCustom.map((comp) => (
              <div
                key={comp.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#F8FAFC]/70"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#111827]">{comp.name}</span>
                    <span className="font-mono text-[11px] text-[#64748B]">{comp.sku}</span>
                    <span className="text-[11px] font-medium text-[#4F46E5]">{comp.category}</span>
                    {comp.modelFileName && (
                      <span className="text-[11px] font-medium text-[#16A34A]">
                        · 3D Mesh ({comp.modelFileName})
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[#64748B]">
                    {comp.description}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#64748B] tabular-nums">
                    {formatCurrency(comp.price)} · {formatWeight(comp.weightOz, unitSystem)} ·{' '}
                    {comp.material} · Platforms: {comp.compatiblePlatforms.join(', ')}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenInStudio(comp)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#334155]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Equip in Studio
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAttachingTargetId(comp.id);
                      rowModelInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                  >
                    <Box className="h-3.5 w-3.5 text-[#6366F1]" />
                    {comp.modelDataUrl ? 'Replace .GLB' : 'Attach .GLB'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      deleteComponent(comp.id);
                      pushToast({
                        title: 'Catalog item removed',
                        description: comp.name,
                        tone: 'info',
                      });
                    }}
                    aria-label={`Delete ${comp.name}`}
                    title="Delete item"
                    className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CatalogFromImageDialog
        open={imageGenOpen}
        onOpenChange={setImageGenOpen}
      />

      <VisualAnalysisDialog
        open={analysisOpen}
        onOpenChange={setAnalysisOpen}
        navigateToStudioOnApply
      />
    </div>
  );
};
