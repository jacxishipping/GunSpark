import type { NormalizedCropRect } from '../../components/ui/photo-crop-editor';

export interface EdgeDetectionAnalysis {
  naturalWidth: number;
  naturalHeight: number;
  edgeBounds: NormalizedCropRect;
  edgeOverlayDataUrl: string;
  edgeCoveragePct: number;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Computes Sobel gradient magnitude combined with 4-border background-color distance
 * to detect subject silhouette boundaries and produce a transparent cyan contour overlay.
 */
export async function analyzeBackgroundEdges(
  sourceDataUrl: string,
  hintRect?: NormalizedCropRect | null
): Promise<EdgeDetectionAnalysis> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);
      const scale = Math.min(1, 320 / Math.max(natW, natH));
      const w = Math.max(32, Math.round(natW * scale));
      const h = Math.max(32, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for edge detection.'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const src = ctx.getImageData(0, 0, w, h).data;

      // Sample outer 5% border ring to estimate background color & luminance
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      let bgCount = 0;
      let hasTransparency = false;
      const borderX = Math.max(2, Math.floor(w * 0.05));
      const borderY = Math.max(2, Math.floor(h * 0.05));

      const luma = new Float32Array(w * h);
      const alphaArr = new Uint8Array(w * h);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const p = i * 4;
          const r = src[p];
          const g = src[p + 1];
          const b = src[p + 2];
          const a = src[p + 3];
          alphaArr[i] = a;
          if (a < 220) hasTransparency = true;
          luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;

          if (x < borderX || x >= w - borderX || y < borderY || y >= h - borderY) {
            if (a > 40) {
              bgR += r;
              bgG += g;
              bgB += b;
              bgCount++;
            }
          }
        }
      }

      if (bgCount > 0) {
        bgR /= bgCount;
        bgG /= bgCount;
        bgB /= bgCount;
      }

      // Compute Sobel gradient + background color distance
      const score = new Float32Array(w * h);
      const edgeMag = new Float32Array(w * h);
      let maxMag = 1;

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          if (hasTransparency && alphaArr[idx] < 32) continue;

          const tl = luma[(y - 1) * w + (x - 1)];
          const tc = luma[(y - 1) * w + x];
          const tr = luma[(y - 1) * w + (x + 1)];
          const ml = luma[y * w + (x - 1)];
          const mr = luma[y * w + (x + 1)];
          const bl = luma[(y + 1) * w + (x - 1)];
          const bc = luma[(y + 1) * w + x];
          const br = luma[(y + 1) * w + (x + 1)];

          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          const grad = Math.hypot(gx, gy);

          const p = idx * 4;
          const colorDist = Math.hypot(src[p] - bgR, src[p + 1] - bgG, src[p + 2] - bgB);

          // Combine edge gradient with foreground-vs-background separation
          const combined = grad * 0.72 + colorDist * 0.45 + (hasTransparency && alphaArr[idx] > 80 ? 45 : 0);
          edgeMag[idx] = grad;
          score[idx] = combined;
          if (grad > maxMag) maxMag = grad;
        }
      }

      // Render crisp edge-detection contour overlay onto transparent canvas
      const overlayCanvas = document.createElement('canvas');
      overlayCanvas.width = w;
      overlayCanvas.height = h;
      const oCtx = overlayCanvas.getContext('2d');
      const oImg = oCtx ? oCtx.createImageData(w, h) : null;

      const gradThreshold = Math.max(36, maxMag * 0.14);
      const rowEnergy = new Float32Array(h);
      const colEnergy = new Float32Array(w);
      let activeEdgePixels = 0;

      // Optional focus window when AI hint box is available to isolate subject from far clutter
      const hx0 = hintRect ? Math.max(0, Math.floor((hintRect.x - 0.08) * w)) : 0;
      const hx1 = hintRect ? Math.min(w - 1, Math.ceil((hintRect.x + hintRect.w + 0.08) * w)) : w - 1;
      const hy0 = hintRect ? Math.max(0, Math.floor((hintRect.y - 0.08) * h)) : 0;
      const hy1 = hintRect ? Math.min(h - 1, Math.ceil((hintRect.y + hintRect.h + 0.08) * h)) : h - 1;

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          const mag = edgeMag[idx];
          const strong = mag >= gradThreshold || (hasTransparency && alphaArr[idx] >= 60 && (alphaArr[idx - 1] < 40 || alphaArr[idx + 1] < 40 || alphaArr[idx - w] < 40 || alphaArr[idx + w] < 40));

          if (strong) {
            activeEdgePixels++;
            if (x >= hx0 && x <= hx1 && y >= hy0 && y <= hy1 && score[idx] >= gradThreshold * 0.85) {
              rowEnergy[y] += mag;
              colEnergy[x] += mag;
            }
            if (oImg) {
              const op = idx * 4;
              const norm = clamp((mag - gradThreshold * 0.65) / Math.max(1, maxMag * 0.45), 0.35, 1);
              oImg.data[op] = 56; // #38BDF8 sky-400
              oImg.data[op + 1] = 189;
              oImg.data[op + 2] = 248;
              oImg.data[op + 3] = Math.round(norm * 225);
            }
          }
        }
      }

      if (oCtx && oImg) {
        oCtx.putImageData(oImg, 0, 0);
      }

      // Locate dense edge-energy bounding box
      let maxRow = 1;
      let maxCol = 1;
      for (let y = 0; y < h; y++) if (rowEnergy[y] > maxRow) maxRow = rowEnergy[y];
      for (let x = 0; x < w; x++) if (colEnergy[x] > maxCol) maxCol = colEnergy[x];

      const rowThresh = maxRow * 0.08;
      const colThresh = maxCol * 0.08;

      let minX = w - 1;
      let maxX = 0;
      let minY = h - 1;
      let maxY = 0;

      for (let x = hx0; x <= hx1; x++) {
        if (colEnergy[x] >= colThresh) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      for (let y = hy0; y <= hy1; y++) {
        if (rowEnergy[y] >= rowThresh) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }

      if (maxX <= minX + 8 || maxY <= minY + 8) {
        minX = Math.round(w * 0.06);
        maxX = Math.round(w * 0.94);
        minY = Math.round(h * 0.08);
        maxY = Math.round(h * 0.92);
      }

      const padX = 0.03;
      const padY = 0.03;
      const bx = clamp(minX / w - padX, 0, 0.85);
      const by = clamp(minY / h - padY, 0, 0.85);
      const bx2 = clamp(maxX / w + padX, bx + 0.12, 1);
      const by2 = clamp(maxY / h + padY, by + 0.12, 1);

      resolve({
        naturalWidth: natW,
        naturalHeight: natH,
        edgeBounds: {
          x: bx,
          y: by,
          w: bx2 - bx,
          h: by2 - by,
        },
        edgeOverlayDataUrl: overlayCanvas.toDataURL('image/png'),
        edgeCoveragePct: Math.round((activeEdgePixels / Math.max(1, w * h)) * 100),
      });
    };
    img.onerror = () => reject(new Error('Unable to analyze edges for this image.'));
    img.src = sourceDataUrl;
  });
}

/**
 * Blends AI vision subject bounding box with local background edge-detection contours
 * and adapts the framed rectangle to match any locked pixel aspect ratio without clipping.
 */
export function buildRefinedAutoCropRect(
  aiBox: { xMin: number; yMin: number; xMax: number; yMax: number },
  edgeBounds: NormalizedCropRect,
  imgW: number,
  imgH: number,
  targetRatio: number | null
): NormalizedCropRect {
  const aiW = Math.max(0.1, aiBox.xMax - aiBox.xMin);
  const aiH = Math.max(0.1, aiBox.yMax - aiBox.yMin);

  // Blend AI semantic bounds with local edge silhouette (weighted toward AI to exclude stray backdrop shadows)
  const x1 = clamp(aiBox.xMin * 0.72 + edgeBounds.x * 0.28, 0, 0.88);
  const y1 = clamp(aiBox.yMin * 0.72 + edgeBounds.y * 0.28, 0, 0.88);
  const x2 = clamp(aiBox.xMax * 0.72 + (edgeBounds.x + edgeBounds.w) * 0.28, x1 + 0.12, 1);
  const y2 = clamp(aiBox.yMax * 0.72 + (edgeBounds.y + edgeBounds.h) * 0.28, y1 + 0.12, 1);

  // Ensure full AI subject bounds aren't clipped by tight edge blending
  const safeX1 = clamp(Math.min(x1, aiBox.xMin) - 0.015, 0, 0.86);
  const safeY1 = clamp(Math.min(y1, aiBox.yMin) - 0.015, 0, 0.86);
  const safeX2 = clamp(Math.max(x2, aiBox.xMax) + 0.015, safeX1 + Math.max(0.14, aiW), 1);
  const safeY2 = clamp(Math.max(y2, aiBox.yMax) + 0.015, safeY1 + Math.max(0.14, aiH), 1);

  let w = safeX2 - safeX1;
  let h = safeY2 - safeY1;
  const cx = safeX1 + w / 2;
  const cy = safeY1 + h / 2;

  if (!targetRatio || imgW <= 0 || imgH <= 0) {
    return {
      x: safeX1,
      y: safeY1,
      w,
      h,
    };
  }

  // Expand cleanly along whichever axis needs padding so subject stays 100% enclosed at targetRatio
  const imgRatio = imgW / imgH;
  const currentPixelRatio = (w * imgRatio) / h;

  if (currentPixelRatio < targetRatio) {
    w = (h * targetRatio) / imgRatio;
    if (w > 1) {
      w = 1;
      h = (w * imgRatio) / targetRatio;
    }
  } else {
    h = (w * imgRatio) / targetRatio;
    if (h > 1) {
      h = 1;
      w = (h * targetRatio) / imgRatio;
    }
  }

  w = clamp(w, 0.1, 1);
  h = clamp(h, 0.1, 1);

  return {
    x: clamp(cx - w / 2, 0, 1 - w),
    y: clamp(cy - h / 2, 0, 1 - h),
    w,
    h,
  };
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Crops and centers a detected subject boundary (AI box + Sobel edge silhouette) inside
 * an aspect-constrained canvas, seamlessly padding edges with the sampled backdrop color
 * when an off-center subject lies close to a photo border.
 */
export async function bakeCenteredSubjectCrop(
  sourceDataUrl: string,
  mimeType: string,
  aiBox: { xMin: number; yMin: number; xMax: number; yMax: number },
  edgeBounds: NormalizedCropRect,
  targetRatio: number | null,
  maxDim = 1280
): Promise<{
  dataUrl: string;
  mimeType: string;
  base64: string;
  widthPx: number;
  heightPx: number;
  rect: NormalizedCropRect;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);

      const x1 = clamp(aiBox.xMin * 0.72 + edgeBounds.x * 0.28, 0, 0.88);
      const y1 = clamp(aiBox.yMin * 0.72 + edgeBounds.y * 0.28, 0, 0.88);
      const x2 = clamp(aiBox.xMax * 0.72 + (edgeBounds.x + edgeBounds.w) * 0.28, x1 + 0.12, 1);
      const y2 = clamp(aiBox.yMax * 0.72 + (edgeBounds.y + edgeBounds.h) * 0.28, y1 + 0.12, 1);

      const safeX1 = clamp(Math.min(x1, aiBox.xMin) - 0.025, 0, 0.9);
      const safeY1 = clamp(Math.min(y1, aiBox.yMin) - 0.025, 0, 0.9);
      const safeX2 = clamp(Math.max(x2, aiBox.xMax) + 0.025, safeX1 + 0.1, 1);
      const safeY2 = clamp(Math.max(y2, aiBox.yMax) + 0.025, safeY1 + 0.1, 1);

      // Subject bounding box in natural pixel coordinates
      const subjW = Math.max(24, (safeX2 - safeX1) * natW);
      const subjH = Math.max(24, (safeY2 - safeY1) * natH);
      const subjCx = ((safeX1 + safeX2) / 2) * natW;
      const subjCy = ((safeY1 + safeY2) / 2) * natH;

      // Apply clean breathing margin around subject, then expand to target pixel aspect ratio
      let cropW = subjW * 1.08;
      let cropH = subjH * 1.08;
      if (targetRatio && targetRatio > 0) {
        const currRatio = cropW / Math.max(1, cropH);
        if (currRatio < targetRatio) {
          cropW = cropH * targetRatio;
        } else {
          cropH = cropW / targetRatio;
        }
      }

      // Cap overall virtual crop window reasonably relative to original dimensions
      const maxSpan = Math.max(natW, natH) * 1.35;
      if (cropW > maxSpan || cropH > maxSpan) {
        const s = maxSpan / Math.max(cropW, cropH);
        cropW *= s;
        cropH *= s;
      }

      const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
      const outW = Math.max(24, Math.round(cropW * scale));
      const outH = Math.max(24, Math.round(cropH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for centered auto-crop.'));
        return;
      }

      // Sample outer corners on a tiny scratch canvas for seamless backdrop padding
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
          ctx.clearRect(0, 0, outW, outH);
        } else {
          ctx.fillStyle = `rgb(${Math.round(r / 4)}, ${Math.round(g / 4)}, ${Math.round(b / 4)})`;
          ctx.fillRect(0, 0, outW, outH);
        }
      }

      // Draw full source image translated so subjCx/subjCy lands dead-center in (outW, outH)
      const destX = outW / 2 - subjCx * scale;
      const destY = outH / 2 - subjCy * scale;
      ctx.drawImage(img, destX, destY, natW * scale, natH * scale);

      const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
      let outUrl =
        outMime === 'image/png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.9);
      if (outUrl.length > 2_400_000) {
        outUrl = canvas.toDataURL('image/jpeg', 0.84);
      }
      const parsed = parseDataUrl(outUrl);

      // Visible normalized crop rect inside original image bounds for manual fine-tuning in Crop Editor
      const visLeft = clamp((subjCx - cropW / 2) / natW, 0, 0.9);
      const visTop = clamp((subjCy - cropH / 2) / natH, 0, 0.9);
      const visRight = clamp((subjCx + cropW / 2) / natW, visLeft + 0.08, 1);
      const visBottom = clamp((subjCy + cropH / 2) / natH, visTop + 0.08, 1);

      resolve({
        dataUrl: outUrl,
        mimeType: parsed?.mimeType ?? outMime,
        base64: parsed?.base64 ?? outUrl.slice(outUrl.indexOf(',') + 1),
        widthPx: outW,
        heightPx: outH,
        rect: {
          x: visLeft,
          y: visTop,
          w: visRight - visLeft,
          h: visBottom - visTop,
        },
      });
    };
    img.onerror = () => reject(new Error('Unable to load photo for centered auto-crop.'));
    img.src = sourceDataUrl;
  });
}

export interface AlphaFeatherSettings {
  featherPx: number; // 0..24 px soft edge transition radius
  alphaThreshold: number; // 0..100 % background transparency cutoff threshold
}

export const DEFAULT_ALPHA_FEATHER: AlphaFeatherSettings = {
  featherPx: 0,
  alphaThreshold: 0,
};

export function isDefaultAlphaFeather(settings?: AlphaFeatherSettings | null): boolean {
  if (!settings) return true;
  return settings.featherPx <= 0 && settings.alphaThreshold <= 0;
}

export function formatAlphaFeatherSummary(settings?: AlphaFeatherSettings | null): string | null {
  if (!settings || isDefaultAlphaFeather(settings)) return null;
  const parts: string[] = [];
  if (settings.featherPx > 0) parts.push(`Feather ${settings.featherPx}px`);
  if (settings.alphaThreshold > 0) parts.push(`Alpha ${settings.alphaThreshold}%`);
  return parts.join(' · ');
}

function boxBlurAlphaSeparable(
  src: Float32Array,
  w: number,
  h: number,
  radius: number
): Float32Array {
  if (radius <= 0) return src;
  const r = Math.min(28, Math.max(1, Math.round(radius)));
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);

  // Horizontal pass (sliding window)
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, r); x++) {
      sum += src[rowOffset + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[rowOffset + x] = sum / count;
      const addIdx = x + r + 1;
      const remIdx = x - r;
      if (addIdx < w) {
        sum += src[rowOffset + addIdx];
        count++;
      }
      if (remIdx >= 0) {
        sum -= src[rowOffset + remIdx];
        count--;
      }
    }
  }

  // Vertical pass (sliding window)
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, r); y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / count;
      const addIdx = y + r + 1;
      const remIdx = y - r;
      if (addIdx < h) {
        sum += tmp[addIdx * w + x];
        count++;
      }
      if (remIdx >= 0) {
        sum -= tmp[remIdx * w + x];
        count--;
      }
    }
  }

  return dst;
}

/**
 * Applies border-connected alpha threshold keying and 2-pass separable edge feathering
 * to produce smooth background transparency transitions without punching interior details.
 */
export async function bakeAlphaFeathering(
  sourceDataUrl: string,
  mimeType: string,
  settings: AlphaFeatherSettings,
  maxDim = 1024
): Promise<{ dataUrl: string; mimeType: string; base64: string }> {
  const featherPx = clamp(Math.round(settings.featherPx), 0, 24);
  const alphaThreshold = clamp(Math.round(settings.alphaThreshold), 0, 100);

  if (featherPx <= 0 && alphaThreshold <= 0) {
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
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(24, Math.round(natW * scale));
      const h = Math.max(24, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for alpha feathering.'));
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const total = w * h;

      // Sample outer 4% perimeter ring for background reference color
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      let bgSamples = 0;
      let hasNativeAlpha = false;
      const borderX = Math.max(2, Math.floor(w * 0.04));
      const borderY = Math.max(2, Math.floor(h * 0.04));
      const luma = new Float32Array(total);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const p = i * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const a = data[p + 3];
          if (a < 245) hasNativeAlpha = true;
          luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          if ((x < borderX || x >= w - borderX || y < borderY || y >= h - borderY) && a > 30) {
            bgR += r;
            bgG += g;
            bgB += b;
            bgSamples++;
          }
        }
      }

      if (bgSamples > 0) {
        bgR /= bgSamples;
        bgG /= bgSamples;
        bgB /= bgSamples;
      }

      // Normalized Sobel edge barrier (0..1) so object contours resist interior bleed
      const edgeBarrier = new Float32Array(total);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const tl = luma[(y - 1) * w + (x - 1)];
          const tc = luma[(y - 1) * w + x];
          const tr = luma[(y - 1) * w + (x + 1)];
          const ml = luma[y * w + (x - 1)];
          const mr = luma[y * w + (x + 1)];
          const bl = luma[(y + 1) * w + (x - 1)];
          const bc = luma[(y + 1) * w + x];
          const br = luma[(y + 1) * w + (x + 1)];
          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          edgeBarrier[i] = Math.min(1, Math.hypot(gx, gy) / 260);
        }
      }

      const rawAlpha = new Float32Array(total);

      if (alphaThreshold > 0) {
        const maxDist = 14 + (alphaThreshold / 100) * 175;
        const softBand = Math.max(16, maxDist * (0.3 + (featherPx / 24) * 0.42));
        const floodLimit = maxDist + softBand * 0.65;

        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let qHead = 0;
        let qTail = 0;

        const trySeed = (idx: number) => {
          if (visited[idx]) return;
          const p = idx * 4;
          const dist = Math.hypot(data[p] - bgR, data[p + 1] - bgG, data[p + 2] - bgB);
          if (data[p + 3] < 24 || (dist <= floodLimit && edgeBarrier[idx] < 0.42)) {
            visited[idx] = 1;
            queue[qTail++] = idx;
          }
        };

        for (let x = 0; x < w; x++) {
          trySeed(x);
          trySeed((h - 1) * w + x);
        }
        for (let y = 1; y < h - 1; y++) {
          trySeed(y * w);
          trySeed(y * w + (w - 1));
        }

        // Also seed already-transparent pixels so alpha cutouts expand cleanly
        if (hasNativeAlpha) {
          for (let i = 0; i < total; i++) {
            if (data[i * 4 + 3] < 20 && !visited[i]) {
              visited[i] = 1;
              queue[qTail++] = i;
            }
          }
        }

        while (qHead < qTail) {
          const cur = queue[qHead++];
          const cx = cur % w;
          const cy = (cur - cx) / w;

          const neighbors = [
            cx > 0 ? cur - 1 : -1,
            cx + 1 < w ? cur + 1 : -1,
            cy > 0 ? cur - w : -1,
            cy + 1 < h ? cur + w : -1,
          ];
          for (const nb of neighbors) {
            if (nb < 0 || visited[nb]) continue;
            const p = nb * 4;
            const dist = Math.hypot(data[p] - bgR, data[p + 1] - bgG, data[p + 2] - bgB);
            if (data[p + 3] < 24 || (dist <= floodLimit && edgeBarrier[nb] < 0.46)) {
              visited[nb] = 1;
              queue[qTail++] = nb;
            }
          }
        }

        const lowCut = maxDist - softBand * 0.5;
        for (let i = 0; i < total; i++) {
          const p = i * 4;
          const origA = data[p + 3] / 255;
          if (!visited[i]) {
            rawAlpha[i] = origA;
            continue;
          }
          const dist = Math.hypot(data[p] - bgR, data[p + 1] - bgG, data[p + 2] - bgB);
          const t = clamp((dist - lowCut + edgeBarrier[i] * softBand * 0.4) / softBand, 0, 1);
          const smooth = t * t * (3 - 2 * t);
          rawAlpha[i] = origA * smooth;
        }
      } else {
        // Alpha threshold is 0: preserve native alpha or apply soft perimeter fade if feather > 0
        const borderFadePx = Math.max(1, Math.round(featherPx * (Math.max(w, h) / 640) * 1.15));
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x;
            const origA = data[i * 4 + 3] / 255;
            if (hasNativeAlpha || featherPx <= 0) {
              rawAlpha[i] = origA;
            } else {
              const edgeDist = Math.min(x, w - 1 - x, y, h - 1 - y);
              const t = clamp(edgeDist / borderFadePx, 0, 1);
              rawAlpha[i] = origA * (t * t * (3 - 2 * t));
            }
          }
        }
      }

      // 2-pass separable Gaussian-like feathering across alpha transition boundaries
      let finalAlpha = rawAlpha;
      if (featherPx > 0) {
        const scaledRadius = Math.max(1, Math.round((featherPx * Math.max(w, h)) / 760));
        const pass1 = boxBlurAlphaSeparable(rawAlpha, w, h, scaledRadius);
        const pass2 = boxBlurAlphaSeparable(pass1, w, h, Math.max(1, Math.round(scaledRadius * 0.7)));
        finalAlpha = new Float32Array(total);
        for (let i = 0; i < total; i++) {
          // Keep dense subject interiors crisp; blend smoothly across silhouette edges
          if (rawAlpha[i] >= 0.99 && pass2[i] >= 0.96) {
            finalAlpha[i] = 1;
          } else {
            finalAlpha[i] = clamp(pass2[i], 0, 1);
          }
        }
      }

      // Write smoothed alpha & subtle edge color decontamination to eliminate background fringe halos
      for (let i = 0; i < total; i++) {
        const p = i * 4;
        const a = finalAlpha[i];
        data[p + 3] = Math.round(a * 255);
        if (a > 0.03 && a < 0.94 && bgSamples > 0) {
          const blend = (1 - a) * 0.45;
          const denom = Math.max(0.28, a);
          const dr = clamp((data[p] - bgR * blend) / denom, 0, 255);
          const dg = clamp((data[p + 1] - bgG * blend) / denom, 0, 255);
          const db = clamp((data[p + 2] - bgB * blend) / denom, 0, 255);
          data[p] = Math.round(data[p] * 0.45 + dr * 0.55);
          data[p + 1] = Math.round(data[p + 1] * 0.45 + dg * 0.55);
          data[p + 2] = Math.round(data[p + 2] * 0.45 + db * 0.55);
        }
      }

      ctx.putImageData(imgData, 0, 0);

      // Output PNG whenever alpha blending / feathering is active so transparency is preserved
      const outMime = 'image/png';
      let outUrl = canvas.toDataURL(outMime);
      if (outUrl.length > 2_400_000) {
        const shrink = document.createElement('canvas');
        const sw = Math.max(24, Math.round(w * 0.72));
        const sh = Math.max(24, Math.round(h * 0.72));
        shrink.width = sw;
        shrink.height = sh;
        const sCtx = shrink.getContext('2d');
        if (sCtx) {
          sCtx.drawImage(canvas, 0, 0, sw, sh);
          outUrl = shrink.toDataURL(outMime);
        }
      }
      const parsed = parseDataUrl(outUrl);
      resolve({
        dataUrl: outUrl,
        mimeType: parsed?.mimeType ?? outMime,
        base64: parsed?.base64 ?? outUrl.slice(outUrl.indexOf(',') + 1),
      });
    };
    img.onerror = () => reject(new Error('Unable to apply edge feathering to photo.'));
    img.src = sourceDataUrl;
  });
}

export type AlphaZone = 'clear' | 'feather' | 'solid';
export type HistogramChannel =
  | 'alpha'
  | 'red'
  | 'green'
  | 'blue'
  | 'cyan'
  | 'magenta'
  | 'yellow'
  | 'black';

export interface ChannelDistributionStats {
  counts: number[];
  mattePixels: number;
  meanValue: number;
  lowPct: number;
  midPct: number;
  highPct: number;
}

export type RgbChannelStats = ChannelDistributionStats;

export interface AlphaHistogramData {
  counts: number[];
  totalPixels: number;
  transparentPct: number;
  featheredPct: number;
  opaquePct: number;
  meanAlphaPct: number;
  matteOverlayDataUrl: string;
  rgb: {
    red: ChannelDistributionStats;
    green: ChannelDistributionStats;
    blue: ChannelDistributionStats;
  };
  cmyk: {
    cyan: ChannelDistributionStats;
    magenta: ChannelDistributionStats;
    yellow: ChannelDistributionStats;
    black: ChannelDistributionStats;
    meanTacPct: number;
    peakTacPct: number;
    outOfGamutPct: number;
    tacBuckets: number[];
  };
}

function buildChannelStats(
  counts: number[],
  sum: number,
  lowCount: number,
  midCount: number,
  highCount: number,
  mattePixels: number
): ChannelDistributionStats {
  const denom = Math.max(1, mattePixels);
  return {
    counts,
    mattePixels,
    meanValue: mattePixels > 0 ? Math.round(sum / denom) : 0,
    lowPct: mattePixels > 0 ? Number(((lowCount / denom) * 100).toFixed(1)) : 0,
    midPct: mattePixels > 0 ? Number(((midCount / denom) * 100).toFixed(1)) : 0,
    highPct: mattePixels > 0 ? Number(((highCount / denom) * 100).toFixed(1)) : 0,
  };
}

const TAC_BUCKET_COUNT = 40; // 10% steps from 0% to 400%

const SRGB_TO_LINEAR_LUT = (() => {
  const lut = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    lut[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  return lut;
})();

const CMYK_GAMUT_KNOTS: Array<[number, number]> = [
  [0, 76],
  [35, 82],
  [95, 98],
  [145, 70],
  [195, 56],
  [280, 68],
  [335, 76],
  [360, 76],
];

function isRgbOutsideCmykGamut(r: number, g: number, b: number): boolean {
  const rl = SRGB_TO_LINEAR_LUT[r];
  const gl = SRGB_TO_LINEAR_LUT[g];
  const bl = SRGB_TO_LINEAR_LUT[b];

  // sRGB D65 -> XYZ (normalized by D65 white X=0.95047, Y=1.00000, Z=1.08883)
  const xn = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const yn = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175;
  const zn = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / 1.08883;

  const fx = xn > 0.008856 ? Math.cbrt(xn) : 7.787 * xn + 16 / 116;
  const fy = yn > 0.008856 ? Math.cbrt(yn) : 7.787 * yn + 16 / 116;
  const fz = zn > 0.008856 ? Math.cbrt(zn) : 7.787 * zn + 16 / 116;

  const lStar = 116 * fy - 16;
  const aStar = 500 * (fx - fy);
  const bStar = 200 * (fy - fz);
  const chroma = Math.hypot(aStar, bStar);

  if (chroma < 22) return false;

  let hue = (Math.atan2(bStar, aStar) * 180) / Math.PI;
  if (hue < 0) hue += 360;

  let baseMaxChroma = 76;
  for (let i = 0; i < CMYK_GAMUT_KNOTS.length - 1; i++) {
    const [h0, c0] = CMYK_GAMUT_KNOTS[i];
    const [h1, c1] = CMYK_GAMUT_KNOTS[i + 1];
    if (hue >= h0 && hue <= h1) {
      const t = (hue - h0) / Math.max(1, h1 - h0);
      baseMaxChroma = c0 + t * (c1 - c0);
      break;
    }
  }

  // Coated press gamut tapers in deep shadows (L* < 20) and highlights (L* > 82)
  const lClamped = Math.min(0.95, Math.max(0.05, lStar / 100));
  const lightnessEnvelope = Math.min(1, Math.max(0.38, Math.sin(lClamped * Math.PI) * 1.15));
  return chroma > baseMaxChroma * lightnessEnvelope;
}

/**
 * Samples pixel alpha, RGB, and CMYK pre-press separation distributions across 32 buckets
 * and builds a high-contrast matte density overlay.
 */
export async function analyzeAlphaHistogram(
  sourceDataUrl: string,
  binCount = 32
): Promise<AlphaHistogramData> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);
      const scale = Math.min(1, 240 / Math.max(natW, natH));
      const w = Math.max(24, Math.round(natW * scale));
      const h = Math.max(24, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for alpha histogram.'));
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);
      const src = ctx.getImageData(0, 0, w, h).data;
      const totalPixels = w * h;
      const counts = new Array<number>(binCount).fill(0);
      const redCounts = new Array<number>(binCount).fill(0);
      const greenCounts = new Array<number>(binCount).fill(0);
      const blueCounts = new Array<number>(binCount).fill(0);
      const cyanCounts = new Array<number>(binCount).fill(0);
      const magentaCounts = new Array<number>(binCount).fill(0);
      const yellowCounts = new Array<number>(binCount).fill(0);
      const blackCounts = new Array<number>(binCount).fill(0);
      const tacBuckets = new Array<number>(TAC_BUCKET_COUNT).fill(0);

      const matteCanvas = document.createElement('canvas');
      matteCanvas.width = w;
      matteCanvas.height = h;
      const mCtx = matteCanvas.getContext('2d');
      const mImg = mCtx ? mCtx.createImageData(w, h) : null;

      let transparentCount = 0;
      let featheredCount = 0;
      let opaqueCount = 0;
      let alphaSum = 0;

      let mattePixels = 0;
      let outOfGamutPixels = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let rLow = 0;
      let rMid = 0;
      let rHigh = 0;
      let gLow = 0;
      let gMid = 0;
      let gHigh = 0;
      let bLow = 0;
      let bMid = 0;
      let bHigh = 0;

      let cSum = 0;
      let mSum = 0;
      let ySum = 0;
      let kSum = 0;
      let tacSum = 0;
      let peakTacPct = 0;
      let cLow = 0;
      let cMid = 0;
      let cHigh = 0;
      let mLow = 0;
      let mMid = 0;
      let mHigh = 0;
      let yLow = 0;
      let yMid = 0;
      let yHigh = 0;
      let kLow = 0;
      let kMid = 0;
      let kHigh = 0;

      for (let i = 0; i < totalPixels; i++) {
        const p = i * 4;
        const r = src[p];
        const g = src[p + 1];
        const b = src[p + 2];
        const a = src[p + 3];
        alphaSum += a;

        const bin = Math.min(binCount - 1, Math.floor((a / 256) * binCount));
        counts[bin] += 1;

        if (a > 15) {
          mattePixels += 1;
          if (isRgbOutsideCmykGamut(r, g, b)) {
            outOfGamutPixels += 1;
          }
          redCounts[Math.min(binCount - 1, Math.floor((r / 256) * binCount))] += 1;
          greenCounts[Math.min(binCount - 1, Math.floor((g / 256) * binCount))] += 1;
          blueCounts[Math.min(binCount - 1, Math.floor((b / 256) * binCount))] += 1;
          rSum += r;
          gSum += g;
          bSum += b;
          if (r < 85) rLow++;
          else if (r <= 170) rMid++;
          else rHigh++;
          if (g < 85) gLow++;
          else if (g <= 170) gMid++;
          else gHigh++;
          if (b < 85) bLow++;
          else if (b <= 170) bMid++;
          else bHigh++;

          // Standard UCR/GCR RGB -> CMYK separation over active matte pixels
          const rn = r / 255;
          const gn = g / 255;
          const bn = b / 255;
          const k = 1 - Math.max(rn, gn, bn);
          let c = 0;
          let m = 0;
          let y = 0;
          if (k < 0.9999) {
            const inv = 1 - k;
            c = (1 - rn - k) / inv;
            m = (1 - gn - k) / inv;
            y = (1 - bn - k) / inv;
          }

          cyanCounts[Math.min(binCount - 1, Math.floor(c * 0.999999 * binCount))] += 1;
          magentaCounts[Math.min(binCount - 1, Math.floor(m * 0.999999 * binCount))] += 1;
          yellowCounts[Math.min(binCount - 1, Math.floor(y * 0.999999 * binCount))] += 1;
          blackCounts[Math.min(binCount - 1, Math.floor(k * 0.999999 * binCount))] += 1;

          const cPct = c * 100;
          const mPct = m * 100;
          const yPct = y * 100;
          const kPct = k * 100;
          const tacPct = cPct + mPct + yPct + kPct;
          cSum += cPct;
          mSum += mPct;
          ySum += yPct;
          kSum += kPct;
          tacSum += tacPct;
          if (tacPct > peakTacPct) peakTacPct = tacPct;
          tacBuckets[Math.min(TAC_BUCKET_COUNT - 1, Math.floor(tacPct / 10))] += 1;

          if (c < 0.25) cLow++;
          else if (c <= 0.75) cMid++;
          else cHigh++;
          if (m < 0.25) mLow++;
          else if (m <= 0.75) mMid++;
          else mHigh++;
          if (y < 0.25) yLow++;
          else if (y <= 0.75) yMid++;
          else yHigh++;
          if (k < 0.25) kLow++;
          else if (k <= 0.75) kMid++;
          else kHigh++;
        }

        if (a <= 15) {
          transparentCount += 1;
          if (mImg) {
            mImg.data[p] = 15;
            mImg.data[p + 1] = 23;
            mImg.data[p + 2] = 42;
            mImg.data[p + 3] = 215;
          }
        } else if (a < 240) {
          featheredCount += 1;
          if (mImg) {
            const t = a / 255;
            mImg.data[p] = Math.round(56 + t * 80);
            mImg.data[p + 1] = Math.round(189 + t * 38);
            mImg.data[p + 2] = 248;
            mImg.data[p + 3] = 235;
          }
        } else {
          opaqueCount += 1;
          if (mImg) {
            mImg.data[p] = 248;
            mImg.data[p + 1] = 250;
            mImg.data[p + 2] = 252;
            mImg.data[p + 3] = 235;
          }
        }
      }

      if (mCtx && mImg) {
        mCtx.putImageData(mImg, 0, 0);
      }

      const denom = Math.max(1, totalPixels);
      resolve({
        counts,
        totalPixels,
        transparentPct: Number(((transparentCount / denom) * 100).toFixed(1)),
        featheredPct: Number(((featheredCount / denom) * 100).toFixed(1)),
        opaquePct: Number(((opaqueCount / denom) * 100).toFixed(1)),
        meanAlphaPct: Number(((alphaSum / (denom * 255)) * 100).toFixed(1)),
        matteOverlayDataUrl: matteCanvas.toDataURL('image/png'),
        rgb: {
          red: buildChannelStats(redCounts, rSum, rLow, rMid, rHigh, mattePixels),
          green: buildChannelStats(greenCounts, gSum, gLow, gMid, gHigh, mattePixels),
          blue: buildChannelStats(blueCounts, bSum, bLow, bMid, bHigh, mattePixels),
        },
        cmyk: {
          cyan: buildChannelStats(cyanCounts, cSum, cLow, cMid, cHigh, mattePixels),
          magenta: buildChannelStats(magentaCounts, mSum, mLow, mMid, mHigh, mattePixels),
          yellow: buildChannelStats(yellowCounts, ySum, yLow, yMid, yHigh, mattePixels),
          black: buildChannelStats(blackCounts, kSum, kLow, kMid, kHigh, mattePixels),
          meanTacPct: mattePixels > 0 ? Math.round(tacSum / mattePixels) : 0,
          peakTacPct: mattePixels > 0 ? Math.round(peakTacPct) : 0,
          outOfGamutPct:
            mattePixels > 0
              ? Number(((outOfGamutPixels / mattePixels) * 100).toFixed(1))
              : 0,
          tacBuckets,
        },
      });
    };
    img.onerror = () => reject(new Error('Unable to compute alpha histogram for photo.'));
    img.src = sourceDataUrl;
  });
}

function aggregateChannelStats(
  items: ChannelDistributionStats[],
  binCount: number
): ChannelDistributionStats {
  const counts = new Array<number>(binCount).fill(0);
  let mattePixels = 0;
  let meanWeighted = 0;
  let lowWeighted = 0;
  let midWeighted = 0;
  let highWeighted = 0;

  for (const ch of items) {
    for (let i = 0; i < binCount; i++) {
      counts[i] += ch.counts[i] ?? 0;
    }
    mattePixels += ch.mattePixels;
    meanWeighted += ch.meanValue * ch.mattePixels;
    lowWeighted += (ch.lowPct / 100) * ch.mattePixels;
    midWeighted += (ch.midPct / 100) * ch.mattePixels;
    highWeighted += (ch.highPct / 100) * ch.mattePixels;
  }

  const denom = Math.max(1, mattePixels);
  return {
    counts,
    mattePixels,
    meanValue: mattePixels > 0 ? Math.round(meanWeighted / denom) : 0,
    lowPct: mattePixels > 0 ? Number(((lowWeighted / denom) * 100).toFixed(1)) : 0,
    midPct: mattePixels > 0 ? Number(((midWeighted / denom) * 100).toFixed(1)) : 0,
    highPct: mattePixels > 0 ? Number(((highWeighted / denom) * 100).toFixed(1)) : 0,
  };
}

export function aggregateAlphaHistograms(
  list: AlphaHistogramData[]
): AlphaHistogramData | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];

  const binCount = list[0].counts.length;
  const counts = new Array<number>(binCount).fill(0);
  const tacBuckets = new Array<number>(TAC_BUCKET_COUNT).fill(0);
  let totalPixels = 0;
  let transWeight = 0;
  let featherWeight = 0;
  let opaqueWeight = 0;
  let meanWeight = 0;
  let mattePixelsTotal = 0;
  let tacWeight = 0;
  let gamutWeight = 0;
  let peakTacPct = 0;

  for (const h of list) {
    for (let i = 0; i < binCount; i++) {
      counts[i] += h.counts[i] ?? 0;
    }
    for (let i = 0; i < TAC_BUCKET_COUNT; i++) {
      tacBuckets[i] += h.cmyk.tacBuckets?.[i] ?? 0;
    }
    totalPixels += h.totalPixels;
    transWeight += (h.transparentPct / 100) * h.totalPixels;
    featherWeight += (h.featheredPct / 100) * h.totalPixels;
    opaqueWeight += (h.opaquePct / 100) * h.totalPixels;
    meanWeight += (h.meanAlphaPct / 100) * h.totalPixels;
    const mp = h.cmyk.black.mattePixels;
    mattePixelsTotal += mp;
    tacWeight += h.cmyk.meanTacPct * mp;
    gamutWeight += ((h.cmyk.outOfGamutPct ?? 0) / 100) * mp;
    if ((h.cmyk.peakTacPct ?? 0) > peakTacPct) {
      peakTacPct = h.cmyk.peakTacPct;
    }
  }

  const denom = Math.max(1, totalPixels);
  return {
    counts,
    totalPixels,
    transparentPct: Number(((transWeight / denom) * 100).toFixed(1)),
    featheredPct: Number(((featherWeight / denom) * 100).toFixed(1)),
    opaquePct: Number(((opaqueWeight / denom) * 100).toFixed(1)),
    meanAlphaPct: Number(((meanWeight / denom) * 100).toFixed(1)),
    matteOverlayDataUrl: list[0].matteOverlayDataUrl,
    rgb: {
      red: aggregateChannelStats(list.map((h) => h.rgb.red), binCount),
      green: aggregateChannelStats(list.map((h) => h.rgb.green), binCount),
      blue: aggregateChannelStats(list.map((h) => h.rgb.blue), binCount),
    },
    cmyk: {
      cyan: aggregateChannelStats(list.map((h) => h.cmyk.cyan), binCount),
      magenta: aggregateChannelStats(list.map((h) => h.cmyk.magenta), binCount),
      yellow: aggregateChannelStats(list.map((h) => h.cmyk.yellow), binCount),
      black: aggregateChannelStats(list.map((h) => h.cmyk.black), binCount),
      meanTacPct: mattePixelsTotal > 0 ? Math.round(tacWeight / mattePixelsTotal) : 0,
      peakTacPct,
      outOfGamutPct:
        mattePixelsTotal > 0
          ? Number(((gamutWeight / mattePixelsTotal) * 100).toFixed(1))
          : 0,
      tacBuckets,
    },
  };
}



