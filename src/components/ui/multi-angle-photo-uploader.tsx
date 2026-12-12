import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  FlipHorizontal2,
  ImagePlus,
  Plus,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { ImageViewAngle, ReconstructedViewImage } from '../../types/image-to-3d';
import { PhotoLaserScanOverlay } from './photo-laser-scan-overlay';

export interface UploadedAnglePhoto {
  id: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
  viewAngle: ImageViewAngle;
  originalDataUrl?: string;
  originalMimeType?: string;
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
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preferredAngleRef = useRef<ImageViewAngle | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [guideEnabled, setGuideEnabled] = useState(true);
  const [emptyGuideAngle, setEmptyGuideAngle] = useState<'primary-side' | 'top-profile'>(
    'primary-side'
  );
  const [alignTargetId, setAlignTargetId] = useState<string | null>(null);
  const [transform, setTransform] = useState<AlignmentTransform>(DEFAULT_TRANSFORM);
  const [applyingAlign, setApplyingAlign] = useState(false);

  const activeAlignPhoto =
    showAlignmentGuide && guideEnabled
      ? photos.find((p) => p.id === alignTargetId) ?? null
      : null;

  useEffect(() => {
    if (photos.length === 0) {
      setAlignTargetId(null);
      setTransform(DEFAULT_TRANSFORM);
    } else if (alignTargetId && !photos.some((p) => p.id === alignTargetId)) {
      setAlignTargetId(null);
      setTransform(DEFAULT_TRANSFORM);
    }
  }, [photos, alignTargetId]);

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
        nextPhotos.push({
          id: `angle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: prepared.dataUrl,
          base64: prepared.base64,
          mimeType: prepared.mimeType,
          name: file.name,
          viewAngle: angle,
          originalDataUrl: prepared.dataUrl,
          originalMimeType: prepared.mimeType,
        });
      } catch (err) {
        onError?.(err instanceof Error ? err.message : `Unable to read ${file.name}.`);
      }
    }

    preferredAngleRef.current = null;
    onChange(nextPhotos);
  };

  const removePhoto = (id: string) => {
    if (scanning) return;
    if (alignTargetId === id) {
      setAlignTargetId(null);
      setTransform(DEFAULT_TRANSFORM);
    }
    onChange(photos.filter((p) => p.id !== id));
  };

  const updateAngle = (id: string, viewAngle: ImageViewAngle) => {
    if (scanning) return;
    onChange(photos.map((p) => (p.id === id ? { ...p, viewAngle } : p)));
  };

  const openCalibrator = (photoId: string) => {
    if (scanning) return;
    setGuideEnabled(true);
    setAlignTargetId((prev) => (prev === photoId ? null : photoId));
    setTransform(DEFAULT_TRANSFORM);
  };

  const handleApplyAlignment = async () => {
    if (!activeAlignPhoto || applyingAlign) return;
    setApplyingAlign(true);
    try {
      const srcUrl = activeAlignPhoto.originalDataUrl ?? activeAlignPhoto.dataUrl;
      const srcMime = activeAlignPhoto.originalMimeType ?? activeAlignPhoto.mimeType;
      const baked = await bakeAlignedPhoto(srcUrl, srcMime, transform);
      onChange(
        photos.map((p) =>
          p.id === activeAlignPhoto.id
            ? {
                ...p,
                dataUrl: baked.dataUrl,
                base64: baked.base64,
                mimeType: baked.mimeType,
                originalDataUrl: srcUrl,
                originalMimeType: srcMime,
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

  const handleResetAlignment = () => {
    if (!activeAlignPhoto) return;
    setTransform(DEFAULT_TRANSFORM);
    const origUrl = activeAlignPhoto.originalDataUrl;
    const origMime = activeAlignPhoto.originalMimeType ?? activeAlignPhoto.mimeType;
    if (origUrl && origUrl !== activeAlignPhoto.dataUrl) {
      const parsed = parseDataUrl(origUrl);
      if (parsed) {
        onChange(
          photos.map((p) =>
            p.id === activeAlignPhoto.id
              ? {
                  ...p,
                  dataUrl: origUrl,
                  base64: parsed.base64,
                  mimeType: origMime,
                }
              : p
          )
        );
      }
    }
  };

  const coveredAngles = new Set(photos.map((p) => p.viewAngle));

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
                    ? 'Side views: Level the slide horizontally along the dashed Bore Axis inside the blue framing box. Upload and click any tile to pan, level, or flip.'
                    : 'Top views: Center the upper slide spine symmetrically along the horizontal Top Spine Centerline between the width caliper lines.'}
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
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-[#111827]">
                Angle Photos ({photos.length}/{MAX_PHOTOS})
              </span>
              <span className="rounded bg-[#EEF2FF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#4F46E5]">
                {photos.length > 1 ? 'Multi-View 3D Fusion' : 'Add opposite/top/front'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {showAlignmentGuide && !scanning && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !guideEnabled;
                    setGuideEnabled(next);
                    if (next && !alignTargetId && photos[0]) {
                      setAlignTargetId(photos[0].id);
                      setTransform(DEFAULT_TRANSFORM);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    guideEnabled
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
                  onClick={() => onChange([])}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#64748B] transition-colors hover:border-[#CBD5E1] hover:text-[#111827]"
                >
                  Clear
                </button>
              )}
              {!scanning && photos.length < MAX_PHOTOS && (
                <button
                  type="button"
                  onClick={() => openFilePicker()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-white px-2 py-1 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#EEF2FF]"
                >
                  <Plus className="h-3 w-3" />
                  Select More
                </button>
              )}
            </div>
          </div>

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
              const isCalibrating = activeAlignPhoto?.id === photo.id;
              return (
                <div
                  key={photo.id}
                  className={`flex flex-col overflow-hidden rounded-lg border bg-white p-1.5 shadow-xs transition-colors ${
                    isCalibrating ? 'border-[#6366F1] ring-1 ring-[#6366F1]/30' : 'border-[#E5E7EB]'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (showAlignmentGuide && !scanning) {
                        openCalibrator(photo.id);
                      }
                    }}
                    className={`relative flex h-28 w-full items-center justify-center overflow-hidden rounded bg-[#F8FAFC] ${
                      showAlignmentGuide && !scanning ? 'cursor-pointer' : ''
                    }`}
                  >
                    <img
                      src={photo.dataUrl}
                      alt={`${photo.viewAngle} reference ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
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
                        className={`absolute bottom-1 left-1 z-10 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold shadow-xs transition-colors ${
                          isCalibrating
                            ? 'bg-[#4F46E5] text-white'
                            : 'bg-[#0F172A]/80 text-[#E0F2FE] hover:bg-[#4F46E5]'
                        }`}
                      >
                        <Crosshair className="h-2.5 w-2.5" />
                        {isCalibrating ? 'Aligning' : 'Align'}
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-1.5">
                    <select
                      value={photo.viewAngle}
                      disabled={scanning}
                      onChange={(e) => updateAngle(photo.id, e.target.value as ImageViewAngle)}
                      className="w-full rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none disabled:opacity-60"
                    >
                      {VIEW_ANGLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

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
                  onClick={() => setAlignTargetId(null)}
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
                  src={activeAlignPhoto.originalDataUrl ?? activeAlignPhoto.dataUrl}
                  alt="Interactive alignment preview"
                  draggable={false}
                  style={{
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
                    onClick={handleResetAlignment}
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
