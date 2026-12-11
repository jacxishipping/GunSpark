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

export function drawPaperTarget(
  ctx: CanvasRenderingContext2D,
  size: number,
  hits: PaperHitPoint[]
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

  // Plot virtual impact marks
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const x = h.u * size;
    const y = (1 - h.v) * size;
    const isLatest = i === hits.length - 1;

    // Outer paper tear ring
    ctx.beginPath();
    ctx.arc(x, y, size * 0.015, 0, Math.PI * 2);
    ctx.fillStyle = isLatest ? '#4F46E5' : '#111827';
    ctx.fill();

    // Inner puncture core
    ctx.beginPath();
    ctx.arc(x, y, size * 0.007, 0, Math.PI * 2);
    ctx.fillStyle = isLatest ? '#EEF2FF' : '#475569';
    ctx.fill();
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
