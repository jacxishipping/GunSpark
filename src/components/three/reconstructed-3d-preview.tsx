import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Loader2, RotateCw, Scan } from 'lucide-react';
import type {
  ImageTo3DBlueprint,
  ImageTo3DDetailPreset,
  ReconstructedViewImage,
} from '../../types/image-to-3d';
import {
  buildReconstructed3DModel,
  type BuiltReconstructedModel,
} from './image-to-3d-builder';
import { detectSoftwareWebGL, isWebGLAvailable } from './webgl-utils';

export interface Reconstructed3DPreviewProps {
  imageDataUrl: string;
  viewImages?: ReconstructedViewImage[];
  blueprint: ImageTo3DBlueprint;
  detailPreset?: ImageTo3DDetailPreset;
  reliefMultiplier?: number;
  className?: string;
}

export const Reconstructed3DPreview: React.FC<Reconstructed3DPreviewProps> = ({
  imageDataUrl,
  viewImages,
  blueprint,
  detailPreset = 'photoreal-studio',
  reliefMultiplier = 1.0,
  className = 'h-48 w-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const builtRef = useRef<BuiltReconstructedModel | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [building, setBuilding] = useState(true);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [triangleCount, setTriangleCount] = useState<number>(0);
  const [fusedViewCount, setFusedViewCount] = useState<number>(1);
  const [builtVersion, setBuiltVersion] = useState(0);
  const [autoSpin, setAutoSpin] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;
  const wireframeRef = useRef(wireframe);
  wireframeRef.current = wireframe;

  useEffect(() => {
    let cancelled = false;
    setBuilding(true);
    setBuildError(null);

    void buildReconstructed3DModel({
      imageDataUrl,
      viewImages,
      blueprint,
      detailPreset,
      reliefMultiplier,
    })
      .then((built) => {
        if (cancelled) {
          built.dispose();
          return;
        }
        if (builtRef.current) {
          builtRef.current.dispose();
        }
        builtRef.current = built;
        setTriangleCount(built.triangleCount);
        setFusedViewCount(built.fusedViewCount);
        setBuiltVersion((v) => v + 1);
        setBuilding(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setBuildError(
            err instanceof Error ? err.message : 'Unable to construct 3D mesh from photo.'
          );
          setBuilding(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [imageDataUrl, viewImages, blueprint, detailPreset, reliefMultiplier]);

  useEffect(() => {
    return () => {
      if (builtRef.current) {
        builtRef.current.dispose();
        builtRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (builtRef.current) {
      builtRef.current.xrayEdgesGroup.visible = wireframe;
    }
    requestRenderRef.current?.();
  }, [wireframe, autoSpin, builtVersion]);

  useEffect(() => {
    const container = containerRef.current;
    const built = builtRef.current;
    if (!container || !built || !isWebGLAvailable()) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 160);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f6fa);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40);
    camera.position.set(2.45, 1.5, 3.25);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.cursor = 'grab';
    canvas.style.outline = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(3.4, 5.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0e7ff, 0.95);
    rimLight.position.set(-3.5, 2.8, -3.2);
    scene.add(rimLight);

    const floorGeo = new THREE.PlaneGeometry(12, 12);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.28;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(6, 14, 0xcbd5e1, 0xe2e8f0);
    grid.position.y = 0.282;
    scene.add(grid);

    built.xrayEdgesGroup.visible = wireframeRef.current;
    scene.add(built.root);

    const box = new THREE.Box3().setFromObject(built.root);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(center);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.6;
    controls.maxDistance = 6.8;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = !isSoftwareGl && autoSpinRef.current;
    controls.autoRotateSpeed = 1.65;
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
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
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
        controls.autoRotate = !isSoftwareGl && autoSpinRef.current;
        const moved = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || (!isSoftwareGl && (moved || autoSpinRef.current)))) {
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
      setAutoSpin(false);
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

    requestRenderRef.current = requestRender;
    requestRender();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      scene.remove(built.root);
      floorGeo.dispose();
      floorMat.dispose();
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((m) => m.dispose());
      } else {
        grid.material.dispose();
      }
      envRT.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [builtVersion]);

  if (buildError) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-4 text-center text-xs text-[#64748B] ${className}`}
      >
        {buildError}
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F4F6FA] ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" aria-label="Real 3D Reconstructed Model" />

      {building && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#F4F6FA]/90">
          <Loader2 className="h-5 w-5 animate-spin text-[#4F46E5]" />
          <span className="mt-1.5 text-[11px] font-medium text-[#475569]">
            Sculpting real 3D mesh...
          </span>
        </div>
      )}

      {!building && triangleCount > 0 && (
        <>
          <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1">
            <span className="rounded bg-white/95 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#111827] shadow-xs tabular-nums">
              {triangleCount.toLocaleString()} tris
            </span>
          </div>
          <div className="absolute top-2 right-2 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWireframe((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium shadow-xs ${
                wireframe
                  ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                  : 'border-[#E5E7EB] bg-white text-[#475569]'
              }`}
            >
              <Scan className="h-2.5 w-2.5" />
              Wire
            </button>
            <button
              type="button"
              onClick={() => setAutoSpin((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium shadow-xs ${
                autoSpin
                  ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                  : 'border-[#E5E7EB] bg-white text-[#475569]'
              }`}
            >
              <RotateCw className="h-2.5 w-2.5" />
              Spin
            </button>
          </div>
          <div className="pointer-events-none absolute right-2 bottom-2 left-2 flex items-center justify-between gap-2">
            <span className="rounded bg-white/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5] shadow-xs">
              {fusedViewCount > 1 ? `Multi-View 3D (${fusedViewCount})` : 'Real 3D From Photo'}
            </span>
            <span className="rounded bg-white/95 px-2 py-0.5 text-[10px] font-medium text-[#64748B] shadow-xs">
              Drag to orbit 360°
            </span>
          </div>
        </>
      )}
    </div>
  );
};
