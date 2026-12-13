import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, RotateCcw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { ImageViewAngle } from '../../types/image-to-3d';

export interface PhotoToneAdjustment {
  brightness: number; // 50..150 (%)
  contrast: number; // 50..150 (%)
  saturation: number; // 0..200 (%)
}

export const DEFAULT_PHOTO_TONE: PhotoToneAdjustment = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
};

export interface TonePreset {
  id: string;
  label: string;
  tone: PhotoToneAdjustment;
}

export const PHOTO_TONE_PRESETS: TonePreset[] = [
  { id: 'neutral', label: 'Neutral', tone: { brightness: 100, contrast: 100, saturation: 100 } },
  { id: 'crisp', label: 'Crisp Detail', tone: { brightness: 104, contrast: 120, saturation: 94 } },
  { id: 'studio', label: 'Studio Boost', tone: { brightness: 108, contrast: 112, saturation: 118 } },
  { id: 'silhouette', label: 'High-Contrast Edge', tone: { brightness: 106, contrast: 132, saturation: 72 } },
];

export function isDefaultTone(tone?: PhotoToneAdjustment | null): boolean {
  if (!tone) return true;
  return tone.brightness === 100 && tone.contrast === 100 && tone.saturation === 100;
}

export function buildToneFilterCss(tone?: PhotoToneAdjustment | null): string {
  if (!tone || isDefaultTone(tone)) return 'none';
  return `brightness(${tone.brightness}%) contrast(${tone.contrast}%) saturate(${tone.saturation}%)`;
}

export function formatToneSummary(tone?: PhotoToneAdjustment | null): string | null {
  if (!tone || isDefaultTone(tone)) return null;
  const parts: string[] = [];
  if (tone.brightness !== 100) parts.push(`B ${tone.brightness}%`);
  if (tone.contrast !== 100) parts.push(`C ${tone.contrast}%`);
  if (tone.saturation !== 100) parts.push(`S ${tone.saturation}%`);
  return parts.join(' · ');
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Cross-browser pixel-accurate Brightness, Contrast, and Rec.709 Saturation baker.
 * Matches CSS filter brightness() / contrast() / saturate() without relying on ctx.filter.
 */
export async function bakePhotoTone(
  sourceDataUrl: string,
  mimeType: string,
  tone: PhotoToneAdjustment
): Promise<{ dataUrl: string; mimeType: string; base64: string }> {
  if (isDefaultTone(tone)) {
    const parsed = parseDataUrl(sourceDataUrl);
    if (parsed) {
      return {
        dataUrl: sourceDataUrl,
        mimeType: parsed.mimeType,
        base64: parsed.base64,
      };
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for tone adjustment.'));
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const b = tone.brightness / 100;
      const c = tone.contrast / 100;
      const s = tone.saturation / 100;

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;

        let r = data[i] * b;
        let g = data[i + 1] * b;
        let bl = data[i + 2] * b;

        if (c !== 1) {
          r = (r - 127.5) * c + 127.5;
          g = (g - 127.5) * c + 127.5;
          bl = (bl - 127.5) * c + 127.5;
        }

        if (s !== 1) {
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
          r = lum + (r - lum) * s;
          g = lum + (g - lum) * s;
          bl = lum + (bl - lum) * s;
        }

        data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        data[i + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
      }

      ctx.putImageData(imgData, 0, 0);

      const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
      let outUrl =
        outMime === 'image/png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.9);
      if (outUrl.length > 2_400_000) {
        outUrl = canvas.toDataURL('image/jpeg', 0.84);
      }
      const parsed = parseDataUrl(outUrl);
      resolve({
        dataUrl: outUrl,
        mimeType: parsed?.mimeType ?? outMime,
        base64: parsed?.base64 ?? outUrl.slice(outUrl.indexOf(',') + 1),
      });
    };
    img.onerror = () => reject(new Error('Unable to load photo for tone adjustment.'));
    img.src = sourceDataUrl;
  });
}

interface ToneSlidersProps {
  tone: PhotoToneAdjustment;
  onChange: (next: PhotoToneAdjustment) => void;
  disabled?: boolean;
  compact?: boolean;
}

export const PhotoToneSliders: React.FC<ToneSlidersProps> = ({
  tone,
  onChange,
  disabled = false,
  compact = false,
}) => {
  const sliders: Array<{
    key: keyof PhotoToneAdjustment;
    label: string;
    min: number;
    max: number;
    step: number;
  }> = [
    { key: 'brightness', label: 'Brightness', min: 50, max: 150, step: 1 },
    { key: 'contrast', label: 'Contrast', min: 50, max: 150, step: 1 },
    { key: 'saturation', label: 'Saturation', min: 0, max: 200, step: 1 },
  ];

  return (
    <div className={compact ? 'grid grid-cols-1 gap-2 sm:grid-cols-3' : 'grid grid-cols-1 gap-2.5 sm:grid-cols-3'}>
      {sliders.map((cfg) => {
        const val = tone[cfg.key];
        const modified = val !== 100;
        return (
          <div key={cfg.key} className="min-w-0">
            <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
              <label
                htmlFor={`tone-slider-${cfg.key}-${compact ? 'pre' : 'edit'}`}
                className="font-medium text-[#111827]"
              >
                {cfg.label}
              </label>
              <button
                type="button"
                disabled={disabled || !modified}
                onClick={() => onChange({ ...tone, [cfg.key]: 100 })}
                title={modified ? `Reset ${cfg.label.toLowerCase()} to 100%` : undefined}
                className={`font-mono tabular-nums transition-colors ${
                  modified
                    ? 'cursor-pointer font-semibold text-[#4F46E5] hover:underline'
                    : 'cursor-default text-[#64748B]'
                }`}
              >
                {val}%
              </button>
            </div>
            <input
              id={`tone-slider-${cfg.key}-${compact ? 'pre' : 'edit'}`}
              type="range"
              min={cfg.min}
              max={cfg.max}
              step={cfg.step}
              disabled={disabled}
              value={val}
              onChange={(e) => onChange({ ...tone, [cfg.key]: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
        );
      })}
    </div>
  );
};

interface PhotoToneEditorProps {
  sourceDataUrl: string;
  viewAngle: ImageViewAngle;
  viewLabel: string;
  tone: PhotoToneAdjustment;
  photoCount: number;
  applying?: boolean;
  onCommitTone: (nextTone: PhotoToneAdjustment) => void;
  onApplyToAll?: (nextTone: PhotoToneAdjustment) => void;
  onReset: () => void;
  onClose: () => void;
}

export const PhotoToneEditor: React.FC<PhotoToneEditorProps> = ({
  sourceDataUrl,
  viewLabel,
  tone,
  photoCount,
  applying = false,
  onCommitTone,
  onApplyToAll,
  onReset,
  onClose,
}) => {
  const [draftTone, setDraftTone] = useState<PhotoToneAdjustment>(tone);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setDraftTone(tone);
  }, [tone, sourceDataUrl]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const scheduleCommit = (next: PhotoToneAdjustment, immediate = false) => {
    setDraftTone(next);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (immediate) {
      onCommitTone(next);
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onCommitTone(next);
    }, 110);
  };

  const handleResetClick = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraftTone(DEFAULT_PHOTO_TONE);
    onReset();
  };

  const activeSummary = formatToneSummary(draftTone);

  return (
    <div className="mt-2.5 rounded-lg border border-[#C7D2FE] bg-white p-2.5 shadow-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-[#111827]">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
            Tone &amp; Exposure · {viewLabel}
          </p>
          <p className="text-[10px] text-[#64748B]">
            Fine-tune brightness, contrast, and saturation to clarify edges and surface detail
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
          aria-label="Close tone adjustments"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick Tone Presets */}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        {PHOTO_TONE_PRESETS.map((preset) => {
          const isMatch =
            draftTone.brightness === preset.tone.brightness &&
            draftTone.contrast === preset.tone.contrast &&
            draftTone.saturation === preset.tone.saturation;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => scheduleCommit(preset.tone, true)}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                isMatch
                  ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                  : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
              }`}
            >
              {preset.label}
            </button>
          );
        })}

        <button
          type="button"
          onPointerDown={() => setCompareOriginal(true)}
          onPointerUp={() => setCompareOriginal(false)}
          onPointerLeave={() => setCompareOriginal(false)}
          onPointerCancel={() => setCompareOriginal(false)}
          className={`ml-auto inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
            compareOriginal
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
          }`}
        >
          <Eye className="h-2.5 w-2.5" />
          Hold Original
        </button>
      </div>

      {/* Live Filtered Preview */}
      <div className="relative mb-2.5 flex h-36 w-full items-center justify-center overflow-hidden rounded-md border border-[#E2E8F0] bg-[#0F172A]/90 p-1.5 select-none">
        <img
          src={sourceDataUrl}
          alt="Tone preview"
          draggable={false}
          style={{
            filter: compareOriginal ? 'none' : buildToneFilterCss(draftTone),
          }}
          className="max-h-full max-w-full object-contain transition-[filter] duration-75"
        />
        {compareOriginal && (
          <span className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-[#0F172A]/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white">
            ORIGINAL
          </span>
        )}
      </div>

      {/* Brightness / Contrast / Saturation Sliders */}
      <PhotoToneSliders
        tone={draftTone}
        onChange={(next) => scheduleCommit(next, false)}
      />

      {/* Footer Metrics & Actions */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2">
        <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
          {applying
            ? 'Applying adjustments...'
            : activeSummary ?? 'Neutral (100% · 100% · 100%)'}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleResetClick}
            className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1 text-[10px] font-medium text-[#475569] hover:text-[#111827]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          {photoCount > 1 && onApplyToAll && (
            <button
              type="button"
              onClick={() => onApplyToAll(draftTone)}
              className="inline-flex items-center gap-1 rounded border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-1 text-[10px] font-semibold text-[#4F46E5] whitespace-nowrap hover:border-[#6366F1]"
            >
              <Sparkles className="h-3 w-3" />
              Apply to All
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              scheduleCommit(draftTone, true);
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded bg-[#4F46E5] px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#4338CA]"
          >
            <Check className="h-3 w-3" />
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
