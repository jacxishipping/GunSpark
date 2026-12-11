import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Download, Eye, EyeOff, FileText, Printer, X } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency } from '../../lib/utils/cn';
import { VAULT_STATUS_LABELS, type VaultFirearm } from '../../types/vault';
import type { VaultAmmoLot } from '../../types/vault-logistics';

interface VaultInsuranceReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  firearms: VaultFirearm[];
  ammoLots: VaultAmmoLot[];
}

function getFirearmValue(item: VaultFirearm): number {
  if (item.purchasePrice !== undefined) return item.purchasePrice;
  return calculateBuildStatistics({
    platformId: item.platformId,
    globalFinish: item.globalFinish,
    equipped: item.equipped,
    slotFinishes: item.slotFinishes,
  }).totalMsrp;
}

function maskSerial(serial?: string, reveal = false): string {
  if (!serial) return '—';
  if (reveal) return serial;
  if (serial.length <= 4) return '••••';
  return `••••-${serial.slice(-4)}`;
}

export const VaultInsuranceReportDialog: React.FC<VaultInsuranceReportDialogProps> = ({
  open,
  onOpenChange,
  firearms,
  ammoLots,
}) => {
  const [revealSerials, setRevealSerials] = useState(false);

  const totals = useMemo(() => {
    const firearmValue = firearms.reduce((sum, f) => sum + getFirearmValue(f), 0);
    const ammoRounds = ammoLots.reduce((sum, lot) => sum + lot.roundsOnHand, 0);
    const ammoValue = ammoLots.reduce(
      (sum, lot) => sum + (lot.roundsOnHand / Math.max(1, lot.boxSize)) * lot.costPerBox,
      0
    );
    return {
      firearmValue,
      ammoRounds,
      ammoValue,
      combinedValue: firearmValue + ammoValue,
    };
  }, [firearms, ammoLots]);

  const handleExportCsv = () => {
    const headers = [
      'Nickname',
      'Manufacturer',
      'Model',
      'Caliber',
      'Serial Number',
      'Condition',
      'Status',
      'Safe Location',
      'Round Count',
      'Estimated Value (USD)',
    ];
    const rows = firearms.map((f) => [
      f.nickname,
      f.manufacturer,
      f.modelName,
      f.caliber,
      maskSerial(f.serialNumber, revealSerials),
      f.condition,
      VAULT_STATUS_LABELS[f.status],
      f.storageLocation,
      String(f.roundCount),
      String(getFirearmValue(f)),
    ]);

    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gun-vault-insurance-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45 print:hidden" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[95vw] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl print:static print:max-h-none print:w-full print:max-w-none print:translate-x-0 print:translate-y-0 print:border-0 print:shadow-none">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-6 py-4 print:border-b-2 print:border-[#111827]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5] print:hidden">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <Dialog.Title className="text-base font-semibold text-[#111827]">
                  Vault Inventory &amp; Insurance Valuation Report
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Generated {new Date().toLocaleDateString()} · True Precision 3D Pro Gun Vault
                </Dialog.Description>
              </div>
            </div>

            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setRevealSerials((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#111827]"
              >
                {revealSerials ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {revealSerials ? 'Mask Serials' : 'Include Full Serials'}
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close report"
                  className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Printable Body */}
          <div className="studio-scroll flex-1 overflow-y-auto px-6 py-5">
            {/* Valuation Summary */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                <p className="text-[11px] font-medium text-[#64748B]">Firearms Logged</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#111827] tabular-nums">
                  {firearms.length}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                <p className="text-[11px] font-medium text-[#64748B]">Firearm Valuation</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#111827] tabular-nums">
                  {formatCurrency(totals.firearmValue)}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                <p className="text-[11px] font-medium text-[#64748B]">
                  Ammo Stock ({totals.ammoRounds.toLocaleString()} rds)
                </p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#111827] tabular-nums">
                  {formatCurrency(Math.round(totals.ammoValue))}
                </p>
              </div>
              <div className="rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] p-3.5">
                <p className="text-[11px] font-semibold text-[#4F46E5]">Total Insured Value</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#312E81] tabular-nums">
                  {formatCurrency(Math.round(totals.combinedValue))}
                </p>
              </div>
            </div>

            {/* Firearms Schedule */}
            <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-[#475569]">
              Schedule A — Firearms Ledger
            </h3>
            <div className="mt-2 overflow-x-auto rounded-lg border border-[#E5E7EB]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]">
                    <th className="px-3 py-2.5 font-medium">Firearm</th>
                    <th className="px-3 py-2.5 font-medium">Caliber</th>
                    <th className="px-3 py-2.5 font-medium">Serial</th>
                    <th className="px-3 py-2.5 font-medium">Condition</th>
                    <th className="px-3 py-2.5 font-medium">Location</th>
                    <th className="px-3 py-2.5 text-right font-medium">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {firearms.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#111827]">{item.nickname}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {item.manufacturer} {item.modelName} ({PLATFORMS[item.platformId].code})
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155]">{item.caliber}</td>
                      <td className="px-3 py-2.5 font-mono text-[#334155] tabular-nums">
                        {maskSerial(item.serialNumber, revealSerials)}
                      </td>
                      <td className="px-3 py-2.5 text-[#334155]">{item.condition}</td>
                      <td className="px-3 py-2.5 text-[#334155]">{item.storageLocation}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#111827] tabular-nums">
                        {formatCurrency(getFirearmValue(item))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Ammunition Schedule */}
            {ammoLots.length > 0 && (
              <>
                <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-[#475569]">
                  Schedule B — Ammunition Inventory
                </h3>
                <div className="mt-2 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]">
                        <th className="px-3 py-2 font-medium">Caliber &amp; Load</th>
                        <th className="px-3 py-2 font-medium">Brand</th>
                        <th className="px-3 py-2 font-medium">Storage</th>
                        <th className="px-3 py-2 text-right font-medium">Rounds</th>
                        <th className="px-3 py-2 text-right font-medium">Est. Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {ammoLots.map((lot) => {
                        const lotValue =
                          (lot.roundsOnHand / Math.max(1, lot.boxSize)) * lot.costPerBox;
                        return (
                          <tr key={lot.id}>
                            <td className="px-3 py-2 font-medium text-[#111827]">
                              {lot.caliber} · {lot.grain}gr {lot.bulletType}
                            </td>
                            <td className="px-3 py-2 text-[#475569]">{lot.brand}</td>
                            <td className="px-3 py-2 text-[#475569]">{lot.storageLocation}</td>
                            <td className="px-3 py-2 text-right font-mono text-[#111827] tabular-nums">
                              {lot.roundsOnHand.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-medium text-[#111827] tabular-nums">
                              {formatCurrency(Math.round(lotValue))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
