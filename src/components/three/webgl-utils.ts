import * as THREE from 'three';
import type { RenderQuality } from '../../types/simulation';

let cachedSoftwareGl: boolean | null = null;

export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = true;
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function getQualityProfile(quality: RenderQuality, isSoftwareGl: boolean) {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (isSoftwareGl) {
    return {
      pixelRatio: 1,
      antialias: false,
      shadows: false,
      shadowMapSize: 512,
      useRectAreaLight: false,
    };
  }
  switch (quality) {
    case 'low':
      return {
        pixelRatio: Math.min(dpr, 1),
        antialias: false,
        shadows: false,
        shadowMapSize: 512,
        useRectAreaLight: false,
      };
    case 'medium':
      return {
        pixelRatio: Math.min(dpr, 1.5),
        antialias: true,
        shadows: true,
        shadowMapSize: 1024,
        useRectAreaLight: false,
      };
    case 'ultra':
      return {
        pixelRatio: Math.min(dpr, 2),
        antialias: true,
        shadows: true,
        shadowMapSize: 2048,
        useRectAreaLight: true,
      };
    case 'high':
    default:
      return {
        pixelRatio: Math.min(dpr, 2),
        antialias: true,
        shadows: true,
        shadowMapSize: 1536,
        useRectAreaLight: true,
      };
  }
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  grad.addColorStop(0.45, 'rgba(15, 23, 42, 0.13)');
  grad.addColorStop(0.78, 'rgba(15, 23, 42, 0.03)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBrushedMetalBumpTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const width = 256;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal CNC micro-brushing streaks
  for (let y = 0; y < height; y++) {
    const shade = 116 + Math.floor(((Math.sin(y * 1.7) + Math.cos(y * 3.1)) * 0.5 + 0.5) * 24);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, width, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createGripStippleBumpTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);

  // Crisp micro-diamond grip pattern
  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const offset = (y / step) % 2 === 0 ? 0 : step / 2;
      ctx.fillStyle = '#c8c8c8';
      ctx.beginPath();
      ctx.moveTo(x + offset, y + 1);
      ctx.lineTo(x + offset + 3, y + 4);
      ctx.lineTo(x + offset, y + 7);
      ctx.lineTo(x + offset - 3, y + 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function disposeObject3D(root: THREE.Object3D, skipMaterials?: Set<THREE.Material>): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (obj.geometry) {
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && (!skipMaterials || !skipMaterials.has(m))) {
          m.dispose();
        }
      }
    }
  });
}
