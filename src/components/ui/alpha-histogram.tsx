import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Eye,
  FileDown,
  Gauge,
  Sparkles,
} from 'lucide-react';
import {
  aggregateAlphaHistograms,
  type AlphaHistogramData,
  type AlphaZone,
  type ChannelDistributionStats,
  type HistogramChannel,
} from '../../lib/utils/edge-auto-crop';
import {
  exportPrepressPdfReport,
  type PrepressPhotoSummary,
} from '../../lib/utils/prepress-pdf-report';

export interface PhotoHistogramMeta {
  label: string;
  fileName?: string;
  featherPx?: number;
  alphaThreshold?: number;
}

interface AlphaHistogramPanelProps {
  photoIds: string[];
  photoMetaById?: Record<string, PhotoHistogramMeta>;
  targetScope: 'all' | string;
  histogramsByPhotoId: Record<string, AlphaHistogramData>;
  mattePreviewEnabled: boolean;
  onToggleMattePreview: () => void;
  highlightedZone: AlphaZone | null;
  onChangeHighlightedZone: (zone: AlphaZone | null) => void;
  onQuickSuggestFeather?: () => void;
}

type InkDensityProfileId = 'standard' | 'archival' | 'newspaper' | 'custom';

const INK_DENSITY_PROFILES: Array<{
  id: Exclude<InkDensityProfileId, 'custom'>;
  label: string;
  limitPct: number;
}> = [
  { id: 'standard', label: 'Standard (300% Coated)', limitPct: 300 },
  { id: 'archival', label: 'Archival (260% Matte)', limitPct: 260 },
  { id: 'newspaper', label: 'Newspaper (240% Newsprint)', limitPct: 240 },
];

type ChannelMode = 'alpha' | 'rgb' | 'cmyk';

function isCmykChannel(
  channel: HistogramChannel
): channel is 'cyan' | 'magenta' | 'yellow' | 'black' {
  return (
    channel === 'cyan' ||
    channel === 'magenta' ||
    channel === 'yellow' ||
    channel === 'black'
  );
}

function getZoneForBin(binIdx: number, totalBins: number, channel: HistogramChannel): AlphaZone {
  if (channel === 'alpha') {
    const valMid = ((binIdx + 0.5) / totalBins) * 255;
    if (valMid <= 15) return 'clear';
    if (valMid < 240) return 'feather';
    return 'solid';
  }
  if (isCmykChannel(channel)) {
    const pctMid = ((binIdx + 0.5) / totalBins) * 100;
    if (pctMid < 25) return 'clear';
    if (pctMid <= 75) return 'feather';
    return 'solid';
  }
  const valMid = ((binIdx + 0.5) / totalBins) * 255;
  if (valMid < 85) return 'clear';
  if (valMid <= 170) return 'feather';
  return 'solid';
}

const CHANNEL_META: Record<
  HistogramChannel,
  {
    mode: ChannelMode;
    label: string;
    shortLabel: string;
    accentText: string;
    barClass: (zone: AlphaZone) => string;
  }
> = {
  alpha: {
    mode: 'alpha',
    label: 'Alpha Matte',
    shortLabel: 'Alpha',
    accentText: 'text-[#4F46E5]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#94A3B8]'
        : zone === 'feather'
          ? 'bg-[#38BDF8]'
          : 'bg-[#818CF8]',
  },
  red: {
    mode: 'rgb',
    label: 'Red (R)',
    shortLabel: 'Red',
    accentText: 'text-[#DC2626]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#FCA5A5]'
        : zone === 'feather'
          ? 'bg-[#F87171]'
          : 'bg-[#EF4444]',
  },
  green: {
    mode: 'rgb',
    label: 'Green (G)',
    shortLabel: 'Green',
    accentText: 'text-[#16A34A]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#86EFAC]'
        : zone === 'feather'
          ? 'bg-[#4ADE80]'
          : 'bg-[#22C55E]',
  },
  blue: {
    mode: 'rgb',
    label: 'Blue (B)',
    shortLabel: 'Blue',
    accentText: 'text-[#2563EB]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#93C5FD]'
        : zone === 'feather'
          ? 'bg-[#60A5FA]'
          : 'bg-[#3B82F6]',
  },
  cyan: {
    mode: 'cmyk',
    label: 'Cyan (C)',
    shortLabel: 'Cyan',
    accentText: 'text-[#0284C7]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#7DD3FC]'
        : zone === 'feather'
          ? 'bg-[#38BDF8]'
          : 'bg-[#06B6D4]',
  },
  magenta: {
    mode: 'cmyk',
    label: 'Magenta (M)',
    shortLabel: 'Magenta',
    accentText: 'text-[#DB2777]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#F9A8D4]'
        : zone === 'feather'
          ? 'bg-[#F472B6]'
          : 'bg-[#EC4899]',
  },
  yellow: {
    mode: 'cmyk',
    label: 'Yellow (Y)',
    shortLabel: 'Yellow',
    accentText: 'text-[#B45309]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#FDE68A]'
        : zone === 'feather'
          ? 'bg-[#FACC15]'
          : 'bg-[#EAB308]',
  },
  black: {
    mode: 'cmyk',
    label: 'Black / Key (K)',
    shortLabel: 'Key (K)',
    accentText: 'text-[#1E293B]',
    barClass: (zone) =>
      zone === 'clear'
        ? 'bg-[#64748B]'
        : zone === 'feather'
          ? 'bg-[#94A3B8]'
          : 'bg-[#E2E8F0]',
  },
};

export const AlphaHistogramPanel: React.FC<AlphaHistogramPanelProps> = ({
  photoIds,
  photoMetaById,
  targetScope,
  histogramsByPhotoId,
  mattePreviewEnabled,
  onToggleMattePreview,
  highlightedZone,
  onChangeHighlightedZone,
  onQuickSuggestFeather,
}) => {
  const [channel, setChannel] = useState<HistogramChannel>('alpha');
  const [scaleMode, setScaleMode] = useState<'log' | 'linear'>('log');
  const [inkLimitPct, setInkLimitPct] = useState<number>(300);
  const [hasCustomizedLimit, setHasCustomizedLimit] = useState<boolean>(false);
  const [hoveredBin, setHoveredBin] = useState<number | null>(null);
  const [pinnedBin, setPinnedBin] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'done' | 'error'>('idle');

  const activeData = useMemo(() => {
    const ids = targetScope === 'all' ? photoIds : photoIds.filter((id) => id === targetScope);
    const matched = ids
      .map((id) => histogramsByPhotoId[id])
      .filter((item): item is AlphaHistogramData => Boolean(item));
    return aggregateAlphaHistograms(matched);
  }, [photoIds, targetScope, histogramsByPhotoId]);

  const channelStats: ChannelDistributionStats | null = useMemo(() => {
    if (!activeData || channel === 'alpha') return null;
    if (isCmykChannel(channel)) {
      return activeData.cmyk[channel];
    }
    return activeData.rgb[channel];
  }, [activeData, channel]);

  const bins = useMemo(() => {
    if (!activeData) return [];

    const counts =
      channel === 'alpha' ? activeData.counts : channelStats?.counts ?? activeData.counts;
    const denomPixels =
      channel === 'alpha'
        ? activeData.totalPixels
        : Math.max(1, channelStats?.mattePixels ?? 1);

    const maxCount = Math.max(1, ...counts);
    const logMax = Math.log10(maxCount + 1);

    return counts.map((count, index) => {
      const linearHeight = count / maxCount;
      const logHeight = logMax > 0 ? Math.log10(count + 1) / logMax : 0;
      const normalizedHeight =
        count === 0 ? 0.03 : Math.max(0.06, scaleMode === 'log' ? logHeight : linearHeight);
      const pct = (count / denomPixels) * 100;
      const startPct = Math.round((index / counts.length) * 100);
      const endPct = Math.round(((index + 1) / counts.length) * 100);
      const startVal = Math.round((index / counts.length) * 255);
      const endVal = Math.round(((index + 1) / counts.length) * 255);
      const zone = getZoneForBin(index, counts.length, channel);
      return {
        index,
        count,
        pct,
        startPct,
        endPct,
        startVal,
        endVal,
        zone,
        heightRatio: normalizedHeight,
      };
    });
  }, [activeData, channelStats, scaleMode, channel]);

  const inkAudit = useMemo(() => {
    if (!activeData) return null;
    const { cyan, magenta, yellow, black, meanTacPct, peakTacPct, tacBuckets } = activeData.cmyk;
    const outOfGamutPct = activeData.cmyk.outOfGamutPct ?? 0;
    const mattePixels = black.mattePixels;
    const thresholdIdx = Math.floor(inkLimitPct / 10);
    let overPixels = 0;
    for (let i = thresholdIdx; i < tacBuckets.length; i++) {
      overPixels += tacBuckets[i] ?? 0;
    }
    const overLimitPct =
      mattePixels > 0 ? Number(((overPixels / mattePixels) * 100).toFixed(1)) : 0;
    const exceedsLimit = overPixels > 0 || peakTacPct > inkLimitPct;
    const nearLimit =
      !exceedsLimit && (peakTacPct >= inkLimitPct - 25 || meanTacPct >= inkLimitPct - 50);

    const status = exceedsLimit ? 'over' : nearLimit ? 'near' : 'pass';
    const hasOutOfGamut = outOfGamutPct >= 0.5;

    const plateCandidates = [
      { id: 'cyan' as const, label: 'Cyan (C)', highPct: cyan.highPct, mean: cyan.meanValue },
      { id: 'magenta' as const, label: 'Magenta (M)', highPct: magenta.highPct, mean: magenta.meanValue },
      { id: 'yellow' as const, label: 'Yellow (Y)', highPct: yellow.highPct, mean: yellow.meanValue },
      { id: 'black' as const, label: 'Key (K)', highPct: black.highPct, mean: black.meanValue },
    ];
    const heaviestPlate = plateCandidates.reduce((best, cur) =>
      cur.highPct + cur.mean * 0.5 > best.highPct + best.mean * 0.5 ? cur : best
    );

    const scopedIds =
      targetScope === 'all' ? photoIds : photoIds.filter((id) => id === targetScope);
    const flaggedViews: string[] = [];
    scopedIds.forEach((id, idx) => {
      const hist = histogramsByPhotoId[id];
      if (!hist) return;
      let viewOver = 0;
      for (let i = thresholdIdx; i < hist.cmyk.tacBuckets.length; i++) {
        viewOver += hist.cmyk.tacBuckets[i] ?? 0;
      }
      const viewExceeds =
        viewOver > 0 ||
        hist.cmyk.peakTacPct > inkLimitPct ||
        (hist.cmyk.outOfGamutPct ?? 0) >= 0.5;
      if (viewExceeds) {
        flaggedViews.push(photoMetaById?.[id]?.label ?? `View ${idx + 1}`);
      }
    });

    const showWarning = status !== 'pass' || hasOutOfGamut;
    const isCritical = status === 'over' || outOfGamutPct >= 5;

    return {
      cMean: cyan.meanValue,
      mMean: magenta.meanValue,
      yMean: yellow.meanValue,
      kMean: black.meanValue,
      meanTacPct,
      peakTacPct,
      outOfGamutPct,
      hasOutOfGamut,
      overPixels,
      overLimitPct,
      status,
      heaviestPlate,
      flaggedViews,
      showWarning,
      isCritical,
    } as const;
  }, [activeData, inkLimitPct, targetScope, photoIds, histogramsByPhotoId, photoMetaById]);

  if (!activeData || !inkAudit) return null;

  const meta = CHANNEL_META[channel];
  const inspectedBinIndex = hoveredBin ?? pinnedBin;
  const inspectedBin = inspectedBinIndex !== null ? bins[inspectedBinIndex] ?? null : null;
  const isFullyOpaque = activeData.transparentPct === 0 && activeData.featheredPct === 0;

  return (
    <div className="mt-2.5 border-t border-[#F1F5F9] pt-2.5">
      {/* Header & Interactive Controls */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <BarChart3 className={`h-3.5 w-3.5 shrink-0 ${meta.accentText}`} />
          <span className="text-[11px] font-semibold text-[#111827]">
            Matte Histogram
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <select
            aria-label="Inspect matte histogram channel"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value as HistogramChannel);
              onChangeHighlightedZone(null);
              setPinnedBin(null);
              setHoveredBin(null);
            }}
            className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
          >
            <option value="alpha">Alpha Matte</option>
            <optgroup label="RGB Channels">
              <option value="red">Red (R)</option>
              <option value="green">Green (G)</option>
              <option value="blue">Blue (B)</option>
            </optgroup>
            <optgroup label="CMYK Separations">
              <option value="cyan">Cyan (C)</option>
              <option value="magenta">Magenta (M)</option>
              <option value="yellow">Yellow (Y)</option>
              <option value="black">Black / Key (K)</option>
            </optgroup>
          </select>

          <div
            role="group"
            aria-label="Histogram vertical scale"
            className="inline-flex rounded border border-[#E5E7EB] bg-[#F8FAFC] p-0.5"
          >
            <button
              type="button"
              onClick={() => setScaleMode('log')}
              className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap transition-colors ${
                scaleMode === 'log'
                  ? 'bg-white text-[#4F46E5] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Log
            </button>
            <button
              type="button"
              onClick={() => setScaleMode('linear')}
              className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap transition-colors ${
                scaleMode === 'linear'
                  ? 'bg-white text-[#4F46E5] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Linear
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleMattePreview}
            title="Overlay alpha matte density map on photo thumbnails"
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors ${
              mattePreviewEnabled
                ? 'border-[#38BDF8] bg-[#0F172A] text-[#38BDF8]'
                : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:border-[#6366F1] hover:text-[#111827]'
            }`}
          >
            <Eye className="h-2.5 w-2.5" />
            {mattePreviewEnabled ? 'Matte ON' : 'Matte View'}
          </button>
        </div>
      </div>

      {/* Live Unboxed Tabular Telemetry Line */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] tabular-nums">
        {inspectedBin ? (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[#111827]">
            <span className={`font-semibold ${meta.accentText}`}>
              {meta.mode === 'alpha'
                ? `Alpha ${inspectedBin.startPct}–${inspectedBin.endPct}%`
                : meta.mode === 'cmyk'
                  ? `${meta.shortLabel} ${inspectedBin.startPct}–${inspectedBin.endPct}% ink`
                  : `${meta.shortLabel} ${inspectedBin.startVal}–${inspectedBin.endVal}`}
            </span>
            <span className="text-[#94A3B8]" aria-hidden="true">
              ·
            </span>
            <span>{inspectedBin.pct.toFixed(1)}% density</span>
            <span className="text-[#94A3B8]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#64748B]">
              {inspectedBin.count.toLocaleString()} px
            </span>
            {pinnedBin !== null && (
              <button
                type="button"
                onClick={() => setPinnedBin(null)}
                className="ml-1 text-[9.5px] font-medium text-[#4F46E5] hover:underline"
              >
                Unpin
              </button>
            )}
          </div>
        ) : meta.mode === 'alpha' ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[#475569]">
            <span>
              Clear <strong className="font-semibold text-[#111827]">{activeData.transparentPct}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Feather <strong className="font-semibold text-[#0284C7]">{activeData.featheredPct}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Solid <strong className="font-semibold text-[#4F46E5]">{activeData.opaquePct}%</strong>
            </span>
          </div>
        ) : meta.mode === 'cmyk' ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[#475569]">
            <span>
              Light <strong className="font-semibold text-[#111827]">{channelStats?.lowPct ?? 0}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Mid <strong className="font-semibold text-[#111827]">{channelStats?.midPct ?? 0}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Heavy <strong className={`font-semibold ${meta.accentText}`}>{channelStats?.highPct ?? 0}%</strong>
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 text-[#475569]">
            <span>
              Low <strong className="font-semibold text-[#111827]">{channelStats?.lowPct ?? 0}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Mid <strong className="font-semibold text-[#111827]">{channelStats?.midPct ?? 0}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              High <strong className={`font-semibold ${meta.accentText}`}>{channelStats?.highPct ?? 0}%</strong>
            </span>
          </div>
        )}
        <span className="text-[9.5px] text-[#64748B]">
          {meta.mode === 'alpha'
            ? `Mean ${activeData.meanAlphaPct}%`
            : meta.mode === 'cmyk'
              ? `Mean ${channelStats?.meanValue ?? 0}% · TAC ${activeData.cmyk.meanTacPct}%`
              : `Mean ${channelStats?.meanValue ?? 0}/255`}
        </span>
      </div>

      {/* Interactive 32-Bin Matte Density Histogram Stage */}
      <div
        onMouseLeave={() => setHoveredBin(null)}
        className="relative rounded-md border border-[#E2E8F0] bg-[#0F172A] px-2 pt-2 pb-1.5 select-none"
      >
        {/* Subtle horizontal reference grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-2 bottom-5 flex flex-col justify-between"
        >
          <div className="border-t border-white/10" />
          <div className="border-t border-white/10" />
          <div className="border-t border-white/10" />
        </div>

        <div
          role="img"
          aria-label={
            meta.mode === 'alpha'
              ? `Alpha transparency histogram: ${activeData.transparentPct}% clear, ${activeData.featheredPct}% feathered, ${activeData.opaquePct}% solid`
              : meta.mode === 'cmyk'
                ? `${meta.label} pre-press ink separation histogram: mean ${channelStats?.meanValue ?? 0}% ink coverage, TAC ${activeData.cmyk.meanTacPct}%`
                : `${meta.label} matte channel histogram: mean ${channelStats?.meanValue ?? 0} of 255`
          }
          className="relative flex h-16 items-end gap-[2px]"
        >
          {bins.map((bin) => {
            const isHovered = hoveredBin === bin.index;
            const isPinned = pinnedBin === bin.index;
            const zoneDimmed =
              highlightedZone !== null && highlightedZone !== bin.zone && !isHovered && !isPinned;

            const barColorClass = meta.barClass(bin.zone);

            return (
              <button
                key={bin.index}
                type="button"
                aria-label={
                  meta.mode === 'alpha'
                    ? `Alpha ${bin.startPct} to ${bin.endPct} percent: ${bin.pct.toFixed(1)} percent of pixels`
                    : meta.mode === 'cmyk'
                      ? `${meta.shortLabel} ${bin.startPct} to ${bin.endPct} percent ink: ${bin.pct.toFixed(1)} percent of matte pixels`
                      : `${meta.shortLabel} ${bin.startVal} to ${bin.endVal}: ${bin.pct.toFixed(1)} percent of matte pixels`
                }
                onMouseEnter={() => setHoveredBin(bin.index)}
                onFocus={() => setHoveredBin(bin.index)}
                onBlur={() => setHoveredBin(null)}
                onClick={() =>
                  setPinnedBin((prev) => (prev === bin.index ? null : bin.index))
                }
                className="group relative flex h-full flex-1 cursor-pointer items-end focus:outline-none"
              >
                {(isHovered || isPinned) && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-1/2 w-[1px] -translate-x-1/2 bg-white/45"
                  />
                )}
                <span
                  style={{
                    transform: `scaleY(${bin.heightRatio})`,
                  }}
                  className={`block h-full w-full origin-bottom rounded-t-[1.5px] transition-transform duration-200 ease-out will-change-transform ${barColorClass} ${
                    isHovered || isPinned
                      ? 'brightness-125 ring-1 ring-white/80'
                      : zoneDimmed
                        ? 'opacity-25'
                        : 'opacity-90 group-hover:opacity-100'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Axis scale ticks */}
        {meta.mode === 'alpha' ? (
          <div className="mt-1 flex items-center justify-between font-mono text-[8.5px] text-[#94A3B8] tabular-nums">
            <span>0% Clear</span>
            <span>25%</span>
            <span>50% Feather</span>
            <span>75%</span>
            <span>100% Solid</span>
          </div>
        ) : meta.mode === 'cmyk' ? (
          <div className="mt-1 flex items-center justify-between font-mono text-[8.5px] text-[#94A3B8] tabular-nums">
            <span>0% Paper</span>
            <span>25%</span>
            <span>50% Mid</span>
            <span>75%</span>
            <span>100% Ink</span>
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between font-mono text-[8.5px] text-[#94A3B8] tabular-nums">
            <span>0 Shadow</span>
            <span>64</span>
            <span>128 Mid</span>
            <span>192</span>
            <span>255 Peak</span>
          </div>
        )}
      </div>

      {/* Interactive Matte Zone Filter Controls & Action Hint */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Focus distribution band">
          {(meta.mode === 'alpha'
            ? ([
                { id: null, label: 'All Zones', dotClass: null },
                { id: 'clear', label: 'Clear', dotClass: 'bg-[#94A3B8]' },
                { id: 'feather', label: 'Feather', dotClass: 'bg-[#38BDF8]' },
                { id: 'solid', label: 'Solid', dotClass: 'bg-[#6366F1]' },
              ] as Array<{ id: AlphaZone | null; label: string; dotClass: string | null }>)
            : meta.mode === 'cmyk'
              ? ([
                  { id: null, label: 'All Ink', dotClass: null },
                  { id: 'clear', label: 'Light', dotClass: meta.barClass('clear') },
                  { id: 'feather', label: 'Mid', dotClass: meta.barClass('feather') },
                  { id: 'solid', label: 'Heavy', dotClass: meta.barClass('solid') },
                ] as Array<{ id: AlphaZone | null; label: string; dotClass: string | null }>)
              : ([
                  { id: null, label: 'All Tones', dotClass: null },
                  { id: 'clear', label: 'Low', dotClass: meta.barClass('clear') },
                  { id: 'feather', label: 'Mid', dotClass: meta.barClass('feather') },
                  { id: 'solid', label: 'High', dotClass: meta.barClass('solid') },
                ] as Array<{ id: AlphaZone | null; label: string; dotClass: string | null }>)
          ).map((item) => {
            const active = highlightedZone === item.id;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() =>
                  onChangeHighlightedZone(active && item.id !== null ? null : item.id)
                }
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
                }`}
              >
                {item.dotClass && (
                  <span className={`h-1.5 w-1.5 rounded-[1px] ${item.dotClass}`} aria-hidden="true" />
                )}
                {item.label}
              </button>
            );
          })}
        </div>

        {channel === 'alpha' && isFullyOpaque && onQuickSuggestFeather ? (
          <button
            type="button"
            onClick={onQuickSuggestFeather}
            className="inline-flex items-center gap-1 rounded border border-[#C7D2FE] bg-[#EEF2FF] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#4F46E5] whitespace-nowrap transition-colors hover:border-[#6366F1]"
          >
            <Sparkles className="h-2.5 w-2.5" />
            Preview Soft Matte
          </button>
        ) : (
          <span className="text-[9.5px] text-[#64748B]">
            Click bar to pin slice
          </span>
        )}
      </div>

      {/* Real-Time CMYK Ink Coverage Saturation Meter */}
      <div className="mt-2.5 border-t border-[#F1F5F9] pt-2">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
            <span className="text-[10.5px] font-semibold text-[#111827]">
              CMYK Ink Saturation
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pre-press ink coverage limit"
              value={inkLimitPct}
              onChange={(e) => {
                setInkLimitPct(Number(e.target.value));
                setHasCustomizedLimit(false);
              }}
              className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none tabular-nums"
            >
              <option value={240}>240% Newspaper</option>
              <option value={260}>260% Archival</option>
              <option value={280}>280% Web</option>
              <option value={300}>300% Standard</option>
              <option value={320}>320% Sheetfed</option>
              {![240, 260, 280, 300, 320].includes(inkLimitPct) && (
                <option value={inkLimitPct}>{inkLimitPct}% Custom</option>
              )}
            </select>

            <span
              className={`inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold whitespace-nowrap tabular-nums ${
                inkAudit.status === 'over'
                  ? 'text-[#DC2626]'
                  : inkAudit.status === 'near'
                    ? 'text-[#D97706]'
                    : 'text-[#16A34A]'
              }`}
            >
              {inkAudit.status === 'over' ? (
                <AlertTriangle className="h-3 w-3 shrink-0" />
              ) : inkAudit.status === 'near' ? (
                <Gauge className="h-3 w-3 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3 w-3 shrink-0" />
              )}
              {inkAudit.status === 'over'
                ? 'Over Limit'
                : inkAudit.status === 'near'
                  ? 'Near Limit'
                  : 'Within Limit'}
            </span>
          </div>
        </div>

        {/* 0-400% TAC Gauge Track */}
        <div
          role="meter"
          aria-label="CMYK total ink coverage saturation"
          aria-valuemin={0}
          aria-valuemax={400}
          aria-valuenow={inkAudit.meanTacPct}
          aria-valuetext={`Mean ${inkAudit.meanTacPct}% TAC, Peak ${inkAudit.peakTacPct}% TAC, ${inkAudit.overLimitPct}% of matte pixels over ${inkLimitPct}% limit`}
          className="relative h-2.5 w-full overflow-hidden rounded-[3px] border border-[#E2E8F0] bg-[#0F172A]"
        >
          {/* Reference ticks at 100%, 200%, 300% TAC */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/4 w-[1px] bg-white/15"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-2/4 w-[1px] bg-white/15"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3/4 w-[1px] bg-white/15"
          />

          {/* Peak TAC Envelope */}
          <span
            aria-hidden="true"
            style={{
              transform: `scaleX(${Math.min(1, inkAudit.peakTacPct / 400)})`,
            }}
            className={`absolute inset-y-0 left-0 w-full origin-left transition-transform duration-200 ease-out will-change-transform ${
              inkAudit.status === 'over'
                ? 'bg-[#EF4444]/35'
                : inkAudit.status === 'near'
                  ? 'bg-[#F59E0B]/35'
                  : 'bg-[#38BDF8]/30'
            }`}
          />

          {/* Mean TAC Fill */}
          <span
            aria-hidden="true"
            style={{
              transform: `scaleX(${Math.min(1, inkAudit.meanTacPct / 400)})`,
            }}
            className={`absolute inset-y-0 left-0 w-full origin-left transition-transform duration-200 ease-out will-change-transform ${
              inkAudit.status === 'over'
                ? 'bg-[#EF4444]'
                : inkAudit.status === 'near'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#06B6D4]'
            }`}
          />

          {/* Pre-press TAC Limit Threshold Marker */}
          <span
            aria-hidden="true"
            title={`Ink Limit: ${inkLimitPct}%`}
            style={{ left: `${Math.min(99.5, (inkLimitPct / 400) * 100)}%` }}
            className="pointer-events-none absolute inset-y-0 w-[1.5px] -translate-x-1/2 bg-white shadow-xs"
          />
        </div>

        {/* Clickable C/M/Y/K Plate Breakdown & TAC Density Limits Readout */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 font-mono text-[9.5px] tabular-nums">
          <div className="flex flex-wrap items-center gap-1.5 text-[#475569]">
            {(
              [
                { id: 'cyan', code: 'C', val: inkAudit.cMean, activeCls: 'text-[#0284C7]' },
                { id: 'magenta', code: 'M', val: inkAudit.mMean, activeCls: 'text-[#DB2777]' },
                { id: 'yellow', code: 'Y', val: inkAudit.yMean, activeCls: 'text-[#B45309]' },
                { id: 'black', code: 'K', val: inkAudit.kMean, activeCls: 'text-[#111827]' },
              ] as const
            ).map((plate, idx) => {
              const isSelected = channel === plate.id;
              return (
                <React.Fragment key={plate.id}>
                  {idx > 0 && (
                    <span className="text-[#CBD5E1]" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <button
                    type="button"
                    title={`Inspect ${plate.code} separation in histogram`}
                    onClick={() => {
                      setChannel((prev) => (prev === plate.id ? 'alpha' : plate.id));
                      onChangeHighlightedZone(null);
                      setPinnedBin(null);
                      setHoveredBin(null);
                    }}
                    className={`cursor-pointer whitespace-nowrap transition-colors hover:text-[#111827] focus:outline-none ${
                      isSelected
                        ? `font-semibold underline decoration-1 underline-offset-2 ${plate.activeCls}`
                        : 'text-[#475569]'
                    }`}
                  >
                    {plate.code} <strong className="font-semibold text-[#111827]">{plate.val}%</strong>
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[#475569]">
            <span>
              Mean <strong className="font-semibold text-[#111827]">{inkAudit.meanTacPct}%</strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
            <span>
              Peak{' '}
              <strong
                className={`font-semibold ${
                  inkAudit.peakTacPct > inkLimitPct ? 'text-[#DC2626]' : 'text-[#111827]'
                }`}
              >
                {inkAudit.peakTacPct}%
              </strong>
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              ·
            </span>
              <span>
              &gt;{inkLimitPct}%{' '}
              <strong
                className={`font-semibold ${
                  inkAudit.overPixels > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                }`}
              >
                {inkAudit.overLimitPct}%
              </strong>
            </span>
          </div>
        </div>

        {/* Pre-Press Out-of-Gamut & Ink Saturation Warning Banner */}
        {(inkAudit.showWarning || hasCustomizedLimit) && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-2 rounded-md border px-2.5 py-2 transition-colors ${
              inkAudit.isCritical
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : inkAudit.showWarning
                  ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                  : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-start gap-1.5">
                {inkAudit.showWarning ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[10.5px] font-semibold leading-tight">
                    {!inkAudit.showWarning
                      ? `Custom ${inkLimitPct}% Ink Ceiling Cleared`
                      : inkAudit.status === 'over' && inkAudit.hasOutOfGamut
                        ? 'Out-of-Gamut & TAC Limit Exceeded Before PDF Export'
                        : inkAudit.status === 'over'
                          ? `Pre-Press TAC Exceeds ${inkLimitPct}% Density Limit`
                          : inkAudit.hasOutOfGamut
                            ? 'Out-of-Gamut CMYK Matte Densities Detected'
                            : `Approaching ${inkLimitPct}% Pre-Press Ink Ceiling`}
                  </p>
                  <p className="font-mono text-[9.5px] leading-snug tabular-nums opacity-90">
                    {inkAudit.hasOutOfGamut && (
                      <>
                        <span>{inkAudit.outOfGamutPct}% out-of-gamut matte</span>
                        <span aria-hidden="true"> · </span>
                      </>
                    )}
                    {inkAudit.status === 'over' ? (
                      <span>
                        {inkAudit.overLimitPct}% over {inkLimitPct}% TAC (Peak {inkAudit.peakTacPct}%)
                      </span>
                    ) : (
                      <span>
                        Peak {inkAudit.peakTacPct}% of {inkLimitPct}% ceiling
                      </span>
                    )}
                    {targetScope === 'all' && inkAudit.flaggedViews.length > 0 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>Views: {inkAudit.flaggedViews.join(', ')}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              {inkAudit.showWarning ? (
                <button
                  type="button"
                  onClick={() => {
                    setChannel(inkAudit.heaviestPlate.id);
                    onChangeHighlightedZone('solid');
                    setPinnedBin(null);
                    setHoveredBin(null);
                  }}
                  className={`rounded border px-2 py-0.5 text-[9.5px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    inkAudit.isCritical
                      ? 'border-[#FCA5A5] bg-white text-[#991B1B] hover:bg-[#FEE2E2]'
                      : 'border-[#FCD34D] bg-white text-[#92400E] hover:bg-[#FEF3C7]'
                  }`}
                >
                  Inspect {inkAudit.heaviestPlate.label}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setInkLimitPct(300);
                    setHasCustomizedLimit(false);
                  }}
                  className="rounded border border-[#86EFAC] bg-white px-2 py-0.5 text-[9.5px] font-semibold text-[#166534] whitespace-nowrap shrink-0 transition-colors hover:bg-[#DCFCE7]"
                >
                  Reset 300%
                </button>
              )}
            </div>

            {/* Interactive Ink Profile Selector & CMYK Saturation Limit Slider */}
            <div
              className={`mt-2 space-y-1.5 border-t pt-1.5 ${
                inkAudit.isCritical
                  ? 'border-[#FECACA]'
                  : inkAudit.showWarning
                    ? 'border-[#FDE68A]'
                    : 'border-[#BBF7D0]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px]">
                <label
                  htmlFor="prepress-profile-select"
                  className="font-semibold whitespace-nowrap"
                >
                  Ink Density Profile
                </label>
                <select
                  id="prepress-profile-select"
                  aria-label="Pre-press ink density profile"
                  value={
                    INK_DENSITY_PROFILES.find((p) => p.limitPct === inkLimitPct)?.id ?? 'custom'
                  }
                  onChange={(e) => {
                    const matched = INK_DENSITY_PROFILES.find(
                      (p) => p.id === e.target.value
                    );
                    if (matched) {
                      setInkLimitPct(matched.limitPct);
                      setHasCustomizedLimit(true);
                    }
                  }}
                  className={`rounded border bg-white px-1.5 py-0.5 text-[9.5px] font-medium focus:outline-none ${
                    inkAudit.isCritical
                      ? 'border-[#FCA5A5] text-[#991B1B] focus:border-[#DC2626]'
                      : inkAudit.showWarning
                        ? 'border-[#FCD34D] text-[#92400E] focus:border-[#D97706]'
                        : 'border-[#86EFAC] text-[#166534] focus:border-[#16A34A]'
                  }`}
                >
                  {INK_DENSITY_PROFILES.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.label}
                    </option>
                  ))}
                  {!INK_DENSITY_PROFILES.some((p) => p.limitPct === inkLimitPct) && (
                    <option value="custom">Custom ({inkLimitPct}% TAC)</option>
                  )}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2 text-[9.5px]">
                  <label
                    htmlFor="prepress-ink-limit-slider"
                    className="font-semibold whitespace-nowrap"
                  >
                    Ink Saturation Limit
                  </label>
                  <span className="font-mono font-semibold tabular-nums">
                    {inkLimitPct}% TAC
                  </span>
                </div>
                <input
                  id="prepress-ink-limit-slider"
                  type="range"
                  min={200}
                  max={360}
                  step={10}
                  value={inkLimitPct}
                  onChange={(e) => {
                    setInkLimitPct(Number(e.target.value));
                    setHasCustomizedLimit(true);
                  }}
                  className={`h-1.5 w-full cursor-pointer ${
                    inkAudit.isCritical
                      ? 'accent-[#DC2626]'
                      : inkAudit.showWarning
                        ? 'accent-[#D97706]'
                        : 'accent-[#16A34A]'
                  }`}
                />
                <div className="mt-0.5 flex items-center justify-between font-mono text-[8.5px] tabular-nums opacity-75">
                  <span>200%</span>
                  <span>240% News</span>
                  <span>260% Archival</span>
                  <span>300% Std</span>
                  <span>360%</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pre-Press PDF Audit Report Action Row */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-2">
          <span className="text-[9.5px] text-[#64748B]">
            {exportStatus === 'error' ? (
              <span className="text-[#DC2626]">Could not generate PDF report</span>
            ) : (
              'Click C/M/Y/K plate above to inspect'
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              try {
                const scopedIds =
                  targetScope === 'all'
                    ? photoIds
                    : photoIds.filter((id) => id === targetScope);
                const photoSummaries: PrepressPhotoSummary[] = [];
                scopedIds.forEach((id, idx) => {
                  const hist = histogramsByPhotoId[id];
                  if (!hist) return;
                  const info = photoMetaById?.[id];
                  photoSummaries.push({
                    id,
                    label: info?.label ?? `View ${idx + 1}`,
                    fileName: info?.fileName,
                    featherPx: info?.featherPx,
                    alphaThreshold: info?.alphaThreshold,
                    histogram: hist,
                  });
                });
                const scopeLabel =
                  targetScope === 'all'
                    ? `All Views (${photoSummaries.length})`
                    : photoSummaries[0]?.label ?? 'Selected View';
                const matchedProfile = INK_DENSITY_PROFILES.find(
                  (p) => p.limitPct === inkLimitPct
                );

                exportPrepressPdfReport({
                  scopeLabel,
                  activeChannel: channel,
                  scaleMode,
                  inkLimitPct,
                  inkProfileLabel: matchedProfile
                    ? matchedProfile.label
                    : `Custom (${inkLimitPct}% TAC)`,
                  aggregated: activeData,
                  photos: photoSummaries,
                });
                setExportStatus('done');
                window.setTimeout(() => setExportStatus('idle'), 2000);
              } catch {
                setExportStatus('error');
                window.setTimeout(() => setExportStatus('idle'), 3000);
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              exportStatus === 'done'
                ? 'border-[#16A34A] bg-[#F0FDF4] text-[#15803D]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#1E293B] hover:border-[#4F46E5] hover:bg-[#EEF2FF] hover:text-[#4F46E5]'
            }`}
          >
            {exportStatus === 'done' ? (
              <>
                <Check className="h-3 w-3 shrink-0" />
                Exported PDF
              </>
            ) : (
              <>
                <FileDown className="h-3 w-3 shrink-0" />
                Export Pre-Press PDF
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
