import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type {
  ImageTo3DBlueprint,
  ImageTo3DDetailPreset,
  ImageTo3DMaterialZone,
  ImageTo3DSculptedPart,
} from '../../types/image-to-3d';

export interface BuiltReconstructedModel {
  root: THREE.Group;
  xrayEdgesGroup: THREE.Group;
  albedoPreviewUrl: string;
  normalPreviewUrl: string;
  roughnessPreviewUrl: string;
  triangleCount: number;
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

/**
 * Flood-fills background from all four borders plus bright interior holes (e.g. trigger guard),
 * producing a crisp alpha mask and edge-color-dilated RGB buffer (zero white halo on 3D bevels).
 */
function segmentAndPrepareMaps(
  img: HTMLImageElement,
  blueprint: ImageTo3DBlueprint,
  detailPreset: ImageTo3DDetailPreset
): {
  width: number;
  height: number;
  alphaMask: Uint8Array;
  luminance: Float32Array;
  albedoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
} {
  const box = blueprint.boundingBoxNorm;
  const marginX = (box.xMax - box.xMin) * 0.04;
  const marginY = (box.yMax - box.yMin) * 0.04;
  const sx = Math.max(0, Math.floor((box.xMin - marginX) * img.naturalWidth));
  const sy = Math.max(0, Math.floor((box.yMin - marginY) * img.naturalHeight));
  const ex = Math.min(img.naturalWidth, Math.ceil((box.xMax + marginX) * img.naturalWidth));
  const ey = Math.min(img.naturalHeight, Math.ceil((box.yMax + marginY) * img.naturalHeight));
  const sw = Math.max(32, ex - sx);
  const sh = Math.max(32, ey - sy);

  const maxTex = 640;
  const scale = Math.min(maxTex / sw, maxTex / sh, 1.5);
  const width = Math.max(128, Math.round(sw * scale));
  const height = Math.max(96, Math.round(sh * scale));

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d', { willReadFrequently: true });
  if (!aCtx) {
    throw new Error('2D canvas unavailable for 3D texture synthesis.');
  }

  // Flip horizontally if subject faces left so +X is consistently forward in 3D Studio
  aCtx.save();
  if (blueprint.facingDirection === 'left') {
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

  // Adaptive threshold based on background complexity
  const baseThresh =
    blueprint.backgroundMode === 'light'
      ? 42
      : blueprint.backgroundMode === 'dark'
        ? 34
        : 32;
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

  // Interior background hole pass (e.g. hollow trigger guard opening on clean studio backdrops)
  if (blueprint.backgroundMode === 'light' || blueprint.backgroundMode === 'dark') {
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

  // Verify at least 12% foreground remained; otherwise keep tight non-transparent pixels
  let fgCount = 0;
  for (let i = 0; i < total; i++) {
    if (!isBg[i]) fgCount++;
  }
  if (fgCount < total * 0.08) {
    isBg.fill(0);
    for (let i = 0; i < total; i++) {
      if (px[i * 4 + 3] < 32) isBg[i] = 1;
    }
  }

  // Alpha mask (255 = solid foreground, 0 = transparent background)
  const alphaMask = new Uint8Array(total);
  const luminance = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p4 = i * 4;
    alphaMask[i] = isBg[i] ? 0 : 255;
    luminance[i] = (px[p4] * 0.299 + px[p4 + 1] * 0.587 + px[p4 + 2] * 0.114) / 255;
  }

  // Edge-color dilation (4 passes) so beveled/rim UV lookups never pick up white backdrop pixels
  const dilated = new Uint8ClampedArray(px);
  const filled = new Uint8Array(alphaMask);
  for (let pass = 0; pass < 4; pass++) {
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

  // Fill any remaining outer pixels with primary surface tone for clean mipmap borders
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

  // Build Tangent-Space Photometric Normal Map (Sobel 3x3 gradient on luminance)
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = width;
  normalCanvas.height = height;
  const nCtx = normalCanvas.getContext('2d');
  const normalImg = nCtx!.createImageData(width, height);
  const nData = normalImg.data;
  const normalStrength = detailPreset === 'high-relief' ? 4.2 : 2.85;

  // Build Roughness Map (zone calibrated + micro-texture variance)
  const roughnessCanvas = document.createElement('canvas');
  roughnessCanvas.width = width;
  roughnessCanvas.height = height;
  const rCtx = roughnessCanvas.getContext('2d');
  const roughImg = rCtx!.createImageData(width, height);
  const rData = roughImg.data;

  const baseRoughMetal = blueprint.materials.primary.roughness;
  const baseRoughGrip = blueprint.materials.grip.roughness;

  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    const vNorm = y / height; // 0 = top (slide/upper), 1 = bottom (grip/lower)
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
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
        continue;
      }

      const tl = luminance[ym * width + xm];
      const tc = luminance[ym * width + x];
      const tr = luminance[ym * width + xp];
      const ml = luminance[y * width + xm];
      const mc = luminance[i];
      const mr = luminance[y * width + xp];
      const bl = luminance[yp * width + xm];
      const bc = luminance[yp * width + x];
      const br = luminance[yp * width + xp];

      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);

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

      // Local roughness blends upper metallic zone -> lower grip zone + high-frequency micro-roughness
      const edgeEnergy = Math.min(1, Math.hypot(gx, gy) * 2.2);
      const zoneRough = THREE.MathUtils.lerp(
        baseRoughMetal,
        baseRoughGrip,
        THREE.MathUtils.smoothstep(vNorm, 0.36, 0.64)
      );
      // Darker matte areas & fine stipple grain get higher roughness; specular metal edges get crisper polish
      const roughVal = THREE.MathUtils.clamp(
        zoneRough + edgeEnergy * 0.16 + (0.45 - mc) * 0.12,
        0.16,
        0.94
      );
      const rByte = Math.round(roughVal * 255);
      rData[p4] = rByte;
      rData[p4 + 1] = rByte;
      rData[p4 + 2] = rByte;
      rData[p4 + 3] = 255;
    }
  }

  nCtx!.putImageData(normalImg, 0, 0);
  rCtx!.putImageData(roughImg, 0, 0);

  return {
    width,
    height,
    alphaMask,
    luminance,
    albedoCanvas,
    normalCanvas,
    roughnessCanvas,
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

  // Forward pass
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

  // Backward pass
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

/**
 * Builds a watertight, chamfered, distance-field sculpted 3D BufferGeometry shell
 * directly from the segmented silhouette + photometric relief heightfield.
 */
function buildSculptedVolumeGeometry(params: {
  alphaMask: Uint8Array;
  luminance: Float32Array;
  texWidth: number;
  texHeight: number;
  worldWidth: number;
  worldHeight: number;
  maxHalfDepth: number;
  reliefDepth: number;
}): THREE.BufferGeometry {
  const {
    alphaMask,
    luminance,
    texWidth,
    texHeight,
    worldWidth,
    worldHeight,
    maxHalfDepth,
    reliefDepth,
  } = params;

  const cols = 144;
  const rows = Math.max(64, Math.min(136, Math.round(cols * (texHeight / texWidth))));
  const cellSolid = new Uint8Array(cols * rows);
  const cellLum = new Float32Array(cols * rows);

  // Sample each grid cell from the alpha mask (area majority vote for crisp clean boundaries)
  for (let gy = 0; gy < rows; gy++) {
    const ty0 = Math.floor((gy / rows) * texHeight);
    const ty1 = Math.max(ty0 + 1, Math.floor(((gy + 1) / rows) * texHeight));
    for (let gx = 0; gx < cols; gx++) {
      const tx0 = Math.floor((gx / cols) * texWidth);
      const tx1 = Math.max(tx0 + 1, Math.floor(((gx + 1) / cols) * texWidth));
      let solidHits = 0;
      let totalHits = 0;
      let lumSum = 0;
      for (let ty = ty0; ty < ty1; ty++) {
        const rowOff = ty * texWidth;
        for (let tx = tx0; tx < tx1; tx++) {
          const idx = rowOff + tx;
          if (alphaMask[idx] > 127) {
            solidHits++;
            lumSum += luminance[idx];
          }
          totalHits++;
        }
      }
      const ci = gy * cols + gx;
      if (solidHits >= totalHits * 0.48) {
        cellSolid[ci] = 1;
        cellLum[ci] = solidHits > 0 ? lumSum / solidHits : 0.4;
      }
    }
  }

  // Distance field for chamfered 3D volume bevels
  const distGrid = computeDistanceTransform(cellSolid, cols, rows);

  // Compute smooth half-Z at grid vertices (cols+1 x rows+1)
  const vCols = cols + 1;
  const vRows = rows + 1;
  const halfZGrid = new Float32Array(vCols * vRows);
  const bevelSpan = Math.max(3.5, Math.min(cols, rows) * (0.075 + reliefDepth * 0.25));

  for (let vy = 0; vy < vRows; vy++) {
    const vNorm = vy / rows;
    // Subtle ergonomic profile: crisp flat-chamfered slide above, gently fuller rounded grip below
    const zoneScale = THREE.MathUtils.lerp(0.96, 1.06, THREE.MathUtils.smoothstep(vNorm, 0.35, 0.72));
    for (let vx = 0; vx < vCols; vx++) {
      let dSum = 0;
      let lumSum = 0;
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
            lumSum += cellLum[ci];
            cnt++;
          }
        }
      }
      const vi = vy * vCols + vx;
      if (cnt === 0) {
        halfZGrid[vi] = 0;
        continue;
      }
      const avgDist = dSum / cnt;
      const avgLum = lumSum / cnt;
      const bevelT = THREE.MathUtils.clamp(avgDist / bevelSpan, 0, 1);
      // Super-elliptical machined bevel curve (retains substantial thickness near edge so rim isn't knife-thin)
      const bevelCurve = 0.28 + 0.72 * Math.pow(bevelT, 0.5);
      // Subtle photometric relief sculpting so serrations, pins, and contours have true physical depth
      const reliefMod = 1 + (avgLum - 0.45) * reliefDepth * 0.55;
      halfZGrid[vi] = maxHalfDepth * zoneScale * bevelCurve * reliefMod;
    }
  }

  // Smooth the halfZ field slightly (1-pass box blur on interior vertices) to eliminate stair-stepping
  const smoothedZ = new Float32Array(halfZGrid);
  for (let vy = 1; vy < vRows - 1; vy++) {
    for (let vx = 1; vx < vCols - 1; vx++) {
      const vi = vy * vCols + vx;
      if (halfZGrid[vi] <= 0) continue;
      let sum = halfZGrid[vi] * 2;
      let w = 2;
      const neighbors = [vi - 1, vi + 1, vi - vCols, vi + vCols];
      for (const ni of neighbors) {
        if (halfZGrid[ni] > 0) {
          sum += halfZGrid[ni];
          w += 1;
        }
      }
      smoothedZ[vi] = sum / w;
    }
  }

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

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const ci = gy * cols + gx;
      if (!cellSolid[ci]) continue;

      const x0 = vxToWorldX(gx);
      const x1 = vxToWorldX(gx + 1);
      const y0 = vyToWorldY(gy); // top edge (larger Y)
      const y1 = vyToWorldY(gy + 1); // bottom edge (smaller Y)

      const u0 = vxToU(gx);
      const u1 = vxToU(gx + 1);
      const v0 = vyToV(gy);
      const v1 = vyToV(gy + 1);

      const zTL = smoothedZ[gy * vCols + gx];
      const zTR = smoothedZ[gy * vCols + gx + 1];
      const zBL = smoothedZ[(gy + 1) * vCols + gx];
      const zBR = smoothedZ[(gy + 1) * vCols + gx + 1];

      // Front face (+Z, CCW outward)
      pushTri(x0, y0, zTL, u0, v0, x0, y1, zBL, u0, v1, x1, y1, zBR, u1, v1);
      pushTri(x0, y0, zTL, u0, v0, x1, y1, zBR, u1, v1, x1, y0, zTR, u1, v0);

      // Back face (-Z, CCW outward viewed from -Z)
      pushTri(x0, y0, -zTL, u0, v0, x1, y1, -zBR, u1, v1, x0, y1, -zBL, u0, v1);
      pushTri(x0, y0, -zTL, u0, v0, x1, y0, -zTR, u1, v0, x1, y1, -zBR, u1, v1);

      // Watertight stitched rim walls on any boundary edge (outer perimeter & interior holes)
      // Top rim (+Y outward)
      if (gy === 0 || !cellSolid[(gy - 1) * cols + gx]) {
        pushTri(x0, y0, zTL, u0, v0, x1, y0, zTR, u1, v0, x1, y0, -zTR, u1, v0);
        pushTri(x0, y0, zTL, u0, v0, x1, y0, -zTR, u1, v0, x0, y0, -zTL, u0, v0);
      }
      // Bottom rim (-Y outward)
      if (gy === rows - 1 || !cellSolid[(gy + 1) * cols + gx]) {
        pushTri(x0, y1, -zBL, u0, v1, x1, y1, -zBR, u1, v1, x1, y1, zBR, u1, v1);
        pushTri(x0, y1, -zBL, u0, v1, x1, y1, zBR, u1, v1, x0, y1, zBL, u0, v1);
      }
      // Left rim (-X outward)
      if (gx === 0 || !cellSolid[gy * cols + (gx - 1)]) {
        pushTri(x0, y0, -zTL, u0, v0, x0, y1, -zBL, u0, v1, x0, y1, zBL, u0, v1);
        pushTri(x0, y0, -zTL, u0, v0, x0, y1, zBL, u0, v1, x0, y0, zTL, u0, v0);
      }
      // Right rim (+X outward)
      if (gx === cols - 1 || !cellSolid[gy * cols + (gx + 1)]) {
        pushTri(x1, y0, zTR, u1, v0, x1, y1, zBR, u1, v1, x1, y1, -zBR, u1, v1);
        pushTri(x1, y0, zTR, u1, v0, x1, y1, -zBR, u1, v1, x1, y0, -zTR, u1, v0);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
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

function buildPartMesh(
  part: ImageTo3DSculptedPart,
  worldWidth: number,
  worldHeight: number,
  worldDepth: number,
  materials: Record<ImageTo3DSculptedPart['materialZone'], THREE.MeshPhysicalMaterial>
): THREE.Mesh {
  const mat = materials[part.materialZone] ?? materials.secondary;
  const w = Math.max(0.025, part.dimensions[0] * worldWidth);
  const h = Math.max(0.02, part.dimensions[1] * worldWidth);
  const d = Math.max(0.025, Math.min(part.dimensions[2] * worldWidth, worldDepth * 1.15));

  let geo: THREE.BufferGeometry;
  if (part.shape === 'cylinder') {
    const r = Math.max(0.015, Math.min(h, d) * 0.5);
    geo = new THREE.CylinderGeometry(r, r, w, 24);
    geo.rotateZ(Math.PI / 2);
  } else if (part.shape === 'tube_ring') {
    const r = Math.max(0.02, Math.min(h, d) * 0.45);
    geo = new THREE.TorusGeometry(r, Math.max(0.008, r * 0.24), 12, 24);
    geo.rotateY(Math.PI / 2);
  } else if (part.shape === 'optic_hood') {
    geo = new THREE.BoxGeometry(w, h, d);
  } else {
    // Chamfered box or sight blade
    geo = new THREE.BoxGeometry(w, h, d);
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = part.name;
  mesh.position.set(
    part.position[0] * worldWidth,
    part.position[1] * worldHeight,
    part.position[2] * worldDepth
  );
  mesh.rotation.set(
    THREE.MathUtils.degToRad(part.rotationDeg[0]),
    THREE.MathUtils.degToRad(part.rotationDeg[1]),
    THREE.MathUtils.degToRad(part.rotationDeg[2])
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export async function buildReconstructed3DModel(params: {
  imageDataUrl: string;
  blueprint: ImageTo3DBlueprint;
  detailPreset: ImageTo3DDetailPreset;
  maxAnisotropy?: number;
}): Promise<BuiltReconstructedModel> {
  const { imageDataUrl, blueprint, detailPreset, maxAnisotropy = 8 } = params;
  const img = await loadHtmlImage(imageDataUrl);
  const maps = segmentAndPrepareMaps(img, blueprint, detailPreset);

  const aspect = maps.height / maps.width;
  const worldWidth = 2.62;
  const worldHeight = worldWidth * aspect;
  const maxHalfDepth = (worldWidth * blueprint.thicknessRatio) * 0.5;
  const worldDepth = maxHalfDepth * 2;

  const albedoTex = new THREE.CanvasTexture(maps.albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = Math.min(maxAnisotropy, 8);
  albedoTex.needsUpdate = true;

  const normalTex = new THREE.CanvasTexture(maps.normalCanvas);
  normalTex.anisotropy = Math.min(maxAnisotropy, 8);
  normalTex.needsUpdate = true;

  const roughnessTex = new THREE.CanvasTexture(maps.roughnessCanvas);
  roughnessTex.anisotropy = Math.min(maxAnisotropy, 8);
  roughnessTex.needsUpdate = true;

  const volumeGeo = buildSculptedVolumeGeometry({
    alphaMask: maps.alphaMask,
    luminance: maps.luminance,
    texWidth: maps.width,
    texHeight: maps.height,
    worldWidth,
    worldHeight,
    maxHalfDepth,
    reliefDepth: blueprint.reliefDepth,
  });

  // Balanced PBR surface material combining real photo albedo + photometric normal & roughness maps
  const blendedMetalness = THREE.MathUtils.clamp(
    blueprint.materials.primary.metalness * 0.52 + blueprint.materials.grip.metalness * 0.18,
    0.15,
    0.68
  );

  const volumeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#FFFFFF'),
    map: albedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(
      detailPreset === 'high-relief' ? 1.45 : 1.1,
      detailPreset === 'high-relief' ? 1.45 : 1.1
    ),
    roughnessMap: roughnessTex,
    roughness: 1.0,
    metalness: blendedMetalness,
    clearcoat: Math.max(0.16, blueprint.materials.primary.clearcoat * 0.7),
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.25,
  });

  const root = new THREE.Group();
  root.name = `reconstructed-${blueprint.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  const volumeMesh = new THREE.Mesh(volumeGeo, volumeMat);
  volumeMesh.name = 'photogrammetric-body';
  volumeMesh.castShadow = true;
  volumeMesh.receiveShadow = true;
  root.add(volumeMesh);

  // Add subtle 3D physical hardware accents from Gemini blueprint (sights, barrel bore, frame pins, optic)
  const zoneMats = {
    primary: createZoneMaterial(blueprint.materials.primary),
    secondary: createZoneMaterial(blueprint.materials.secondary),
    grip: createZoneMaterial(blueprint.materials.grip),
    accent: createZoneMaterial(blueprint.materials.accent),
  };

  const partsGroup = new THREE.Group();
  partsGroup.name = 'gemini-sculpted-hardware';
  for (const part of blueprint.sculptedParts.slice(0, 10)) {
    // Only add compact hardware accents that enrich silhouette without obscuring photo markings
    if (part.dimensions[0] > 0.55 || part.dimensions[1] > 0.45) continue;
    const mesh = buildPartMesh(part, worldWidth, worldHeight, worldDepth, zoneMats);
    partsGroup.add(mesh);
  }
  root.add(partsGroup);

  // Center and ground cleanly above Studio floor (y = 0.36)
  const box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.set(-center.x, -box.min.y + 0.36, -center.z);

  // Subtle CAD wireframe edge overlay for Studio X-Ray inspection mode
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
    albedoTex.dispose();
    normalTex.dispose();
    roughnessTex.dispose();
    volumeGeo.dispose();
    volumeMat.dispose();
    Object.values(zoneMats).forEach((m) => m.dispose());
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
    normalPreviewUrl: maps.normalCanvas.toDataURL('image/png'),
    roughnessPreviewUrl: maps.roughnessCanvas.toDataURL('image/png'),
    triangleCount,
    dispose,
  };
}

/**
 * Exports a reconstructed Three.js model group to a binary .GLB file Blob.
 */
export function exportGroupToGlbBlob(group: THREE.Object3D): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    // Clone without xrayEdgesGroup so exported GLB is clean solid PBR geometry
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
