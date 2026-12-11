import React from 'react';
import {
  Box,
  CircleDot,
  Crosshair,
  Flashlight,
  Layers,
  Minus,
  MousePointerClick,
  RectangleHorizontal,
  SlidersHorizontal,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { useCustomizationStore } from '../../stores/customization-store';
import { useViewportStore } from '../../stores/viewport-store';
import { ALL_SLOTS, SLOT_LABELS, type SlotCategory } from '../../types/component';

const SLOT_ICONS: Record<SlotCategory, React.FC<{ className?: string }>> = {
  MUZZLE: CircleDot,
  OPTIC: Crosshair,
  RAIL: SlidersHorizontal,
  MAG: RectangleHorizontal,
  BARREL: Minus,
  SLIDE: Layers,
  TRIGGER: MousePointerClick,
  FRAME: Box,
  ACCESSORY: Flashlight,
};

export const CustomizationBar: React.FC = () => {
  const equipped = useCustomizationStore((s) => s.equipped);
  const selectedSlot = useViewportStore((s) => s.selectedSlot);
  const hoveredSlot = useViewportStore((s) => s.hoveredSlot);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const setHoveredSlot = useViewportStore((s) => s.setHoveredSlot);
  const setActiveCategoryFilter = useViewportStore((s) => s.setActiveCategoryFilter);

  return (
    <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex justify-center">
      <div
        role="toolbar"
        aria-label="Nine-slot visual customization bar"
        className="studio-scroll pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-sm"
      >
        {ALL_SLOTS.map((slot) => {
          const Icon = SLOT_ICONS[slot];
          const compId = equipped[slot];
          const comp = compId ? COMPONENT_BY_ID[compId] : null;
          const isEquipped = Boolean(comp);
          const isSelected = selectedSlot === slot;
          const isHovered = hoveredSlot === slot;

          return (
            <button
              key={slot}
              type="button"
              onMouseEnter={() => setHoveredSlot(slot)}
              onMouseLeave={() => setHoveredSlot(null)}
              onClick={() => {
                selectSlot(slot, null);
                setActiveCategoryFilter(slot);
              }}
              title={comp ? `${SLOT_LABELS[slot].label}: ${comp.name}` : `${SLOT_LABELS[slot].label}: Empty`}
              className={`flex min-w-[66px] shrink-0 flex-col items-center rounded-lg border px-2 py-1.5 transition-colors ${
                isSelected
                  ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                  : isHovered
                    ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#111827]'
                    : isEquipped
                      ? 'border-transparent bg-white text-[#111827] hover:bg-[#F8FAFC]'
                      : 'border-transparent bg-[#F8FAFC]/60 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#64748B]'
              }`}
            >
              <div className="flex items-center gap-1">
                <Icon className="h-3.5 w-3.5" />
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isSelected
                      ? 'bg-[#6366F1]'
                      : isEquipped
                        ? 'bg-[#16A34A]'
                        : 'bg-[#CBD5E1]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <span className="mt-1 text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {SLOT_LABELS[slot].short}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
