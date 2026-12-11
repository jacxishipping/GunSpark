import React, { useState } from 'react';
import { ArrowRight, Box, X } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { usePreferencesStore } from '../../stores/preferences-store';
import type { SavedBuild } from '../../types/build';
import { ALL_SLOTS, SLOT_LABELS } from '../../types/component';
import { Dual3DCompareCanvas } from './dual-3d-compare-canvas';

interface BuildComparisonProps {
  buildA: SavedBuild;
  buildB: SavedBuild;
  onClose: () => void;
}

export const BuildComparison: React.FC<BuildComparisonProps> = ({ buildA, buildB, onClose }) => {
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const [show3DCompare, setShow3DCompare] = useState(true);

  const statsA = calculateBuildStatistics(buildA);
  const statsB = calculateBuildStatistics(buildB);

  const priceDelta = statsB.totalMsrp - statsA.totalMsrp;
  const weightDelta = Number((statsB.totalWeightOz - statsA.totalWeightOz).toFixed(1));
  const recoilDelta = statsB.fictionalRecoilRating - statsA.fictionalRecoilRating;
  const accuracyDelta = statsB.virtualAccuracyRating - statsA.virtualAccuracyRating;

  const formatDelta = (val: number, suffix = '') => {
    if (val === 0) return 'Same';
    return `${val > 0 ? '+' : ''}${val}${suffix}`;
  };

  return (
    <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
      <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
        <div>
          <h2 className="text-base font-semibold text-[#111827]">Side-by-Side Comparison</h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Differences between <span className="font-medium text-[#111827]">{buildA.name}</span>{' '}
            <ArrowRight className="inline h-3 w-3 text-[#94A3B8]" />{' '}
            <span className="font-medium text-[#111827]">{buildB.name}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShow3DCompare((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              show3DCompare
                ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            {show3DCompare ? 'Hide 3D Split' : '3D Split View'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
            aria-label="Close comparison"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Synchronized Split-Screen 3D Viewport */}
      {show3DCompare && (
        <div className="mt-4">
          <Dual3DCompareCanvas buildA={buildA} buildB={buildB} />
        </div>
      )}

      {/* Key Metrics Comparison */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[600px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#E5E7EB] text-[#64748B]">
              <th className="py-2 pr-4 font-medium">Attribute</th>
              <th className="py-2 px-4 font-semibold text-[#111827]">{buildA.name}</th>
              <th className="py-2 px-4 font-semibold text-[#111827]">{buildB.name}</th>
              <th className="py-2 pl-4 text-right font-medium">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            <tr className={buildA.platformId !== buildB.platformId ? 'bg-[#EEF2FF]/35' : ''}>
              <td className="py-2.5 pr-4 text-[#64748B]">Platform</td>
              <td className="py-2.5 px-4 font-medium text-[#111827]">
                {PLATFORMS[buildA.platformId].name}
              </td>
              <td className="py-2.5 px-4 font-medium text-[#111827]">
                {PLATFORMS[buildB.platformId].name}
              </td>
              <td className="py-2.5 pl-4 text-right text-[#64748B]">
                {buildA.platformId === buildB.platformId ? 'Same' : 'Different'}
              </td>
            </tr>

            <tr className={priceDelta !== 0 ? 'bg-[#EEF2FF]/35' : ''}>
              <td className="py-2.5 pr-4 text-[#64748B]">Simulated MSRP</td>
              <td className="py-2.5 px-4 font-mono font-medium text-[#111827] tabular-nums">
                {formatCurrency(statsA.totalMsrp)}
              </td>
              <td className="py-2.5 px-4 font-mono font-medium text-[#111827] tabular-nums">
                {formatCurrency(statsB.totalMsrp)}
              </td>
              <td
                className={`py-2.5 pl-4 text-right font-mono font-medium tabular-nums ${
                  priceDelta > 0
                    ? 'text-[#D97706]'
                    : priceDelta < 0
                      ? 'text-[#16A34A]'
                      : 'text-[#64748B]'
                }`}
              >
                {priceDelta === 0
                  ? 'Same'
                  : `${priceDelta > 0 ? '+' : '-'}${formatCurrency(Math.abs(priceDelta))}`}
              </td>
            </tr>

            <tr className={weightDelta !== 0 ? 'bg-[#EEF2FF]/35' : ''}>
              <td className="py-2.5 pr-4 text-[#64748B]">Simulated Weight</td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {formatWeight(statsA.totalWeightOz, unitSystem)}
              </td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {formatWeight(statsB.totalWeightOz, unitSystem)}
              </td>
              <td className="py-2.5 pl-4 text-right font-mono text-[#64748B] tabular-nums">
                {weightDelta === 0
                  ? 'Same'
                  : `${weightDelta > 0 ? '+' : ''}${formatWeight(weightDelta, unitSystem)}`}
              </td>
            </tr>

            <tr className={recoilDelta !== 0 ? 'bg-[#EEF2FF]/35' : ''}>
              <td className="py-2.5 pr-4 text-[#64748B]">Fictional Recoil Control</td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {statsA.fictionalRecoilRating} / 100
              </td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {statsB.fictionalRecoilRating} / 100
              </td>
              <td
                className={`py-2.5 pl-4 text-right font-mono font-medium tabular-nums ${
                  recoilDelta > 0
                    ? 'text-[#16A34A]'
                    : recoilDelta < 0
                      ? 'text-[#D97706]'
                      : 'text-[#64748B]'
                }`}
              >
                {formatDelta(recoilDelta, ' pts')}
              </td>
            </tr>

            <tr className={accuracyDelta !== 0 ? 'bg-[#EEF2FF]/35' : ''}>
              <td className="py-2.5 pr-4 text-[#64748B]">Virtual Accuracy Rating</td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {statsA.virtualAccuracyRating} / 100
              </td>
              <td className="py-2.5 px-4 font-mono text-[#111827] tabular-nums">
                {statsB.virtualAccuracyRating} / 100
              </td>
              <td
                className={`py-2.5 pl-4 text-right font-mono font-medium tabular-nums ${
                  accuracyDelta > 0
                    ? 'text-[#16A34A]'
                    : accuracyDelta < 0
                      ? 'text-[#D97706]'
                      : 'text-[#64748B]'
                }`}
              >
                {formatDelta(accuracyDelta, ' pts')}
              </td>
            </tr>

            {/* Per-Slot Components & Finishes */}
            {ALL_SLOTS.map((slot) => {
              const idA = buildA.equipped[slot];
              const idB = buildB.equipped[slot];
              const compA = idA ? COMPONENT_BY_ID[idA] : null;
              const compB = idB ? COMPONENT_BY_ID[idB] : null;
              const finA = getFinishById(buildA.slotFinishes[slot] ?? buildA.globalFinish);
              const finB = getFinishById(buildB.slotFinishes[slot] ?? buildB.globalFinish);
              const isDiff = idA !== idB || finA.id !== finB.id;

              return (
                <tr key={slot} className={isDiff ? 'bg-[#EEF2FF]/35' : ''}>
                  <td className="py-2.5 pr-4 font-mono text-[11px] text-[#64748B]">
                    {SLOT_LABELS[slot].short}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="font-medium text-[#111827]">
                      {compA ? compA.name : '— Empty'}
                    </span>
                    {compA && (
                      <span className="ml-1.5 text-[#64748B]">· {finA.shortName}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="font-medium text-[#111827]">
                      {compB ? compB.name : '— Empty'}
                    </span>
                    {compB && (
                      <span className="ml-1.5 text-[#64748B]">· {finB.shortName}</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-4 text-right text-[11px]">
                    {isDiff ? (
                      <span className="font-medium text-[#4F46E5]">Changed</span>
                    ) : (
                      <span className="text-[#94A3B8]">Match</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
