import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PLATFORMS } from '../../lib/catalog/platforms';
import type { GeometryVariant, SlotCategory } from '../../types/component';
import type { FinishId, PlatformId } from '../../types/platform';
import { StudioMaterialPool } from './material-pool';
import { buildPlatformModel, getSlotFocusOffset, type BuiltPlatformModel } from './model-factory';
import {
  detectSoftwareWebGL,
  disposeObject3D,
  getQualityProfile,
  isWebGLAvailable,
} from './webgl-utils';

export interface Mini3DBuildPreviewProps {
  platformId: PlatformId;
  equipped: Record<SlotCategory, string | null>;
  globalFinish: FinishId;
  slotFinishes?: Partial<Record<SlotCategory, FinishId>>;
  variantOverrides?: Partial<Record<SlotCategory, GeometryVariant>>;
  highlightSlot?: SlotCategory | null;
  caption?: string;
  className?: string;
}

export const Mini3DBuildPreview: React.FC<Mini3DBuildPreviewProps> = ({
  platformId,
  equipped,
  globalFinish,
  slotFinishes = {},
  variantOverrides,
  highlightSlot = null,
  caption,
  className = 'h-48 w-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    materialPool: StudioMaterialPool;
    modelHolder: THREE.Group;
    currentModel: BuiltPlatformModel | null;
    requestRender: () => void;
  } | null>(null);

  // Initialize lightweight WebGL preview once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!isWebGLAvailable()) {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL();
    const quality = getQualityProfile('medium', isSoftwareGl);
    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 160);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F1F5F9');

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(2.55, 1.75, 3.1);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(quality.pixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = false;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.cursor = 'grab';
    container.innerHTML = '';
    container.appendChild(canvas);

    // PMREM studio environment for crisp PBR metallic reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.9);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(3.5, 5.2, 4.0);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xe0e7ff, 1.0);
    rim.position.set(-4.0, 2.5, -3.0);
    scene.add(rim);

    const materialPool = new StudioMaterialPool(Math.min(renderer.capabilities.getMaxAnisotropy(), 4));
    const modelHolder = new THREE.Group();
    scene.add(modelHolder);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0.05, 1.05, 0);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.5;
    controls.maxDistance = 6.2;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 1.4;
    controls.update();

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 65);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const moved = controls.update();
        renderer.render(scene, camera);
        const keepGoing = !isSoftwareGl && (moved || controls.autoRotate);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || keepGoing)) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
    });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 160);
      const h = Math.max(Math.floor(entry.contentRect.height), 120);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObserver.observe(container);

    engineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      materialPool,
      modelHolder,
      currentModel: null,
      requestRender,
    };

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      if (engineRef.current?.currentModel) {
        disposeObject3D(
          engineRef.current.currentModel.root,
          materialPool.getProtectedMaterialSet()
        );
      }
      materialPool.dispose();
      envRT.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, []);

  // Rebuild geometry & sync materials whenever props change
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    if (eng.currentModel) {
      eng.modelHolder.remove(eng.currentModel.root);
      disposeObject3D(eng.currentModel.root, eng.materialPool.getProtectedMaterialSet());
      eng.currentModel = null;
    }

    const built = buildPlatformModel({
      platformId,
      equipped,
      previewComponentId: null,
      materialPool: eng.materialPool,
      variantOverrides,
    });
    if (built.mechanics.weaponLightBeam) {
      built.mechanics.weaponLightBeam.visible = false;
    }
    eng.modelHolder.add(built.root);
    eng.currentModel = built;

    eng.materialPool.syncMaterials({
      globalFinish,
      slotFinishes,
      visualMode: 'classic',
      selectedSlot: highlightSlot,
      hoveredSlot: null,
      previewSlot: null,
    });

    if (highlightSlot) {
      const focus = getSlotFocusOffset(highlightSlot);
      eng.camera.position.set(focus.offset[0] * 1.15, focus.offset[1] * 1.05, focus.offset[2] * 1.15);
      eng.controls.target.set(...focus.target);
    } else {
      eng.camera.position.set(2.55, 1.75, 3.1);
      eng.controls.target.set(0.05, 1.05, 0);
    }
    eng.controls.update();
    eng.requestRender();
  }, [platformId, equipped, globalFinish, slotFinishes, variantOverrides, highlightSlot]);

  if (webglUnavailable) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-4 text-center text-xs text-[#64748B] ${className}`}
      >
        3D preview unavailable ({PLATFORMS[platformId].code})
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" aria-label="Interactive 3D Model Preview" />
      <div className="pointer-events-none absolute right-2 bottom-2 left-2 flex items-center justify-between gap-2">
        <span className="rounded bg-white/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#111827] shadow-xs">
          {caption ?? `${PLATFORMS[platformId].code} · Live 3D Preview`}
        </span>
        <span className="rounded bg-white/95 px-2 py-0.5 text-[10px] font-medium text-[#64748B] shadow-xs">
          Drag to spin
        </span>
      </div>
    </div>
  );
};
