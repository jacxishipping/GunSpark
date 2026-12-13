import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Crop, Lock, Maximize2, RotateCcw, Scan, Sparkles, Unlock, X } from 'lucide-react';
import type { ImageViewAngle } from '../../types/image-to-3d';

export type CropAspectRatioId =
  | 'free'
  | 'side-16-10'
  | 'side-16-9'
  | 'top-3-1'
  | 'top-4-1'
  | 'front-1-1'
  | '4-3';

export interface CropAspectPreset {
  id: CropAspectRatioId;
  label: string;
  shortLabel: string;
  ratio: number | null; // width / height in pixels, null = free
  recommendedFor?: ImageViewAngle[];
}

export const CROP_ASPECT_PRESETS: CropAspectPreset[] = [
  { id: 'free', label: 'Freeform', shortLabel: 'Free', ratio: null },
  {
    id: 'side-16-10',
    label: 'Side Profile (16:10)',
    shortLabel: '16:10 Side',
    ratio: 16 / 10,
    recommendedFor: ['primary-side', 'opposite-side'],
  },
  {
    id: 'side-16-9',
    label: 'Wide Side (16:9)',
    shortLabel: '16:9 Side',
    ratio: 16 / 9,
    recommendedFor: ['primary-side', 'opposite-side'],
  },
  {
    id: 'top-3-1',
    label: 'Top Profile (3:1)',
    shortLabel: '3:1 Top',
    ratio: 3,
    recommendedFor: ['top-profile'],
  },
  {
    id: 'top-4-1',
    label: 'Slim Top (4:1)',
    shortLabel: '4:1 Top',
    ratio: 4,
    recommendedFor: ['top-profile'],
  },
  {
    id: 'front-1-1',
    label: 'Front / Square (1:1)',
    shortLabel: '1:1 Front',
    ratio: 1,
    recommendedFor: ['front-detail'],
  },
  { id: '4-3', label: '3/4 Framing (4:3)', shortLabel: '4:3', ratio: 4 / 3 },
];

export interface NormalizedCropRect {
  x: number; // 0..1 of natural image width
  y: number; // 0..1 of natural image height
  w: number; // 0..1 of natural image width
  h: number; // 0..1 of natural image height
}

export interface AppliedCropInfo {
  aspectId: CropAspectRatioId;
  aspectLabel: string;
  widthPx: number;
  heightPx: number;
  rect: NormalizedCropRect;
}

export function getDefaultAspectForAngle(angle: ImageViewAngle): CropAspectRatioId {
  if (angle === 'top-profile') return 'top-3-1';
  if (angle === 'front-detail') return 'front-1-1';
  return 'side-16-10';
}

export function getPresetById(id: CropAspectRatioId): CropAspectPreset {
  return CROP_ASPECT_PRESETS.find((p) => p.id === id) ?? CROP_ASPECT_PRESETS[0];
}

const MIN_CROP_FRAC = 0.08;

/**
 * Computes the largest centered crop rectangle inside a natural (imgW x imgH) image
 * matching the requested pixel aspect ratio (targetRatio = width / height).
 */
export function fitCenteredCropForAspect(
  imgW: number,
  imgH: number,
  targetRatio: number | null,
  paddingFactor = 0.92
): NormalizedCropRect {
  if (!targetRatio || imgW <= 0 || imgH <= 0) {
    const margin = (1 - paddingFactor) / 2;
    return { x: margin, y: margin, w: paddingFactor, h: paddingFactor };
  }
  const imgRatio = imgW / imgH;
  let w = paddingFactor;
  let h = (w * imgRatio) / targetRatio;
  if (h > paddingFactor) {
    h = paddingFactor;
    w = (h * targetRatio) / imgRatio;
  }
  w = Math.max(MIN_CROP_FRAC, Math.min(1, w));
  h = Math.max(MIN_CROP_FRAC, Math.min(1, h));
  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

/**
 * Adjusts an existing crop rectangle around its center to satisfy a new pixel aspect ratio.
 */
function adaptCropToAspect(
  current: NormalizedCropRect,
  imgW: number,
  imgH: number,
  targetRatio: number | null
): NormalizedCropRect {
  if (!targetRatio || imgW <= 0 || imgH <= 0) return current;
  const imgRatio = imgW / imgH;
  const cx = current.x + current.w / 2;
  const cy = current.y + current.h / 2;

  let w = current.w;
  let h = (w * imgRatio) / targetRatio;
  if (h > 1) {
    h = 1;
    w = (h * targetRatio) / imgRatio;
  }
  if (w > 1) {
    w = 1;
    h = (w * imgRatio) / targetRatio;
  }
  w = Math.max(MIN_CROP_FRAC, Math.min(1, w));
  h = Math.max(MIN_CROP_FRAC, Math.min(1, h));

  const x = Math.max(0, Math.min(1 - w, cx - w / 2));
  const y = Math.max(0, Math.min(1 - h, cy - h / 2));
  return { x, y, w, h };
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

interface DragSession {
  handle: DragHandle;
  startClientX: number;
  startClientY: number;
  startRect: NormalizedCropRect;
  stageWidth: number;
  stageHeight: number;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

export async function bakeCroppedPhoto(
  sourceDataUrl: string,
  mimeType: string,
  crop: NormalizedCropRect,
  maxDim = 1280
): Promise<{
  dataUrl: string;
  mimeType: string;
  base64: string;
  widthPx: number;
  heightPx: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);
      const sx = Math.max(0, Math.min(natW - 1, Math.round(crop.x * natW)));
      const sy = Math.max(0, Math.min(natH - 1, Math.round(crop.y * natH)));
      const sw = Math.max(16, Math.min(natW - sx, Math.round(crop.w * natW)));
      const sh = Math.max(16, Math.min(natH - sy, Math.round(crop.h * natH)));

      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const outW = Math.max(16, Math.round(sw * scale));
      const outH = Math.max(16, Math.round(sh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for crop.'));
        return;
      }

      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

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
        widthPx: outW,
        heightPx: outH,
      });
    };
    img.onerror = () => reject(new Error('Unable to load photo for cropping.'));
    img.src = sourceDataUrl;
  });
}

interface PhotoCropEditorProps {
  sourceDataUrl: string;
  mimeType: string;
  viewAngle: ImageViewAngle;
  viewLabel: string;
  initialAspectId?: CropAspectRatioId;
  initialRect?: NormalizedCropRect;
  previewFilter?: string;
  edgeOverlayDataUrl?: string;
  showEdgeOverlay?: boolean;
  onToggleEdgeOverlay?: () => void;
  onAiAutoCrop?: () => void;
  aiAutoCropping?: boolean;
  onApply: (result: {
    dataUrl: string;
    mimeType: string;
    base64: string;
    cropInfo: AppliedCropInfo;
  }) => void;
  onReset: () => void;
  onClose: () => void;
  onError?: (msg: string) => void;
}

export const PhotoCropEditor: React.FC<PhotoCropEditorProps> = ({
  sourceDataUrl,
  mimeType,
  viewAngle,
  viewLabel,
  initialAspectId,
  initialRect,
  previewFilter,
  edgeOverlayDataUrl,
  showEdgeOverlay = false,
  onToggleEdgeOverlay,
  onAiAutoCrop,
  aiAutoCropping = false,
  onApply,
  onReset,
  onClose,
  onError,
}) => {
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const imageStageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 1200, h: 800 });
  const [imageLoaded, setImageLoaded] = useState(false);
  const [aspectId, setAspectId] = useState<CropAspectRatioId>(
    initialAspectId ?? getDefaultAspectForAngle(viewAngle)
  );
  const [ratioLocked, setRatioLocked] = useState<boolean>(
    (initialAspectId ?? getDefaultAspectForAngle(viewAngle)) !== 'free'
  );
  const [rect, setRect] = useState<NormalizedCropRect>(
    initialRect ?? { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
  );
  const [applying, setApplying] = useState(false);

  // Compute exact displayed image dimensions inside the bounded preview wrapper
  const [wrapperSize, setWrapperSize] = useState<{ w: number; h: number }>({ w: 360, h: 176 });

  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el) return;
    const update = () => {
      setWrapperSize({
        w: Math.max(160, el.clientWidth),
        h: Math.max(120, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Sync preset & crop box when angle, initialRect, or natural image dimensions update
  useEffect(() => {
    if (initialRect) {
      setRect(initialRect);
      if (initialAspectId) {
        setAspectId(initialAspectId);
        setRatioLocked(initialAspectId !== 'free');
      }
      return;
    }
    const nextAspect = initialAspectId ?? getDefaultAspectForAngle(viewAngle);
    const preset = getPresetById(nextAspect);
    setAspectId(nextAspect);
    setRatioLocked(preset.ratio !== null);
    if (imageLoaded) {
      setRect(fitCenteredCropForAspect(naturalSize.w, naturalSize.h, preset.ratio, 0.9));
    }
  }, [viewAngle, initialAspectId, initialRect, imageLoaded, naturalSize.w, naturalSize.h]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const nw = Math.max(1, img.naturalWidth || img.width);
    const nh = Math.max(1, img.naturalHeight || img.height);
    setNaturalSize({ w: nw, h: nh });
    setImageLoaded(true);
  };

  const activePreset = getPresetById(aspectId);
  const effectiveRatio = ratioLocked ? activePreset.ratio : null;

  // Compute fitted stage dimensions matching natural image aspect inside wrapperSize
  const imgAspect = naturalSize.w / Math.max(1, naturalSize.h);
  const wrapAspect = wrapperSize.w / Math.max(1, wrapperSize.h);
  const fittedWidth =
    imgAspect > wrapAspect ? wrapperSize.w : Math.round(wrapperSize.h * imgAspect);
  const fittedHeight =
    imgAspect > wrapAspect ? Math.round(wrapperSize.w / imgAspect) : wrapperSize.h;

  const selectAspectPreset = (nextId: CropAspectRatioId) => {
    setAspectId(nextId);
    const preset = getPresetById(nextId);
    if (preset.ratio === null) {
      setRatioLocked(false);
      return;
    }
    setRatioLocked(true);
    setRect((prev) => adaptCropToAspect(prev, naturalSize.w, naturalSize.h, preset.ratio));
  };

  const toggleRatioLock = () => {
    if (aspectId === 'free') {
      const fallback = getDefaultAspectForAngle(viewAngle);
      selectAspectPreset(fallback);
      return;
    }
    const nextLocked = !ratioLocked;
    setRatioLocked(nextLocked);
    if (nextLocked) {
      const preset = getPresetById(aspectId);
      setRect((prev) => adaptCropToAspect(prev, naturalSize.w, naturalSize.h, preset.ratio));
    }
  };

  const handleMaximizePreset = () => {
    setRect(
      fitCenteredCropForAspect(
        naturalSize.w,
        naturalSize.h,
        effectiveRatio,
        0.96
      )
    );
  };

  const startDrag = useCallback(
    (handle: DragHandle, e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const stage = imageStageRef.current;
      if (!stage) return;
      const bounds = stage.getBoundingClientRect();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = {
        handle,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startRect: { ...rect },
        stageWidth: Math.max(1, bounds.width),
        stageHeight: Math.max(1, bounds.height),
      };
    },
    [rect]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;

      const dx = (e.clientX - session.startClientX) / session.stageWidth;
      const dy = (e.clientY - session.startClientY) / session.stageHeight;
      const s = session.startRect;

      if (session.handle === 'move') {
        const nextX = Math.max(0, Math.min(1 - s.w, s.x + dx));
        const nextY = Math.max(0, Math.min(1 - s.h, s.y + dy));
        setRect({ ...s, x: nextX, y: nextY });
        return;
      }

      const imgRatio = naturalSize.w / Math.max(1, naturalSize.h);
      const locked = effectiveRatio;

      if (!locked) {
        let left = s.x;
        let top = s.y;
        let right = s.x + s.w;
        let bottom = s.y + s.h;

        if (session.handle.includes('w')) left = Math.max(0, Math.min(right - MIN_CROP_FRAC, s.x + dx));
        if (session.handle.includes('e')) right = Math.min(1, Math.max(left + MIN_CROP_FRAC, s.x + s.w + dx));
        if (session.handle.includes('n')) top = Math.max(0, Math.min(bottom - MIN_CROP_FRAC, s.y + dy));
        if (session.handle.includes('s')) bottom = Math.min(1, Math.max(top + MIN_CROP_FRAC, s.y + s.h + dy));

        setRect({ x: left, y: top, w: right - left, h: bottom - top });
        return;
      }

      // Locked aspect ratio resizing: h = (w * imgRatio) / lockedRatio
      const minW = Math.max(MIN_CROP_FRAC, (MIN_CROP_FRAC * locked) / imgRatio);
      const minH = (minW * imgRatio) / locked;

      let left = s.x;
      let top = s.y;
      let right = s.x + s.w;
      let bottom = s.y + s.h;

      const hasW = session.handle.includes('w');
      const hasE = session.handle.includes('e');
      const hasN = session.handle.includes('n');
      const hasS = session.handle.includes('s');

      if (session.handle === 'n' || session.handle === 's') {
        const anchorY = hasN ? bottom : top;
        const proposedH = hasN ? s.h - dy : s.h + dy;
        const maxHByBounds = hasN ? anchorY : 1 - anchorY;
        const maxWByBounds = 1;
        const maxHByWidth = (maxWByBounds * imgRatio) / locked;
        const clampedH = Math.max(minH, Math.min(proposedH, maxHByBounds, maxHByWidth));
        const clampedW = (clampedH * locked) / imgRatio;
        const centerX = s.x + s.w / 2;
        left = Math.max(0, Math.min(1 - clampedW, centerX - clampedW / 2));
        top = hasN ? anchorY - clampedH : anchorY;
        setRect({ x: left, y: top, w: clampedW, h: clampedH });
        return;
      }

      if (session.handle === 'e' || session.handle === 'w') {
        const anchorX = hasW ? right : left;
        const proposedW = hasW ? s.w - dx : s.w + dx;
        const maxWByBounds = hasW ? anchorX : 1 - anchorX;
        const maxWByHeight = locked / imgRatio;
        const clampedW = Math.max(minW, Math.min(proposedW, maxWByBounds, maxWByHeight));
        const clampedH = (clampedW * imgRatio) / locked;
        const centerY = s.y + s.h / 2;
        top = Math.max(0, Math.min(1 - clampedH, centerY - clampedH / 2));
        left = hasW ? anchorX - clampedW : anchorX;
        setRect({ x: left, y: top, w: clampedW, h: clampedH });
        return;
      }

      // Corner handles (nw, ne, sw, se)
      const anchorX = hasW ? right : left;
      const anchorY = hasN ? bottom : top;
      const rawW = hasW ? s.w - dx : s.w + dx;
      const rawH = hasN ? s.h - dy : s.h + dy;

      // Drive size from whichever axis moved further proportionally
      const wFromY = (rawH * locked) / imgRatio;
      const targetW = Math.abs(dx) >= Math.abs(dy) ? rawW : wFromY;

      const maxWByX = hasW ? anchorX : 1 - anchorX;
      const maxHByY = hasN ? anchorY : 1 - anchorY;
      const maxWByY = (maxHByY * locked) / imgRatio;

      const clampedW = Math.max(minW, Math.min(targetW, maxWByX, maxWByY));
      const clampedH = (clampedW * imgRatio) / locked;

      left = hasW ? anchorX - clampedW : anchorX;
      top = hasN ? anchorY - clampedH : anchorY;

      setRect({
        x: Math.max(0, Math.min(1 - clampedW, left)),
        y: Math.max(0, Math.min(1 - clampedH, top)),
        w: clampedW,
        h: clampedH,
      });
    },
    [effectiveRatio, naturalSize.h, naturalSize.w]
  );

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (dragRef.current) {
      dragRef.current = null;
      const target = e.currentTarget as HTMLElement;
      if (target.hasPointerCapture?.(e.pointerId)) {
        target.releasePointerCapture(e.pointerId);
      }
    }
  }, []);

  const cropWidthPx = Math.max(1, Math.round(rect.w * naturalSize.w));
  const cropHeightPx = Math.max(1, Math.round(rect.h * naturalSize.h));
  const liveRatioValue = cropWidthPx / Math.max(1, cropHeightPx);

  const handleApplyCrop = async () => {
    if (applying) return;
    setApplying(true);
    try {
      const baked = await bakeCroppedPhoto(sourceDataUrl, mimeType, rect);
      onApply({
        dataUrl: baked.dataUrl,
        mimeType: baked.mimeType,
        base64: baked.base64,
        cropInfo: {
          aspectId,
          aspectLabel: ratioLocked ? activePreset.shortLabel : 'Custom',
          widthPx: baked.widthPx,
          heightPx: baked.heightPx,
          rect,
        },
      });
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to apply crop.');
    } finally {
      setApplying(false);
    }
  };

  const handleResetCrop = () => {
    const defId = getDefaultAspectForAngle(viewAngle);
    const preset = getPresetById(defId);
    setAspectId(defId);
    setRatioLocked(preset.ratio !== null);
    setRect(fitCenteredCropForAspect(naturalSize.w, naturalSize.h, preset.ratio, 0.94));
    onReset();
  };

  const isTopProfile = viewAngle === 'top-profile';
  const isSideProfile = viewAngle === 'primary-side' || viewAngle === 'opposite-side';

  return (
    <div className="mt-2.5 rounded-lg border border-[#C7D2FE] bg-white p-2.5 shadow-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-[#111827]">
            <Crop className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
            Crop &amp; Aspect Ratio · {viewLabel}
          </p>
          <p className="text-[10px] text-[#64748B]">
            Drag frame or corner handles to tighten framing around the profile before 3D generation
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
          aria-label="Close crop editor"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Aspect Ratio Constraint Toolbar */}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        {CROP_ASPECT_PRESETS.map((preset) => {
          const active = aspectId === preset.id;
          const isRecommended = preset.recommendedFor?.includes(viewAngle);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => selectAspectPreset(preset.id)}
              title={preset.label}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                  : isRecommended
                    ? 'border-[#C7D2FE] bg-[#EEF2FF]/70 text-[#3730A3] hover:border-[#6366F1]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
              }`}
            >
              {preset.shortLabel}
            </button>
          );
        })}

        <button
          type="button"
          onClick={toggleRatioLock}
          title={ratioLocked ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
          className={`ml-auto inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
            ratioLocked
              ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          {ratioLocked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
          {ratioLocked ? 'Locked' : 'Unlocked'}
        </button>

        <button
          type="button"
          onClick={handleMaximizePreset}
          title="Fit crop frame to maximum size for current aspect ratio"
          className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#475569] hover:text-[#111827]"
        >
          <Maximize2 className="h-2.5 w-2.5" />
          Fit
        </button>
      </div>

      {/* Interactive Crop Stage */}
      <div
        ref={stageWrapperRef}
        className="flex h-44 w-full items-center justify-center rounded-md border border-[#E2E8F0] bg-[#0F172A]/90 p-1.5 select-none"
      >
        <div
          ref={imageStageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ width: fittedWidth, height: fittedHeight }}
          className="relative overflow-hidden bg-[#0F172A] touch-none"
        >
          <img
            src={sourceDataUrl}
            alt="Crop preview"
            draggable={false}
            onLoad={handleImageLoad}
            style={previewFilter && previewFilter !== 'none' ? { filter: previewFilter } : undefined}
            className="pointer-events-none block h-full w-full object-fill select-none"
          />

          {showEdgeOverlay && edgeOverlayDataUrl && (
            <img
              src={edgeOverlayDataUrl}
              alt="Background edge detection contours"
              draggable={false}
              className="pointer-events-none absolute inset-0 block h-full w-full object-fill opacity-90 select-none"
            />
          )}

          {aiAutoCropping && (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#0F172A]/16">
              <div className="tp-thumb-sweep relative h-full w-full">
                <div
                  className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#38BDF8]"
                  style={{
                    boxShadow:
                      '0 0 10px 2px rgba(56, 189, 248, 0.9), 0 0 20px 4px rgba(99, 102, 241, 0.6)',
                  }}
                />
              </div>
            </div>
          )}

          {/* Interactive Crop Selection Box */}
          <div
            onPointerDown={(e) => startDrag('move', e)}
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.w * 100}%`,
              height: `${rect.h * 100}%`,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.58)',
            }}
            className="absolute cursor-move border border-[#38BDF8] select-none"
          >
            {/* Rule-of-thirds + Profile Datum Guides inside Crop Frame */}
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-x-0 top-1/3 border-t border-white/25" />
              <div className="absolute inset-x-0 top-2/3 border-t border-white/25" />
              <div className="absolute inset-y-0 left-1/3 border-l border-white/25" />
              <div className="absolute inset-y-0 left-2/3 border-l border-white/25" />
              {isTopProfile && (
                <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#38BDF8]/90" />
              )}
              {isSideProfile && (
                <div className="absolute inset-x-0 top-[36%] border-t border-dashed border-[#38BDF8]/80" />
              )}
            </div>

            {/* Corner Resize Handles */}
            <div
              role="slider"
              aria-label="Resize top-left corner"
              aria-valuenow={Math.round(rect.w * 100)}
              onPointerDown={(e) => startDrag('nw', e)}
              className="absolute -top-1.5 -left-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-[#0F172A] bg-white shadow-xs"
            />
            <div
              role="slider"
              aria-label="Resize top-right corner"
              aria-valuenow={Math.round(rect.w * 100)}
              onPointerDown={(e) => startDrag('ne', e)}
              className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 cursor-nesw-resize rounded-xs border border-[#0F172A] bg-white shadow-xs"
            />
            <div
              role="slider"
              aria-label="Resize bottom-left corner"
              aria-valuenow={Math.round(rect.w * 100)}
              onPointerDown={(e) => startDrag('sw', e)}
              className="absolute -bottom-1.5 -left-1.5 h-3.5 w-3.5 cursor-nesw-resize rounded-xs border border-[#0F172A] bg-white shadow-xs"
            />
            <div
              role="slider"
              aria-label="Resize bottom-right corner"
              aria-valuenow={Math.round(rect.w * 100)}
              onPointerDown={(e) => startDrag('se', e)}
              className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-[#0F172A] bg-white shadow-xs"
            />

            {/* Edge Midpoint Handles */}
            <div
              onPointerDown={(e) => startDrag('n', e)}
              className="absolute -top-1 left-1/2 h-2 w-6 -translate-x-1/2 cursor-ns-resize rounded-xs bg-[#38BDF8]"
            />
            <div
              onPointerDown={(e) => startDrag('s', e)}
              className="absolute -bottom-1 left-1/2 h-2 w-6 -translate-x-1/2 cursor-ns-resize rounded-xs bg-[#38BDF8]"
            />
            <div
              onPointerDown={(e) => startDrag('w', e)}
              className="absolute top-1/2 -left-1 h-6 w-2 -translate-y-1/2 cursor-ew-resize rounded-xs bg-[#38BDF8]"
            />
            <div
              onPointerDown={(e) => startDrag('e', e)}
              className="absolute top-1/2 -right-1 h-6 w-2 -translate-y-1/2 cursor-ew-resize rounded-xs bg-[#38BDF8]"
            />
          </div>
        </div>
      </div>

      {/* Live Output Metrics & Action Footer */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2">
        <div className="flex items-center gap-2 font-mono text-[10px] text-[#475569] tabular-nums">
          <span>
            {cropWidthPx} × {cropHeightPx} px
          </span>
          <span aria-hidden="true">·</span>
          <span>Ratio {liveRatioValue.toFixed(2)}:1</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleEdgeOverlay && (
            <button
              type="button"
              onClick={onToggleEdgeOverlay}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                showEdgeOverlay
                  ? 'border-[#38BDF8] bg-[#0F172A] text-[#38BDF8]'
                  : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
              }`}
            >
              <Scan className="h-3 w-3" />
              {showEdgeOverlay ? 'Hide Edges' : 'Edges'}
            </button>
          )}
          {onAiAutoCrop && (
            <button
              type="button"
              disabled={aiAutoCropping}
              onClick={onAiAutoCrop}
              className="inline-flex items-center gap-1 rounded border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-1 text-[10px] font-semibold text-[#4F46E5] whitespace-nowrap transition-colors hover:border-[#6366F1] disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" />
              {aiAutoCropping ? 'Auto-Cropping...' : 'AI Auto-Crop'}
            </button>
          )}
          <button
            type="button"
            onClick={handleResetCrop}
            className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1 text-[10px] font-medium text-[#475569] hover:text-[#111827]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApplyCrop()}
            className="inline-flex items-center gap-1 rounded bg-[#4F46E5] px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
          >
            <Check className="h-3 w-3" />
            {applying ? 'Cropping...' : 'Apply Crop'}
          </button>
        </div>
      </div>
    </div>
  );
};
