import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Check,
  FileJson2,
  Layers,
  PackagePlus,
  Upload,
  X,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { PLATFORMS } from '../../lib/catalog/platforms';
import {
  parseVisualObjectAnalysis,
  SAMPLE_VISUAL_ANALYSIS_JSON,
} from '../../lib/catalog/visual-analysis';
import { studioAudio } from '../../lib/simulation/audio';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import { ALL_SLOTS, SLOT_LABELS } from '../../types/component';

interface VisualAnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  navigateToStudioOnApply?: boolean;
}

export const VisualAnalysisDialog: React.FC<VisualAnalysisDialogProps> = ({
  open,
  onOpenChange,
  navigateToStudioOnApply = false,
}) => {
  const navigate = useNavigate();
  const loadSavedBuild = useCustomizationStore((s) => s.loadSavedBuild);
  const importComponents = useCatalogStore((s) => s.importComponents);
  const saveCustomFinish = useFinishStore((s) => s.saveCustomFinish);
  const registerTemporaryFinishes = useFinishStore((s) => s.registerTemporaryFinishes);
  const setCameraPreset = useViewportStore((s) => s.setCameraPreset);
  const selectSlot = useViewportStore((s) => s.selectSlot);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [jsonText, setJsonText] = useState(SAMPLE_VISUAL_ANALYSIS_JSON);
  const [alignCamera, setAlignCamera] = useState(true);
  const [importingCatalog, setImportingCatalog] = useState(false);
  const [applyingStudio, setApplyingStudio] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => parseVisualObjectAnalysis(jsonText), [jsonText]);
  const plan = parsed.plan ?? null;

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      pushToast({
        title: 'File too large',
        description: 'Visual analysis JSON files must be under 1 MB.',
        tone: 'error',
      });
      return;
    }
    const text = await file.text();
    setJsonText(text);
  };

  const handleApplyToStudio = async () => {
    if (!plan) return;
    setApplyingStudio(true);
    try {
      registerTemporaryFinishes(plan.customFinishes);
      for (const finish of plan.customFinishes) {
        await saveCustomFinish(finish);
      }

      loadSavedBuild(plan.build);
      selectSlot('SLIDE', null);
      if (alignCamera) {
        setCameraPreset(plan.cameraPreset);
      }
      studioAudio.playEquipClick(audioEnabled, audioVolume);

      pushToast({
        title: `Loaded ${plan.displayName}`,
        description: `Applied ${PLATFORMS[plan.platformId].code} layout and ${plan.customFinishes.length} matte PBR surfaces to the 3D Studio.`,
        tone: 'success',
      });
      onOpenChange(false);
      if (navigateToStudioOnApply) {
        navigate('/');
      }
    } finally {
      setApplyingStudio(false);
    }
  };

  const handleImportCatalogParts = async () => {
    if (!plan || plan.catalogItems.length === 0) return;
    setImportingCatalog(true);
    try {
      const count = await importComponents(plan.catalogItems);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Imported ${count} analyzed parts`,
        description: `${plan.displayName} components are now available in your catalog.`,
        tone: 'success',
      });
    } finally {
      setImportingCatalog(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <FileJson2 className="h-4 w-4 text-[#6366F1]" />
                Visual Analysis JSON Import
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Paste or upload a visual_object_analysis JSON record to reconstruct the configuration in the 3D Studio or import observed parts into your catalog.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close visual analysis importer"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Two-Column Body */}
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#E5E7EB] overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {/* Left: JSON Input */}
            <div className="flex flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111827]">Analysis Record JSON</span>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F8FAFC]"
                  >
                    <Upload className="h-3 w-3 text-[#64748B]" />
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => setJsonText(SAMPLE_VISUAL_ANALYSIS_JSON)}
                    className="rounded-md px-2 py-1 text-[11px] font-medium text-[#4F46E5] hover:bg-[#EEF2FF]"
                  >
                    Glock 23 Sample
                  </button>
                </div>
              </div>

              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                spellCheck={false}
                aria-label="Visual object analysis JSON payload"
                className="studio-scroll mt-2.5 min-h-[280px] flex-1 resize-none rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 font-mono text-[11px] leading-relaxed text-[#111827] focus:border-[#6366F1] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Right: Parsed Preview & Mapping */}
            <div className="studio-scroll flex flex-col overflow-y-auto p-5">
              {parsed.error || !plan ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                  <div>
                    <p className="font-semibold">Unable to parse visual analysis JSON</p>
                    <p className="mt-1 text-[#7F1D1D]">{parsed.error}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Identification Summary */}
                  <div>
                    <h3 className="text-sm font-semibold text-[#111827]">{plan.displayName}</h3>
                    <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                      {plan.manufacturer}
                      {plan.country ? ` · ${plan.country}` : ''}
                      {plan.confidencePct !== null ? ` · ${plan.confidencePct}% confidence` : ''}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      Platform: <span className="font-medium text-[#111827]">{PLATFORMS[plan.platformId].name}</span>
                      {' · '}
                      Viewpoint: <span className="font-medium text-[#111827]">{plan.viewpointLabel}</span>
                    </p>
                  </div>

                  {/* Extracted PBR Finishes */}
                  <div className="border-t border-[#F1F5F9] pt-3">
                    <span className="text-[11px] font-semibold text-[#111827]">
                      Extracted PBR Surfaces ({plan.surfaceSummary})
                    </span>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {plan.customFinishes.map((fin) => (
                        <div
                          key={fin.id}
                          className="flex items-center gap-2.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-2"
                        >
                          <span
                            className="h-6 w-6 shrink-0 rounded-md border border-black/15"
                            style={{ backgroundColor: fin.swatchHex }}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#111827]">{fin.name}</p>
                            <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                              M {fin.metalness.toFixed(2)} · R {fin.roughness.toFixed(2)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Mapped 3D Configuration */}
                  <div className="border-t border-[#F1F5F9] pt-3">
                    <span className="text-[11px] font-semibold text-[#111827]">
                      Studio Component Reconstruction
                    </span>
                    <div className="mt-1.5 divide-y divide-[#F1F5F9]">
                      {ALL_SLOTS.map((slot) => {
                        const id = plan.build.equipped[slot];
                        if (!id) return null;
                        const comp = COMPONENT_BY_ID[id];
                        return (
                          <div
                            key={slot}
                            className="flex items-center justify-between gap-2 py-1.5 text-xs"
                          >
                            <span className="w-16 shrink-0 font-mono text-[10px] text-[#94A3B8]">
                              {SLOT_LABELS[slot].short}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium text-[#111827]">
                              {comp?.name ?? id}
                            </span>
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Verification & Limitations */}
                  {(plan.notVerifiedItems.length > 0 || plan.limitations.length > 0) && (
                    <div className="border-t border-[#F1F5F9] pt-3">
                      <span className="text-[11px] font-semibold text-[#111827]">
                        Verification Scope
                      </span>
                      {plan.notVerifiedItems.length > 0 && (
                        <p className="mt-1 text-[11px] leading-relaxed text-[#64748B]">
                          Not verified from photo: {plan.notVerifiedItems.slice(0, 5).join(', ')}
                          {plan.notVerifiedItems.length > 5 ? ', …' : '.'}
                        </p>
                      )}
                      {plan.limitations[0] && (
                        <p className="mt-1 text-[11px] text-[#94A3B8]">{plan.limitations[0]}</p>
                      )}
                    </div>
                  )}

                  {/* Camera Alignment Option */}
                  <label className="flex cursor-pointer items-center gap-2 border-t border-[#F1F5F9] pt-3 text-xs text-[#111827]">
                    <input
                      type="checkbox"
                      checked={alignCamera}
                      onChange={(e) => setAlignCamera(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#6366F1]"
                    />
                    Align 3D camera to observed viewpoint ({plan.cameraPreset.toUpperCase()})
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-[#F8FAFC] px-6 py-3.5">
            <span className="text-[11px] text-[#64748B] tabular-nums">
              {plan
                ? `${plan.catalogItems.length} observed parts ready for catalog import`
                : 'Waiting for valid visual_object_analysis JSON'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!plan || importingCatalog}
                onClick={() => void handleImportCatalogParts()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9] disabled:opacity-50"
              >
                <PackagePlus className="h-3.5 w-3.5 text-[#6366F1]" />
                {importingCatalog ? 'Importing...' : 'Import Parts to Catalog'}
              </button>
              <button
                type="button"
                disabled={!plan || applyingStudio}
                onClick={() => void handleApplyToStudio()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5" />
                {applyingStudio ? 'Applying...' : 'Apply to 3D Studio'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
