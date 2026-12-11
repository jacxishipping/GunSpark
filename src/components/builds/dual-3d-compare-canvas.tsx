import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { usePreferencesStore } from '../../stores/preferences-store';
import type { SavedBuild } from '../../types/build';
import { StudioMaterialPool } from '../three/material-pool';
import { buildPlatformModel } from '../three/model-factory';
import {
  detectSoftwareWebGL,
  disposeObject3D,
  getQualityProfile,
  isWebGLAvailable,
} from '../three/webgl-utils';

interface Dual3DCompareCanvasProps {
  buildA: SavedBuild;
  buildB: SavedBuild;
}

type ComparePreset = 'iso' | 'side' | 'top' | 'front';

const PRESET_POSITIONS: Record<ComparePreset, [number, number, number]> = {
  iso: [3.2, 1.8, 4.1],
  side: [0.1, 0.25, 5.2],
  top: [0.1, 5.2, 0.35],
  front: [4.9, 0.55, 0.8],
};

function populateCompareScene(
  scene: THREE.Scene,
  envTexture: THREE.Texture,
  build: SavedBuild,
  materialPool: StudioMaterialPool
): THREE.Group {
  scene.background = new THREE.Color('#F4F6FA');
  scene.environment = envTexture;

  const hemi = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 0.85);
  scene.add(hemi);

  const key = new THREE.DirectionalLight('#FFFFFF', 2.0);
  key.position.set(4.5, 6.2, 5.0);
  scene.add(key);

  const rim = new THREE.DirectionalLight('#E0E7FF', 1.15);
  rim.position.set(-4.5, 3.0, -4.0);
  scene.add(rim);

  const grid = new THREE.GridHelper(12, 24, '#CBD5E1', '#E2E8F0');
  grid.position.y = -1.45;
  scene.add(grid);

  const built = buildPlatformModel({
    platformId: build.platformId,
    equipped: build.equipped,
    previewComponentId: null,
    materialPool,
  });

  materialPool.syncMaterials({
    globalFinish: build.globalFinish,
    slotFinishes: build.slotFinishes,
    visualMode: 'classic',
    selectedSlot: null,
    hoveredSlot: null,
    previewSlot: null,
  });

  const holder = new THREE.Group();
  holder.add(built.root);
  scene.add(holder);
  return holder;
}

export const Dual3DCompareCanvas: React.FC<Dual3DCompareCanvasProps> = ({ buildA, buildB }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [preset, setPreset] = useState<ComparePreset>('iso');
  const [webglError, setWebglError] = useState<string | null>(null);
  const renderQuality = usePreferencesStore((s) => s.renderQuality);

  const applyPreset = (next: ComparePreset) => {
    setPreset(next);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const [x, y, z] = PRESET_POSITIONS[next];
    cam.position.set(x, y, z);
    ctrl.target.set(0, 0.1, 0);
    ctrl.update();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!isWebGLAvailable()) {
      setWebglError('WebGL is unavailable for split-screen 3D comparison.');
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL();
    const quality = getQualityProfile(renderQuality, isSoftwareGl);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: isSoftwareGl ? 'default' : 'high-performance',
      });
    } catch {
      setWebglError('Could not initialize WebGL renderer for comparison.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setScissorTest(true);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();

    const poolA = new StudioMaterialPool();
    const poolB = new StudioMaterialPool();

    const sceneA = new THREE.Scene();
    const sceneB = new THREE.Scene();

    const holderA = populateCompareScene(sceneA, envRT.texture, buildA, poolA);
    const holderB = populateCompareScene(sceneB, envRT.texture, buildB, poolB);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    camera.position.set(...PRESET_POSITIONS.iso);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.6;
    controls.maxDistance = 10;
    controls.target.set(0, 0.1, 0);
    controls.update();
    controlsRef.current = controls;

    let width = Math.max(2, container.clientWidth);
    let height = Math.max(2, container.clientHeight);
    renderer.setSize(width, height, false);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      width = Math.max(2, container.clientWidth);
      height = Math.max(2, container.clientHeight);
      renderer.setSize(width, height, false);
    });
    resizeObserver.observe(container);

    const glCtx = renderer.getContext();
    let disposed = false;
    let frameId = 0;

    const afterDraw = (cb: () => void) => {
      if (glCtx instanceof WebGL2RenderingContext) {
        const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          glCtx.flush();
          const poll = () => {
            if (disposed) {
              glCtx.deleteSync(sync);
              return;
            }
            const status = glCtx.clientWaitSync(sync, 0, 0);
            if (status === glCtx.ALREADY_SIGNALED || status === glCtx.CONDITION_SATISFIED) {
              glCtx.deleteSync(sync);
              frameId = window.setTimeout(cb, 22);
            } else if (status === glCtx.TIMEOUT_EXPIRED) {
              frameId = window.setTimeout(poll, 8);
            } else {
              glCtx.deleteSync(sync);
              frameId = window.setTimeout(cb, 22);
            }
          };
          poll();
          return;
        }
      }
      frameId = window.setTimeout(cb, 28);
    };

    const renderLoop = () => {
      if (disposed) return;
      controls.update();

      const halfW = Math.max(1, Math.floor(width / 2));
      const rightW = Math.max(1, width - halfW);

      camera.aspect = halfW / Math.max(1, height);
      camera.updateProjectionMatrix();

      // Left half: Build A
      renderer.setViewport(0, 0, halfW, height);
      renderer.setScissor(0, 0, halfW, height);
      renderer.render(sceneA, camera);

      // Right half: Build B
      camera.aspect = rightW / Math.max(1, height);
      camera.updateProjectionMatrix();
      renderer.setViewport(halfW, 0, rightW, height);
      renderer.setScissor(halfW, 0, rightW, height);
      renderer.render(sceneB, camera);

      if (isSoftwareGl) {
        afterDraw(renderLoop);
      } else {
        frameId = requestAnimationFrame(renderLoop);
      }
    };

    renderLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeObject3D(holderA, poolA.getProtectedMaterialSet());
      disposeObject3D(holderB, poolB.getProtectedMaterialSet());
      poolA.dispose();
      poolB.dispose();
      envRT.dispose();
      renderer.dispose();
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [buildA, buildB, renderQuality]);

  if (webglError) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] text-xs text-[#64748B]">
        {webglError}
      </div>
    );
  }

  return (
    <div className="relative h-[320px] w-full overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F4F6FA]">
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Center split hairline */}
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#CBD5E1]" />

      {/* Left Build Label */}
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 shadow-xs">
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#6366F1]">
          Build A
        </span>
        <span className="block text-xs font-semibold text-[#111827]">{buildA.name}</span>
        <span className="block text-[10px] text-[#64748B]">
          {PLATFORMS[buildA.platformId].code}
        </span>
      </div>

      {/* Right Build Label */}
      <div className="pointer-events-none absolute top-3 right-3 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-right shadow-xs">
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#0F172A]">
          Build B
        </span>
        <span className="block text-xs font-semibold text-[#111827]">{buildB.name}</span>
        <span className="block text-[10px] text-[#64748B]">
          {PLATFORMS[buildB.platformId].code}
        </span>
      </div>

      {/* Bottom Synchronized Camera Controls */}
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-xs">
        {(['iso', 'side', 'top', 'front'] as ComparePreset[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => applyPreset(p)}
            className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium uppercase transition-colors ${
              preset === p
                ? 'bg-[#EEF2FF] text-[#4F46E5]'
                : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#111827]'
            }`}
          >
            {p}
          </button>
        ))}
        <span className="hidden border-l border-[#E5E7EB] pl-2 pr-1.5 text-[11px] text-[#94A3B8] sm:inline">
          Drag to orbit both in sync
        </span>
      </div>
    </div>
  );
};
