import React, { useEffect, useId, useState } from 'react';

export interface ScanStage {
  threshold: number;
  label: string;
}

const DEFAULT_STAGES: ScanStage[] = [
  { threshold: 0, label: 'Detecting silhouette...' },
  { threshold: 28, label: 'Scanning geometry...' },
  { threshold: 58, label: 'Calibrating 3D fit...' },
  { threshold: 82, label: 'Finalizing model...' },
];

/**
 * Smoothly advances progress from 0 -> 94% while `active` is true,
 * then snaps cleanly to 100% briefly on completion.
 */
export function useScanProgress(active: boolean, stages: ScanStage[] = DEFAULT_STAGES) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!active) {
      setProgress(0);
      return;
    }

    setProgress(8);
    const start = performance.now();
    const timer = window.setInterval(() => {
      const elapsedSec = (performance.now() - start) / 1000;
      // Asymptotic ease up to 94% over ~9 seconds so real API waits always feel alive
      const next = Math.min(94, Math.round(94 * (1 - Math.exp(-elapsedSec * 0.42))));
      setProgress((prev) => (next > prev ? next : prev));
    }, 90);

    return () => window.clearInterval(timer);
  }, [active]);

  let stageLabel = stages[0]?.label ?? 'Scanning...';
  for (const s of stages) {
    if (progress >= s.threshold) {
      stageLabel = s.label;
    }
  }

  return { progress, stageLabel };
}

interface PhotoLaserScanOverlayProps {
  active: boolean;
  progress: number;
  stageLabel?: string;
  compact?: boolean;
}

export const PhotoLaserScanOverlay: React.FC<PhotoLaserScanOverlayProps> = ({
  active,
  progress,
  stageLabel,
  compact = false,
}) => {
  const gradId = useId();
  if (!active) return null;

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const radius = compact ? 20 : 25;
  const viewSize = compact ? 52 : 64;
  const center = viewSize / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-lg bg-[#0F172A]/42"
      aria-live="polite"
      aria-label={`Scanning photo: ${clamped}%${stageLabel ? ` — ${stageLabel}` : ''}`}
    >
      {/* Subtle holographic scan grid */}
      <div
        className="absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(to bottom, rgba(56, 189, 248, 0.16) 1px, transparent 1px), linear-gradient(to right, rgba(99, 102, 241, 0.14) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Corner target acquisition brackets */}
      <span className="absolute top-2 left-2 h-3.5 w-3.5 rounded-tl border-t-2 border-l-2 border-[#38BDF8]" />
      <span className="absolute top-2 right-2 h-3.5 w-3.5 rounded-tr border-t-2 border-r-2 border-[#38BDF8]" />
      <span className="absolute bottom-2 left-2 h-3.5 w-3.5 rounded-bl border-b-2 border-l-2 border-[#38BDF8]" />
      <span className="absolute right-2 bottom-2 h-3.5 w-3.5 rounded-br border-r-2 border-b-2 border-[#38BDF8]" />

      {/* Sweeping glowing laser scanner ray + optical trail */}
      <div className="tp-laser-beam absolute inset-x-0 -translate-y-1/2">
        {/* Soft upper & lower laser bloom */}
        <div
          className="h-10 w-full -translate-y-4 opacity-85"
          style={{
            background:
              'linear-gradient(180deg, rgba(99,102,241,0) 0%, rgba(56,189,248,0.28) 46%, rgba(165,243,252,0.72) 50%, rgba(99,102,241,0.28) 54%, rgba(99,102,241,0) 100%)',
          }}
        />
        {/* High-intensity laser ray core */}
        <div
          className="absolute top-1/2 right-1.5 left-1.5 h-[2px] -translate-y-1/2 rounded-full bg-[#E0F2FE]"
          style={{
            boxShadow:
              '0 0 8px 2px rgba(56, 189, 248, 0.95), 0 0 18px 5px rgba(99, 102, 241, 0.75)',
          }}
        />
      </div>

      {/* Centered Circular Progress Ring HUD */}
      <div className="absolute inset-0 flex flex-col items-center justify-center p-2">
        <div className="flex flex-col items-center rounded-xl border border-[#38BDF8]/35 bg-[#0F172A]/88 px-3.5 py-2.5 shadow-lg">
          <div className="relative flex items-center justify-center">
            <svg
              width={viewSize}
              height={viewSize}
              viewBox={`0 0 ${viewSize} ${viewSize}`}
              className="-rotate-90"
            >
              <defs>
                <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#818CF8" />
                </linearGradient>
              </defs>
              {/* Track */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="rgba(148, 163, 184, 0.28)"
                strokeWidth={compact ? 3.5 : 4}
              />
              {/* Animated progress arc */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth={compact ? 3.5 : 4}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{
                  transition: 'stroke-dashoffset 180ms ease-out',
                  filter: 'drop-shadow(0 0 5px rgba(56, 189, 248, 0.7))',
                }}
              />
            </svg>
            <span
              className={`absolute font-mono font-semibold text-white tabular-nums ${
                compact ? 'text-[11px]' : 'text-xs'
              }`}
            >
              {clamped}%
            </span>
          </div>
          {stageLabel && (
            <span className="mt-1.5 max-w-[190px] truncate text-center text-[11px] font-medium text-[#E0F2FE]">
              {stageLabel}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
