import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Box, Check, FileJson2, GripVertical, Search, Sparkles, Upload, X } from 'lucide-react';
import { CATALOG_COMPONENTS } from '../../lib/catalog/components';
import { PLATFORM_LIST } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore, type CatalogSortOption } from '../../stores/viewport-store';
import { ALL_SLOTS, SLOT_LABELS, type SlotCategory } from '../../types/component';
import type { PlatformId } from '../../types/platform';
import { ComponentThumbnail } from './component-thumbnail';
import { SmartSearchDialog } from './smart-search-dialog';
import { VisualAnalysisDialog } from './visual-analysis-dialog';

interface ComponentCatalogProps {
  onSelectDone?: () => void;
}

export const ComponentCatalog: React.FC<ComponentCatalogProps> = ({ onSelectDone }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const previewComponentId = useCustomizationStore((s) => s.previewComponentId);
  const setPlatform = useCustomizationStore((s) => s.setPlatform);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const setPreviewComponent = useCustomizationStore((s) => s.setPreviewComponent);

  const searchQuery = useViewportStore((s) => s.searchQuery);
  const activeCategoryFilter = useViewportStore((s) => s.activeCategoryFilter);
  const sortBy = useViewportStore((s) => s.sortBy);
  const inspectedComponentId = useViewportStore((s) => s.inspectedComponentId);
  const setSearchQuery = useViewportStore((s) => s.setSearchQuery);
  const setActiveCategoryFilter = useViewportStore((s) => s.setActiveCategoryFilter);
  const setSortBy = useViewportStore((s) => s.setSortBy);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const setImageTo3DOpen = useViewportStore((s) => s.setImageTo3DOpen);

  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const customComponents = useCatalogStore((s) => s.customComponents);
  const [smartSearchOpen, setSmartSearchOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);

  const filteredComponents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const combined = [...customComponents, ...CATALOG_COMPONENTS];
    const list = combined.filter((comp) => {
      if (activeCategoryFilter !== 'ALL' && comp.category !== activeCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        comp.name.toLowerCase().includes(q) ||
        comp.description.toLowerCase().includes(q) ||
        comp.material.toLowerCase().includes(q) ||
        comp.category.toLowerCase().includes(q) ||
        comp.sku.toLowerCase().includes(q)
      );
    });

    // Sort compatible items first, then apply chosen sort
    return [...list].sort((a, b) => {
      const aCompat = a.compatiblePlatforms.includes(platformId) ? 1 : 0;
      const bCompat = b.compatiblePlatforms.includes(platformId) ? 1 : 0;
      if (aCompat !== bCompat) return bCompat - aCompat;

      switch (sortBy) {
        case 'price-asc':
          return a.price - b.price;
        case 'price-desc':
          return b.price - a.price;
        case 'weight-asc':
          return a.weightOz - b.weightOz;
        case 'featured':
        default:
          return (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || a.name.localeCompare(b.name);
      }
    });
  }, [customComponents, platformId, activeCategoryFilter, searchQuery, sortBy]);

  const handlePlatformChange = (nextPlatform: PlatformId) => {
    if (nextPlatform === platformId) return;
    setPlatform(nextPlatform);
    selectSlot('BARREL', null);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: 'Platform switched',
      description: `Workspace updated with compatible components.`,
      tone: 'info',
    });
  };

  return (
    <aside className="flex h-full w-full flex-col border-r border-[#E5E7EB] bg-white">
      {/* Platform Selector */}
      <div className="border-b border-[#E5E7EB] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#111827] whitespace-nowrap">Platform Family</h2>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAnalysisOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] whitespace-nowrap transition-colors hover:text-[#4F46E5]"
              title="Import visual_object_analysis JSON into the 3D Studio"
            >
              <FileJson2 className="h-3 w-3" />
              Analysis
            </button>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] whitespace-nowrap transition-colors hover:text-[#4338CA]"
            >
              <Upload className="h-3 w-3" />
              Catalog
            </Link>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {PLATFORM_LIST.map((plat) => {
            const active = plat.id === platformId;
            return (
              <button
                key={plat.id}
                type="button"
                onClick={() => handlePlatformChange(plat.id)}
                className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#6366F1] bg-[#EEF2FF]/70 text-[#111827]'
                    : 'border-[#E5E7EB] bg-white text-[#64748B] hover:border-[#CBD5E1] hover:text-[#111827]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#111827]">{plat.code}</span>
                  {active && <Check className="h-3 w-3 text-[#6366F1]" />}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#64748B]">{plat.familyLabel}</p>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setImageTo3DOpen(true);
            onSelectDone?.();
          }}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-2 text-xs font-semibold text-[#4338CA] transition-colors hover:bg-[#E0E7FF]"
        >
          <Box className="h-3.5 w-3.5" />
          Image to Realistic 3D
        </button>
      </div>

      {/* Search & Sort */}
      <div className="space-y-2.5 border-b border-[#E5E7EB] px-4 py-3">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search components..."
              aria-label="Search component catalog"
              className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-1.5 pr-7 pl-8 text-xs text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#6366F1] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[#94A3B8] hover:text-[#111827]"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSmartSearchOpen(true)}
            title="Smart semantic & multimodal search"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1.5 text-[11px] font-medium text-[#4F46E5] whitespace-nowrap transition-colors hover:bg-[#E0E7FF]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Smart Match
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="studio-scroll flex items-center gap-1 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setActiveCategoryFilter('ALL')}
            className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeCategoryFilter === 'ALL'
                ? 'bg-[#111827] text-white'
                : 'bg-[#F1F5F9] text-[#64748B] hover:text-[#111827]'
            }`}
          >
            All
          </button>
          {ALL_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => setActiveCategoryFilter(slot)}
              className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                activeCategoryFilter === slot
                  ? 'bg-[#6366F1] text-white'
                  : 'bg-[#F1F5F9] text-[#64748B] hover:text-[#111827]'
              }`}
            >
              {SLOT_LABELS[slot].short}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {filteredComponents.length} items
          </span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
            aria-label="Sort catalog"
            className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
          >
            <option value="featured">Sort: Featured</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="weight-asc">Weight: Lightest</option>
          </select>
        </div>
      </div>

      {/* Scrollable Component Cards */}
      <div className="studio-scroll flex-1 space-y-2 overflow-y-auto p-3">
        {filteredComponents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E7EB] p-6 text-center">
            <p className="text-xs font-medium text-[#111827]">No matching components</p>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Try clearing your search or switching category filter.
            </p>
          </div>
        ) : (
          filteredComponents.map((comp) => {
            const isCompatible = comp.compatiblePlatforms.includes(platformId);
            const isEquipped = equipped[comp.category] === comp.id;
            const isInspected = inspectedComponentId === comp.id;
            const isPreviewing = previewComponentId === comp.id;

            return (
              <div
                key={comp.id}
                draggable={isCompatible}
                onDragStart={(e) => {
                  if (!isCompatible) return;
                  e.dataTransfer.setData('application/x-tp-component', comp.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onMouseEnter={() => {
                  if (isCompatible && !isEquipped) {
                    setPreviewComponent(comp.id);
                  }
                }}
                onMouseLeave={() => {
                  if (previewComponentId === comp.id) {
                    setPreviewComponent(null);
                  }
                }}
                onClick={() => {
                  selectSlot(comp.category as SlotCategory, comp.id);
                  if (isCompatible && !isEquipped) {
                    equipComponent(comp.id);
                    studioAudio.playEquipClick(audioEnabled, audioVolume);
                    onSelectDone?.();
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectSlot(comp.category as SlotCategory, comp.id);
                    if (isCompatible) {
                      equipComponent(comp.id);
                      studioAudio.playEquipClick(audioEnabled, audioVolume);
                    }
                  }
                }}
                className={`group relative rounded-xl border p-2.5 transition-colors ${
                  !isCompatible
                    ? 'cursor-not-allowed border-[#E5E7EB] bg-[#F8FAFC] opacity-55'
                    : isEquipped
                      ? 'cursor-pointer border-[#6366F1] bg-[#EEF2FF]/45'
                      : isInspected || isPreviewing
                        ? 'cursor-pointer border-[#A5B4FC] bg-[#F8FAFC]'
                        : 'cursor-pointer border-[#E5E7EB] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]/70'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <ComponentThumbnail
                    category={comp.category}
                    variant={comp.geometryVariant}
                    finishId={comp.defaultFinish}
                    className="h-11 w-14"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <p className="truncate text-xs font-semibold text-[#111827]">
                        {comp.name}
                        {comp.isCustom && (
                          <span className="ml-1.5 text-[10px] font-medium text-[#4F46E5]">
                            {comp.modelDataUrl ? '· 3D' : '· Custom'}
                          </span>
                        )}
                      </p>
                      {isCompatible && (
                        <GripVertical
                          className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1] opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[#64748B]">
                      {comp.description}
                    </p>

                    <div className="mt-1.5 flex items-center justify-between text-[11px]">
                      <span className="font-mono font-medium text-[#111827] tabular-nums">
                        {comp.price === 0 ? 'Included' : formatCurrency(comp.price)}
                      </span>
                      <span className="text-[#64748B] tabular-nums">
                        {formatWeight(comp.weightOz, unitSystem)}
                        {' · '}
                        {!isCompatible ? (
                          <span className="text-[#D97706]">Other platform</span>
                        ) : isEquipped ? (
                          <span className="font-medium text-[#4F46E5]">Equipped</span>
                        ) : (
                          <span>Compatible</span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      <SmartSearchDialog open={smartSearchOpen} onOpenChange={setSmartSearchOpen} />
      <VisualAnalysisDialog open={analysisOpen} onOpenChange={setAnalysisOpen} />
    </aside>
  );
};
