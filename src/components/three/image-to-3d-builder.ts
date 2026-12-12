import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type {
  ImageTo3DBlueprint,
  ImageTo3DBoundingBox,
  ImageTo3DDetailPreset,
  ImageTo3DMaterialZone,
  ImageTo3DSculptedPart,
  ReconstructedViewImage,
} from '../../types/image-to-3d';

export interface BuiltReconstructedModel {
  root: THREE.Group;
  xrayEdgesGroup: THREE.Group;
  albedoPreviewUrl: string;
  reverseAlbedoPreviewUrl?: string;
  normalPreviewUrl: string;
  roughnessPreviewUrl: string;
  metalnessPreviewUrl: string;
  aoPreviewUrl: string;
  triangleCount: number;
  fusedViewCount: number;
  hasDualSideTextures: boolean;
  dispose: () => void;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode uploaded image for 3D reconstruction.'));
    img.src = src;
  });
}

function colorDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
}

interface PreparedMaps {
  width: number;
  height: number;
  alphaMask: Uint8Array;
  luminance: Float32Array;
  albedoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  metalnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
}

/**
 * Flood-fills background from all borders + bright interior holes (e.g. trigger guard),
 * applies morphological despeckle cleanup, edge-color dilation (eliminating white halos),
 * and synthesizes 5 calibrated PBR maps: Albedo (sRGB), Multi-Scale Normal, Roughness,
 * Zoned Metalness, and Crevice Ambient Occlusion.
 */
function segmentAndPrepareMaps(
  img: HTMLImageElement,
  options: {
    box: ImageTo3DBoundingBox;
    facingDirection: 'right' | 'left';
    backgroundMode: 'light' | 'dark' | 'complex';
    blueprint: ImageTo3DBlueprint;
    detailPreset: ImageTo3DDetailPreset;
    reliefMultiplier: number;
    maxTex: number;
    targetWidth?: number;
    targetHeight?: number;
    fallbackMask?: Uint8Array;
  }
): PreparedMaps {
  const {
    box,
    facingDirection,
    backgroundMode,
    blueprint,
    detailPreset,
    reliefMultiplier,
    maxTex,
    targetWidth,
    targetHeight,
    fallbackMask,
  } = options;

  const marginX = (box.xMax - box.xMin) * 0.04;
  const marginY = (box.yMax - box.yMin) * 0.04;
  const sx = Math.max(0, Math.floor((box.xMin - marginX) * img.naturalWidth));
  const sy = Math.max(0, Math.floor((box.yMin - marginY) * img.naturalHeight));
  const ex = Math.min(img.naturalWidth, Math.ceil((box.xMax + marginX) * img.naturalWidth));
  const ey = Math.min(img.naturalHeight, Math.ceil((box.yMax + marginY) * img.naturalHeight));
  const sw = Math.max(32, ex - sx);
  const sh = Math.max(32, ey - sy);

  const scale = Math.min(maxTex / sw, maxTex / sh, 1.75);
  const width = targetWidth ?? Math.max(128, Math.round(sw * scale));
  const height = targetHeight ?? Math.max(96, Math.round(sh * scale));

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d', { willReadFrequently: true });
  if (!aCtx) {
    throw new Error('2D canvas unavailable for 3D texture synthesis.');
  }

  // Flip horizontally if subject faces left so +X is consistently forward (u=0 rear -> u=1 muzzle)
  aCtx.save();
  if (facingDirection === 'left') {
    aCtx.translate(width, 0);
    aCtx.scale(-1, 1);
  }
  aCtx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  aCtx.restore();

  const imgData = aCtx.getImageData(0, 0, width, height);
  const px = imgData.data;
  const total = width * height;

  // Estimate dominant border background color
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgCount = 0;
  const samplePixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (px[idx + 3] < 20) return;
    bgR += px[idx];
    bgG += px[idx + 1];
    bgB += px[idx + 2];
    bgCount++;
  };
  for (let x = 0; x < width; x += 2) {
    samplePixel(x, 0);
    samplePixel(x, height - 1);
  }
  for (let y = 0; y < height; y += 2) {
    samplePixel(0, y);
    samplePixel(width - 1, y);
  }
  if (bgCount > 0) {
    bgR /= bgCount;
    bgG /= bgCount;
    bgB /= bgCount;
  } else {
    bgR = 255;
    bgG = 255;
    bgB = 255;
  }

  const baseThresh =
    backgroundMode === 'light' ? 42 : backgroundMode === 'dark' ? 34 : 32;
  const threshSq = baseThresh * baseThresh;

  const isBg = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const enqueueIfBg = (x: number, y: number) => {
    const i = y * width + x;
    if (visited[i]) return;
    const p4 = i * 4;
    const alpha = px[p4 + 3];
    const dSq = colorDistSq(px[p4], px[p4 + 1], px[p4 + 2], bgR, bgG, bgB);
    if (alpha < 40 || dSq <= threshSq) {
      visited[i] = 1;
      isBg[i] = 1;
      queue[qTail++] = i;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(width - 1, y);
  }

  while (qHead < qTail) {
    const curr = queue[qHead++];
    const cx = curr % width;
    const cy = (curr - cx) / width;
    if (cx > 0) enqueueIfBg(cx - 1, cy);
    if (cx < width - 1) enqueueIfBg(cx + 1, cy);
    if (cy > 0) enqueueIfBg(cx, cy - 1);
    if (cy < height - 1) enqueueIfBg(cx, cy + 1);
  }

  // Interior background hole pass (e.g. hollow trigger guard opening on clean backdrops)
  if (backgroundMode === 'light' || backgroundMode === 'dark') {
    const holeThreshSq = (baseThresh * 0.62) ** 2;
    for (let i = 0; i < total; i++) {
      if (isBg[i]) continue;
      const p4 = i * 4;
      const dSq = colorDistSq(px[p4], px[p4 + 1], px[p4 + 2], bgR, bgG, bgB);
      if (px[p4 + 3] < 40 || dSq <= holeThreshSq) {
        isBg[i] = 1;
      }
    }
  }

  // Morphological despeckle pass (remove isolated 1-pixel islands and bridge 1-pixel pinholes)
  const cleanedBg = new Uint8Array(isBg);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const fgNeighbors =
        (1 - isBg[i - 1]) + (1 - isBg[i + 1]) + (1 - isBg[i - width]) + (1 - isBg[i + width]);
      if (!isBg[i] && fgNeighbors <= 1) {
        cleanedBg[i] = 1;
      } else if (isBg[i] && fgNeighbors >= 3) {
        cleanedBg[i] = 0;
      }
    }
  }
  isBg.set(cleanedBg);

  // Verify at least 8% foreground remained; otherwise keep tight non-transparent pixels
  let fgCount = 0;
  for (let i = 0; i < total; i++) {
    if (!isBg[i]) fgCount++;
  }
  if (fgCount < total * 0.08) {
    if (fallbackMask && fallbackMask.length === total) {
      for (let i = 0; i < total; i++) {
        isBg[i] = fallbackMask[i] ? 0 : 1;
      }
    } else {
      isBg.fill(0);
      for (let i = 0; i < total; i++) {
        if (px[i * 4 + 3] < 32) isBg[i] = 1;
      }
    }
  }

  const alphaMask = new Uint8Array(total);
  const luminance = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p4 = i * 4;
    alphaMask[i] = isBg[i] ? 0 : 255;
    luminance[i] = (px[p4] * 0.299 + px[p4 + 1] * 0.587 + px[p4 + 2] * 0.114) / 255;
  }

  // Subtle shadow-recovery lift on dark anodized/polymer foreground pixels so PBR lighting reads contours
  for (let i = 0; i < total; i++) {
    if (!alphaMask[i]) continue;
    const p4 = i * 4;
    const lum = luminance[i];
    if (lum < 0.18) {
      const lift = 1 + (0.18 - lum) * 1.15;
      px[p4] = Math.min(255, Math.round(px[p4] * lift + 4));
      px[p4 + 1] = Math.min(255, Math.round(px[p4 + 1] * lift + 4));
      px[p4 + 2] = Math.min(255, Math.round(px[p4 + 2] * lift + 5));
    }
  }

  // Edge-color dilation (6 passes) so beveled/rim UV lookups & slight multi-view crop offsets never sample backdrop
  const dilated = new Uint8ClampedArray(px);
  const filled = new Uint8Array(alphaMask);
  for (let pass = 0; pass < 6; pass++) {
    const nextFilled = new Uint8Array(filled);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (filled[i]) continue;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let cnt = 0;
        const nIdx = [i - 1, i + 1, i - width, i + width];
        for (const ni of nIdx) {
          if (filled[ni]) {
            const np = ni * 4;
            rSum += dilated[np];
            gSum += dilated[np + 1];
            bSum += dilated[np + 2];
            cnt++;
          }
        }
        if (cnt > 0) {
          const p4 = i * 4;
          dilated[p4] = Math.round(rSum / cnt);
          dilated[p4 + 1] = Math.round(gSum / cnt);
          dilated[p4 + 2] = Math.round(bSum / cnt);
          dilated[p4 + 3] = 255;
          nextFilled[i] = 255;
        }
      }
    }
    filled.set(nextFilled);
  }

  // Fill outer border pixels with primary surface tone for clean mipmap borders
  const fallbackColor = new THREE.Color(blueprint.materials.primary.colorHex);
  const fbR = Math.round(fallbackColor.r * 255);
  const fbG = Math.round(fallbackColor.g * 255);
  const fbB = Math.round(fallbackColor.b * 255);
  for (let i = 0; i < total; i++) {
    if (!filled[i]) {
      const p4 = i * 4;
      dilated[p4] = fbR;
      dilated[p4 + 1] = fbG;
      dilated[p4 + 2] = fbB;
      dilated[p4 + 3] = 255;
    }
  }
  imgData.data.set(dilated);
  aCtx.putImageData(imgData, 0, 0);

  // Build Tangent-Space Multi-Scale Normal, Roughness, Metalness, and Crevice AO Maps
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = width;
  normalCanvas.height = height;
  const nCtx = normalCanvas.getContext('2d')!;
  const normalImg = nCtx.createImageData(width, height);
  const nData = normalImg.data;

  const roughnessCanvas = document.createElement('canvas');
  roughnessCanvas.width = width;
  roughnessCanvas.height = height;
  const rCtx = roughnessCanvas.getContext('2d')!;
  const roughImg = rCtx.createImageData(width, height);
  const rData = roughImg.data;

  const metalnessCanvas = document.createElement('canvas');
  metalnessCanvas.width = width;
  metalnessCanvas.height = height;
  const mCtx = metalnessCanvas.getContext('2d')!;
  const metalImg = mCtx.createImageData(width, height);
  const mData = metalImg.data;

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = width;
  aoCanvas.height = height;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(width, height);
  const aoData = aoImg.data;

  const baseStrength = detailPreset === 'high-relief' ? 4.4 : 3.05;
  const normalStrength = baseStrength * reliefMultiplier;

  const baseRoughMetal = blueprint.materials.primary.roughness;
  const baseRoughGrip = blueprint.materials.grip.roughness;
  const baseMetalUpper = THREE.MathUtils.clamp(blueprint.materials.primary.metalness, 0.1, 0.95);
  const baseMetalGrip = THREE.MathUtils.clamp(blueprint.materials.grip.metalness, 0.04, 0.45);

  const sampleLum = (x: number, y: number) =>
    luminance[
      Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))
    ];

  for (let y = 0; y < height; y++) {
    const vNorm = y / height; // 0 = upper slide/optic, 1 = lower grip/magwell
    const zoneBlend = THREE.MathUtils.smoothstep(vNorm, 0.36, 0.64);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p4 = i * 4;

      if (!alphaMask[i]) {
        nData[p4] = 128;
        nData[p4 + 1] = 128;
        nData[p4 + 2] = 255;
        nData[p4 + 3] = 255;

        const rByte = Math.round(THREE.MathUtils.clamp(baseRoughMetal, 0.15, 0.92) * 255);
        rData[p4] = rByte;
        rData[p4 + 1] = rByte;
        rData[p4 + 2] = rByte;
        rData[p4 + 3] = 255;

        const mByte = Math.round(baseMetalUpper * 255);
        mData[p4] = mByte;
        mData[p4 + 1] = mByte;
        mData[p4 + 2] = mByte;
        mData[p4 + 3] = 255;

        aoData[p4] = 255;
        aoData[p4 + 1] = 255;
        aoData[p4 + 2] = 255;
        aoData[p4 + 3] = 255;
        continue;
      }

      // Fine 3x3 Sobel gradient
      const tl = sampleLum(x - 1, y - 1);
      const tc = sampleLum(x, y - 1);
      const tr = sampleLum(x + 1, y - 1);
      const ml = sampleLum(x - 1, y);
      const mc = luminance[i];
      const mr = sampleLum(x + 1, y);
      const bl = sampleLum(x - 1, y + 1);
      const bc = sampleLum(x, y + 1);
      const br = sampleLum(x + 1, y + 1);

      const gxFine = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gyFine = bl + 2 * bc + br - (tl + 2 * tc + tr);

      // Broad 5x5 structural Sobel (+/- 2 px) for deeper slide step & bevel cues
      const gxBroad = sampleLum(x + 2, y) - sampleLum(x - 2, y);
      const gyBroad = sampleLum(x, y + 2) - sampleLum(x, y - 2);

      const gx = gxFine * 0.68 + gxBroad * 0.64;
      const gy = gyFine * 0.68 + gyBroad * 0.64;

      let nx = -gx * normalStrength;
      let ny = gy * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      const nzNorm = nz * invLen;

      nData[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[p4 + 2] = Math.round((nzNorm * 0.5 + 0.5) * 255);
      nData[p4 + 3] = 255;

      // Zone-calibrated Roughness
      const edgeEnergy = Math.min(1, Math.hypot(gxFine, gyFine) * 2.1);
      const zoneRough = THREE.MathUtils.lerp(baseRoughMetal, baseRoughGrip, zoneBlend);
      const roughVal = THREE.MathUtils.clamp(
        zoneRough + edgeEnergy * 0.14 + (0.45 - mc) * 0.12,
        0.16,
        0.94
      );
      const rByte = Math.round(roughVal * 255);
      rData[p4] = rByte;
      rData[p4 + 1] = rByte;
      rData[p4 + 2] = rByte;
      rData[p4 + 3] = 255;

      // Zone-calibrated Metalness (metallic upper slide/barrel vs dielectric polymer grip)
      const metalZone = THREE.MathUtils.lerp(baseMetalUpper, baseMetalGrip, zoneBlend);
      const metalVal = THREE.MathUtils.clamp(metalZone - edgeEnergy * 0.08 + (mc - 0.35) * 0.1, 0.04, 0.95);
      const mByte = Math.round(metalVal * 255);
      mData[p4] = mByte;
      mData[p4 + 1] = mByte;
      mData[p4 + 2] = mByte;
      mData[p4 + 3] = 255;

      // Local Crevice Ambient Occlusion
      const localAvgLum =
        (sampleLum(x - 3, y) + sampleLum(x + 3, y) + sampleLum(x, y - 3) + sampleLum(x, y + 3)) *
        0.25;
      const cavity = Math.max(0, localAvgLum - mc);
      const aoVal = THREE.MathUtils.clamp(1 - cavity * 2.4 - edgeEnergy * 0.16, 0.34, 1);
      const aoByte = Math.round(aoVal * 255);
      aoData[p4] = aoByte;
      aoData[p4 + 1] = aoByte;
      aoData[p4 + 2] = aoByte;
      aoData[p4 + 3] = 255;
    }
  }

  nCtx.putImageData(normalImg, 0, 0);
  rCtx.putImageData(roughImg, 0, 0);
  mCtx.putImageData(metalImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  return {
    width,
    height,
    alphaMask,
    luminance,
    albedoCanvas,
    normalCanvas,
    roughnessCanvas,
    metalnessCanvas,
    aoCanvas,
  };
}

/**
 * Computes a 2-pass Chamfer Euclidean Distance Transform on the binary silhouette grid.
 */
function computeDistanceTransform(solid: Uint8Array, cols: number, rows: number): Float32Array {
  const n = cols * rows;
  const dist = new Float32Array(n);
  const INF = 1e6;
  for (let i = 0; i < n; i++) {
    dist[i] = solid[i] ? INF : 0;
  }

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) d = Math.min(d, dist[i - cols] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - cols - 1] + 1.414);
      if (x < cols - 1 && y > 0) d = Math.min(d, dist[i - cols + 1] + 1.414);
      dist[i] = d;
    }
  }

  for (let y = rows - 1; y >= 0; y--) {
    for (let x = cols - 1; x >= 0; x--) {
      const i = y * cols + x;
      let d = dist[i];
      if (d === 0) continue;
      if (x < cols - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < rows - 1) d = Math.min(d, dist[i + cols] + 1);
      if (x < cols - 1 && y < rows - 1) d = Math.min(d, dist[i + cols + 1] + 1.414);
      if (x > 0 && y < rows - 1) d = Math.min(d, dist[i + cols - 1] + 1.414);
      dist[i] = d;
    }
  }

  return dist;
}

function sampleTopWidthProfile(profile: number[] | undefined, uNorm: number): number {
  if (!profile || profile.length === 0) return 1;
  if (profile.length === 1) return THREE.MathUtils.clamp(profile[0], 0.5, 1.3);
  const t = THREE.MathUtils.clamp(uNorm, 0, 1) * (profile.length - 1);
  const i0 = Math.floor(t);
  const i1 = Math.min(profile.length - 1, i0 + 1);
  const frac = t - i0;
  return THREE.MathUtils.clamp(THREE.MathUtils.lerp(profile[i0], profile[i1], frac), 0.5, 1.3);
}

/**
 * Builds a watertight, chamfered, distance-field sculpted 3D BufferGeometry shell.
 * When `dualSideGroups` is true, groups geometry into Material 0 (Front +Z & Rims)
 * and Material 1 (Back -Z) so opposite-side photographs map independently.
 */
function buildSculptedVolumeGeometry(params: {
  alphaMask: Uint8Array;
  luminance: Float32Array;
  reverseLuminance?: Float32Array;
  texWidth: number;
  texHeight: number;
  worldWidth: number;
  worldHeight: number;
  maxHalfDepth: number;
  reliefDepth: number;
  detailPreset: ImageTo3DDetailPreset;
  topWidthProfile?: number[];
  dualSideGroups: boolean;
  compactAsset?: boolean;
}): THREE.BufferGeometry {
  const {
    alphaMask,
    luminance,
    reverseLuminance,
    texWidth,
    texHeight,
    worldWidth,
    worldHeight,
    maxHalfDepth,
    reliefDepth,
    detailPreset,
    topWidthProfile,
    dualSideGroups,
    compactAsset,
  } = params;

  const cols = compactAsset ? 96 : detailPreset === 'high-relief' ? 210 : 180;
  const rows = Math.max(
    compactAsset ? 48 : 72,
    Math.min(compactAsset ? 96 : 180, Math.round(cols * (texHeight / texWidth)))
  );
  const cellSolid = new Uint8Array(cols * rows);
  const cellLumFront = new Float32Array(cols * rows);
  const cellLumBack = new Float32Array(cols * rows);

  for (let gy = 0; gy < rows; gy++) {
    const ty0 = Math.floor((gy / rows) * texHeight);
    const ty1 = Math.max(ty0 + 1, Math.floor(((gy + 1) / rows) * texHeight));
    for (let gx = 0; gx < cols; gx++) {
      const tx0 = Math.floor((gx / cols) * texWidth);
      const tx1 = Math.max(tx0 + 1, Math.floor(((gx + 1) / cols) * texWidth));
      let solidHits = 0;
      let totalHits = 0;
      let lumSumF = 0;
      let lumSumB = 0;
      for (let ty = ty0; ty < ty1; ty++) {
        const rowOff = ty * texWidth;
        for (let tx = tx0; tx < tx1; tx++) {
          const idx = rowOff + tx;
          if (alphaMask[idx] > 127) {
            solidHits++;
            lumSumF += luminance[idx];
            lumSumB += reverseLuminance ? reverseLuminance[idx] : luminance[idx];
          }
          totalHits++;
        }
      }
      const ci = gy * cols + gx;
      if (solidHits >= totalHits * 0.46) {
        cellSolid[ci] = 1;
        cellLumFront[ci] = solidHits > 0 ? lumSumF / solidHits : 0.4;
        cellLumBack[ci] = solidHits > 0 ? lumSumB / solidHits : 0.4;
      }
    }
  }

  const distGrid = computeDistanceTransform(cellSolid, cols, rows);

  const vCols = cols + 1;
  const vRows = rows + 1;
  const halfZFront = new Float32Array(vCols * vRows);
  const halfZBack = new Float32Array(vCols * vRows);
  const bevelSpan = Math.max(4.0, Math.min(cols, rows) * (0.078 + reliefDepth * 0.24));

  for (let vy = 0; vy < vRows; vy++) {
    const vNorm = vy / rows;
    const zoneScale = THREE.MathUtils.lerp(0.95, 1.07, THREE.MathUtils.smoothstep(vNorm, 0.35, 0.72));
    for (let vx = 0; vx < vCols; vx++) {
      const uNorm = vx / cols;
      const topProfileMult = sampleTopWidthProfile(topWidthProfile, uNorm);
      let dSum = 0;
      let lumSumF = 0;
      let lumSumB = 0;
      let cnt = 0;
      for (let oy = -1; oy <= 0; oy++) {
        const cy = vy + oy;
        if (cy < 0 || cy >= rows) continue;
        for (let ox = -1; ox <= 0; ox++) {
          const cx = vx + ox;
          if (cx < 0 || cx >= cols) continue;
          const ci = cy * cols + cx;
          if (cellSolid[ci]) {
            dSum += distGrid[ci];
            lumSumF += cellLumFront[ci];
            lumSumB += cellLumBack[ci];
            cnt++;
          }
        }
      }
      const vi = vy * vCols + vx;
      if (cnt === 0) {
        halfZFront[vi] = 0;
        halfZBack[vi] = 0;
        continue;
      }
      const avgDist = dSum / cnt;
      const avgLumF = lumSumF / cnt;
      const avgLumB = lumSumB / cnt;
      const bevelT = THREE.MathUtils.clamp(avgDist / bevelSpan, 0, 1);
      const bevelCurve = 0.27 + 0.73 * Math.pow(bevelT, 0.45);
      const reliefF = 1 + (avgLumF - 0.45) * reliefDepth * 0.6;
      const reliefB = 1 + (avgLumB - 0.45) * reliefDepth * 0.6;
      const baseThickness = maxHalfDepth * zoneScale * topProfileMult * bevelCurve;
      halfZFront[vi] = baseThickness * reliefF;
      halfZBack[vi] = baseThickness * reliefB;
    }
  }

  const smoothGrid = (grid: Float32Array): Float32Array => {
    let src: Float32Array = grid;
    let dst: Float32Array = new Float32Array(grid);
    for (let pass = 0; pass < 2; pass++) {
      for (let vy = 1; vy < vRows - 1; vy++) {
        for (let vx = 1; vx < vCols - 1; vx++) {
          const vi = vy * vCols + vx;
          if (src[vi] <= 0) continue;
          let sum = src[vi] * 2.2;
          let w = 2.2;
          const neighbors = [vi - 1, vi + 1, vi - vCols, vi + vCols];
          for (const ni of neighbors) {
            if (src[ni] > 0) {
              sum += src[ni];
              w += 1;
            }
          }
          dst[vi] = sum / w;
        }
      }
      const tmp = src;
      src = dst;
      dst = tmp;
    }
    return src;
  };

  const zF = smoothGrid(halfZFront);
  const zB = reverseLuminance ? smoothGrid(halfZBack) : zF;

  const positions: number[] = [];
  const uvs: number[] = [];

  const vxToWorldX = (vx: number) => (vx / cols - 0.5) * worldWidth;
  const vyToWorldY = (vy: number) => (0.5 - vy / rows) * worldHeight;
  const vxToU = (vx: number) => vx / cols;
  const vyToV = (vy: number) => 1 - vy / rows;

  const pushTri = (
    x0: number, y0: number, z0: number, u0: number, v0: number,
    x1: number, y1: number, z1: number, u1: number, v1: number,
    x2: number, y2: number, z2: number, u2: number, v2: number
  ) => {
    positions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    uvs.push(u0, v0, u1, v1, u2, v2);
  };

  // Pass 1: Front (+Z) face & watertight rim walls (Material Group 0)
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const ci = gy * cols + gx;
      if (!cellSolid[ci]) continue;

      const x0 = vxToWorldX(gx);
      const x1 = vxToWorldX(gx + 1);
      const y0 = vyToWorldY(gy);
      const y1 = vyToWorldY(gy + 1);

      const u0 = vxToU(gx);
      const u1 = vxToU(gx + 1);
      const v0 = vyToV(gy);
      const v1 = vyToV(gy + 1);

      const zTLf = zF[gy * vCols + gx];
      const zTRf = zF[gy * vCols + gx + 1];
      const zBLf = zF[(gy + 1) * vCols + gx];
      const zBRf = zF[(gy + 1) * vCols + gx + 1];

      const zTLb = zB[gy * vCols + gx];
      const zTRb = zB[gy * vCols + gx + 1];
      const zBLb = zB[(gy + 1) * vCols + gx];
      const zBRb = zB[(gy + 1) * vCols + gx + 1];

      // Front face (+Z, CCW outward)
      pushTri(x0, y0, zTLf, u0, v0, x0, y1, zBLf, u0, v1, x1, y1, zBRf, u1, v1);
      pushTri(x0, y0, zTLf, u0, v0, x1, y1, zBRf, u1, v1, x1, y0, zTRf, u1, v0);

      // Watertight stitched rim walls on perimeter & interior cut-outs
      if (gy === 0 || !cellSolid[(gy - 1) * cols + gx]) {
        pushTri(x0, y0, zTLf, u0, v0, x1, y0, zTRf, u1, v0, x1, y0, -zTRb, u1, v0);
        pushTri(x0, y0, zTLf, u0, v0, x1, y0, -zTRb, u1, v0, x0, y0, -zTLb, u0, v0);
      }
      if (gy === rows - 1 || !cellSolid[(gy + 1) * cols + gx]) {
        pushTri(x0, y1, -zBLb, u0, v1, x1, y1, -zBRb, u1, v1, x1, y1, zBRf, u1, v1);
        pushTri(x0, y1, -zBLb, u0, v1, x1, y1, zBRf, u1, v1, x0, y1, zBLf, u0, v1);
      }
      if (gx === 0 || !cellSolid[gy * cols + (gx - 1)]) {
        pushTri(x0, y0, -zTLb, u0, v0, x0, y1, -zBLb, u0, v1, x0, y1, zBLf, u0, v1);
        pushTri(x0, y0, -zTLb, u0, v0, x0, y1, zBLf, u0, v1, x0, y0, zTLf, u0, v0);
      }
      if (gx === cols - 1 || !cellSolid[gy * cols + (gx + 1)]) {
        pushTri(x1, y0, zTRf, u1, v0, x1, y1, zBRf, u1, v1, x1, y1, -zBRb, u1, v1);
        pushTri(x1, y0, zTRf, u1, v0, x1, y1, -zBRb, u1, v1, x1, y0, -zTRb, u1, v0);
      }
    }
  }

  const frontAndRimVertCount = positions.length / 3;

  // Pass 2: Back (-Z) face (Material Group 1 when independent reverse texture exists, else same group)
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const ci = gy * cols + gx;
      if (!cellSolid[ci]) continue;

      const x0 = vxToWorldX(gx);
      const x1 = vxToWorldX(gx + 1);
      const y0 = vyToWorldY(gy);
      const y1 = vyToWorldY(gy + 1);

      const u0 = vxToU(gx);
      const u1 = vxToU(gx + 1);
      const v0 = vyToV(gy);
      const v1 = vyToV(gy + 1);

      const zTLb = zB[gy * vCols + gx];
      const zTRb = zB[gy * vCols + gx + 1];
      const zBLb = zB[(gy + 1) * vCols + gx];
      const zBRb = zB[(gy + 1) * vCols + gx + 1];

      // Back face (-Z, CCW outward viewed from -Z)
      pushTri(x0, y0, -zTLb, u0, v0, x1, y1, -zBRb, u1, v1, x0, y1, -zBLb, u0, v1);
      pushTri(x0, y0, -zTLb, u0, v0, x1, y0, -zTRb, u1, v0, x1, y1, -zBRb, u1, v1);
    }
  }

  const backVertCount = positions.length / 3 - frontAndRimVertCount;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const uvAttr = new THREE.Float32BufferAttribute(uvs, 2);
  geo.setAttribute('uv', uvAttr);
  // Required by MeshPhysicalMaterial.aoMap
  geo.setAttribute('uv2', uvAttr);
  if (dualSideGroups) {
    geo.addGroup(0, frontAndRimVertCount, 0);
    geo.addGroup(frontAndRimVertCount, backVertCount, 1);
  }
  geo.computeVertexNormals();
  return geo;
}

function createZoneMaterial(zone: ImageTo3DMaterialZone): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(zone.colorHex),
    metalness: zone.metalness,
    roughness: zone.roughness,
    clearcoat: zone.clearcoat,
    clearcoatRoughness: Math.max(0.08, zone.roughness * 0.65),
    anisotropy: zone.anisotropy,
    envMapIntensity: 1.25,
  });
}

function createChamferedBoxGeometry(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(hw, hh) * 0.22;
  const bevel = Math.min(w, h, d) * 0.14;
  const innerD = Math.max(0.005, d - bevel * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerD,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

function buildPartMesh(
  part: ImageTo3DSculptedPart,
  worldWidth: number,
  worldHeight: number,
  worldDepth: number,
  materials: Record<ImageTo3DSculptedPart['materialZone'], THREE.MeshPhysicalMaterial>,
  boreMat: THREE.MeshStandardMaterial
): THREE.Object3D {
  const mat = materials[part.materialZone] ?? materials.secondary;
  const w = Math.max(0.024, part.dimensions[0] * worldWidth);
  const h = Math.max(0.018, part.dimensions[1] * worldWidth);
  const d = Math.max(0.024, Math.min(part.dimensions[2] * worldWidth, worldDepth * 1.15));

  const wrapper = new THREE.Group();
  wrapper.name = part.name;
  wrapper.position.set(
    part.position[0] * worldWidth,
    part.position[1] * worldHeight,
    part.position[2] * worldDepth
  );
  wrapper.rotation.set(
    THREE.MathUtils.degToRad(part.rotationDeg[0]),
    THREE.MathUtils.degToRad(part.rotationDeg[1]),
    THREE.MathUtils.degToRad(part.rotationDeg[2])
  );

  let geo: THREE.BufferGeometry;
  if (part.shape === 'cylinder') {
    const r = Math.max(0.015, Math.min(h, d) * 0.5);
    geo = new THREE.CylinderGeometry(r, r, w, 28);
    geo.rotateZ(Math.PI / 2);

    if (part.position[0] > 0.28) {
      const boreGeo = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 0.08, 20);
      boreGeo.rotateZ(Math.PI / 2);
      const boreMesh = new THREE.Mesh(boreGeo, boreMat);
      boreMesh.position.x = w * 0.47;
      wrapper.add(boreMesh);
    }
  } else if (part.shape === 'tube_ring') {
    const r = Math.max(0.02, Math.min(h, d) * 0.45);
    geo = new THREE.TorusGeometry(r, Math.max(0.008, r * 0.24), 14, 28);
    geo.rotateY(Math.PI / 2);
  } else {
    geo = createChamferedBoxGeometry(w, h, d);
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  wrapper.add(mesh);
  return wrapper;
}

function createPbrTextureSet(
  maps: PreparedMaps,
  aniso: number
): {
  albedoTex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
  roughnessTex: THREE.CanvasTexture;
  metalnessTex: THREE.CanvasTexture;
  aoTex: THREE.CanvasTexture;
} {
  const albedoTex = new THREE.CanvasTexture(maps.albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = aniso;
  albedoTex.needsUpdate = true;

  const normalTex = new THREE.CanvasTexture(maps.normalCanvas);
  normalTex.anisotropy = aniso;
  normalTex.needsUpdate = true;

  const roughnessTex = new THREE.CanvasTexture(maps.roughnessCanvas);
  roughnessTex.anisotropy = aniso;
  roughnessTex.needsUpdate = true;

  const metalnessTex = new THREE.CanvasTexture(maps.metalnessCanvas);
  metalnessTex.anisotropy = aniso;
  metalnessTex.needsUpdate = true;

  const aoTex = new THREE.CanvasTexture(maps.aoCanvas);
  aoTex.anisotropy = aniso;
  aoTex.needsUpdate = true;

  return { albedoTex, normalTex, roughnessTex, metalnessTex, aoTex };
}

export async function buildReconstructed3DModel(params: {
  imageDataUrl: string;
  viewImages?: ReconstructedViewImage[];
  blueprint: ImageTo3DBlueprint;
  detailPreset: ImageTo3DDetailPreset;
  reliefMultiplier?: number;
  maxAnisotropy?: number;
  compactAsset?: boolean;
}): Promise<BuiltReconstructedModel> {
  const {
    imageDataUrl,
    viewImages,
    blueprint,
    detailPreset,
    reliefMultiplier = 1,
    maxAnisotropy = 8,
    compactAsset = false,
  } = params;

  const clampedReliefMult = THREE.MathUtils.clamp(reliefMultiplier, 0.5, 1.8);
  const maxTex = compactAsset ? 384 : 832;
  const aniso = Math.min(maxAnisotropy, 8);

  const hasViews = Array.isArray(viewImages) && viewImages.length > 0;
  const primaryIdx =
    hasViews &&
    typeof blueprint.primaryViewIndex === 'number' &&
    blueprint.primaryViewIndex >= 0 &&
    blueprint.primaryViewIndex < viewImages.length
      ? blueprint.primaryViewIndex
      : 0;
  const primaryUrl = hasViews ? viewImages[primaryIdx].dataUrl : imageDataUrl;

  let reverseUrl: string | null = null;
  if (hasViews && viewImages.length > 1) {
    const revIdx = blueprint.reverseViewIndex;
    if (typeof revIdx === 'number' && revIdx >= 0 && revIdx < viewImages.length && revIdx !== primaryIdx) {
      reverseUrl = viewImages[revIdx].dataUrl;
    } else {
      const explicitOpp = viewImages.findIndex(
        (v, idx) => idx !== primaryIdx && v.viewAngle === 'opposite-side'
      );
      if (explicitOpp >= 0) {
        reverseUrl = viewImages[explicitOpp].dataUrl;
      }
    }
  }

  const primaryImg = await loadHtmlImage(primaryUrl);
  const maps = segmentAndPrepareMaps(primaryImg, {
    box: blueprint.boundingBoxNorm,
    facingDirection: blueprint.facingDirection,
    backgroundMode: blueprint.backgroundMode,
    blueprint,
    detailPreset,
    reliefMultiplier: clampedReliefMult,
    maxTex,
  });

  let reverseMaps: PreparedMaps | null = null;
  if (reverseUrl) {
    try {
      const reverseImg = await loadHtmlImage(reverseUrl);
      reverseMaps = segmentAndPrepareMaps(reverseImg, {
        box: blueprint.reverseBoundingBoxNorm ?? blueprint.boundingBoxNorm,
        facingDirection:
          blueprint.reverseFacingDirection ??
          (blueprint.facingDirection === 'left' ? 'right' : 'left'),
        backgroundMode: blueprint.reverseBackgroundMode ?? blueprint.backgroundMode,
        blueprint,
        detailPreset,
        reliefMultiplier: clampedReliefMult,
        maxTex,
        targetWidth: maps.width,
        targetHeight: maps.height,
        fallbackMask: maps.alphaMask,
      });
    } catch {
      reverseMaps = null;
    }
  }

  const aspect = maps.height / maps.width;
  const worldWidth = 2.62;
  const worldHeight = worldWidth * aspect;
  const maxHalfDepth = worldWidth * blueprint.thicknessRatio * 0.5;
  const worldDepth = maxHalfDepth * 2;

  const frontTextures = createPbrTextureSet(maps, aniso);
  const reverseTextures = reverseMaps ? createPbrTextureSet(reverseMaps, aniso) : null;

  const effectiveRelief = THREE.MathUtils.clamp(blueprint.reliefDepth * clampedReliefMult, 0.08, 0.34);

  const volumeGeo = buildSculptedVolumeGeometry({
    alphaMask: maps.alphaMask,
    luminance: maps.luminance,
    reverseLuminance: reverseMaps?.luminance,
    texWidth: maps.width,
    texHeight: maps.height,
    worldWidth,
    worldHeight,
    maxHalfDepth,
    reliefDepth: effectiveRelief,
    detailPreset,
    topWidthProfile: blueprint.topWidthProfile,
    dualSideGroups: Boolean(reverseTextures),
    compactAsset,
  });

  const normalAmp = (detailPreset === 'high-relief' ? 1.5 : 1.15) * clampedReliefMult;

  const createBodyMat = (texSet: ReturnType<typeof createPbrTextureSet>) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: texSet.albedoTex,
      normalMap: texSet.normalTex,
      normalScale: new THREE.Vector2(normalAmp, normalAmp),
      roughnessMap: texSet.roughnessTex,
      roughness: 1.0,
      metalnessMap: texSet.metalnessTex,
      metalness: 1.0,
      aoMap: texSet.aoTex,
      aoMapIntensity: 0.72,
      clearcoat: Math.max(0.16, blueprint.materials.primary.clearcoat * 0.72),
      clearcoatRoughness: 0.26,
      envMapIntensity: 1.32,
    });

  const volumeMat = createBodyMat(frontTextures);
  const reverseVolumeMat = reverseTextures ? createBodyMat(reverseTextures) : null;

  const root = new THREE.Group();
  root.name = `reconstructed-${blueprint.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  const volumeMesh = new THREE.Mesh(
    volumeGeo,
    reverseVolumeMat ? [volumeMat, reverseVolumeMat] : volumeMat
  );
  volumeMesh.name = 'photogrammetric-body';
  volumeMesh.castShadow = true;
  volumeMesh.receiveShadow = true;
  root.add(volumeMesh);

  const zoneMats = {
    primary: createZoneMaterial(blueprint.materials.primary),
    secondary: createZoneMaterial(blueprint.materials.secondary),
    grip: createZoneMaterial(blueprint.materials.grip),
    accent: createZoneMaterial(blueprint.materials.accent),
  };
  const boreMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.85,
    metalness: 0.25,
  });

  const partsGroup = new THREE.Group();
  partsGroup.name = 'gemini-sculpted-hardware';
  for (const part of blueprint.sculptedParts.slice(0, 10)) {
    if (part.dimensions[0] > 0.55 || part.dimensions[1] > 0.45) continue;
    const obj = buildPartMesh(part, worldWidth, worldHeight, worldDepth, zoneMats, boreMat);
    partsGroup.add(obj);
  }
  root.add(partsGroup);

  const box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.set(-center.x, -box.min.y + 0.36, -center.z);

  const xrayEdgesGroup = new THREE.Group();
  xrayEdgesGroup.name = 'reconstructed-xray-edges';
  xrayEdgesGroup.visible = false;
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x6366f1,
    transparent: true,
    opacity: 0.38,
  });
  const bodyEdges = new THREE.LineSegments(new THREE.EdgesGeometry(volumeGeo, 32), edgeMat);
  xrayEdgesGroup.add(bodyEdges);
  root.add(xrayEdgesGroup);

  let triangleCount = Math.round(volumeGeo.attributes.position.count / 3);
  partsGroup.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      const idx = child.geometry.index;
      triangleCount += idx
        ? Math.round(idx.count / 3)
        : Math.round(child.geometry.attributes.position.count / 3);
    }
  });

  const dispose = () => {
    frontTextures.albedoTex.dispose();
    frontTextures.normalTex.dispose();
    frontTextures.roughnessTex.dispose();
    frontTextures.metalnessTex.dispose();
    frontTextures.aoTex.dispose();
    if (reverseTextures) {
      reverseTextures.albedoTex.dispose();
      reverseTextures.normalTex.dispose();
      reverseTextures.roughnessTex.dispose();
      reverseTextures.metalnessTex.dispose();
      reverseTextures.aoTex.dispose();
    }
    volumeGeo.dispose();
    volumeMat.dispose();
    reverseVolumeMat?.dispose();
    Object.values(zoneMats).forEach((m) => m.dispose());
    boreMat.dispose();
    edgeMat.dispose();
    bodyEdges.geometry.dispose();
    partsGroup.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry) {
        child.geometry.dispose();
      }
    });
  };

  return {
    root,
    xrayEdgesGroup,
    albedoPreviewUrl: maps.albedoCanvas.toDataURL('image/png'),
    reverseAlbedoPreviewUrl: reverseMaps?.albedoCanvas.toDataURL('image/png'),
    normalPreviewUrl: maps.normalCanvas.toDataURL('image/png'),
    roughnessPreviewUrl: maps.roughnessCanvas.toDataURL('image/png'),
    metalnessPreviewUrl: maps.metalnessCanvas.toDataURL('image/png'),
    aoPreviewUrl: maps.aoCanvas.toDataURL('image/png'),
    triangleCount,
    fusedViewCount: hasViews ? viewImages.length : blueprint.viewCountAnalyzed ?? 1,
    hasDualSideTextures: Boolean(reverseMaps),
    dispose,
  };
}

/**
 * Exports a reconstructed Three.js model group to a binary .GLB file Blob.
 */
export function exportGroupToGlbBlob(group: THREE.Object3D): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    const exportRoot = new THREE.Group();
    group.children.forEach((child) => {
      if (child.name !== 'reconstructed-xray-edges') {
        exportRoot.add(child.clone(true));
      }
    });
    exporter.parse(
      exportRoot,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: 'model/gltf-binary' }));
        } else {
          const json = JSON.stringify(result);
          resolve(new Blob([json], { type: 'model/gltf+json' }));
        }
      },
      (error) => {
        reject(error instanceof Error ? error : new Error('GLB export failed.'));
      },
      { binary: true }
    );
  });
}

export async function exportGroupToGlbDataUrl(group: THREE.Object3D): Promise<string> {
  const blob = await exportGroupToGlbBlob(group);
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode .GLB binary as data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read exported .GLB blob.'));
    reader.readAsDataURL(blob);
  });
}
