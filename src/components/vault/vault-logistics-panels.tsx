import React, { useMemo, useState } from 'react';
import { BatteryCharging, CalendarClock, Minus, Package, Plus, Trash2, Wrench } from 'lucide-react';
import { formatCurrency } from '../../lib/utils/cn';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import type { VaultFirearm } from '../../types/vault';
import type { VaultMaintenanceLogType } from '../../types/vault-logistics';

const LOG_TYPE_LABELS: Record<VaultMaintenanceLogType, string> = {
  cleaning: 'Routine Cleaning',
  'optic-battery': 'Optic CR2032 Battery',
  'recoil-spring': 'Recoil Spring Service',
  inspection: 'Safety Inspection',
};

export const VaultAmmoPanel: React.FC = () => {
  const ammoLots = useVaultLogisticsStore((s) => s.ammoLots);
  const upsertAmmoLot = useVaultLogisticsStore((s) => s.upsertAmmoLot);
  const adjustAmmoRounds = useVaultLogisticsStore((s) => s.adjustAmmoRounds);
  const deleteAmmoLot = useVaultLogisticsStore((s) => s.deleteAmmoLot);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [caliber, setCaliber] = useState('9mm Luger');
  const [brand, setBrand] = useState('');
  const [grain, setGrain] = useState('124');
  const [bulletType, setBulletType] = useState('FMJ');
  const [roundsOnHand, setRoundsOnHand] = useState('250');
  const [costPerBox, setCostPerBox] = useState('14.50');
  const [boxSize, setBoxSize] = useState('50');
  const [storageLocation, setStorageLocation] = useState('Ammo Can A');

  const summary = useMemo(() => {
    const totalRounds = ammoLots.reduce((acc, l) => acc + l.roundsOnHand, 0);
    const calibers = new Set(ammoLots.map((l) => l.caliber)).size;
    const estValue = ammoLots.reduce(
      (acc, l) => acc + (l.roundsOnHand / Math.max(1, l.boxSize)) * l.costPerBox,
      0
    );
    return { totalRounds, calibers, estValue };
  }, [ammoLots]);

  const handleAddLot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!brand.trim()) return;
    upsertAmmoLot({
      caliber,
      brand,
      grain: Number(grain) || 124,
      bulletType,
      roundsOnHand: Number(roundsOnHand) || 0,
      costPerBox: Number(costPerBox) || 0,
      boxSize: Number(boxSize) || 50,
      storageLocation,
    });
    pushToast({
      title: 'Ammunition lot added',
      description: `${roundsOnHand} rds of ${brand} ${caliber} logged to inventory.`,
      tone: 'success',
    });
    setBrand('');
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Ammo Summary Strip */}
      <div className="grid grid-cols-3 divide-x divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-white">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Rounds On Hand</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {summary.totalRounds.toLocaleString()}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Calibers Stocked</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {summary.calibers}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Estimated Stock Value</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {formatCurrency(Math.round(summary.estValue))}
          </p>
        </div>
      </div>

      {/* Add Lot Form */}
      <form
        onSubmit={handleAddLot}
        className="rounded-xl border border-[#E5E7EB] bg-white p-4"
      >
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
          <Package className="h-3.5 w-3.5 text-[#6366F1]" />
          Add Ammunition Lot
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
          <input
            type="text"
            value={caliber}
            onChange={(e) => setCaliber(e.target.value)}
            placeholder="Caliber"
            aria-label="Caliber"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <input
            type="text"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="Brand (e.g. Blazer)"
            aria-label="Brand"
            required
            className="col-span-2 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <input
            type="number"
            min={15}
            max={600}
            value={grain}
            onChange={(e) => setGrain(e.target.value)}
            placeholder="Grain"
            aria-label="Bullet weight grain"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-mono text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <input
            type="text"
            value={bulletType}
            onChange={(e) => setBulletType(e.target.value)}
            placeholder="FMJ / JHP"
            aria-label="Bullet type"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <input
            type="number"
            min={0}
            value={roundsOnHand}
            onChange={(e) => setRoundsOnHand(e.target.value)}
            placeholder="Rounds"
            aria-label="Rounds on hand"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-mono text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <input
            type="number"
            step="0.01"
            min={0}
            value={costPerBox}
            onChange={(e) => setCostPerBox(e.target.value)}
            placeholder="$/Box"
            aria-label="Cost per box"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-mono text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Lot
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#64748B]">
          <label className="inline-flex items-center gap-1.5">
            Box Size:
            <input
              type="number"
              min={1}
              value={boxSize}
              onChange={(e) => setBoxSize(e.target.value)}
              className="w-16 rounded border border-[#E5E7EB] px-1.5 py-0.5 font-mono text-[#111827]"
            />
          </label>
          <label className="inline-flex items-center gap-1.5">
            Storage:
            <input
              type="text"
              value={storageLocation}
              onChange={(e) => setStorageLocation(e.target.value)}
              className="w-44 rounded border border-[#E5E7EB] px-2 py-0.5 text-[#111827]"
            />
          </label>
        </div>
      </form>

      {/* Inventory Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
        <table className="w-full min-w-[700px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]">
              <th className="px-4 py-3 font-medium">Caliber &amp; Load</th>
              <th className="px-3 py-3 font-medium">Brand</th>
              <th className="px-3 py-3 font-medium">Storage</th>
              <th className="px-3 py-3 text-right font-medium">$/Rd</th>
              <th className="px-3 py-3 text-right font-medium">Rounds</th>
              <th className="px-4 py-3 text-right font-medium">Adjust</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {ammoLots.map((lot) => {
              const cpr = lot.costPerBox / Math.max(1, lot.boxSize);
              return (
                <tr key={lot.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-3 font-semibold text-[#111827]">
                    {lot.caliber} · {lot.grain}gr {lot.bulletType}
                  </td>
                  <td className="px-3 py-3 text-[#475569]">{lot.brand}</td>
                  <td className="px-3 py-3 text-[#64748B]">{lot.storageLocation}</td>
                  <td className="px-3 py-3 text-right font-mono text-[#475569] tabular-nums">
                    ${cpr.toFixed(2)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-semibold text-[#111827] tabular-nums">
                    {lot.roundsOnHand.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => adjustAmmoRounds(lot.id, -50)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#E5E7EB] bg-white px-2 py-1 font-mono text-[11px] text-[#475569] hover:bg-[#F1F5F9]"
                      >
                        <Minus className="h-3 w-3" />
                        50
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustAmmoRounds(lot.id, 50)}
                        className="inline-flex items-center gap-0.5 rounded border border-[#E5E7EB] bg-white px-2 py-1 font-mono text-[11px] text-[#111827] hover:bg-[#F1F5F9]"
                      >
                        <Plus className="h-3 w-3" />
                        50
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAmmoLot(lot.id)}
                        aria-label={`Delete ${lot.brand}`}
                        className="rounded p-1 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface VaultMaintenancePanelProps {
  firearms: VaultFirearm[];
}

export const VaultMaintenancePanel: React.FC<VaultMaintenancePanelProps> = ({ firearms }) => {
  const logs = useVaultLogisticsStore((s) => s.maintenanceLogs);
  const addMaintenanceLog = useVaultLogisticsStore((s) => s.addMaintenanceLog);
  const deleteMaintenanceLog = useVaultLogisticsStore((s) => s.deleteMaintenanceLog);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [firearmId, setFirearmId] = useState(firearms[0]?.id ?? '');
  const [logType, setLogType] = useState<VaultMaintenanceLogType>('optic-battery');
  const [loggedDate, setLoggedDate] = useState(new Date().toISOString().slice(0, 10));
  const [nextDueDate, setNextDueDate] = useState('');
  const [notes, setNotes] = useState('');

  const firearmMap = useMemo(() => {
    const m = new Map<string, VaultFirearm>();
    firearms.forEach((f) => m.set(f.id, f));
    return m;
  }, [firearms]);

  const upcomingReminders = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return logs
      .filter((l) => Boolean(l.nextDueDate))
      .map((l) => ({
        log: l,
        firearm: firearmMap.get(l.firearmId),
        overdue: Boolean(l.nextDueDate && l.nextDueDate < today),
      }))
      .sort((a, b) => (a.log.nextDueDate ?? '').localeCompare(b.log.nextDueDate ?? ''));
  }, [logs, firearmMap]);

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = firearmId || firearms[0]?.id;
    if (!targetId) return;
    const gun = firearmMap.get(targetId);
    addMaintenanceLog({
      firearmId: targetId,
      logType,
      loggedDate,
      nextDueDate: nextDueDate || undefined,
      roundCountAtLog: gun?.roundCount ?? 0,
      notes,
    });
    pushToast({
      title: 'Maintenance entry logged',
      description: `${LOG_TYPE_LABELS[logType]} recorded for ${gun?.nickname ?? 'Firearm'}.`,
      tone: 'success',
    });
    setNotes('');
    setNextDueDate('');
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Upcoming Service & CR2032 Battery Reminders */}
      {upcomingReminders.length > 0 && (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
            <CalendarClock className="h-3.5 w-3.5 text-[#6366F1]" />
            Scheduled Reminders (Batteries, Springs &amp; Service)
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {upcomingReminders.slice(0, 6).map(({ log, firearm, overdue }) => (
              <div
                key={log.id}
                className={`rounded-lg border p-3 ${
                  overdue
                    ? 'border-[#FDE68A] bg-[#FFFBEB]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111827]">
                    {log.logType === 'optic-battery' ? (
                      <BatteryCharging className="h-3.5 w-3.5 text-[#4F46E5]" />
                    ) : (
                      <Wrench className="h-3.5 w-3.5 text-[#64748B]" />
                    )}
                    {LOG_TYPE_LABELS[log.logType]}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold ${
                      overdue ? 'text-[#B45309]' : 'text-[#64748B]'
                    }`}
                  >
                    Due {log.nextDueDate}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-[#334155]">
                  {firearm?.nickname ?? log.firearmId}
                </p>
                {log.notes && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[#64748B]">{log.notes}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New Maintenance Entry Form */}
      <form
        onSubmit={handleLogSubmit}
        className="rounded-xl border border-[#E5E7EB] bg-white p-4"
      >
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
          <Wrench className="h-3.5 w-3.5 text-[#6366F1]" />
          Log Maintenance or Battery Replacement
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={firearmId}
            onChange={(e) => setFirearmId(e.target.value)}
            aria-label="Select firearm"
            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          >
            {firearms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nickname}
              </option>
            ))}
          </select>

          <select
            value={logType}
            onChange={(e) => setLogType(e.target.value as VaultMaintenanceLogType)}
            aria-label="Service type"
            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          >
            {(Object.keys(LOG_TYPE_LABELS) as VaultMaintenanceLogType[]).map((t) => (
              <option key={t} value={t}>
                {LOG_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={loggedDate}
            onChange={(e) => setLoggedDate(e.target.value)}
            aria-label="Service date"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-mono text-xs text-[#111827]"
          />

          <input
            type="date"
            value={nextDueDate}
            onChange={(e) => setNextDueDate(e.target.value)}
            aria-label="Next due reminder date"
            title="Optional next reminder date"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 font-mono text-xs text-[#111827]"
          />

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (e.g. CR2032 cell, 15lb spring)"
            aria-label="Maintenance notes"
            className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
          />

          <button
            type="submit"
            disabled={firearms.length === 0}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Entry
          </button>
        </div>
      </form>

      {/* Logbook Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
        <table className="w-full min-w-[700px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]">
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-3 py-3 font-medium">Firearm</th>
              <th className="px-3 py-3 font-medium">Service Type</th>
              <th className="px-3 py-3 text-right font-medium">Rounds</th>
              <th className="px-3 py-3 font-medium">Next Due</th>
              <th className="px-3 py-3 font-medium">Notes</th>
              <th className="px-4 py-3 text-right font-medium">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {logs.map((entry) => (
              <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                <td className="px-4 py-3 font-mono text-[#475569] tabular-nums">
                  {entry.loggedDate}
                </td>
                <td className="px-3 py-3 font-semibold text-[#111827]">
                  {firearmMap.get(entry.firearmId)?.nickname ?? 'Vault Firearm'}
                </td>
                <td className="px-3 py-3 font-medium text-[#4F46E5]">
                  {LOG_TYPE_LABELS[entry.logType]}
                </td>
                <td className="px-3 py-3 text-right font-mono text-[#111827] tabular-nums">
                  {entry.roundCountAtLog.toLocaleString()}
                </td>
                <td className="px-3 py-3 font-mono text-[#64748B] tabular-nums">
                  {entry.nextDueDate ?? '—'}
                </td>
                <td className="px-3 py-3 text-[#475569]">{entry.notes ?? '—'}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => deleteMaintenanceLog(entry.id)}
                    aria-label="Delete maintenance entry"
                    className="rounded p-1 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
