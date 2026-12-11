import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Paintbrush, Sparkles, Type as TypeIcon, X } from 'lucide-react';
import {
  useCustomizationStore,
  type CerakotePatternId,
  type SlideEngravingFont,
} from '../../stores/customization-store';
import { SLOT_LABELS, type SlotCategory } from '../../types/component';

interface CerakoteEngravingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PATTERN_OPTIONS: Array<{
  id: CerakotePatternId;
  name: string;
  desc: string;
}> = [
  { id: 'none', name: 'Solid Finish', desc: 'Clean single-tone PVD or Cerakote' },
  { id: 'multicam-slate', name: 'Tactical Camo', desc: 'Layered organic multi-tone stencil' },
  { id: 'hex-tactical', name: 'Hex Honeycomb', desc: 'CNC geometric hexagonal Cerakote mask' },
  { id: 'battle-worn', name: 'Battle-Worn', desc: 'Distressed edge highlights & brushed wear' },
  { id: 'carbon-weave', name: 'Carbon Weave', desc: '2x2 twill carbon fiber clearcoat pattern' },
];

const SECONDARY_SWATCHES = [
  { name: 'Wolf Grey', hex: '#64748B' },
  { name: 'FDE Coyote', hex: '#A48D6B' },
  { name: 'OD Ranger', hex: '#52624A' },
  { name: 'Crimson', hex: '#B91C1C' },
  { name: 'TiN Gold', hex: '#C8A24A' },
  { name: 'Arctic White', hex: '#E2E8F0' },
];

const PAINTABLE_SLOTS: SlotCategory[] = ['SLIDE', 'FRAME', 'MUZZLE', 'MAG', 'RAIL', 'OPTIC'];

export const CerakoteEngravingDialog: React.FC<CerakoteEngravingDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const cerakotePattern = useCustomizationStore((s) => s.cerakotePattern);
  const cerakoteSecondaryHex = useCustomizationStore((s) => s.cerakoteSecondaryHex);
  const cerakoteSlots = useCustomizationStore((s) => s.cerakoteSlots);
  const slideEngravingText = useCustomizationStore((s) => s.slideEngravingText);
  const slideEngravingFont = useCustomizationStore((s) => s.slideEngravingFont);

  const setCerakotePattern = useCustomizationStore((s) => s.setCerakotePattern);
  const setCerakoteSecondaryHex = useCustomizationStore((s) => s.setCerakoteSecondaryHex);
  const toggleCerakoteSlot = useCustomizationStore((s) => s.toggleCerakoteSlot);
  const setSlideEngravingText = useCustomizationStore((s) => s.setSlideEngravingText);
  const setSlideEngravingFont = useCustomizationStore((s) => s.setSlideEngravingFont);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/35" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
          <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Paintbrush className="h-4 w-4 text-[#4F46E5]" />
                Cerakote &amp; Laser Engraving Studio
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Paint procedural PBR patterns onto individual components and laser-etch custom text directly onto the 3D slide.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close Cerakote studio"
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Section 1: Procedural Cerakote Patterns */}
          <div className="mt-4">
            <h3 className="text-xs font-semibold text-[#111827]">Cerakote Pattern Mask</h3>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PATTERN_OPTIONS.map((opt) => {
                const active = cerakotePattern === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCerakotePattern(opt.id)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#6366F1] bg-[#EEF2FF]/70'
                        : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#111827]">{opt.name}</p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {cerakotePattern !== 'none' && (
              <div className="mt-4 space-y-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#111827]">
                      Pattern Secondary Accent Tone
                    </span>
                    <input
                      type="color"
                      aria-label="Custom Cerakote secondary hex color"
                      value={cerakoteSecondaryHex}
                      onChange={(e) => setCerakoteSecondaryHex(e.target.value)}
                      className="h-6 w-8 cursor-pointer rounded border border-[#CBD5E1] bg-white"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SECONDARY_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => setCerakoteSecondaryHex(sw.hex)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                          cerakoteSecondaryHex.toLowerCase() === sw.hex.toLowerCase()
                            ? 'border-[#6366F1] bg-white text-[#4F46E5]'
                            : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ backgroundColor: sw.hex }}
                        />
                        {sw.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-medium text-[#111827]">
                    Apply Pattern to Parts
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {PAINTABLE_SLOTS.map((slot) => {
                      const active = cerakoteSlots.includes(slot);
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => toggleCerakoteSlot(slot)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#6366F1] bg-[#4F46E5] text-white'
                              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                          }`}
                        >
                          {SLOT_LABELS[slot].short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Slide Laser Engraving */}
          <div className="mt-5 border-t border-[#F1F5F9] pt-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <TypeIcon className="h-3.5 w-3.5 text-[#4F46E5]" />
              Slide Laser Engraving
            </h3>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Etches crisp metallic lettering onto both left and right slide flats (up to 22 characters).
            </p>

            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                maxLength={22}
                value={slideEngravingText}
                onChange={(e) => setSlideEngravingText(e.target.value)}
                placeholder="e.g. TRUE PRECISION · 001"
                className="flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
              />
              {slideEngravingText && (
                <button
                  type="button"
                  onClick={() => setSlideEngravingText('')}
                  className="rounded-lg border border-[#E5E7EB] px-2.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              {(
                [
                  { id: 'sans', label: 'Tactical Sans' },
                  { id: 'serif', label: 'Classic Serif' },
                  { id: 'mono', label: 'Mil-Spec Mono' },
                ] as Array<{ id: SlideEngravingFont; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSlideEngravingFont(f.id)}
                  className={`flex-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                    slideEngravingFont === f.id
                      ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                      : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-[#F1F5F9] pt-4">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" />
              Changes preview live on the 3D model
            </span>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#334155]"
              >
                Done
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
