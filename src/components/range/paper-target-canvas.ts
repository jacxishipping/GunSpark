import * as THREE from 'three';
import type { PaperHitPoint } from '../../types/simulation';

export const PAPER_TARGET_SIZE_MM = 420; // 420mm x 420mm virtual paper sheet

export function evaluatePaperHit(u: number, v: number): {
  mmX: number;
  mmY: number;
  ringScore: number;
} {
  // UV origin is bottom-left (0,0) to top-right (1,1)
  const dx = (u - 0.5) * PAPER_TARGET_SIZE_MM;
  const dy = (v - 0.5) * PAPER_TARGET_SIZE_MM;
  const radiusMm = Math.hypot(dx, dy);

  let ringScore = 5;
  if (radiusMm <= 26) ringScore = 10;
  else if (radiusMm <= 56) ringScore = 9;
  else if (radiusMm <= 92) ringScore = 8;
  else if (radiusMm <= 130) ringScore = 7;
  else if (radiusMm <= 172) ringScore = 6;

  return {
    mmX: Number(dx.toFixed(1)),
    mmY: Number(dy.toFixed(1)),
    ringScore,
  };
}

function seededRand(seed: number): () => number {
  let s = Math.floor(seed * 2147483647) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function drawPaperTarget(
  ctx: CanvasRenderingContext2D,
  size: number,
  hits: PaperHitPoint[],
  latestTearProgress = 1
): void {
  const cx = size / 2;
  const cy = size / 2;

  // Crisp matte archival paper stock
  ctx.fillStyle = '#FCFDFE';
  ctx.fillRect(0, 0, size, size);

  // Subtle registration border
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = Math.max(2, size * 0.008);
  ctx.strokeRect(size * 0.03, size * 0.03, size * 0.94, size * 0.94);

  // Concentric scoring rings (6 through 10)
  const rings: Array<{ mm: number; label: string; fill?: string; stroke: string }> = [
    { mm: 172, label: '6', stroke: '#CBD5E1' },
    { mm: 130, label: '7', stroke: '#94A3B8' },
    { mm: 92, label: '8', fill: '#F1F5F9', stroke: '#64748B' },
    { mm: 56, label: '9', fill: '#E2E8F0', stroke: '#334155' },
    { mm: 26, label: '10', fill: '#6366F1', stroke: '#4F46E5' },
  ];

  const pxPerMm = size / PAPER_TARGET_SIZE_MM;

  for (const r of rings) {
    const rad = r.mm * pxPerMm;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    if (r.fill) {
      ctx.fillStyle = r.fill;
      ctx.fill();
    }
    ctx.strokeStyle = r.stroke;
    ctx.lineWidth = Math.max(1.2, size * 0.0035);
    ctx.stroke();

    if (r.label !== '10') {
      ctx.fillStyle = '#64748B';
      ctx.font = `600 ${Math.round(size * 0.032)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.label, cx, cy - rad + size * 0.036);
    }
  }

  // Center X-ring hairline
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(1, size * 0.0025);
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.02, cy);
  ctx.lineTo(cx + size * 0.02, cy);
  ctx.moveTo(cx, cy - size * 0.02);
  ctx.lineTo(cx, cy + size * 0.02);
  ctx.stroke();

  // Plot virtual impact marks with procedural radial paper tears & curled paper flaps
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const x = h.u * size;
    const y = (1 - h.v) * size;
    const isLatest = i === hits.length - 1;
    const rawT = isLatest ? Math.max(0.08, Math.min(1, latestTearProgress)) : 1;
    // Smooth cubic ease-out so tear rips open briskly and settles
    const easeT = 1 - Math.pow(1 - rawT, 3);

    const rand = seededRand((h.u * 7919 + h.v * 6271 + (i + 1) * 131) % 99991);
    const coreR = size * 0.0115 * (0.55 + 0.45 * easeT);
    const rayCount = 7;

    // 1. Subtle charcoal wipe halo around the puncture
    const haloGrad = ctx.createRadialGradient(x, y, coreR * 0.7, x, y, coreR * 2.15);
    haloGrad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
    haloGrad.addColorStop(0.55, 'rgba(51, 65, 85, 0.14)');
    haloGrad.addColorStop(1, 'rgba(51, 65, 85, 0)');
    ctx.beginPath();
    ctx.arc(x, y, coreR * 2.15, 0, Math.PI * 2);
    ctx.fillStyle = haloGrad;
    ctx.fill();

    // 2. Jagged radial tear slits + curled paper flaps
    const angles: number[] = [];
    const tearLens: number[] = [];
    for (let r = 0; r < rayCount; r++) {
      const baseAngle = (r / rayCount) * Math.PI * 2 + (rand() - 0.5) * 0.48;
      const len = coreR * (1.45 + rand() * 1.45) * easeT;
      angles.push(baseAngle);
      tearLens.push(len);

      // Torn white-edged curled paper flap beside slit
      const flapAngle = baseAngle + 0.24;
      const flapLen = len * 0.82;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(baseAngle) * coreR * 0.85, y + Math.sin(baseAngle) * coreR * 0.85);
      ctx.lineTo(x + Math.cos(baseAngle) * len, y + Math.sin(baseAngle) * len);
      ctx.lineTo(x + Math.cos(flapAngle) * flapLen, y + Math.sin(flapAngle) * flapLen);
      ctx.closePath();
      ctx.fillStyle = h.ringScore === 10 ? '#E0E7FF' : '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
      ctx.lineWidth = Math.max(0.7, size * 0.0018);
      ctx.stroke();

      // Sharp dark radial tear fissure
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(baseAngle) * coreR * 0.65, y + Math.sin(baseAngle) * coreR * 0.65);
      ctx.lineTo(x + Math.cos(baseAngle) * len, y + Math.sin(baseAngle) * len);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = Math.max(0.9, size * 0.0024);
      ctx.stroke();
    }

    // 3. Irregular torn puncture cavity
    ctx.beginPath();
    for (let r = 0; r < rayCount; r++) {
      const a = angles[r];
      const jaggedR = coreR * (0.82 + rand() * 0.42);
      const px = x + Math.cos(a) * jaggedR;
      const py = y + Math.sin(a) * jaggedR;
      if (r === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#0F172A';
    ctx.fill();

    // Subtle crisp indigo indicator halo on the most recent hit
    if (isLatest) {
      ctx.beginPath();
      ctx.arc(x, y, coreR * (1.28 + (1 - easeT) * 0.8), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(79, 70, 229, ${(0.75 * (1 - rawT * 0.35)).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.2, size * 0.0035);
      ctx.stroke();
    }
  }
}

export function createPaperTargetTexture(maxAnisotropy = 4): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  drawPaperTarget(ctx, 512, []);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, maxAnisotropy);
  texture.needsUpdate = true;

  return { canvas, ctx, texture };
}
