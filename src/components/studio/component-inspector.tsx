import React, { useMemo, useState } from 'react';
import {
  Check,
  Crosshair,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Paintbrush,
  Palette,
  ReceiptText,
  RotateCcw,
  Save,
  Share2,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { FINISH_LIST, getFinishById } from '../../lib/catalog/finishes';
import { analyzeHolsterFitment } from '../../lib/catalog/holster-fitment';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import { ALL_SLOTS, SLOT_LABELS } from '../../types/component';
import type { FinishId } from '../../types/platform';
import { SaveBuildDialog } from '../ui/save-build-dialog';
import { BuildPosterDialog } from './build-poster-dialog';
import { CerakoteEngravingDialog } from './cerakote-engraving-dialog';
import { ComponentThumbnail } from './component-thumbnail';
import { CustomFinishDialog } from './custom-finish-dialog';
import { GunsmithAdvisorDialog } from './gunsmith-advisor-dialog';
import { QuoteBomDialog } from './quote-bom-dialog';
import { ShareBuildDialog } from './share-build-dialog';
import { SpecSheetDialog } from './spec-sheet-dialog';

export const ComponentInspector: React.FC = () => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const previewComponentId = useCustomizationStore((s) => s.previewComponentId);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const removeSlot = useCustomizationStore((s) => s.removeSlot);
  const setPreviewComponent = useCustomizationStore((s) => s.setPreviewComponent);
  const setSlotFinish = useCustomizationStore((s) => s.setSlotFinish);
  const setGlobalFinish = useCustomizationStore((s) => s.setGlobalFinish);
  const resetAppearance = useCustomizationStore((s) => s.resetAppearance);

  const selectedSlot = useViewportStore((s) => s.selectedSlot);
  const inspectedComponentId = useViewportStore((s) => s.inspectedComponentId);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const focusSlotInViewport = useViewportStore((s) => s.focusSlotInViewport);

  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const customFinishes = useFinishStore((s) => s.customFinishes);

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [customFinishOpen, setCustomFinishOpen] = useState(false);
  const [cerakoteOpen, setCerakoteOpen] = useState(false);
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [specSheetOpen, setSpecSheetOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const [posterDialogOpen, setPosterDialogOpen] = useState(false);

  const cerakotePattern = useCustomizationStore((s) => s.cerakotePattern);
  const slideEngravingText = useCustomizationStore((s) => s.slideEngravingText);
  const stipplePattern = useCustomizationStore((s) => s.stipplePattern);
  const frameUndercut = useCustomizationStore((s) => s.frameUndercut);
  const flaredMagwell = useCustomizationStore((s) => s.flaredMagwell);

  const allFinishes = useMemo(
    () => [...FINISH_LIST, ...customFinishes],
    [customFinishes]
  );

  const holsterFitment = useMemo(
    () => analyzeHolsterFitment(platformId, equipped),
    [platformId, equipped]
  );

  const stats = useMemo(
    () =>
      calculateBuildStatistics({
        platformId,
        globalFinish,
        equipped,
        slotFinishes,
      }),
    [platformId, globalFinish, equipped, slotFinishes, customFinishes]
  );

  // Determine active inspected component: either explicitly clicked catalog item, or equipped item in selectedSlot
  const activeSlot = selectedSlot ?? 'BARREL';
  const equippedInSlotId = equipped[activeSlot];
  const inspectedComp =
    (inspectedComponentId ? COMPONENT_BY_ID[inspectedComponentId] : null) ??
    (equippedInSlotId ? COMPONENT_BY_ID[equippedInSlotId] : null);

  const isCompEquipped = Boolean(
    inspectedComp && equipped[inspectedComp.category] === inspectedComp.id
  );
  const isCompCompatible = Boolean(
    inspectedComp && inspectedComp.compatiblePlatforms.includes(platformId)
  );
  const effectiveFinishId: FinishId =
    slotFinishes[activeSlot] ?? globalFinish ?? inspectedComp?.defaultFinish ?? 'black-nitride';
  const effectiveFinish = getFinishById(effectiveFinishId);

  const handleExportJson = () => {
    const payload = {
      schemaVersion: 1 as const,
      id: `export-${Date.now()}`,
      name: activeBuildName || `${PLATFORMS[platformId].code} Studio Export`,
      platformId,
      globalFinish,
      equipped,
      slotFinishes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      presetOrigin: null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Configuration exported',
      description: 'Versioned JSON build file downloaded.',
      tone: 'success',
    });
  };

  return (
    <>
      <aside className="studio-scroll flex h-full w-full flex-col overflow-x-hidden overflow-y-auto border-l border-[#E5E7EB] bg-white">
        {/* Section 1: Selected Component Inspector */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#111827]">
              Inspector · {SLOT_LABELS[activeSlot].label}
            </h2>
            <button
              type="button"
              onClick={() => focusSlotInViewport(activeSlot)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#6366F1] transition-colors hover:bg-[#EEF2FF]"
            >
              <Crosshair className="h-3 w-3" />
              Focus
            </button>
          </div>

          {inspectedComp ? (
            <div className="mt-3">
              <div className="flex items-start gap-3">
                <ComponentThumbnail
                  category={inspectedComp.category}
                  variant={inspectedComp.geometryVariant}
                  finishId={effectiveFinishId}
                  className="h-14 w-16"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#111827]">{inspectedComp.name}</p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    {inspectedComp.sku} · {isCompEquipped ? 'Equipped' : 'Catalog Item'}
                  </p>
                  <p className="mt-1 font-mono text-xs font-semibold text-[#111827] tabular-nums">
                    {formatCurrency(inspectedComp.price + effectiveFinish.priceDelta)}
                    <span className="ml-1.5 font-sans font-normal text-[#64748B]">
                      · {formatWeight(inspectedComp.weightOz, unitSystem)}
                    </span>
                  </p>
                </div>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[#64748B]">
                {inspectedComp.description}
              </p>

              {/* Material & Cosmetic Properties */}
              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-y border-[#F1F5F9] py-2.5 text-[11px]">
                <div>
                  <span className="block text-[#94A3B8]">Material</span>
                  <span className="font-medium text-[#111827]">{inspectedComp.material}</span>
                </div>
                <div>
                  <span className="block text-[#94A3B8]">Active Finish</span>
                  <span className="font-medium text-[#111827]">{effectiveFinish.name}</span>
                </div>
                <div>
                  <span className="block text-[#94A3B8]">Fictional Control</span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    {inspectedComp.modifiers.recoilControlDelta >= 0 ? '+' : ''}
                    {inspectedComp.modifiers.recoilControlDelta} pts
                  </span>
                </div>
                <div>
                  <span className="block text-[#94A3B8]">Virtual Precision</span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    {inspectedComp.modifiers.virtualAccuracyDelta >= 0 ? '+' : ''}
                    {inspectedComp.modifiers.virtualAccuracyDelta} pts
                  </span>
                </div>
              </div>

              {/* Per-component Finish Selector */}
              <div className="mt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#111827]">Component Finish</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {effectiveFinish.priceDelta > 0 ? `+$${effectiveFinish.priceDelta}` : 'Base'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomFinishOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#6366F1] transition-colors hover:bg-[#EEF2FF]"
                      title="Create or manage custom PBR coatings"
                    >
                      <Palette className="h-3 w-3" />
                      Custom
                    </button>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-5 gap-1.5">
                  {allFinishes.map((fin) => {
                    const active = effectiveFinishId === fin.id;
                    return (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => {
                          setSlotFinish(activeSlot, fin.id);
                          studioAudio.playEquipClick(audioEnabled, audioVolume);
                        }}
                        title={`${fin.name} — ${fin.description}`}
                        className={`group flex flex-col items-center rounded-lg border p-1.5 transition-colors ${
                          active
                            ? 'border-[#6366F1] bg-[#EEF2FF]/60'
                            : 'border-[#E5E7EB] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full border border-black/15"
                          style={{
                            background: fin.swatchGradient ?? fin.swatchHex,
                          }}
                        >
                          {active && (
                            <Check
                              className={`h-3 w-3 ${
                                fin.id === 'satin-stainless' ? 'text-[#111827]' : 'text-white'
                              }`}
                            />
                          )}
                        </span>
                        <span className="mt-1 w-full truncate text-center text-[9px] font-medium text-[#64748B]">
                          {fin.shortName.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Action Row */}
              <div className="mt-3.5 flex items-center gap-1.5">
                {!isCompEquipped && isCompCompatible ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        equipComponent(inspectedComp.id);
                        studioAudio.playEquipClick(audioEnabled, audioVolume);
                      }}
                      className="flex-1 rounded-lg bg-[#6366F1] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5]"
                    >
                      Equip
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewComponent(
                          previewComponentId === inspectedComp.id ? null : inspectedComp.id
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {previewComponentId === inspectedComp.id ? 'End Preview' : 'Preview'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      removeSlot(activeSlot);
                      studioAudio.playEquipClick(audioEnabled, audioVolume);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:border-[#FCA5A5] hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {SLOT_LABELS[activeSlot].required ? 'Revert to Factory' : 'Remove Slot'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-4 text-center">
              <p className="text-xs font-medium text-[#111827]">
                No {SLOT_LABELS[activeSlot].label} Equipped
              </p>
              <p className="mt-1 text-[11px] text-[#64748B]">
                Select or drag an item from the catalog on the left to customize this slot.
              </p>
            </div>
          )}
        </div>

        {/* Section 2: Global Finish Quick Apply */}
        <div className="border-b border-[#E5E7EB] px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111827]">Global Finish</span>
            <button
              type="button"
              onClick={() => {
                resetAppearance();
                studioAudio.playEquipClick(audioEnabled, audioVolume);
                pushToast({
                  title: 'Appearance reset',
                  description: 'Restored factory default exterior configuration.',
                  tone: 'info',
                });
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#111827]"
            >
              <RotateCcw className="h-3 w-3" />
              Reset All
            </button>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {allFinishes.map((fin) => {
              const isGlobal = globalFinish === fin.id && Object.keys(slotFinishes).length === 0;
              return (
                <button
                  key={fin.id}
                  type="button"
                  onClick={() => {
                    setGlobalFinish(fin.id);
                    studioAudio.playEquipClick(audioEnabled, audioVolume);
                  }}
                  title={`Apply ${fin.name} globally`}
                  className={`flex h-7 items-center justify-center rounded-lg border transition-colors ${
                    isGlobal ? 'border-[#6366F1] ring-1 ring-[#6366F1]' : 'border-[#E5E7EB]'
                  }`}
                  style={{ background: fin.swatchGradient ?? fin.swatchHex }}
                >
                  {isGlobal && (
                    <Check
                      className={`h-3.5 w-3.5 ${
                        fin.id === 'satin-stainless' ? 'text-[#111827]' : 'text-white'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setCerakoteOpen(true)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                cerakotePattern !== 'none' ||
                slideEngravingText ||
                stipplePattern !== 'factory' ||
                frameUndercut !== 'standard' ||
                flaredMagwell
                  ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4338CA]'
                  : 'border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F8FAFC]'
              }`}
            >
              <Paintbrush className="h-3.5 w-3.5 text-[#4F46E5]" />
              Finish &amp; Stipple
            </button>
            <button
              type="button"
              onClick={() => setAdvisorOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF]/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#4338CA] transition-colors hover:bg-[#E0E7FF]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Gunsmith
            </button>
          </div>
        </div>

        {/* Section 3: Build Summary & Fictional Statistics */}
        <div className="border-b border-[#E5E7EB] bg-[#F8FAFC]/60 p-3.5">
          <div className="group/summary transform-gpu rounded-xl border border-[#E5E7EB] bg-white p-3.5 shadow-xs transition-all duration-300 ease-out hover:-translate-y-1.5 hover:scale-[1.02] hover:border-[#C7D2FE] hover:shadow-lg hover:shadow-[#6366F1]/12 motion-reduce:transition-none motion-reduce:hover:transform-none">
            <div className="flex items-baseline justify-between">
              <h3 className="text-xs font-semibold text-[#111827] transition-colors duration-200 group-hover/summary:text-[#4338CA]">
                Build Summary
              </h3>
              <span className="text-[11px] text-[#94A3B8]">Fictional simulation</span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="transition-transform duration-300 ease-out group-hover/summary:-translate-y-0.5 motion-reduce:transform-none">
                <span className="block text-[11px] text-[#64748B]">Simulated MSRP</span>
                <span className="font-mono text-lg font-semibold text-[#111827] tabular-nums">
                  {formatCurrency(stats.totalMsrp)}
                </span>
              </div>
              <div className="transition-transform duration-300 ease-out group-hover/summary:-translate-y-0.5 motion-reduce:transform-none">
                <span className="block text-[11px] text-[#64748B]">Simulated Weight</span>
                <span className="font-mono text-lg font-semibold text-[#111827] tabular-nums">
                  {formatWeight(stats.totalWeightOz, unitSystem)}
                </span>
              </div>
            </div>

            {/* Fictional Rating Bars */}
            <div className="mt-3.5 space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#64748B]">Fictional Recoil Control</span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    {stats.fictionalRecoilRating} / 100
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className="h-full rounded-full bg-[#6366F1] transition-all duration-300"
                    style={{ width: `${stats.fictionalRecoilRating}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#64748B]">Virtual Accuracy Rating</span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    {stats.virtualAccuracyRating} / 100
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className="h-full rounded-full bg-[#111827] transition-all duration-300"
                    style={{ width: `${stats.virtualAccuracyRating}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px] text-[#64748B]">
                <span>Completeness</span>
                <span className="font-mono text-[#111827] tabular-nums">
                  {stats.equippedCount}/{stats.totalSlots} slots ({stats.completenessPercent}%)
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                <span>Finish Profile</span>
                <span className="font-medium text-[#111827]">{stats.finishSummary}</span>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSaveDialogOpen(true)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#6366F1] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5]"
              >
                <Save className="h-3.5 w-3.5" />
                Save Build
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                title="Download JSON configuration"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </button>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPosterDialogOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF]/60 px-2 py-1.5 text-[11px] font-medium text-[#4338CA] transition-colors hover:bg-[#E0E7FF]"
              >
                <ImageIcon className="h-3 w-3 text-[#4F46E5]" />
                QR Poster
              </button>
              <button
                type="button"
                onClick={() => setSpecSheetOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9]"
              >
                <FileText className="h-3 w-3 text-[#6366F1]" />
                Spec Sheet
              </button>
              <button
                type="button"
                onClick={() => setShareDialogOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9]"
              >
                <Share2 className="h-3 w-3 text-[#6366F1]" />
                Share Link
              </button>
              <button
                type="button"
                onClick={() => setQuoteDialogOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9]"
              >
                <ReceiptText className="h-3 w-3 text-[#6366F1]" />
                Quote / BOM
              </button>
            </div>
          </div>
        </div>

        {/* Section 4: Live Kydex Holster Fitment Visualizer */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Shield className="h-3.5 w-3.5 text-[#4F46E5]" />
              Holster Fitment
            </h3>
            <span className="text-[11px] font-medium text-[#4F46E5]">
              {holsterFitment.fitmentRating}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] font-medium text-[#334155]">
            {holsterFitment.shellStyle}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            Retention: {holsterFitment.retentionIndex}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#475569]">
            <span>{holsterFitment.opticCutRequired ? '✓ Optic Cut' : '• Standard Top'}</span>
            <span>{holsterFitment.openMuzzleRequired ? '✓ Open Muzzle' : '• Closed Tip'}</span>
            <span>
              {holsterFitment.lightBearingRequired ? '✓ Light-Bearing Mold' : '• Trigger Guard Lock'}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#64748B]">
            {holsterFitment.notes[0]}
          </p>
        </div>

        {/* Section 5: Equipped Components Compact Manifest */}
        <div className="p-4">
          <h3 className="text-xs font-semibold text-[#111827]">Equipped Configuration</h3>
          <div className="mt-2 divide-y divide-[#F1F5F9]">
            {ALL_SLOTS.map((slot) => {
              const compId = equipped[slot];
              const comp = compId ? COMPONENT_BY_ID[compId] : null;
              const fin = getFinishById(slotFinishes[slot] ?? globalFinish);
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => selectSlot(slot, null)}
                  className={`flex w-full items-center justify-between gap-2 py-1.5 text-left text-[11px] transition-colors hover:text-[#6366F1] ${
                    selectedSlot === slot ? 'font-semibold text-[#4F46E5]' : 'text-[#111827]'
                  }`}
                >
                  <span className="w-16 shrink-0 font-mono text-[10px] text-[#94A3B8]">
                    {SLOT_LABELS[slot].short}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {comp ? comp.name : '— Empty'}
                  </span>
                  {comp && (
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                      style={{ background: fin.swatchGradient ?? fin.swatchHex }}
                      title={fin.name}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      <SaveBuildDialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen} />
      <CustomFinishDialog
        open={customFinishOpen}
        onOpenChange={setCustomFinishOpen}
        activeSlot={activeSlot}
      />
      <CerakoteEngravingDialog open={cerakoteOpen} onOpenChange={setCerakoteOpen} />
      <GunsmithAdvisorDialog open={advisorOpen} onOpenChange={setAdvisorOpen} />
      <SpecSheetDialog open={specSheetOpen} onOpenChange={setSpecSheetOpen} />
      <ShareBuildDialog open={shareDialogOpen} onOpenChange={setShareDialogOpen} />
      <QuoteBomDialog open={quoteDialogOpen} onOpenChange={setQuoteDialogOpen} />
      <BuildPosterDialog open={posterDialogOpen} onOpenChange={setPosterDialogOpen} />
    </>
  );
};
