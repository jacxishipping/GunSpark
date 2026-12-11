import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Palette, Plus, Trash2, X } from 'lucide-react';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import type { SlotCategory } from '../../types/component';
import type { FinishDefinition, FinishId } from '../../types/platform';

interface CustomFinishDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeSlot: SlotCategory;
}

const STARTER_RECIPES = [
  {
    label: 'Cobalt Anodized',
    colorHex: '#2F5DA8',
    metalness: 0.9,
    roughness: 0.22,
    clearcoat: 0.35,
    iridescence: 0.08,
    priceDelta: 40,
  },
  {
    label: 'FDE Ceramic',
    colorHex: '#A68B6B',
    metalness: 0.12,
    roughness: 0.68,
    clearcoat: 0.06,
    iridescence: 0,
    priceDelta: 30,
  },
  {
    label: 'OD Matte Cerakote',
    colorHex: '#4E5B47',
    metalness: 0.14,
    roughness: 0.72,
    clearcoat: 0.04,
    iridescence: 0,
    priceDelta: 30,
  },
  {
    label: 'Rose Champagne PVD',
    colorHex: '#C9968A',
    metalness: 0.94,
    roughness: 0.18,
    clearcoat: 0.38,
    iridescence: 0.25,
    priceDelta: 55,
  },
];

export const CustomFinishDialog: React.FC<CustomFinishDialogProps> = ({
  open,
  onOpenChange,
  activeSlot,
}) => {
  const customFinishes = useFinishStore((s) => s.customFinishes);
  const saveCustomFinish = useFinishStore((s) => s.saveCustomFinish);
  const deleteCustomFinish = useFinishStore((s) => s.deleteCustomFinish);

  const setSlotFinish = useCustomizationStore((s) => s.setSlotFinish);
  const setGlobalFinish = useCustomizationStore((s) => s.setGlobalFinish);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [name, setName] = useState('Cobalt Anodized');
  const [colorHex, setColorHex] = useState('#2F5DA8');
  const [metalness, setMetalness] = useState(0.9);
  const [roughness, setRoughness] = useState(0.22);
  const [clearcoat, setClearcoat] = useState(0.32);
  const [iridescence, setIridescence] = useState(0.08);
  const [priceDelta, setPriceDelta] = useState(40);
  const [applyTarget, setApplyTarget] = useState<'slot' | 'global'>('slot');
  const [saving, setSaving] = useState(false);

  const applyRecipe = (recipe: (typeof STARTER_RECIPES)[number]) => {
    setName(recipe.label);
    setColorHex(recipe.colorHex);
    setMetalness(recipe.metalness);
    setRoughness(recipe.roughness);
    setClearcoat(recipe.clearcoat);
    setIridescence(recipe.iridescence);
    setPriceDelta(recipe.priceDelta);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) return;

    const slug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const id = `custom-${slug || 'finish'}-${Date.now().toString(36)}` as FinishId;

    const finishDef: FinishDefinition = {
      id,
      name: trimmed.slice(0, 50),
      shortName: trimmed.split(' ')[0].slice(0, 16) || 'Custom',
      description: `Custom PBR coating · Metallic ${Math.round(metalness * 100)}%, Roughness ${Math.round(roughness * 100)}%.`,
      swatchHex: colorHex,
      colorHex,
      metalness,
      roughness,
      clearcoat,
      clearcoatRoughness: Math.max(0.08, Number((roughness * 0.65).toFixed(2))),
      anisotropy: metalness > 0.6 ? 0.55 : 0.1,
      iridescence,
      iridescenceIOR: iridescence > 0.2 ? 1.55 : 1.32,
      envMapIntensity: metalness > 0.6 ? 1.3 : 1.0,
      priceDelta: Math.max(0, Math.min(5000, Math.round(priceDelta))),
      isCustom: true,
    };

    setSaving(true);
    try {
      await saveCustomFinish(finishDef);
      if (applyTarget === 'global') {
        setGlobalFinish(finishDef.id);
      } else {
        setSlotFinish(activeSlot, finishDef.id);
      }
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Created ${finishDef.name}`,
        description:
          applyTarget === 'global'
            ? 'Applied globally across the 3D Studio model.'
            : `Applied to ${activeSlot} slot in the 3D Studio.`,
        tone: 'success',
      });
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const sheenOpacity = Math.max(0.08, (1 - roughness) * 0.72 + clearcoat * 0.25);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Palette className="h-4 w-4 text-[#6366F1]" />
                Custom PBR Finish Studio
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Author physical coating shaders (color, metalness, roughness, clearcoat, iridescence) and sync to your account.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Starter Material Presets */}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {STARTER_RECIPES.map((r) => (
              <button
                key={r.label}
                type="button"
                onClick={() => applyRecipe(r)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:border-[#C7D2FE]"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/15"
                  style={{ backgroundColor: r.colorHex }}
                />
                {r.label}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void handleSave(e)} className="mt-4 space-y-4">
            {/* Live Swatch Preview + Name + Color */}
            <div className="flex items-center gap-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
              <div
                className="relative h-14 w-14 shrink-0 rounded-full border border-black/15 shadow-sm"
                style={{
                  background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,${sheenOpacity.toFixed(2)}) 0%, ${colorHex} 52%, #0F172A 125%)`,
                }}
                aria-hidden="true"
              />
              <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#111827]">Finish Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={50}
                    className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#111827]">Base Color</label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="color"
                      value={colorHex}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="h-7 w-9 cursor-pointer rounded border border-[#E5E7EB] bg-white p-0.5"
                    />
                    <span className="font-mono text-[11px] text-[#64748B] uppercase">
                      {colorHex}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Physical Shader Sliders */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="flex justify-between font-medium text-[#111827]">
                  <span>Metalness</span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {Math.round(metalness * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={metalness}
                  onChange={(e) => setMetalness(Number(e.target.value))}
                  className="mt-1 w-full accent-[#6366F1]"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between font-medium text-[#111827]">
                  <span>Roughness</span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {Math.round(roughness * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0.06}
                  max={0.96}
                  step={0.02}
                  value={roughness}
                  onChange={(e) => setRoughness(Number(e.target.value))}
                  className="mt-1 w-full accent-[#6366F1]"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between font-medium text-[#111827]">
                  <span>Clearcoat Gloss</span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {Math.round(clearcoat * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={clearcoat}
                  onChange={(e) => setClearcoat(Number(e.target.value))}
                  className="mt-1 w-full accent-[#6366F1]"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between font-medium text-[#111827]">
                  <span>PVD Iridescence</span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {Math.round(iridescence * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={iridescence}
                  onChange={(e) => setIridescence(Number(e.target.value))}
                  className="mt-1 w-full accent-[#6366F1]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#111827]">
                  Coating Surcharge ($)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={5}
                  value={priceDelta}
                  onChange={(e) => setPriceDelta(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#111827]">Apply On Save</label>
                <select
                  value={applyTarget}
                  onChange={(e) => setApplyTarget(e.target.value as 'slot' | 'global')}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                >
                  <option value="slot">Active slot ({activeSlot})</option>
                  <option value="global">All slots globally</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5] disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save & Apply Finish'}
              </button>
            </div>
          </form>

          {customFinishes.length > 0 && (
            <div className="mt-5 border-t border-[#E5E7EB] pt-4">
              <h3 className="text-xs font-semibold text-[#111827]">
                Saved Custom Finishes ({customFinishes.length})
              </h3>
              <div className="mt-2 space-y-1.5">
                {customFinishes.map((fin) => (
                  <div
                    key={fin.id}
                    className="flex items-center justify-between rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-4 w-4 rounded-full border border-black/15"
                        style={{ backgroundColor: fin.colorHex }}
                      />
                      <span className="font-medium text-[#111827]">{fin.name}</span>
                      <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                        +${fin.priceDelta}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteCustomFinish(fin.id)}
                      className="rounded p-1 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                      aria-label={`Delete ${fin.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
