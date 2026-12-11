import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Camera, Download, FileText, Printer, RefreshCw, X } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { ALL_SLOTS, SLOT_LABELS } from '../../types/component';
import { captureStudioSnapshot } from '../three/viewport-capture';

interface SpecSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

export const SpecSheetDialog: React.FC<SpecSheetDialogProps> = ({ open, onOpenChange }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);

  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [exportingCard, setExportingCard] = useState(false);

  const platform = PLATFORMS[platformId];

  const stats = useMemo(
    () =>
      calculateBuildStatistics({
        platformId,
        globalFinish,
        equipped,
        slotFinishes,
      }),
    [platformId, globalFinish, equipped, slotFinishes]
  );

  const bomRows = useMemo(() => {
    return ALL_SLOTS.map((slot) => {
      const compId = equipped[slot];
      if (!compId) return null;
      const comp = COMPONENT_BY_ID[compId];
      if (!comp) return null;
      const fin = getFinishById(slotFinishes[slot] ?? globalFinish ?? comp.defaultFinish);
      return {
        slot,
        slotLabel: SLOT_LABELS[slot].label,
        sku: comp.sku,
        name: comp.name,
        finishName: fin.name,
        price: comp.price,
        finishDelta: fin.priceDelta,
        lineTotal: comp.price + fin.priceDelta,
        weightOz: comp.weightOz,
      };
    }).filter((r): r is NonNullable<typeof r> => r !== null);
  }, [equipped, slotFinishes, globalFinish]);

  const retakeSnapshot = () => {
    const captured = captureStudioSnapshot();
    setSnapshotUrl(captured);
  };

  useEffect(() => {
    if (open) {
      retakeSnapshot();
    }
  }, [open]);

  const slugBase = (activeBuildName || platform.code)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleDownloadRenderPng = () => {
    if (!snapshotUrl) return;
    triggerDownload(snapshotUrl, `${slugBase || 'studio'}-3d-render.png`);
    pushToast({
      title: '3D snapshot downloaded',
      description: 'High-resolution PNG saved from the studio viewport.',
      tone: 'success',
    });
  };

  const handleDownloadSpecCardPng = async () => {
    setExportingCard(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1120;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crisp studio white backdrop
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header bar
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, canvas.width, 124);
      ctx.strokeStyle = '#E5E7EB';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 124);
      ctx.lineTo(canvas.width, 124);
      ctx.stroke();

      ctx.fillStyle = '#6366F1';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.fillText('TRUE PRECISION 3D PRO · BUILD SPECIFICATION SHEET', 56, 48);

      ctx.fillStyle = '#111827';
      ctx.font = '700 32px Inter, system-ui, sans-serif';
      ctx.fillText(activeBuildName || `${platform.code} Studio Build`, 56, 94);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#111827';
      ctx.font = '700 30px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(formatCurrency(stats.totalMsrp), 1544, 68);
      ctx.fillStyle = '#64748B';
      ctx.font = '500 18px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${platform.name} · ${formatWeight(stats.totalWeightOz, unitSystem)} · ${stats.finishSummary}`,
        1544,
        100
      );
      ctx.textAlign = 'left';

      // Left image frame for 3D snapshot
      ctx.fillStyle = '#F4F6FA';
      ctx.fillRect(56, 160, 740, 560);
      ctx.strokeStyle = '#E5E7EB';
      ctx.strokeRect(56, 160, 740, 560);

      if (snapshotUrl) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.min(720 / img.width, 540 / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            ctx.drawImage(img, 56 + (740 - dw) / 2, 160 + (560 - dh) / 2, dw, dh);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = snapshotUrl;
        });
      }

      // Metric summary cards below image
      const metrics = [
        { label: 'TOTAL MSRP', value: formatCurrency(stats.totalMsrp) },
        { label: 'EST. WEIGHT', value: formatWeight(stats.totalWeightOz, unitSystem) },
        { label: 'CONTROL INDEX', value: `${stats.fictionalRecoilRating}/100` },
        { label: 'PRECISION INDEX', value: `${stats.virtualAccuracyRating}/100` },
      ];
      metrics.forEach((m, idx) => {
        const mx = 56 + idx * 189;
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(mx, 748, 173, 96);
        ctx.strokeStyle = '#E5E7EB';
        ctx.strokeRect(mx, 748, 173, 96);
        ctx.fillStyle = '#64748B';
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillText(m.label, mx + 16, 780);
        ctx.fillStyle = '#111827';
        ctx.font = '700 24px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(m.value, mx + 16, 820);
      });

      // Right itemized Bill of Materials table
      const tableX = 836;
      const tableW = 708;
      ctx.fillStyle = '#111827';
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText('Itemized Specification & Finish Breakdown', tableX, 184);

      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(tableX, 204, tableW, 40);
      ctx.fillStyle = '#64748B';
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      ctx.fillText('SLOT / SKU', tableX + 14, 229);
      ctx.fillText('COMPONENT', tableX + 175, 229);
      ctx.fillText('FINISH', tableX + 465, 229);
      ctx.textAlign = 'right';
      ctx.fillText('LINE TOTAL', tableX + tableW - 14, 229);
      ctx.textAlign = 'left';

      bomRows.forEach((row, idx) => {
        const ry = 244 + idx * 66;
        ctx.strokeStyle = '#F1F5F9';
        ctx.beginPath();
        ctx.moveTo(tableX, ry + 66);
        ctx.lineTo(tableX + tableW, ry + 66);
        ctx.stroke();

        ctx.fillStyle = '#4F46E5';
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.fillText(row.slot, tableX + 14, ry + 28);
        ctx.fillStyle = '#64748B';
        ctx.font = '500 12px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(row.sku, tableX + 14, ry + 48);

        ctx.fillStyle = '#111827';
        ctx.font = '600 15px Inter, system-ui, sans-serif';
        const trimmedName = row.name.length > 26 ? `${row.name.slice(0, 25)}…` : row.name;
        ctx.fillText(trimmedName, tableX + 175, ry + 36);

        ctx.fillStyle = '#475569';
        ctx.font = '500 14px Inter, system-ui, sans-serif';
        ctx.fillText(row.finishName.slice(0, 18), tableX + 465, ry + 36);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#111827';
        ctx.font = '600 15px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(formatCurrency(row.lineTotal), tableX + tableW - 14, ry + 36);
        ctx.textAlign = 'left';
      });

      // Footer
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 14px Inter, system-ui, sans-serif';
      ctx.fillText(
        `Generated ${new Date().toLocaleDateString()} · True Precision 3D Pro Virtual Studio`,
        56,
        1076
      );

      triggerDownload(canvas.toDataURL('image/png'), `${slugBase || 'studio'}-spec-sheet.png`);
      pushToast({
        title: 'Spec sheet exported',
        description: 'Composite specification sheet saved as PNG.',
        tone: 'success',
      });
    } finally {
      setExportingCard(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25 print:hidden" />
        <Dialog.Content className="spec-sheet-print-root fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4 print:border-b-2">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <FileText className="h-4 w-4 text-[#6366F1]" />
                Studio Snapshot &amp; Spec Sheet
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                {activeBuildName || `${platform.code} Studio Build`} · {platform.name} ·{' '}
                {formatCurrency(stats.totalMsrp)}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827] print:hidden"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body */}
          <div className="studio-scroll flex-1 overflow-y-auto p-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* 3D Snapshot Frame */}
              <div className="flex flex-col">
                <div className="relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F4F6FA]">
                  {snapshotUrl ? (
                    <img
                      src={snapshotUrl}
                      alt="3D Studio Snapshot"
                      className="h-56 w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-56 items-center justify-center text-xs text-[#64748B]">
                      Open the 3D Studio to capture a live viewport snapshot.
                    </div>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
                    <span className="block text-[10px] font-medium text-[#64748B]">Total MSRP</span>
                    <span className="mt-0.5 block font-mono text-base font-semibold text-[#111827] tabular-nums">
                      {formatCurrency(stats.totalMsrp)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
                    <span className="block text-[10px] font-medium text-[#64748B]">Est. Weight</span>
                    <span className="mt-0.5 block font-mono text-base font-semibold text-[#111827] tabular-nums">
                      {formatWeight(stats.totalWeightOz, unitSystem)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Itemized SKU Table */}
              <div>
                <h3 className="text-xs font-semibold text-[#111827]">
                  Itemized Parts &amp; Finishes ({bomRows.length})
                </h3>
                <div className="mt-2 divide-y divide-[#F1F5F9] rounded-xl border border-[#E5E7EB]">
                  {bomRows.map((row) => (
                    <div
                      key={row.slot}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#111827]">{row.name}</p>
                        <p className="font-mono text-[10px] text-[#64748B]">
                          {row.slot} · {row.sku} · {row.finishName}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono font-semibold text-[#111827] tabular-nums">
                        {formatCurrency(row.lineTotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Export Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-[#F8FAFC] px-6 py-3.5 print:hidden">
            <button
              type="button"
              onClick={retakeSnapshot}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#111827]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retake Shot
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadRenderPng}
                disabled={!snapshotUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F1F5F9] disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5 text-[#64748B]" />
                3D Render PNG
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F1F5F9]"
              >
                <Printer className="h-3.5 w-3.5 text-[#64748B]" />
                Print / PDF
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadSpecCardPng()}
                disabled={exportingCard}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#4F46E5] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {exportingCard ? 'Rendering...' : 'Export Spec Sheet PNG'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
