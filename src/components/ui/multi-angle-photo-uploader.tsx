import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Crosshair,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ImageViewAngle, ReconstructedViewImage } from '../../types/image-to-3d';
import { PhotoLaserScanOverlay } from './photo-laser-scan-overlay';
import {
  CROP_ASPECT_PRESETS,
  PhotoCropEditor,
  getDefaultAspectForAngle,
  getPresetById,
  type AppliedCropInfo,
  type CropAspectRatioId,
} from './photo-crop-editor';
import {
  DEFAULT_PHOTO_TONE,
  PHOTO_TONE_PRESETS,
  PhotoToneEditor,
  PhotoToneSliders,
  bakePhotoTone,
  buildToneFilterCss,
  formatToneSummary,
  isDefaultTone,
  type PhotoToneAdjustment,
} from './photo-tone-editor';
import {
  analyzeAlphaHistogram,
  analyzeBackgroundEdges,
  bakeAlphaFeathering,
  bakeCenteredSubjectCrop,
  DEFAULT_ALPHA_FEATHER,
  formatAlphaFeatherSummary,
  isDefaultAlphaFeather,
  type AlphaFeatherSettings,
  type AlphaHistogramData,
  type AlphaZone,
} from '../../lib/utils/edge-auto-crop';
import { AlphaHistogramPanel } from './alpha-histogram';

export interface UploadedAnglePhoto {
  id: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
  viewAngle: ImageViewAngle;
  originalDataUrl?: string;
  originalMimeType?: string;
  croppedDataUrl?: string;
  croppedMimeType?: string;
  cropInfo?: AppliedCropInfo;
  alignedDataUrl?: string;
  alignedMimeType?: string;
  alignTransform?: AlignmentTransform;
  toneAdjustment?: PhotoToneAdjustment;
  alphaFeather?: AlphaFeatherSettings;
  edgeOverlayDataUrl?: string;
  thumbEdgeOverlayDataUrl?: string;
  edgeSummary?: string;
  featherSummary?: string;
}

export const VIEW_ANGLE_OPTIONS: Array<{
  value: ImageViewAngle;
  label: string;
  hint: string;
}> = [
  { value: 'primary-side', label: 'Primary Side', hint: 'Main profile (+Z)' },
  { value: 'opposite-side', label: 'Opposite Side', hint: 'Reverse side (-Z)' },
  { value: 'top-profile', label: 'Top / Slide', hint: 'Width & optic depth' },
  { value: 'front-detail', label: 'Front / 3-4', hint: 'Muzzle & bevels' },
];

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const MAX_PHOTOS = 4;

interface AlignmentTransform {
  panX: number; // percentage of stage width (-25 to +25)
  panY: number; // percentage of stage height (-25 to +25)
  rotationDeg: number; // -15 to +15
  zoom: number; // 0.85 to 1.45
  flipX: boolean;
}

const DEFAULT_TRANSFORM: AlignmentTransform = {
  panX: 0,
  panY: 0,
  rotationDeg: 0,
  zoom: 1,
  flipX: false,
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error(`Could not decode ${file.name}.`));
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Downscales large camera photos before sending multi-view JSON payloads so up to 4 views
 * upload briskly and stay comfortably below Express & PostgreSQL payload caps.
 */
async function resizePhotoDataUrlIfNeeded(
  dataUrl: string,
  mimeType: string,
  maxDim = 1280
): Promise<{ dataUrl: string; mimeType: string; base64: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const largest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height, 1);
      if (largest <= maxDim && dataUrl.length <= 1_800_000) {
        const parsed = parseDataUrl(dataUrl);
        if (parsed) {
          resolve({ dataUrl, mimeType: parsed.mimeType, base64: parsed.base64 });
          return;
        }
      }
      const scale = Math.min(1, maxDim / largest);
      const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const parsed = parseDataUrl(dataUrl);
        resolve({
          dataUrl,
          mimeType: parsed?.mimeType ?? mimeType,
          base64: parsed?.base64 ?? dataUrl.slice(dataUrl.indexOf(',') + 1),
        });
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
      let outUrl = outMime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
      if (outUrl.length > 2_400_000) {
        outUrl = canvas.toDataURL('image/jpeg', 0.82);
      }
      const parsed = parseDataUrl(outUrl);
      resolve({
        dataUrl: outUrl,
        mimeType: parsed?.mimeType ?? 'image/jpeg',
        base64: parsed?.base64 ?? outUrl.slice(outUrl.indexOf(',') + 1),
      });
    };
    img.onerror = () => {
      const parsed = parseDataUrl(dataUrl);
      resolve({
        dataUrl,
        mimeType: parsed?.mimeType ?? mimeType,
        base64: parsed?.base64 ?? dataUrl.slice(dataUrl.indexOf(',') + 1),
      });
    };
    img.src = dataUrl;
  });
}

/**
 * Bakes pan, tilt rotation, zoom, and horizontal flip cleanly into the photo bitmap while
 * matching border/corner color so background segmentation remains halo-free.
 */
async function bakeAlignedPhoto(
  sourceDataUrl: string,
  mimeType: string,
  transform: AlignmentTransform
): Promise<{ dataUrl: string; mimeType: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(64, img.naturalWidth || img.width);
      const h = Math.max(64, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }

      // Sample 4 image corners on a tiny scratch canvas to match backdrop fill on rotate/zoom-out
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 16;
      sampleCanvas.height = 16;
      const sCtx = sampleCanvas.getContext('2d');
      if (sCtx) {
        sCtx.drawImage(img, 0, 0, 16, 16);
        const sData = sCtx.getImageData(0, 0, 16, 16).data;
        const corners = [0, 15, 15 * 16, 15 * 16 + 15];
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (const ci of corners) {
          r += sData[ci * 4];
          g += sData[ci * 4 + 1];
          b += sData[ci * 4 + 2];
          a += sData[ci * 4 + 3];
        }
        if (mimeType === 'image/png' && a / 4 < 40) {
          ctx.clearRect(0, 0, w, h);
        } else {
          ctx.fillStyle = `rgb(${Math.round(r / 4)}, ${Math.round(g / 4)}, ${Math.round(b / 4)})`;
          ctx.fillRect(0, 0, w, h);
        }
      }

      ctx.save();
      ctx.translate(
        w * 0.5 + (transform.panX / 100) * w,
        h * 0.5 + (transform.panY / 100) * h
      );
      ctx.rotate((transform.rotationDeg * Math.PI) / 180);
      ctx.scale((transform.flipX ? -1 : 1) * transform.zoom, transform.zoom);
      ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
      ctx.restore();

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
    img.onerror = () => reject(new Error('Could not process aligned image.'));
    img.src = sourceDataUrl;
  });
}

export async function compressViewImagesForStorage(
  photos: UploadedAnglePhoto[],
  maxDim = 800
): Promise<ReconstructedViewImage[]> {
  const results = await Promise.all(
    photos.slice(0, MAX_PHOTOS).map(async (photo) => {
      const resized = await resizePhotoDataUrlIfNeeded(photo.dataUrl, photo.mimeType, maxDim);
      return {
        dataUrl: resized.dataUrl,
        viewAngle: photo.viewAngle,
        label: VIEW_ANGLE_OPTIONS.find((o) => o.value === photo.viewAngle)?.label,
      } satisfies ReconstructedViewImage;
    })
  );
  return results;
}

const AlignmentReticleSvg: React.FC<{
  angle: ImageViewAngle;
  compact?: boolean;
}> = ({ angle, compact = false }) => {
  const isSide = angle === 'primary-side' || angle === 'opposite-side';
  const isTop = angle === 'top-profile';

  return (
    <svg
      viewBox="0 0 200 120"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {/* Safe framing rectangle */}
      <rect
        x="14"
        y="12"
        width="172"
        height="96"
        rx="4"
        fill="none"
        stroke="rgba(56, 189, 248, 0.55)"
        strokeWidth="1"
        strokeDasharray="4 3"
      />
      {/* Corner alignment brackets */}
      <path d="M14 24 L14 12 L26 12" fill="none" stroke="#38BDF8" strokeWidth="1.6" />
      <path d="M174 12 L186 12 L186 24" fill="none" stroke="#38BDF8" strokeWidth="1.6" />
      <path d="M14 96 L14 108 L26 108" fill="none" stroke="#38BDF8" strokeWidth="1.6" />
      <path d="M174 108 L186 108 L186 96" fill="none" stroke="#38BDF8" strokeWidth="1.6" />

      {isSide && (
        <>
          {/* Horizontal Slide / Bore Datum Axis */}
          <line
            x1="8"
            y1="42"
            x2="192"
            y2="42"
            stroke="#38BDF8"
            strokeWidth={compact ? '1.1' : '1.4'}
            strokeDasharray="5 3"
          />
          {/* Vertical Frame / Trigger Guard Datum */}
          <line
            x1={angle === 'opposite-side' ? 124 : 76}
            y1="14"
            x2={angle === 'opposite-side' ? 124 : 76}
            y2="106"
            stroke="rgba(129, 140, 248, 0.72)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {!compact && (
            <>
              <rect x="18" y="31" width="76" height="11" rx="2" fill="rgba(15, 23, 42, 0.72)" />
              <text
                x="22"
                y="39"
                fill="#E0F2FE"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                SLIDE / BORE AXIS
              </text>
              <rect x="134" y="92" width="48" height="11" rx="2" fill="rgba(15, 23, 42, 0.72)" />
              <text
                x="138"
                y="100"
                fill="#BAE6FD"
                fontSize="6.2"
                fontFamily="monospace"
                fontWeight="600"
              >
                {angle === 'opposite-side' ? '← OPP SIDE' : 'SIDE PROF →'}
              </text>
            </>
          )}
        </>
      )}

      {isTop && (
        <>
          {/* Central Slide Spine Axis */}
          <line
            x1="8"
            y1="60"
            x2="192"
            y2="60"
            stroke="#38BDF8"
            strokeWidth={compact ? '1.2' : '1.5'}
            strokeDasharray="5 3"
          />
          {/* Symmetric Left / Right Slide Width Calipers */}
          <line
            x1="18"
            y1="38"
            x2="182"
            y2="38"
            stroke="rgba(129, 140, 248, 0.78)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1="18"
            y1="82"
            x2="182"
            y2="82"
            stroke="rgba(129, 140, 248, 0.78)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {!compact && (
            <>
              <rect x="18" y="47" width="84" height="11" rx="2" fill="rgba(15, 23, 42, 0.72)" />
              <text
                x="22"
                y="55"
                fill="#E0F2FE"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                TOP SPINE CENTERLINE
              </text>
              <rect x="128" y="25" width="54" height="11" rx="2" fill="rgba(15, 23, 42, 0.72)" />
              <text
                x="132"
                y="33"
                fill="#C7D2FE"
                fontSize="6.2"
                fontFamily="monospace"
                fontWeight="600"
              >
                WIDTH BOUNDS
              </text>
            </>
          )}
        </>
      )}

      {!isSide && !isTop && (
        <>
          <line
            x1="100"
            y1="14"
            x2="100"
            y2="106"
            stroke="#38BDF8"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />
          <line
            x1="18"
            y1="60"
            x2="182"
            y2="60"
            stroke="#38BDF8"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />
          <circle
            cx="100"
            cy="60"
            r="18"
            fill="none"
            stroke="rgba(129, 140, 248, 0.85)"
            strokeWidth="1.2"
          />
          {!compact && (
            <>
              <rect x="18" y="16" width="78" height="11" rx="2" fill="rgba(15, 23, 42, 0.72)" />
              <text
                x="22"
                y="24"
                fill="#E0F2FE"
                fontSize="6.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                MUZZLE / 3-4 TARGET
              </text>
            </>
          )}
        </>
      )}
    </svg>
  );
};

interface MultiAnglePhotoUploaderProps {
  photos: UploadedAnglePhoto[];
  onChange: (next: UploadedAnglePhoto[]) => void;
  onError?: (msg: string | null) => void;
  scanning?: boolean;
  scanProgress?: number;
  scanStageLabel?: string;
  compact?: boolean;
  helperText?: string;
  showAlignmentGuide?: boolean;
  enableAiAutoCrop?: boolean;
}

export const MultiAnglePhotoUploader: React.FC<MultiAnglePhotoUploaderProps> = ({
  photos,
  onChange,
  onError,
  scanning = false,
  scanProgress = 0,
  scanStageLabel,
  compact = false,
  helperText,
  showAlignmentGuide = false,
  enableAiAutoCrop = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preferredAngleRef = useRef<ImageViewAngle | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const latestPhotosRef = useRef<UploadedAnglePhoto[]>(photos);
  latestPhotosRef.current = photos;
  const toneSeqRef = useRef(0);
  const featherSeqRef = useRef(0);
  const featherDebounceRef = useRef<number | null>(null);
  const histogramDataUrlCacheRef = useRef<Record<string, string>>({});
  const routineRafRef = useRef<number | null>(null);
  const routineClearTimerRef = useRef<number | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [guideEnabled, setGuideEnabled] = useState(true);
  const [emptyGuideAngle, setEmptyGuideAngle] = useState<'primary-side' | 'top-profile'>(
    'primary-side'
  );
  const [defaultCropAspect, setDefaultCropAspect] = useState<'auto' | CropAspectRatioId>('auto');
  const [defaultTone, setDefaultTone] = useState<PhotoToneAdjustment>(DEFAULT_PHOTO_TONE);
  const [defaultAlphaFeather, setDefaultAlphaFeather] =
    useState<AlphaFeatherSettings>(DEFAULT_ALPHA_FEATHER);
  const [draftFeather, setDraftFeather] = useState<AlphaFeatherSettings>(DEFAULT_ALPHA_FEATHER);
  const [featherTargetScope, setFeatherTargetScope] = useState<'all' | string>('all');
  const [applyingFeather, setApplyingFeather] = useState(false);
  const [histogramsByPhotoId, setHistogramsByPhotoId] = useState<
    Record<string, AlphaHistogramData>
  >({});
  const [mattePreviewEnabled, setMattePreviewEnabled] = useState(false);
  const [highlightedAlphaZone, setHighlightedAlphaZone] = useState<AlphaZone | null>(null);
  const [autoCropOnUpload, setAutoCropOnUpload] = useState(false);
  const [autoCropping, setAutoCropping] = useState(false);
  const [batchSummary, setBatchSummary] = useState<string | null>(null);
  const [detectingEdges, setDetectingEdges] = useState(false);
  const [showEdgeOverlay, setShowEdgeOverlay] = useState(false);
  const [routineScan, setRoutineScan] = useState<{
    kind: 'batch-crop' | 'edge-detect';
    label: string;
    floor: number;
    ceiling: number;
    completed: number;
    total: number;
    targetIds: string[];
    completing: boolean;
  } | null>(null);
  const [scanBarProgress, setScanBarProgress] = useState(0);
  const [editorMode, setEditorMode] = useState<'crop' | 'align' | 'tone' | null>(null);
  const [activeTargetId, setActiveTargetId] = useState<string | null>(null);
  const [transform, setTransform] = useState<AlignmentTransform>(DEFAULT_TRANSFORM);
  const [applyingAlign, setApplyingAlign] = useState(false);
  const [applyingTone, setApplyingTone] = useState(false);

  const activeTargetPhoto = photos.find((p) => p.id === activeTargetId) ?? null;
  const activeCropPhoto = editorMode === 'crop' ? activeTargetPhoto : null;
  const activeTonePhoto = editorMode === 'tone' ? activeTargetPhoto : null;
  const activeAlignPhoto =
    editorMode === 'align' && showAlignmentGuide && guideEnabled ? activeTargetPhoto : null;

  useEffect(() => {
    if (photos.length === 0) {
      setActiveTargetId(null);
      setEditorMode(null);
      setTransform(DEFAULT_TRANSFORM);
      setBatchSummary(null);
      setFeatherTargetScope('all');
      setDraftFeather(defaultAlphaFeather);
      setMattePreviewEnabled(false);
      setHighlightedAlphaZone(null);
      histogramDataUrlCacheRef.current = {};
      setHistogramsByPhotoId({});
      if (routineClearTimerRef.current !== null) {
        window.clearTimeout(routineClearTimerRef.current);
        routineClearTimerRef.current = null;
      }
      setRoutineScan(null);
      setScanBarProgress(0);
    } else {
      if (activeTargetId && !photos.some((p) => p.id === activeTargetId)) {
        setActiveTargetId(photos[0].id);
        setTransform(DEFAULT_TRANSFORM);
      }
      if (featherTargetScope !== 'all' && !photos.some((p) => p.id === featherTargetScope)) {
        setFeatherTargetScope('all');
        setDraftFeather(photos[0]?.alphaFeather ?? DEFAULT_ALPHA_FEATHER);
      }
    }
  }, [photos, activeTargetId, featherTargetScope, defaultAlphaFeather]);

  useEffect(() => {
    if (!enableAiAutoCrop || photos.length === 0) return;

    let cancelled = false;
    const currentIds = new Set(photos.map((p) => p.id));
    const dirtyPhotos = photos.filter(
      (p) => histogramDataUrlCacheRef.current[p.id] !== p.dataUrl
    );

    if (dirtyPhotos.length === 0) {
      // Prune removed photos if any
      const staleIds = Object.keys(histogramDataUrlCacheRef.current).filter(
        (id) => !currentIds.has(id)
      );
      if (staleIds.length > 0) {
        for (const id of staleIds) delete histogramDataUrlCacheRef.current[id];
        setHistogramsByPhotoId((prev) => {
          const next = { ...prev };
          for (const id of staleIds) delete next[id];
          return next;
        });
      }
      return;
    }

    void Promise.all(
      dirtyPhotos.map(async (p) => {
        try {
          const data = await analyzeAlphaHistogram(p.dataUrl);
          return { id: p.id, dataUrl: p.dataUrl, data };
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (cancelled) return;
      setHistogramsByPhotoId((prev) => {
        const next: Record<string, AlphaHistogramData> = {};
        for (const id of Object.keys(prev)) {
          if (currentIds.has(id)) next[id] = prev[id];
          else delete histogramDataUrlCacheRef.current[id];
        }
        for (const item of results) {
          if (!item || !currentIds.has(item.id)) continue;
          next[item.id] = item.data;
          histogramDataUrlCacheRef.current[item.id] = item.dataUrl;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enableAiAutoCrop, photos]);

  useEffect(() => {
    return () => {
      if (routineRafRef.current !== null) {
        window.cancelAnimationFrame(routineRafRef.current);
      }
      if (routineClearTimerRef.current !== null) {
        window.clearTimeout(routineClearTimerRef.current);
      }
      if (featherDebounceRef.current !== null) {
        window.clearTimeout(featherDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!routineScan) {
      if (routineRafRef.current !== null) {
        window.cancelAnimationFrame(routineRafRef.current);
        routineRafRef.current = null;
      }
      return;
    }

    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      setScanBarProgress((prev) => {
        const { floor, ceiling, completing } = routineScan;
        if (completing) {
          if (prev >= 99.6) return 100;
          return prev + (100 - prev) * Math.min(1, dt * 14);
        }
        if (prev < floor) {
          return prev + (floor - prev) * Math.min(1, dt * 11);
        }
        const headroom = Math.max(0, ceiling - prev);
        return Math.min(ceiling, prev + headroom * Math.min(1, dt * 1.45));
      });

      routineRafRef.current = window.requestAnimationFrame(tick);
    };

    routineRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (routineRafRef.current !== null) {
        window.cancelAnimationFrame(routineRafRef.current);
        routineRafRef.current = null;
      }
    };
  }, [routineScan]);

  const composeWithTone = async (
    geomUrl: string,
    geomMime: string,
    tone?: PhotoToneAdjustment
  ): Promise<{ dataUrl: string; mimeType: string; base64: string }> => {
    if (tone && !isDefaultTone(tone)) {
      return bakePhotoTone(geomUrl, geomMime, tone);
    }
    const parsed = parseDataUrl(geomUrl);
    return {
      dataUrl: geomUrl,
      mimeType: parsed?.mimeType ?? geomMime,
      base64: parsed?.base64 ?? geomUrl.slice(geomUrl.indexOf(',') + 1),
    };
  };

  const composePhotoPipeline = async (
    geomUrl: string,
    geomMime: string,
    tone?: PhotoToneAdjustment,
    alphaFeather?: AlphaFeatherSettings
  ): Promise<{ dataUrl: string; mimeType: string; base64: string }> => {
    const toned = await composeWithTone(geomUrl, geomMime, tone);
    if (enableAiAutoCrop && alphaFeather && !isDefaultAlphaFeather(alphaFeather)) {
      return bakeAlphaFeathering(toned.dataUrl, toned.mimeType, alphaFeather);
    }
    return toned;
  };

  const pickNextAngle = (current: UploadedAnglePhoto[]): ImageViewAngle => {
    const preferred = preferredAngleRef.current;
    if (preferred) {
      preferredAngleRef.current = null;
      return preferred;
    }
    const used = new Set(current.map((p) => p.viewAngle));
    for (const opt of VIEW_ANGLE_OPTIONS) {
      if (!used.has(opt.value)) return opt.value;
    }
    return VIEW_ANGLE_OPTIONS[current.length % VIEW_ANGLE_OPTIONS.length].value;
  };

  const openFilePicker = (targetAngle?: ImageViewAngle) => {
    if (scanning) return;
    preferredAngleRef.current = targetAngle ?? null;
    fileInputRef.current?.click();
  };

  const handleFiles = async (fileList: FileList | File[], explicitFirstAngle?: ImageViewAngle) => {
    if (scanning) return;
    onError?.(null);
    if (explicitFirstAngle) {
      preferredAngleRef.current = explicitFirstAngle;
    }

    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      preferredAngleRef.current = null;
      onError?.(`Maximum of ${MAX_PHOTOS} multi-angle photos reached. Remove one to add another.`);
      return;
    }

    const accepted = incoming.slice(0, remainingSlots);
    const nextPhotos = [...photos];
    let firstAddedId: string | null = null;

    for (const file of accepted) {
      if (!ALLOWED_MIMES.has(file.type)) {
        onError?.(`"${file.name}" is not a PNG, JPEG, or WebP photo.`);
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        onError?.(`"${file.name}" exceeds the 6 MB upload limit.`);
        continue;
      }

      try {
        const rawUrl = await readFileAsDataUrl(file);
        const prepared = await resizePhotoDataUrlIfNeeded(rawUrl, file.type, 1280);
        const angle = pickNextAngle(nextPhotos);
        const newId = `angle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        if (!firstAddedId) firstAddedId = newId;

        const hasBaselineTone = !isDefaultTone(defaultTone);
        const hasBaselineFeather = enableAiAutoCrop && !isDefaultAlphaFeather(defaultAlphaFeather);
        const output = await composePhotoPipeline(
          prepared.dataUrl,
          prepared.mimeType,
          hasBaselineTone ? defaultTone : undefined,
          hasBaselineFeather ? defaultAlphaFeather : undefined
        );

        nextPhotos.push({
          id: newId,
          dataUrl: output.dataUrl,
          base64: output.base64,
          mimeType: output.mimeType,
          name: file.name,
          viewAngle: angle,
          originalDataUrl: prepared.dataUrl,
          originalMimeType: prepared.mimeType,
          toneAdjustment: hasBaselineTone ? { ...defaultTone } : undefined,
          alphaFeather: hasBaselineFeather ? { ...defaultAlphaFeather } : undefined,
          featherSummary: hasBaselineFeather
            ? formatAlphaFeatherSummary(defaultAlphaFeather) ?? undefined
            : undefined,
        });
      } catch (err) {
        onError?.(err instanceof Error ? err.message : `Unable to read ${file.name}.`);
      }
    }

    preferredAngleRef.current = null;
    onChange(nextPhotos);

    if (firstAddedId && photos.length === 0) {
      setActiveTargetId(firstAddedId);
      setEditorMode('crop');
    } else if (firstAddedId && !editorMode) {
      setActiveTargetId(firstAddedId);
      setEditorMode('crop');
    }

    if (enableAiAutoCrop && autoCropOnUpload && firstAddedId) {
      await runAutoCropForPhotos('side-top', nextPhotos);
    }
  };

  const removePhoto = (id: string) => {
    if (scanning) return;
    if (activeTargetId === id) {
      setActiveTargetId(null);
      setEditorMode(null);
      setTransform(DEFAULT_TRANSFORM);
    }
    setBatchSummary(null);
    onChange(photos.filter((p) => p.id !== id));
  };

  const updateAngle = (id: string, viewAngle: ImageViewAngle) => {
    if (scanning) return;
    setBatchSummary(null);
    onChange(photos.map((p) => (p.id === id ? { ...p, viewAngle } : p)));
  };

  const openCropEditor = (photoId: string) => {
    if (scanning) return;
    if (editorMode === 'crop' && activeTargetId === photoId) {
      setEditorMode(null);
      return;
    }
    setActiveTargetId(photoId);
    setEditorMode('crop');
  };

  const openToneEditor = (photoId: string) => {
    if (scanning) return;
    if (editorMode === 'tone' && activeTargetId === photoId) {
      setEditorMode(null);
      return;
    }
    setActiveTargetId(photoId);
    setEditorMode('tone');
  };

  const openCalibrator = (photoId: string) => {
    if (scanning) return;
    setGuideEnabled(true);
    if (editorMode === 'align' && activeTargetId === photoId) {
      setEditorMode(null);
      setTransform(DEFAULT_TRANSFORM);
      return;
    }
    setActiveTargetId(photoId);
    setEditorMode('align');
    setTransform(DEFAULT_TRANSFORM);
  };

  const handleApplyCrop = async (
    photoId: string,
    result: {
      dataUrl: string;
      mimeType: string;
      base64: string;
      cropInfo: AppliedCropInfo;
    }
  ) => {
    const target = latestPhotosRef.current.find((p) => p.id === photoId);
    if (!target) return;
    try {
      let alignedUrl: string | undefined;
      let alignedMime: string | undefined;
      if (target.alignTransform) {
        const bakedAlign = await bakeAlignedPhoto(
          result.dataUrl,
          result.mimeType,
          target.alignTransform
        );
        alignedUrl = bakedAlign.dataUrl;
        alignedMime = bakedAlign.mimeType;
      }

      const geomUrl = alignedUrl ?? result.dataUrl;
      const geomMime = alignedMime ?? result.mimeType;
      const finalImg = await composePhotoPipeline(
        geomUrl,
        geomMime,
        target.toneAdjustment,
        target.alphaFeather
      );
      const thumbEdge =
        enableAiAutoCrop && showEdgeOverlay ? await analyzeBackgroundEdges(finalImg.dataUrl) : null;

      onChange(
        latestPhotosRef.current.map((p) =>
          p.id === photoId
            ? {
                ...p,
                dataUrl: finalImg.dataUrl,
                base64: finalImg.base64,
                mimeType: finalImg.mimeType,
                croppedDataUrl: result.dataUrl,
                croppedMimeType: result.mimeType,
                cropInfo: result.cropInfo,
                alignedDataUrl: alignedUrl,
                alignedMimeType: alignedMime,
                thumbEdgeOverlayDataUrl: thumbEdge?.edgeOverlayDataUrl,
                originalDataUrl: p.originalDataUrl ?? p.dataUrl,
                originalMimeType: p.originalMimeType ?? p.mimeType,
              }
            : p
        )
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to apply crop.');
    }
  };

  const handleResetCrop = async (photoId: string) => {
    const target = latestPhotosRef.current.find((p) => p.id === photoId);
    if (!target) return;
    const origUrl = target.originalDataUrl ?? target.dataUrl;
    const origMime = target.originalMimeType ?? target.mimeType;
    try {
      let alignedUrl: string | undefined;
      let alignedMime: string | undefined;
      if (target.alignTransform) {
        const bakedAlign = await bakeAlignedPhoto(origUrl, origMime, target.alignTransform);
        alignedUrl = bakedAlign.dataUrl;
        alignedMime = bakedAlign.mimeType;
      }

      const geomUrl = alignedUrl ?? origUrl;
      const geomMime = alignedMime ?? origMime;
      const finalImg = await composePhotoPipeline(
        geomUrl,
        geomMime,
        target.toneAdjustment,
        target.alphaFeather
      );
      const thumbEdge =
        enableAiAutoCrop && showEdgeOverlay ? await analyzeBackgroundEdges(finalImg.dataUrl) : null;

      onChange(
        latestPhotosRef.current.map((p) =>
          p.id === photoId
            ? {
                ...p,
                dataUrl: finalImg.dataUrl,
                base64: finalImg.base64,
                mimeType: finalImg.mimeType,
                croppedDataUrl: undefined,
                croppedMimeType: undefined,
                cropInfo: undefined,
                alignedDataUrl: alignedUrl,
                alignedMimeType: alignedMime,
                thumbEdgeOverlayDataUrl: thumbEdge?.edgeOverlayDataUrl,
                edgeSummary: undefined,
              }
            : p
        )
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to reset crop.');
    }
  };

  const handleApplyAlignment = async () => {
    if (!activeAlignPhoto || applyingAlign) return;
    setApplyingAlign(true);
    try {
      const srcUrl =
        activeAlignPhoto.croppedDataUrl ??
        activeAlignPhoto.originalDataUrl ??
        activeAlignPhoto.dataUrl;
      const srcMime =
        activeAlignPhoto.croppedMimeType ??
        activeAlignPhoto.originalMimeType ??
        activeAlignPhoto.mimeType;
      const bakedAlign = await bakeAlignedPhoto(srcUrl, srcMime, transform);
      const finalImg = await composePhotoPipeline(
        bakedAlign.dataUrl,
        bakedAlign.mimeType,
        activeAlignPhoto.toneAdjustment,
        activeAlignPhoto.alphaFeather
      );
      const savedTransform = { ...transform };
      const thumbEdge =
        enableAiAutoCrop && showEdgeOverlay ? await analyzeBackgroundEdges(finalImg.dataUrl) : null;
      onChange(
        latestPhotosRef.current.map((p) =>
          p.id === activeAlignPhoto.id
            ? {
                ...p,
                dataUrl: finalImg.dataUrl,
                base64: finalImg.base64,
                mimeType: finalImg.mimeType,
                alignedDataUrl: bakedAlign.dataUrl,
                alignedMimeType: bakedAlign.mimeType,
                alignTransform: savedTransform,
                thumbEdgeOverlayDataUrl: thumbEdge?.edgeOverlayDataUrl,
                originalDataUrl: p.originalDataUrl ?? srcUrl,
                originalMimeType: p.originalMimeType ?? srcMime,
              }
            : p
        )
      );
      setTransform(DEFAULT_TRANSFORM);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to apply photo alignment.');
    } finally {
      setApplyingAlign(false);
    }
  };

  const handleResetAlignment = async () => {
    if (!activeAlignPhoto) return;
    setTransform(DEFAULT_TRANSFORM);
    const baseUrl = activeAlignPhoto.croppedDataUrl ?? activeAlignPhoto.originalDataUrl;
    const baseMime =
      activeAlignPhoto.croppedMimeType ??
      activeAlignPhoto.originalMimeType ??
      activeAlignPhoto.mimeType;
    if (!baseUrl) return;
    try {
      const finalImg = await composePhotoPipeline(
        baseUrl,
        baseMime,
        activeAlignPhoto.toneAdjustment,
        activeAlignPhoto.alphaFeather
      );
      onChange(
        latestPhotosRef.current.map((p) =>
          p.id === activeAlignPhoto.id
            ? {
                ...p,
                dataUrl: finalImg.dataUrl,
                base64: finalImg.base64,
                mimeType: finalImg.mimeType,
                alignedDataUrl: undefined,
                alignedMimeType: undefined,
                alignTransform: undefined,
              }
            : p
        )
      );
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to reset alignment.');
    }
  };

  const handleCommitTone = async (photoId: string, nextTone: PhotoToneAdjustment) => {
    const seq = ++toneSeqRef.current;
    const target = latestPhotosRef.current.find((p) => p.id === photoId);
    if (!target) return;
    setApplyingTone(true);
    try {
      const geomUrl =
        target.alignedDataUrl ??
        target.croppedDataUrl ??
        target.originalDataUrl ??
        target.dataUrl;
      const geomMime =
        target.alignedMimeType ??
        target.croppedMimeType ??
        target.originalMimeType ??
        target.mimeType;
      const finalImg = await composePhotoPipeline(geomUrl, geomMime, nextTone, target.alphaFeather);
      if (seq !== toneSeqRef.current) return;
      const cleanTone = isDefaultTone(nextTone) ? undefined : { ...nextTone };
      onChange(
        latestPhotosRef.current.map((p) =>
          p.id === photoId
            ? {
                ...p,
                dataUrl: finalImg.dataUrl,
                base64: finalImg.base64,
                mimeType: finalImg.mimeType,
                toneAdjustment: cleanTone,
              }
            : p
        )
      );
    } catch (err) {
      if (seq === toneSeqRef.current) {
        onError?.(err instanceof Error ? err.message : 'Unable to adjust image tone.');
      }
    } finally {
      if (seq === toneSeqRef.current) {
        setApplyingTone(false);
      }
    }
  };

  const handleApplyToneToAll = async (nextTone: PhotoToneAdjustment) => {
    const seq = ++toneSeqRef.current;
    const current = latestPhotosRef.current;
    if (current.length === 0) return;
    setApplyingTone(true);
    try {
      const cleanTone = isDefaultTone(nextTone) ? undefined : { ...nextTone };
      const updated = await Promise.all(
        current.map(async (p) => {
          const geomUrl = p.alignedDataUrl ?? p.croppedDataUrl ?? p.originalDataUrl ?? p.dataUrl;
          const geomMime = p.alignedMimeType ?? p.croppedMimeType ?? p.originalMimeType ?? p.mimeType;
          const finalImg = await composePhotoPipeline(geomUrl, geomMime, nextTone, p.alphaFeather);
          return {
            ...p,
            dataUrl: finalImg.dataUrl,
            base64: finalImg.base64,
            mimeType: finalImg.mimeType,
            toneAdjustment: cleanTone,
          };
        })
      );
      if (seq !== toneSeqRef.current) return;
      onChange(updated);
    } catch (err) {
      if (seq === toneSeqRef.current) {
        onError?.(err instanceof Error ? err.message : 'Unable to apply tone to all photos.');
      }
    } finally {
      if (seq === toneSeqRef.current) {
        setApplyingTone(false);
      }
    }
  };

  const commitAlphaFeather = async (
    nextSettings: AlphaFeatherSettings,
    scope: 'all' | string = featherTargetScope
  ) => {
    if (!enableAiAutoCrop || scanning) return;
    const seq = ++featherSeqRef.current;
    const current = latestPhotosRef.current;
    if (current.length === 0) return;

    setApplyingFeather(true);
    try {
      const cleanFeather = isDefaultAlphaFeather(nextSettings) ? undefined : { ...nextSettings };
      const summary = cleanFeather ? formatAlphaFeatherSummary(cleanFeather) ?? undefined : undefined;
      const updated = await Promise.all(
        current.map(async (p) => {
          if (scope !== 'all' && p.id !== scope) return p;
          const geomUrl = p.alignedDataUrl ?? p.croppedDataUrl ?? p.originalDataUrl ?? p.dataUrl;
          const geomMime = p.alignedMimeType ?? p.croppedMimeType ?? p.originalMimeType ?? p.mimeType;
          const finalImg = await composePhotoPipeline(
            geomUrl,
            geomMime,
            p.toneAdjustment,
            cleanFeather
          );
          const thumbEdge =
            showEdgeOverlay ? await analyzeBackgroundEdges(finalImg.dataUrl) : null;
          return {
            ...p,
            dataUrl: finalImg.dataUrl,
            base64: finalImg.base64,
            mimeType: finalImg.mimeType,
            alphaFeather: cleanFeather,
            featherSummary: summary,
            thumbEdgeOverlayDataUrl: thumbEdge?.edgeOverlayDataUrl ?? p.thumbEdgeOverlayDataUrl,
          };
        })
      );
      if (seq !== featherSeqRef.current) return;
      onChange(updated);
    } catch (err) {
      if (seq === featherSeqRef.current) {
        onError?.(err instanceof Error ? err.message : 'Unable to apply alpha feathering.');
      }
    } finally {
      if (seq === featherSeqRef.current) {
        setApplyingFeather(false);
      }
    }
  };

  const handleFeatherSliderChange = (nextSettings: AlphaFeatherSettings, immediate = false) => {
    setDraftFeather(nextSettings);
    if (featherTargetScope === 'all') {
      setDefaultAlphaFeather(nextSettings);
    }
    if (featherDebounceRef.current !== null) {
      window.clearTimeout(featherDebounceRef.current);
      featherDebounceRef.current = null;
    }
    if (immediate) {
      void commitAlphaFeather(nextSettings, featherTargetScope);
    } else {
      featherDebounceRef.current = window.setTimeout(() => {
        featherDebounceRef.current = null;
        void commitAlphaFeather(nextSettings, featherTargetScope);
      }, 110);
    }
  };

  const runAutoCropForPhotos = async (
    targetMode: 'side-top' | string[],
    sourceList?: UploadedAnglePhoto[]
  ) => {
    const baseList = sourceList ?? latestPhotosRef.current;
    if (!enableAiAutoCrop || baseList.length === 0 || autoCropping || scanning) return;

    const sideTopOnly = baseList.filter(
      (p) =>
        p.viewAngle === 'primary-side' ||
        p.viewAngle === 'opposite-side' ||
        p.viewAngle === 'top-profile'
    );
    const targetSubset =
      targetMode === 'side-top'
        ? sideTopOnly.length > 0
          ? sideTopOnly
          : baseList
        : baseList.filter((p) => targetMode.includes(p.id));

    if (targetSubset.length === 0) return;

    if (routineClearTimerRef.current !== null) {
      window.clearTimeout(routineClearTimerRef.current);
      routineClearTimerRef.current = null;
    }

    const targetIds = targetSubset.map((p) => p.id);
    const totalCount = targetSubset.length;

    setAutoCropping(true);
    setScanBarProgress(6);
    setRoutineScan({
      kind: 'batch-crop',
      label:
        targetMode === 'side-top'
          ? `Scanning ${totalCount} profile photo${totalCount > 1 ? 's' : ''} for subject boundaries...`
          : 'Scanning subject boundaries...',
      floor: 12,
      ceiling: 56,
      completed: 0,
      total: totalCount,
      targetIds,
      completing: false,
    });
    onError?.(null);

    try {
      const requestImages = targetSubset.map((p) => {
        const origUrl = p.originalDataUrl ?? p.dataUrl;
        const parsed = parseDataUrl(origUrl);
        return {
          imageBase64: parsed?.base64 ?? p.base64,
          mimeType: p.originalMimeType ?? parsed?.mimeType ?? p.mimeType,
          viewAngle: p.viewAngle,
        };
      });

      const res = await fetch('/api/ai/auto-crop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: requestImages }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        crops?: Array<{
          index: number;
          xMin: number;
          yMin: number;
          xMax: number;
          yMax: number;
          suggestedAspect: CropAspectRatioId;
          backgroundType: string;
          subjectLabel: string;
          confidence: number;
        }>;
        error?: string;
      };

      if (!res.ok || !Array.isArray(payload.crops)) {
        throw new Error(payload.error || 'AI auto-crop could not detect subject framing.');
      }

      setRoutineScan({
        kind: 'batch-crop',
        label: `Detecting edges & centering boundaries (0/${totalCount})...`,
        floor: 58,
        ceiling: 94,
        completed: 0,
        total: totalCount,
        targetIds,
        completing: false,
      });

      let finishedCount = 0;
      const processedSubset = await Promise.all(
        targetSubset.map(async (photo, idx) => {
          const origUrl = photo.originalDataUrl ?? photo.dataUrl;
          const origMime = photo.originalMimeType ?? photo.mimeType;
          const aiCrop = payload.crops?.find((c) => c.index === idx) ?? payload.crops?.[idx];
          if (!aiCrop) {
            finishedCount += 1;
            return photo;
          }

          const chosenAspectId: CropAspectRatioId =
            defaultCropAspect !== 'auto'
              ? defaultCropAspect
              : aiCrop.suggestedAspect || getDefaultAspectForAngle(photo.viewAngle);
          const preset = getPresetById(chosenAspectId);

          const edgeAnalysis = await analyzeBackgroundEdges(origUrl, {
            x: aiCrop.xMin,
            y: aiCrop.yMin,
            w: Math.max(0.1, aiCrop.xMax - aiCrop.xMin),
            h: Math.max(0.1, aiCrop.yMax - aiCrop.yMin),
          });

          const bakedCrop = await bakeCenteredSubjectCrop(
            origUrl,
            origMime,
            aiCrop,
            edgeAnalysis.edgeBounds,
            preset.ratio
          );

          let alignedUrl: string | undefined;
          let alignedMime: string | undefined;
          if (photo.alignTransform) {
            const bakedAlign = await bakeAlignedPhoto(
              bakedCrop.dataUrl,
              bakedCrop.mimeType,
              photo.alignTransform
            );
            alignedUrl = bakedAlign.dataUrl;
            alignedMime = bakedAlign.mimeType;
          }

          const geomUrl = alignedUrl ?? bakedCrop.dataUrl;
          const geomMime = alignedMime ?? bakedCrop.mimeType;
          const activeFeather =
            photo.alphaFeather ??
            (!isDefaultAlphaFeather(defaultAlphaFeather) ? defaultAlphaFeather : undefined);
          const finalImg = await composePhotoPipeline(
            geomUrl,
            geomMime,
            photo.toneAdjustment,
            activeFeather
          );
          const thumbEdge = await analyzeBackgroundEdges(finalImg.dataUrl);

          finishedCount += 1;
          const nextFloor = Math.min(95, 58 + Math.round((finishedCount / totalCount) * 36));
          setRoutineScan({
            kind: 'batch-crop',
            label: `Detecting edges & centering boundaries (${finishedCount}/${totalCount})...`,
            floor: nextFloor,
            ceiling: Math.min(97, nextFloor + 4),
            completed: finishedCount,
            total: totalCount,
            targetIds,
            completing: false,
          });

          return {
            ...photo,
            dataUrl: finalImg.dataUrl,
            base64: finalImg.base64,
            mimeType: finalImg.mimeType,
            originalDataUrl: origUrl,
            originalMimeType: origMime,
            croppedDataUrl: bakedCrop.dataUrl,
            croppedMimeType: bakedCrop.mimeType,
            cropInfo: {
              aspectId: chosenAspectId,
              aspectLabel: preset.ratio ? preset.shortLabel : 'Centered',
              widthPx: bakedCrop.widthPx,
              heightPx: bakedCrop.heightPx,
              rect: bakedCrop.rect,
            },
            alignedDataUrl: alignedUrl,
            alignedMimeType: alignedMime,
            edgeOverlayDataUrl: edgeAnalysis.edgeOverlayDataUrl,
            thumbEdgeOverlayDataUrl: thumbEdge.edgeOverlayDataUrl,
            edgeSummary: `Centered · ${Math.round(aiCrop.confidence * 100)}%`,
          } satisfies UploadedAnglePhoto;
        })
      );

      const updatedById = new Map(processedSubset.map((p) => [p.id, p]));
      const currentList = sourceList ?? latestPhotosRef.current;
      const merged = currentList.map((p) => updatedById.get(p.id) ?? p);

      onChange(merged);
      setShowEdgeOverlay(true);

      if (targetMode === 'side-top') {
        const sideCount = processedSubset.filter(
          (p) => p.viewAngle === 'primary-side' || p.viewAngle === 'opposite-side'
        ).length;
        const topCount = processedSubset.filter((p) => p.viewAngle === 'top-profile').length;
        if (sideCount > 0 && topCount > 0) {
          setBatchSummary(
            `Centered ${sideCount} side & ${topCount} top profile${sideCount + topCount > 1 ? 's' : ''}`
          );
        } else if (sideCount > 0) {
          setBatchSummary(`Centered ${sideCount} side profile${sideCount > 1 ? 's' : ''}`);
        } else if (topCount > 0) {
          setBatchSummary(`Centered ${topCount} top profile${topCount > 1 ? 's' : ''}`);
        } else {
          setBatchSummary(
            `Centered ${processedSubset.length} photo${processedSubset.length > 1 ? 's' : ''}`
          );
        }
      }

      if (processedSubset[0]) {
        setActiveTargetId((prev) => prev ?? processedSubset[0].id);
        setEditorMode('crop');
      }

      setRoutineScan({
        kind: 'batch-crop',
        label: 'Subject boundaries centered',
        floor: 100,
        ceiling: 100,
        completed: totalCount,
        total: totalCount,
        targetIds,
        completing: true,
      });
      routineClearTimerRef.current = window.setTimeout(() => {
        routineClearTimerRef.current = null;
        setRoutineScan(null);
        setScanBarProgress(0);
      }, 480);
    } catch (err) {
      setRoutineScan(null);
      setScanBarProgress(0);
      onError?.(err instanceof Error ? err.message : 'Batch auto-crop failed.');
    } finally {
      setAutoCropping(false);
    }
  };

  const handleToggleEdgeDetection = async () => {
    if (!enableAiAutoCrop || scanning || detectingEdges) return;
    if (showEdgeOverlay) {
      setShowEdgeOverlay(false);
      return;
    }

    const current = latestPhotosRef.current;
    if (current.length === 0) return;

    if (routineClearTimerRef.current !== null) {
      window.clearTimeout(routineClearTimerRef.current);
      routineClearTimerRef.current = null;
    }

    const totalCount = current.length;
    const targetIds = current.map((p) => p.id);
    setDetectingEdges(true);
    setScanBarProgress(8);
    setRoutineScan({
      kind: 'edge-detect',
      label: `Scanning background edges (0/${totalCount})...`,
      floor: 18,
      ceiling: 90,
      completed: 0,
      total: totalCount,
      targetIds,
      completing: false,
    });

    try {
      let finishedCount = 0;
      const updated = await Promise.all(
        current.map(async (photo) => {
          const origUrl = photo.originalDataUrl ?? photo.dataUrl;
          const origEdge = photo.edgeOverlayDataUrl
            ? null
            : await analyzeBackgroundEdges(origUrl, photo.cropInfo?.rect ?? null);
          const thumbEdge = await analyzeBackgroundEdges(photo.dataUrl);
          finishedCount += 1;
          const nextFloor = Math.min(94, 22 + Math.round((finishedCount / totalCount) * 72));
          setRoutineScan({
            kind: 'edge-detect',
            label: `Scanning background edges (${finishedCount}/${totalCount})...`,
            floor: nextFloor,
            ceiling: Math.min(97, nextFloor + 4),
            completed: finishedCount,
            total: totalCount,
            targetIds,
            completing: false,
          });
          return {
            ...photo,
            edgeOverlayDataUrl: photo.edgeOverlayDataUrl ?? origEdge?.edgeOverlayDataUrl,
            thumbEdgeOverlayDataUrl: thumbEdge.edgeOverlayDataUrl,
            edgeSummary: photo.edgeSummary ?? `Edges ${thumbEdge.edgeCoveragePct}%`,
          };
        })
      );
      onChange(updated);
      setShowEdgeOverlay(true);
      setRoutineScan({
        kind: 'edge-detect',
        label: 'Edge contours detected',
        floor: 100,
        ceiling: 100,
        completed: totalCount,
        total: totalCount,
        targetIds,
        completing: true,
      });
      routineClearTimerRef.current = window.setTimeout(() => {
        routineClearTimerRef.current = null;
        setRoutineScan(null);
        setScanBarProgress(0);
      }, 460);
    } catch (err) {
      setRoutineScan(null);
      setScanBarProgress(0);
      onError?.(err instanceof Error ? err.message : 'Unable to detect background edges.');
    } finally {
      setDetectingEdges(false);
    }
  };

  const coveredAngles = new Set(photos.map((p) => p.viewAngle));
  const sideTopProfileCount = photos.filter(
    (p) =>
      p.viewAngle === 'primary-side' ||
      p.viewAngle === 'opposite-side' ||
      p.viewAngle === 'top-profile'
  ).length;

  return (
    <div className="space-y-2.5">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            void handleFiles(files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {photos.length === 0 ? (
        <div className="space-y-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!scanning) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files.length > 0) {
                void handleFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => openFilePicker()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (!scanning && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                openFilePicker();
              }
            }}
            className={`relative flex flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed text-center transition-colors ${
              compact ? 'min-h-[168px] p-4' : 'px-6 py-8'
            } ${
              isDragging
                ? 'cursor-pointer border-[#6366F1] bg-[#EEF2FF]/65'
                : 'cursor-pointer border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#6366F1]'
            }`}
          >
            {showAlignmentGuide && guideEnabled && (
              <div className="pointer-events-none absolute inset-0 opacity-35">
                <AlignmentReticleSvg angle={emptyGuideAngle} compact />
              </div>
            )}
            <div className="relative z-10 flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#4F46E5] shadow-xs ring-1 ring-[#E5E7EB]">
              <ImagePlus className="h-5 w-5" />
            </div>
            <p className="relative z-10 mt-2.5 text-xs font-semibold text-[#111827]">
              Drop 1–4 angle photos here, or click to select multiple
            </p>
            <p className="relative z-10 mt-1 max-w-md text-[11px] text-[#64748B]">
              {helperText ??
                'Select or drop Side, Opposite Side, Top, and Front photos together for dual-sided PBR textures & true 3D depth (PNG, JPG, WebP up to 6 MB each)'}
            </p>
            <div className="relative z-10 mt-3 flex flex-wrap items-center justify-center gap-1.5">
              {VIEW_ANGLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFilePicker(opt.value);
                  }}
                  className="rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] font-medium text-[#475569] transition-colors hover:border-[#6366F1] hover:text-[#4F46E5]"
                >
                  + {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Crop Aspect Ratio Constraint Preset Selector */}
          <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111827]">
                <Crop className="h-3.5 w-3.5 text-[#4F46E5]" />
                Crop &amp; Aspect Ratio Constraint
              </span>
              <span className="text-[10px] text-[#64748B]">
                Auto: 16:10 Side · 3:1 Top · 1:1 Front
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setDefaultCropAspect('auto')}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                  defaultCropAspect === 'auto'
                    ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                    : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                }`}
              >
                Auto by Angle
              </button>
              {CROP_ASPECT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDefaultCropAspect(preset.id)}
                  title={preset.label}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                    defaultCropAspect === preset.id
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Baseline Brightness, Contrast & Saturation Sliders inside empty dropzone */}
          <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111827]">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#4F46E5]" />
                Brightness, Contrast &amp; Saturation
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {PHOTO_TONE_PRESETS.slice(0, 3).map((preset) => {
                  const active =
                    defaultTone.brightness === preset.tone.brightness &&
                    defaultTone.contrast === preset.tone.contrast &&
                    defaultTone.saturation === preset.tone.saturation;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDefaultTone(preset.tone)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                          : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                {!isDefaultTone(defaultTone) && (
                  <button
                    type="button"
                    onClick={() => setDefaultTone(DEFAULT_PHOTO_TONE)}
                    className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#64748B] hover:text-[#111827]"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <PhotoToneSliders tone={defaultTone} onChange={setDefaultTone} compact />
          </div>

          {enableAiAutoCrop && (
            <div className="rounded-lg border border-[#C7D2FE] bg-[#EEF2FF]/50 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111827]">
                    <Layers className="h-3.5 w-3.5 text-[#4F46E5]" />
                    Batch AI Auto-Crop &amp; Centering
                  </span>
                  <p className="mt-0.5 text-[10px] text-[#475569]">
                    Simultaneously detects &amp; centers subject boundaries across dropped side and top profile photos
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoCropOnUpload((v) => !v)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                    autoCropOnUpload
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#C7D2FE] bg-white text-[#4F46E5] hover:border-[#6366F1]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {autoCropOnUpload ? 'Batch Auto-Crop on Drop: ON' : 'Batch Auto-Crop on Drop'}
                </button>
              </div>

              <div className="mt-2.5 border-t border-[#C7D2FE]/60 pt-2">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold text-[#111827]">
                    Edge Feathering &amp; Alpha Blending
                  </span>
                  {!isDefaultAlphaFeather(defaultAlphaFeather) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDefaultAlphaFeather(DEFAULT_ALPHA_FEATHER);
                        setDraftFeather(DEFAULT_ALPHA_FEATHER);
                      }}
                      className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#64748B] hover:text-[#111827]"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="mb-0.5 flex items-center justify-between text-[10px]">
                      <label htmlFor="empty-edge-feather-slider" className="font-medium text-[#111827]">
                        Edge Feathering
                      </label>
                      <span className="font-mono text-[#4F46E5] tabular-nums">
                        {defaultAlphaFeather.featherPx} px
                      </span>
                    </div>
                    <input
                      id="empty-edge-feather-slider"
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={defaultAlphaFeather.featherPx}
                      onChange={(e) => {
                        const next = {
                          ...defaultAlphaFeather,
                          featherPx: Number(e.target.value),
                        };
                        setDefaultAlphaFeather(next);
                        setDraftFeather(next);
                      }}
                      className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="mb-0.5 flex items-center justify-between text-[10px]">
                      <label htmlFor="empty-alpha-thresh-slider" className="font-medium text-[#111827]">
                        Alpha Threshold
                      </label>
                      <span className="font-mono text-[#4F46E5] tabular-nums">
                        {defaultAlphaFeather.alphaThreshold}%
                      </span>
                    </div>
                    <input
                      id="empty-alpha-thresh-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={defaultAlphaFeather.alphaThreshold}
                      onChange={(e) => {
                        const next = {
                          ...defaultAlphaFeather,
                          alphaThreshold: Number(e.target.value),
                        };
                        setDefaultAlphaFeather(next);
                        setDraftFeather(next);
                      }}
                      className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {showAlignmentGuide && (
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111827]">
                  <Crosshair className="h-3.5 w-3.5 text-[#4F46E5]" />
                  Framing &amp; Alignment Guide
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setGuideEnabled(true);
                      setEmptyGuideAngle('primary-side');
                    }}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      guideEnabled && emptyGuideAngle === 'primary-side'
                        ? 'bg-[#4F46E5] text-white'
                        : 'bg-white text-[#64748B] ring-1 ring-[#E5E7EB] hover:text-[#111827]'
                    }`}
                  >
                    Side Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGuideEnabled(true);
                      setEmptyGuideAngle('top-profile');
                    }}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      guideEnabled && emptyGuideAngle === 'top-profile'
                        ? 'bg-[#4F46E5] text-white'
                        : 'bg-white text-[#64748B] ring-1 ring-[#E5E7EB] hover:text-[#111827]'
                    }`}
                  >
                    Top Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuideEnabled((v) => !v)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      !guideEnabled
                        ? 'bg-[#111827] text-white'
                        : 'bg-white text-[#64748B] ring-1 ring-[#E5E7EB] hover:text-[#111827]'
                    }`}
                  >
                    {guideEnabled ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              {guideEnabled && (
                <p className="mt-1.5 text-[10px] leading-snug text-[#475569]">
                  {emptyGuideAngle === 'primary-side'
                    ? 'Side views: Level the slide horizontally along the dashed Bore Axis inside the blue framing box, then crop tightly to 16:10 or 16:9.'
                    : 'Top views: Center the upper slide spine along the Top Spine Centerline and crop to 3:1 or 4:1 before generating.'}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!scanning) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files.length > 0) {
              void handleFiles(e.dataTransfer.files);
            }
          }}
          className={`rounded-xl border p-2.5 transition-colors ${
            scanning
              ? 'border-[#6366F1] bg-[#0F172A]/[0.02]'
              : isDragging
                ? 'border-[#6366F1] bg-[#EEF2FF]/60'
                : 'border-[#E5E7EB] bg-[#F8FAFC]'
          }`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#111827]">
                Angle Photos ({photos.length}/{MAX_PHOTOS})
              </span>
              <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                ·{' '}
                {enableAiAutoCrop && batchSummary
                  ? batchSummary
                  : photos.length > 1
                    ? 'Multi-View 3D Fusion'
                    : 'Add opposite/top/front'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {enableAiAutoCrop && !scanning && photos.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={autoCropping}
                    title="Detect and center subject boundaries across all uploaded side and top profile photos simultaneously"
                    onClick={() => void runAutoCropForPhotos('side-top')}
                    className="inline-flex items-center gap-1 rounded-md border border-[#4F46E5] bg-[#4F46E5] px-2 py-1 text-[11px] font-semibold text-white whitespace-nowrap shadow-xs transition-colors hover:bg-[#4338CA] disabled:opacity-60"
                  >
                    {autoCropping ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Layers className="h-3 w-3" />
                    )}
                    {autoCropping
                      ? 'Batch Centering...'
                      : sideTopProfileCount > 0
                        ? `Batch Auto-Crop (${sideTopProfileCount})`
                        : 'Batch Auto-Crop'}
                  </button>
                  <button
                    type="button"
                    disabled={detectingEdges}
                    onClick={() => void handleToggleEdgeDetection()}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      showEdgeOverlay
                        ? 'border-[#38BDF8] bg-[#0F172A] text-[#38BDF8]'
                        : 'border-[#E5E7EB] bg-white text-[#475569] hover:border-[#6366F1] hover:text-[#111827]'
                    }`}
                  >
                    {detectingEdges ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Scan className="h-3 w-3" />
                    )}
                    {showEdgeOverlay ? 'Edges ON' : 'Detect Edges'}
                  </button>
                </>
              )}
              {!scanning && photos[0] && (
                <button
                  type="button"
                  onClick={() => {
                    if (editorMode === 'crop') {
                      setEditorMode(null);
                    } else {
                      setActiveTargetId(activeTargetId ?? photos[0].id);
                      setEditorMode('crop');
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    editorMode === 'crop'
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] hover:border-[#6366F1]'
                  }`}
                >
                  <Crop className="h-3 w-3" />
                  Crop &amp; Ratio
                </button>
              )}
              {!scanning && photos[0] && (
                <button
                  type="button"
                  onClick={() => {
                    if (editorMode === 'tone') {
                      setEditorMode(null);
                    } else {
                      setActiveTargetId(activeTargetId ?? photos[0].id);
                      setEditorMode('tone');
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    editorMode === 'tone'
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#C7D2FE] bg-white text-[#4F46E5] hover:bg-[#EEF2FF]'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Tone
                </button>
              )}
              {showAlignmentGuide && !scanning && (
                <button
                  type="button"
                  onClick={() => {
                    if (editorMode === 'align') {
                      setEditorMode(null);
                    } else {
                      setGuideEnabled(true);
                      setActiveTargetId(activeTargetId ?? photos[0]?.id ?? null);
                      setEditorMode('align');
                      setTransform(DEFAULT_TRANSFORM);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    editorMode === 'align' && guideEnabled
                      ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                      : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  Align Guide
                </button>
              )}
              {!scanning && photos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTargetId(null);
                    setEditorMode(null);
                    setBatchSummary(null);
                    if (routineClearTimerRef.current !== null) {
                      window.clearTimeout(routineClearTimerRef.current);
                      routineClearTimerRef.current = null;
                    }
                    setRoutineScan(null);
                    setScanBarProgress(0);
                    onChange([]);
                  }}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#64748B] transition-colors hover:border-[#CBD5E1] hover:text-[#111827]"
                >
                  Clear
                </button>
              )}
              {!scanning && photos.length < MAX_PHOTOS && (
                <button
                  type="button"
                  onClick={() => openFilePicker()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-white px-2 py-1 text-[11px] font-semibold text-[#4F46E5] whitespace-nowrap transition-colors hover:bg-[#EEF2FF]"
                >
                  <Plus className="h-3 w-3" />
                  Select More
                </button>
              )}
            </div>
          </div>

          {enableAiAutoCrop && routineScan && !scanning && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(scanBarProgress)}
              aria-label={routineScan.label}
              className="mb-2.5 rounded-lg border border-[#C7D2FE] bg-white px-2.5 py-2 shadow-xs"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Scan className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                  <span className="truncate text-[11px] font-semibold text-[#111827]">
                    {routineScan.label}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-[#475569] tabular-nums">
                  <span>
                    {routineScan.completed}/{routineScan.total}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#4F46E5]">
                    {Math.round(scanBarProgress)}%
                  </span>
                </div>
              </div>
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className="absolute inset-0 origin-left bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#38BDF8] will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.03, scanBarProgress / 100)})` }}
                />
                {!routineScan.completing && (
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                    style={{
                      clipPath: `inset(0 ${Math.max(0, 100 - scanBarProgress)}% 0 0)`,
                    }}
                  >
                    <div className="tp-scan-bar-shimmer h-full w-1/3 bg-gradient-to-r from-transparent via-white/75 to-transparent" />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Dedicated multi-image dropzone bar while slots remain */}
          {!scanning && photos.length < MAX_PHOTOS && (
            <div
              onClick={() => openFilePicker()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openFilePicker();
                }
              }}
              className={`mb-2.5 flex cursor-pointer flex-col gap-1.5 rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors ${
                isDragging
                  ? 'border-[#6366F1] bg-[#EEF2FF]/70'
                  : 'border-[#CBD5E1] bg-white hover:border-[#6366F1]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Upload className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                <span className="text-[11px] font-medium text-[#111827]">
                  Drop multiple side, top, or front photos here ({MAX_PHOTOS - photos.length} slot
                  {MAX_PHOTOS - photos.length === 1 ? '' : 's'} left)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {VIEW_ANGLE_OPTIONS.filter((opt) => !coveredAngles.has(opt.value)).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openFilePicker(opt.value);
                    }}
                    className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#475569] hover:border-[#6366F1] hover:text-[#4F46E5]"
                  >
                    + {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            className={`grid gap-2 ${
              photos.length === 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2'
            }`}
          >
            {photos.map((photo, idx) => {
              const isCropping = activeCropPhoto?.id === photo.id;
              const isAdjustingTone = activeTonePhoto?.id === photo.id;
              const isCalibrating = activeAlignPhoto?.id === photo.id;
              const isEditingThis = isCropping || isAdjustingTone || isCalibrating;
              const isRoutineTarget =
                enableAiAutoCrop &&
                !scanning &&
                Boolean(
                  routineScan &&
                    !routineScan.completing &&
                    routineScan.targetIds.includes(photo.id)
                );
              const toneSummary = formatToneSummary(photo.toneAdjustment);
              return (
                <div
                  key={photo.id}
                  className={`flex flex-col overflow-hidden rounded-lg border bg-white p-1.5 shadow-xs transition-colors ${
                    isEditingThis ? 'border-[#6366F1] ring-1 ring-[#6366F1]/30' : 'border-[#E5E7EB]'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (scanning) return;
                      if (editorMode === 'align' && showAlignmentGuide) {
                        openCalibrator(photo.id);
                      } else if (editorMode === 'tone') {
                        openToneEditor(photo.id);
                      } else {
                        openCropEditor(photo.id);
                      }
                    }}
                    className={`relative flex h-28 w-full items-center justify-center overflow-hidden rounded ${
                      enableAiAutoCrop &&
                      ((photo.alphaFeather && !isDefaultAlphaFeather(photo.alphaFeather)) ||
                        photo.mimeType === 'image/png')
                        ? 'tp-alpha-checker'
                        : 'bg-[#F8FAFC]'
                    } ${!scanning ? 'cursor-pointer' : ''}`}
                  >
                    <img
                      src={photo.dataUrl}
                      alt={`${photo.viewAngle} reference ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                    {enableAiAutoCrop &&
                      mattePreviewEnabled &&
                      !scanning &&
                      (featherTargetScope === 'all' || featherTargetScope === photo.id) &&
                      histogramsByPhotoId[photo.id]?.matteOverlayDataUrl && (
                        <img
                          src={histogramsByPhotoId[photo.id].matteOverlayDataUrl}
                          alt="Alpha matte density overlay"
                          draggable={false}
                          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                        />
                      )}
                    {enableAiAutoCrop && showEdgeOverlay && photo.thumbEdgeOverlayDataUrl && !scanning && (
                      <img
                        src={photo.thumbEdgeOverlayDataUrl}
                        alt="Detected subject edge contours"
                        draggable={false}
                        className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-90"
                      />
                    )}
                    {isRoutineTarget && (
                      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#0F172A]/12">
                        <div className="tp-thumb-sweep relative h-full w-full">
                          <div
                            className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#38BDF8]"
                            style={{
                              boxShadow:
                                '0 0 8px 1px rgba(56, 189, 248, 0.9), 0 0 16px 3px rgba(99, 102, 241, 0.55)',
                            }}
                          />
                        </div>
                      </div>
                    )}
                    {showAlignmentGuide && guideEnabled && !scanning && (
                      <AlignmentReticleSvg angle={photo.viewAngle} compact />
                    )}
                    <PhotoLaserScanOverlay
                      active={scanning}
                      progress={scanProgress}
                      stageLabel={idx === 0 ? scanStageLabel : undefined}
                      compact
                    />
                    {!scanning && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removePhoto(photo.id);
                        }}
                        aria-label={`Remove ${photo.name}`}
                        className="absolute top-1 right-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-[#0F172A]/75 text-white transition-colors hover:bg-[#DC2626]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    {showAlignmentGuide && !scanning && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCalibrator(photo.id);
                        }}
                        className={`absolute bottom-1 left-1 z-10 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap shadow-xs transition-colors ${
                          isCalibrating
                            ? 'bg-[#4F46E5] text-white'
                            : 'bg-[#0F172A]/80 text-[#E0F2FE] hover:bg-[#4F46E5]'
                        }`}
                      >
                        <Crosshair className="h-2.5 w-2.5" />
                        {isCalibrating ? 'Aligning' : 'Align'}
                      </button>
                    )}
                    {!scanning && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCropEditor(photo.id);
                        }}
                        className={`absolute right-1 bottom-1 z-10 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap shadow-xs transition-colors ${
                          isCropping
                            ? 'bg-[#4F46E5] text-white'
                            : 'bg-[#0F172A]/80 text-[#E0F2FE] hover:bg-[#4F46E5]'
                        }`}
                      >
                        <Crop className="h-2.5 w-2.5" />
                        {isCropping ? 'Cropping' : photo.cropInfo ? 'Re-crop' : 'Crop'}
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <select
                      value={photo.viewAngle}
                      disabled={scanning}
                      onChange={(e) => updateAngle(photo.id, e.target.value as ImageViewAngle)}
                      className="min-w-0 flex-1 rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none disabled:opacity-60"
                    >
                      {VIEW_ANGLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {!scanning && (
                      <button
                        type="button"
                        onClick={() => openToneEditor(photo.id)}
                        title="Adjust brightness, contrast & saturation"
                        className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                          isAdjustingTone
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : toneSummary
                              ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5]'
                              : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        <SlidersHorizontal className="h-2.5 w-2.5" />
                        Tone
                      </button>
                    )}
                  </div>
                  {(photo.cropInfo || photo.edgeSummary || photo.featherSummary || toneSummary) && (
                    <p className="mt-1 truncate font-mono text-[9.5px] text-[#64748B] tabular-nums">
                      {[
                        photo.cropInfo
                          ? `${photo.cropInfo.aspectLabel} · ${photo.cropInfo.widthPx}×${photo.cropInfo.heightPx}`
                          : null,
                        photo.edgeSummary,
                        photo.featherSummary,
                        toneSummary,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {enableAiAutoCrop && !scanning && photos.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-[#E5E7EB] bg-white p-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#111827]">
                    Edge Feathering &amp; Alpha Blending
                  </span>
                  {applyingFeather && (
                    <span className="font-mono text-[10px] text-[#4F46E5]">
                      · Smoothing...
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {photos.length > 1 && (
                    <select
                      aria-label="Edge feathering target photo"
                      value={featherTargetScope}
                      onChange={(e) => {
                        const nextScope = e.target.value;
                        setFeatherTargetScope(nextScope);
                        if (nextScope === 'all') {
                          const firstEdited = photos.find((p) => p.alphaFeather);
                          setDraftFeather(firstEdited?.alphaFeather ?? defaultAlphaFeather);
                        } else {
                          const targetPhoto = photos.find((p) => p.id === nextScope);
                          setDraftFeather(targetPhoto?.alphaFeather ?? DEFAULT_ALPHA_FEATHER);
                        }
                      }}
                      className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#475569] focus:border-[#6366F1] focus:outline-none"
                    >
                      <option value="all">All Views ({photos.length})</option>
                      {photos.map((p, i) => (
                        <option key={p.id} value={p.id}>
                          {i + 1}.{' '}
                          {VIEW_ANGLE_OPTIONS.find((o) => o.value === p.viewAngle)?.label ??
                            `View ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  )}
                  {!isDefaultAlphaFeather(draftFeather) && (
                    <button
                      type="button"
                      onClick={() => handleFeatherSliderChange(DEFAULT_ALPHA_FEATHER, true)}
                      className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#64748B] whitespace-nowrap hover:text-[#111827]"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="min-w-0">
                  <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                    <label htmlFor="dropzone-edge-feather-slider" className="font-medium text-[#111827]">
                      Edge Feathering
                    </label>
                    <span className="font-mono text-[#4F46E5] tabular-nums">
                      {draftFeather.featherPx} px
                    </span>
                  </div>
                  <input
                    id="dropzone-edge-feather-slider"
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={draftFeather.featherPx}
                    onChange={(e) =>
                      handleFeatherSliderChange({
                        ...draftFeather,
                        featherPx: Number(e.target.value),
                      })
                    }
                    className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                  />
                </div>
                <div className="min-w-0">
                  <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                    <label htmlFor="dropzone-alpha-thresh-slider" className="font-medium text-[#111827]">
                      Alpha Threshold
                    </label>
                    <span className="font-mono text-[#4F46E5] tabular-nums">
                      {draftFeather.alphaThreshold}%
                    </span>
                  </div>
                  <input
                    id="dropzone-alpha-thresh-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={draftFeather.alphaThreshold}
                    onChange={(e) =>
                      handleFeatherSliderChange({
                        ...draftFeather,
                        alphaThreshold: Number(e.target.value),
                      })
                    }
                    className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-2">
                <span className="text-[10px] text-[#64748B]">
                  Smooths background transparency transition edges
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { label: 'Soft Blend', settings: { featherPx: 6, alphaThreshold: 26 } },
                    { label: 'Smooth Edge', settings: { featherPx: 12, alphaThreshold: 44 } },
                    { label: 'Clean Cutout', settings: { featherPx: 8, alphaThreshold: 64 } },
                  ].map((preset) => {
                    const active =
                      draftFeather.featherPx === preset.settings.featherPx &&
                      draftFeather.alphaThreshold === preset.settings.alphaThreshold;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleFeatherSliderChange(preset.settings, true)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <AlphaHistogramPanel
                photoIds={photos.map((p) => p.id)}
                photoMetaById={Object.fromEntries(
                  photos.map((p, idx) => [
                    p.id,
                    {
                      label:
                        VIEW_ANGLE_OPTIONS.find((o) => o.value === p.viewAngle)?.label ??
                        `View ${idx + 1}`,
                      fileName: p.name,
                      featherPx: p.alphaFeather?.featherPx,
                      alphaThreshold: p.alphaFeather?.alphaThreshold,
                    },
                  ])
                )}
                targetScope={featherTargetScope}
                histogramsByPhotoId={histogramsByPhotoId}
                mattePreviewEnabled={mattePreviewEnabled}
                onToggleMattePreview={() => setMattePreviewEnabled((v) => !v)}
                highlightedZone={highlightedAlphaZone}
                onChangeHighlightedZone={setHighlightedAlphaZone}
                onQuickSuggestFeather={() =>
                  handleFeatherSliderChange({ featherPx: 8, alphaThreshold: 32 }, true)
                }
              />
            </div>
          )}

          {/* Interactive Crop & Aspect Ratio Editor Drawer */}
          {activeCropPhoto && !scanning && (
            <div>
              {photos.length > 1 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1">
                  {photos.map((p, i) => {
                    const label =
                      VIEW_ANGLE_OPTIONS.find((o) => o.value === p.viewAngle)?.label ??
                      `View ${i + 1}`;
                    const selected = p.id === activeCropPhoto.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveTargetId(p.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                          selected
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        {i + 1}. {label}
                        {p.cropInfo && <Check className="h-2.5 w-2.5" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <PhotoCropEditor
                key={activeCropPhoto.id}
                sourceDataUrl={activeCropPhoto.originalDataUrl ?? activeCropPhoto.dataUrl}
                mimeType={activeCropPhoto.originalMimeType ?? activeCropPhoto.mimeType}
                viewAngle={activeCropPhoto.viewAngle}
                viewLabel={
                  VIEW_ANGLE_OPTIONS.find((o) => o.value === activeCropPhoto.viewAngle)?.label ??
                  'Profile Photo'
                }
                initialAspectId={
                  activeCropPhoto.cropInfo?.aspectId ??
                  (defaultCropAspect !== 'auto'
                    ? defaultCropAspect
                    : getDefaultAspectForAngle(activeCropPhoto.viewAngle))
                }
                initialRect={activeCropPhoto.cropInfo?.rect}
                previewFilter={buildToneFilterCss(activeCropPhoto.toneAdjustment)}
                edgeOverlayDataUrl={enableAiAutoCrop ? activeCropPhoto.edgeOverlayDataUrl : undefined}
                showEdgeOverlay={enableAiAutoCrop && showEdgeOverlay}
                onToggleEdgeOverlay={
                  enableAiAutoCrop ? () => void handleToggleEdgeDetection() : undefined
                }
                onAiAutoCrop={
                  enableAiAutoCrop
                    ? () => void runAutoCropForPhotos([activeCropPhoto.id])
                    : undefined
                }
                aiAutoCropping={autoCropping}
                onApply={(result) => void handleApplyCrop(activeCropPhoto.id, result)}
                onReset={() => void handleResetCrop(activeCropPhoto.id)}
                onClose={() => setEditorMode(null)}
                onError={(msg) => onError?.(msg)}
              />
            </div>
          )}

          {/* Interactive Brightness, Contrast & Saturation Editor Drawer */}
          {activeTonePhoto && !scanning && (
            <div>
              {photos.length > 1 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1">
                  {photos.map((p, i) => {
                    const label =
                      VIEW_ANGLE_OPTIONS.find((o) => o.value === p.viewAngle)?.label ??
                      `View ${i + 1}`;
                    const selected = p.id === activeTonePhoto.id;
                    const edited = !isDefaultTone(p.toneAdjustment);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveTargetId(p.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                          selected
                            ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                            : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#111827]'
                        }`}
                      >
                        {i + 1}. {label}
                        {edited && <Check className="h-2.5 w-2.5" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <PhotoToneEditor
                key={activeTonePhoto.id}
                sourceDataUrl={
                  activeTonePhoto.alignedDataUrl ??
                  activeTonePhoto.croppedDataUrl ??
                  activeTonePhoto.originalDataUrl ??
                  activeTonePhoto.dataUrl
                }
                viewAngle={activeTonePhoto.viewAngle}
                viewLabel={
                  VIEW_ANGLE_OPTIONS.find((o) => o.value === activeTonePhoto.viewAngle)?.label ??
                  'Profile Photo'
                }
                tone={activeTonePhoto.toneAdjustment ?? DEFAULT_PHOTO_TONE}
                photoCount={photos.length}
                applying={applyingTone}
                onCommitTone={(nextTone) => void handleCommitTone(activeTonePhoto.id, nextTone)}
                onApplyToAll={(nextTone) => void handleApplyToneToAll(nextTone)}
                onReset={() => void handleCommitTone(activeTonePhoto.id, DEFAULT_PHOTO_TONE)}
                onClose={() => setEditorMode(null)}
              />
            </div>
          )}

          {/* Interactive Alignment Calibrator Drawer for active photo */}
          {activeAlignPhoto && !scanning && (
            <div className="mt-2.5 rounded-lg border border-[#C7D2FE] bg-white p-2.5 shadow-xs">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-semibold text-[#111827]">
                    Align{' '}
                    {VIEW_ANGLE_OPTIONS.find((o) => o.value === activeAlignPhoto.viewAngle)?.label}
                  </p>
                  <p className="text-[10px] text-[#64748B]">
                    Drag photo to center onto dashed datum lines, level tilt, or flip side
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorMode(null)}
                  className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                  aria-label="Close alignment calibrator"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Interactive Pan/Rotate/Zoom Stage + SVG Alignment Overlay */}
              <div
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragOriginRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    panX: transform.panX,
                    panY: transform.panY,
                  };
                }}
                onPointerMove={(e) => {
                  const orig = dragOriginRef.current;
                  if (!orig) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const dx = ((e.clientX - orig.x) / Math.max(rect.width, 1)) * 100;
                  const dy = ((e.clientY - orig.y) / Math.max(rect.height, 1)) * 100;
                  setTransform((prev) => ({
                    ...prev,
                    panX: Math.max(-30, Math.min(30, Number((orig.panX + dx).toFixed(1)))),
                    panY: Math.max(-30, Math.min(30, Number((orig.panY + dy).toFixed(1)))),
                  }));
                }}
                onPointerUp={(e) => {
                  if (dragOriginRef.current) {
                    dragOriginRef.current = null;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }
                }}
                onPointerCancel={() => {
                  dragOriginRef.current = null;
                }}
                className="relative flex h-36 w-full cursor-move touch-none items-center justify-center overflow-hidden rounded-md border border-[#E2E8F0] bg-[#0F172A]/[0.05] select-none"
              >
                <img
                  src={
                    activeAlignPhoto.croppedDataUrl ??
                    activeAlignPhoto.originalDataUrl ??
                    activeAlignPhoto.dataUrl
                  }
                  alt="Interactive alignment preview"
                  draggable={false}
                  style={{
                    filter: buildToneFilterCss(activeAlignPhoto.toneAdjustment),
                    transform: `translate(${transform.panX}%, ${transform.panY}%) rotate(${transform.rotationDeg}deg) scale(${
                      (transform.flipX ? -1 : 1) * transform.zoom
                    }, ${transform.zoom})`,
                  }}
                  className="max-h-full max-w-full object-contain transition-transform duration-75"
                />
                <AlignmentReticleSvg angle={activeAlignPhoto.viewAngle} />
              </div>

              {/* Alignment Sliders & Quick Actions */}
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <div>
                  <div className="mb-0.5 flex items-center justify-between text-[10px]">
                    <label htmlFor="align-tilt-slider" className="font-medium text-[#111827]">
                      Level Tilt
                    </label>
                    <span className="font-mono text-[#4F46E5] tabular-nums">
                      {transform.rotationDeg > 0 ? `+${transform.rotationDeg}` : transform.rotationDeg}°
                    </span>
                  </div>
                  <input
                    id="align-tilt-slider"
                    type="range"
                    min={-15}
                    max={15}
                    step={0.5}
                    value={transform.rotationDeg}
                    onChange={(e) =>
                      setTransform((prev) => ({ ...prev, rotationDeg: Number(e.target.value) }))
                    }
                    className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                  />
                </div>
                <div>
                  <div className="mb-0.5 flex items-center justify-between text-[10px]">
                    <label htmlFor="align-zoom-slider" className="font-medium text-[#111827]">
                      Frame Scale
                    </label>
                    <span className="font-mono text-[#4F46E5] tabular-nums">
                      {transform.zoom.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    id="align-zoom-slider"
                    type="range"
                    min={0.85}
                    max={1.45}
                    step={0.05}
                    value={transform.zoom}
                    onChange={(e) =>
                      setTransform((prev) => ({ ...prev, zoom: Number(e.target.value) }))
                    }
                    className="h-1.5 w-full cursor-pointer accent-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTransform((prev) => ({ ...prev, flipX: !prev.flipX }))}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition-colors ${
                      transform.flipX
                        ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                        : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569] hover:text-[#111827]'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3 w-3" />
                    Flip H
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResetAlignment()}
                    className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1 text-[10px] font-medium text-[#475569] hover:text-[#111827]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>
                <button
                  type="button"
                  disabled={applyingAlign}
                  onClick={() => void handleApplyAlignment()}
                  className="inline-flex items-center gap-1 rounded bg-[#4F46E5] px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                >
                  <Check className="h-3 w-3" />
                  {applyingAlign ? 'Applying...' : 'Apply Alignment'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
