import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Grip, Paintbrush, Sparkles, Type as TypeIcon, X } from 'lucide-react';
import {
  useCustomizationStore,
  type CerakotePatternId,
  type FrameUndercutId,
  type SlideEngravingFont,
  type StipplePatternId,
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

const STIPPLE_OPTIONS: Array<{
  id: StipplePatternId;
  name: string;
  traction: string;
  desc: string;
}> = [
  {
    id: 'factory',
    name: 'Factory Polymer',
    traction: 'Standard',
    desc: 'Subtle OEM molded texture for daily carry comfort',
  },
  {
    id: 'micro-dot',
    name: 'Laser Micro-Dot',
    traction: 'Medium-High',
    desc: 'Fine recessed stipple craters with crisp tactile grip',
  },
  {
    id: 'basketweave',
    name: 'Basketweave',
    traction: 'Medium',
    desc: 'Interlocking woven duty grip blocks for all-weather control',
  },
  {
    id: 'sunburst',
    name: 'Radial Sunburst',
    traction: 'Directional',
    desc: 'Sculpted directional traction ribs fanning across the grip',
  },
  {
    id: 'competition-aggressive',
    name: 'Competition Pyramid',
    traction: 'Aggressive',
    desc: 'Deep CNC-cut pyramid checkering built for USPSA rapid splits',
  },
];

const UNDERCUT_OPTIONS: Array<{
  id: FrameUndercutId;
  name: string;
  desc: string;
}> = [
  { id: 'standard', name: 'Standard Guard', desc: 'Factory trigger guard contour' },
  { id: 'single-undercut', name: 'Single Undercut', desc: 'Higher support-hand grip bore axis' },
  {
    id: 'double-undercut',
    name: 'Double Undercut',
    desc: 'Dual rear + front support finger reliefs',
  },
];

export const CerakoteEngravingDialog: React.FC<CerakoteEngravingDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const [activeTab, setActiveTab] = useState<'cerakote' | 'stipple' | 'engraving'>('cerakote');

  const cerakotePattern = useCustomizationStore((s) => s.cerakotePattern);
  const cerakoteSecondaryHex = useCustomizationStore((s) => s.cerakoteSecondaryHex);
  const cerakoteSlots = useCustomizationStore((s) => s.cerakoteSlots);
  const slideEngravingText = useCustomizationStore((s) => s.slideEngravingText);
  const slideEngravingFont = useCustomizationStore((s) => s.slideEngravingFont);
  const stipplePattern = useCustomizationStore((s) => s.stipplePattern);
  const frameUndercut = useCustomizationStore((s) => s.frameUndercut);
  const flaredMagwell = useCustomizationStore((s) => s.flaredMagwell);

  const setCerakotePattern = useCustomizationStore((s) => s.setCerakotePattern);
  const setCerakoteSecondaryHex = useCustomizationStore((s) => s.setCerakoteSecondaryHex);
  const toggleCerakoteSlot = useCustomizationStore((s) => s.toggleCerakoteSlot);
  const setSlideEngravingText = useCustomizationStore((s) => s.setSlideEngravingText);
  const setSlideEngravingFont = useCustomizationStore((s) => s.setSlideEngravingFont);
  const setStipplePattern = useCustomizationStore((s) => s.setStipplePattern);
  const setFrameUndercut = useCustomizationStore((s) => s.setFrameUndercut);
  const setFlaredMagwell = useCustomizationStore((s) => s.setFlaredMagwell);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/35" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
          <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Paintbrush className="h-4 w-4 text-[#4F46E5]" />
                Custom Shop · Cerakote, Stippling &amp; Engraving
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Apply procedural PBR coatings, sculpted frame grip stippling, trigger undercuts, and custom slide laser etching live in 3D.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close custom shop studio"
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Segmented Tabs */}
          <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('cerakote')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'cerakote'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <Paintbrush className="h-3.5 w-3.5 text-[#4F46E5]" />
              Cerakote
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stipple')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'stipple'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <Grip className="h-3.5 w-3.5 text-[#4F46E5]" />
              Frame Stipple
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('engraving')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'engraving'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <TypeIcon className="h-3.5 w-3.5 text-[#4F46E5]" />
              Engraving
            </button>
          </div>

          {/* Tab 1: Procedural Cerakote Patterns */}
          {activeTab === 'cerakote' && (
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
          )}

          {/* Tab 2: Frame Stippling & Grip Ergonomics Studio */}
          {activeTab === 'stipple' && (
            <div className="mt-4 space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-[#111827]">Grip Stipple Bump Texture</h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {STIPPLE_OPTIONS.map((opt) => {
                    const active = stipplePattern === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStipplePattern(opt.id)}
                        className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#6366F1] bg-[#EEF2FF]/70'
                            : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#111827]">{opt.name}</p>
                          <span className="font-mono text-[10px] text-[#4F46E5]">
                            {opt.traction}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#F1F5F9] pt-3.5">
                <h3 className="text-xs font-semibold text-[#111827]">Trigger Guard Undercut</h3>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {UNDERCUT_OPTIONS.map((opt) => {
                    const active = frameUndercut === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFrameUndercut(opt.id)}
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#6366F1] bg-[#EEF2FF]/70'
                            : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                        }`}
                      >
                        <p className="text-[11px] font-semibold text-[#111827]">{opt.name}</p>
                        <p className="mt-0.5 text-[10px] leading-snug text-[#64748B]">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-[#111827]">
                    Flared Competition Magwell Funnel
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Adds an anodized beveled reload funnel collar to the base of the grip.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={flaredMagwell}
                  onClick={() => setFlaredMagwell(!flaredMagwell)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    flaredMagwell ? 'bg-[#4F46E5]' : 'bg-[#CBD5E1]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      flaredMagwell ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* Tab 3: Slide Laser Engraving */}
          {activeTab === 'engraving' && (
            <div className="mt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <TypeIcon className="h-3.5 w-3.5 text-[#4F46E5]" />
                Slide Laser Engraving
              </h3>
              <p className="mt-1 text-[11px] text-[#64748B]">
                Etches crisp metallic lettering onto both left and right slide flats (up to 22 characters).
              </p>

              <div className="mt-3 flex items-center gap-2">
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

              <div className="mt-3 flex items-center gap-2">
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
          )}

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
