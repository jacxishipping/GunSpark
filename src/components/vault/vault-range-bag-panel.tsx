import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Backpack,
  CheckSquare,
  Crosshair,
  Pencil,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import {
  DEFAULT_GEAR_CHECKLIST,
  RANGE_BAG_PURPOSE_LABELS,
  useRangeBagStore,
  type RangeBagKit,
  type RangeBagPurpose,
} from '../../stores/range-bag-store';
import { useRangeStore } from '../../stores/range-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { VaultFirearm } from '../../types/vault';

interface VaultRangeBagPanelProps {
  firearms: VaultFirearm[];
}

export const VaultRangeBagPanel: React.FC<VaultRangeBagPanelProps> = ({ firearms }) => {
  const navigate = useNavigate();
  const bags = useRangeBagStore((s) => s.bags);
  const upsertBag = useRangeBagStore((s) => s.upsertBag);
  const deleteBag = useRangeBagStore((s) => s.deleteBag);
  const toggleChecklistItem = useRangeBagStore((s) => s.toggleChecklistItem);
  const addChecklistItem = useRangeBagStore((s) => s.addChecklistItem);
  const removeChecklistItem = useRangeBagStore((s) => s.removeChecklistItem);
  const resetChecklist = useRangeBagStore((s) => s.resetChecklist);

  const ammoLots = useVaultLogisticsStore((s) => s.ammoLots);
  const loadSavedBuild = useCustomizationStore((s) => s.loadSavedBuild);
  const clearReconstructedModel = useViewportStore((s) => s.clearReconstructedModel);
  const setLinkedVaultFirearmId = useRangeStore((s) => s.setLinkedVaultFirearmId);
  const setLinkedAmmoLotId = useRangeStore((s) => s.setLinkedAmmoLotId);
  const setAutoDeductAmmo = useRangeStore((s) => s.setAutoDeductAmmo);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [newGearByBag, setNewGearByBag] = useState<Record<string, string>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBagId, setEditingBagId] = useState<string | null>(null);
  const [bagName, setBagName] = useState('');
  const [bagPurpose, setBagPurpose] = useState<RangeBagPurpose>('range-day');
  const [selectedFirearmIds, setSelectedFirearmIds] = useState<string[]>([]);
  const [selectedAmmoLotId, setSelectedAmmoLotId] = useState<string>('');
  const [plannedRounds, setPlannedRounds] = useState<number>(150);
  const [spareMagCount, setSpareMagCount] = useState<number>(4);
  const [bagNotes, setBagNotes] = useState('');

  const openCreateModal = () => {
    setEditingBagId(null);
    setBagName('');
    setBagPurpose('range-day');
    setSelectedFirearmIds(firearms[0] ? [firearms[0].id] : []);
    setSelectedAmmoLotId(ammoLots[0]?.id ?? '');
    setPlannedRounds(150);
    setSpareMagCount(4);
    setBagNotes('');
    setEditorOpen(true);
  };

  const openEditModal = (bag: RangeBagKit) => {
    setEditingBagId(bag.id);
    setBagName(bag.name);
    setBagPurpose(bag.purpose);
    setSelectedFirearmIds(bag.firearmIds);
    setSelectedAmmoLotId(bag.ammoLotId ?? '');
    setPlannedRounds(bag.plannedRounds);
    setSpareMagCount(bag.spareMagCount);
    setBagNotes(bag.notes ?? '');
    setEditorOpen(true);
  };

  const handleSaveBag = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = bagName.trim();
    if (!trimmed) return;
    const existing = editingBagId ? bags.find((b) => b.id === editingBagId) : null;
    upsertBag({
      id: editingBagId ?? undefined,
      name: trimmed,
      purpose: bagPurpose,
      firearmIds: selectedFirearmIds,
      ammoLotId: selectedAmmoLotId || null,
      plannedRounds: Math.max(0, plannedRounds),
      spareMagCount: Math.max(0, spareMagCount),
      checklist: existing
        ? existing.checklist
        : DEFAULT_GEAR_CHECKLIST.map((item) => ({ ...item, id: `${item.id}-${Date.now()}` })),
      notes: bagNotes.trim() || undefined,
    });
    setEditorOpen(false);
    pushToast({
      title: editingBagId ? 'Range bag updated' : 'Range bag kit created',
      description: `${trimmed} saved to your Gun Vault loadout planner.`,
      tone: 'success',
    });
  };

  const toggleFirearmSelection = (id: string) => {
    setSelectedFirearmIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleLaunchKitToRange = (bag: RangeBagKit) => {
    const bagFirearms = bag.firearmIds
      .map((id) => firearms.find((f) => f.id === id))
      .filter((f): f is VaultFirearm => Boolean(f));
    const primary = bagFirearms[0];
    if (primary) {
      clearReconstructedModel();
      loadSavedBuild({
        schemaVersion: 1,
        id: primary.id,
        name: primary.nickname,
        notes: primary.notes,
        platformId: primary.platformId,
        globalFinish: primary.globalFinish,
        equipped: primary.equipped,
        slotFinishes: primary.slotFinishes,
        createdAt: primary.createdAt,
        updatedAt: primary.updatedAt,
        presetOrigin: null,
      });
      setLinkedVaultFirearmId(primary.id);
    }
    if (bag.ammoLotId) {
      setLinkedAmmoLotId(bag.ammoLotId);
      setAutoDeductAmmo(true);
    }
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Launched "${bag.name}"`,
      description: primary
        ? `Loaded ${primary.nickname} and synced ammo stock in Virtual Range.`
        : 'Linked range bag ammo stock in Virtual Range.',
      tone: 'success',
    });
    navigate('/range');
  };

  const computeBagCarryWeightLbs = (bag: RangeBagKit): number => {
    let totalOz = 38; // ~2.4 lbs base range bag, ear pro, eye pro & tools
    for (const fid of bag.firearmIds) {
      const f = firearms.find((item) => item.id === fid);
      if (!f) continue;
      const st = calculateBuildStatistics({
        platformId: f.platformId,
        globalFinish: f.globalFinish,
        equipped: f.equipped,
        slotFinishes: f.slotFinishes,
      });
      totalOz += st.totalWeightOz;
    }
    // ~0.43 oz per average 9mm round + ~3.2 oz per empty spare mag
    totalOz += bag.plannedRounds * 0.43;
    totalOz += bag.spareMagCount * 3.2;
    return Number((totalOz / 16).toFixed(1));
  };

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#111827]">Range Bag &amp; Match Loadouts</h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Bundle vaulted firearms, ammo lots, spare magazines, and gear checklists — then launch directly into the Virtual Range.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA]"
        >
          <Plus className="h-3.5 w-3.5" />
          New Range Bag Kit
        </button>
      </div>

      {bags.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
          <Backpack className="mx-auto h-8 w-8 text-[#94A3B8]" />
          <p className="mt-3 text-sm font-semibold text-[#111827]">No Range Bag Kits Yet</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Create a reusable loadout for range days, USPSA matches, or training courses.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {bags.map((bag) => {
            const bagFirearms = bag.firearmIds
              .map((id) => firearms.find((f) => f.id === id))
              .filter((f): f is VaultFirearm => Boolean(f));
            const linkedLot = ammoLots.find((l) => l.id === bag.ammoLotId) ?? null;
            const ammoShortfall =
              linkedLot !== null && linkedLot.roundsOnHand < bag.plannedRounds;
            const checkedCount = bag.checklist.filter((c) => c.checked).length;
            const carryLbs = computeBagCarryWeightLbs(bag);

            return (
              <div
                key={bag.id}
                className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-5"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Backpack className="h-4 w-4 text-[#4F46E5]" />
                      <h3 className="text-sm font-semibold text-[#111827]">{bag.name}</h3>
                    </div>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {RANGE_BAG_PURPOSE_LABELS[bag.purpose]} · {bagFirearms.length} firearm
                      {bagFirearms.length === 1 ? '' : 's'} · {bag.spareMagCount} spare mags · Est.{' '}
                      <span className="font-mono font-medium text-[#111827] tabular-nums">
                        {carryLbs} lbs
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(bag)}
                      aria-label={`Edit ${bag.name}`}
                      className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteBag(bag.id);
                        pushToast({
                          title: 'Range bag deleted',
                          description: `Removed "${bag.name}".`,
                          tone: 'info',
                        });
                      }}
                      aria-label={`Delete ${bag.name}`}
                      className="rounded-md p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Packed Firearms & Linked Ammo Summary */}
                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-[#F8FAFC] p-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      Packed Firearms
                    </span>
                    {bagFirearms.length === 0 ? (
                      <p className="mt-1.5 text-xs text-[#94A3B8]">None assigned</p>
                    ) : (
                      <ul className="mt-1.5 space-y-1">
                        {bagFirearms.map((f, idx) => (
                          <li
                            key={f.id}
                            className="flex items-center justify-between gap-2 text-xs text-[#111827]"
                          >
                            <span className="truncate font-medium">
                              {idx === 0 ? '★ ' : ''}
                              {f.nickname}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#64748B]">
                              {PLATFORMS[f.platformId].code}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-lg bg-[#F8FAFC] p-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      Ammo Allocation
                    </span>
                    {linkedLot ? (
                      <div className="mt-1.5">
                        <p className="truncate text-xs font-medium text-[#111827]">
                          {linkedLot.brand} {linkedLot.caliber}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
                          Plan: <strong className="text-[#111827]">{bag.plannedRounds} rds</strong> ·
                          Stock: {linkedLot.roundsOnHand}
                        </p>
                        {ammoShortfall && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#B45309]">
                            <AlertTriangle className="h-3 w-3" />
                            Below planned round count
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs text-[#94A3B8]">No ammo lot linked</p>
                    )}
                  </div>
                </div>

                {/* Interactive Pre-Range Gear Checklist */}
                <div className="mt-4 flex-1 border-t border-[#F1F5F9] pt-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#111827]">
                      Pre-Range Checklist
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-medium text-[#4F46E5] tabular-nums">
                        {checkedCount}/{bag.checklist.length} packed
                      </span>
                      <button
                        type="button"
                        onClick={() => resetChecklist(bag.id)}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#64748B] hover:text-[#111827]"
                        title="Uncheck all items"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 space-y-1.5">
                    {bag.checklist.map((item) => (
                      <div
                        key={item.id}
                        className="group flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => toggleChecklistItem(bag.id, item.id)}
                          className="flex flex-1 items-center gap-2 text-left"
                        >
                          {item.checked ? (
                            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1]" />
                          )}
                          <span
                            className={
                              item.checked ? 'text-[#94A3B8] line-through' : 'text-[#111827]'
                            }
                          >
                            {item.label}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeChecklistItem(bag.id, item.id)}
                          aria-label={`Remove ${item.label}`}
                          className="opacity-0 transition-opacity group-hover:opacity-100 text-[#94A3B8] hover:text-[#DC2626]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Quick Add Gear Item */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = newGearByBag[bag.id] ?? '';
                      if (!val.trim()) return;
                      addChecklistItem(bag.id, val);
                      setNewGearByBag((prev) => ({ ...prev, [bag.id]: '' }));
                    }}
                    className="mt-2.5 flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      maxLength={60}
                      value={newGearByBag[bag.id] ?? ''}
                      onChange={(e) =>
                        setNewGearByBag((prev) => ({ ...prev, [bag.id]: e.target.value }))
                      }
                      placeholder="Add gear item (e.g. Spotting scope)..."
                      className="flex-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#111827] hover:bg-[#F1F5F9]"
                    >
                      Add
                    </button>
                  </form>
                </div>

                {bag.notes && (
                  <p className="mt-3 text-[11px] leading-relaxed text-[#64748B]">{bag.notes}</p>
                )}

                {/* Launch to Virtual Range CTA */}
                <div className="mt-4 flex items-center justify-between border-t border-[#F1F5F9] pt-3.5">
                  <span className="text-[11px] text-[#64748B]">
                    Pre-loads primary gun &amp; links ammo lot
                  </span>
                  <button
                    type="button"
                    onClick={() => handleLaunchKitToRange(bag)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4F46E5]"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Launch to Virtual Range
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Range Bag Modal */}
      <Dialog.Root open={editorOpen} onOpenChange={setEditorOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/40" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-3.5">
              <div>
                <Dialog.Title className="text-base font-semibold text-[#111827]">
                  {editingBagId ? 'Edit Range Bag Kit' : 'Create Range Bag Kit'}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-[#64748B]">
                  Select firearms and ammo stock to pack for this kit.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close range bag editor"
                  className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <form onSubmit={handleSaveBag} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">Kit Name</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={bagName}
                    onChange={(e) => setBagName(e.target.value)}
                    placeholder="e.g. Steel Challenge Kit"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">Purpose</label>
                  <select
                    value={bagPurpose}
                    onChange={(e) => setBagPurpose(e.target.value as RangeBagPurpose)}
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="range-day">Range Day</option>
                    <option value="competition">Competition Match</option>
                    <option value="training">Tactical Training</option>
                    <option value="home-defense">Ready Kit</option>
                  </select>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-[#111827]">
                  Select Vault Firearms (First selected = Primary in Virtual Range)
                </span>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2">
                  {firearms.map((f) => {
                    const selected = selectedFirearmIds.includes(f.id);
                    return (
                      <label
                        key={f.id}
                        className="flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs hover:bg-white"
                      >
                        <span className="flex items-center gap-2 text-[#111827]">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleFirearmSelection(f.id)}
                            className="h-3.5 w-3.5 accent-[#4F46E5]"
                          />
                          {f.nickname}
                        </span>
                        <span className="font-mono text-[10px] text-[#64748B]">
                          {f.caliber} · {PLATFORMS[f.platformId].code}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-[#111827]">
                    Linked Vault Ammo Lot
                  </label>
                  <select
                    value={selectedAmmoLotId}
                    onChange={(e) => setSelectedAmmoLotId(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="">None linked</option>
                    {ammoLots.map((lot) => (
                      <option key={lot.id} value={lot.id}>
                        {lot.caliber} · {lot.brand} {lot.grain}gr ({lot.roundsOnHand} rds)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">
                    Planned Rounds
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    step={25}
                    value={plannedRounds}
                    onChange={(e) => setPlannedRounds(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-1.5 font-mono text-xs text-[#111827]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#111827]">
                    Spare Magazines
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={spareMagCount}
                    onChange={(e) => setSpareMagCount(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-1.5 font-mono text-xs text-[#111827]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#111827]">
                  Range Notes (Optional)
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={bagNotes}
                  onChange={(e) => setBagNotes(e.target.value)}
                  placeholder="e.g. Confirm 15m zero and run 3 Bill Drills"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs text-[#111827]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#F1F5F9] pt-4">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-[#E5E7EB] px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className="rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4338CA]"
                >
                  {editingBagId ? 'Save Kit Changes' : 'Create Range Bag'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
