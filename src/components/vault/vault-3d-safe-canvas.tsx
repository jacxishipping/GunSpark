import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Crosshair, ExternalLink, RotateCcw } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { usePreferencesStore } from '../../stores/preferences-store';
import { VAULT_STATUS_LABELS, type VaultFirearm } from '../../types/vault';
import { StudioMaterialPool } from '../three/material-pool';
import {
  buildReconstructed3DModel,
  type BuiltReconstructedModel,
} from '../three/image-to-3d-builder';
import { buildPlatformModel } from '../three/model-factory';
import {
  detectSoftwareWebGL,
  disposeObject3D,
  getQualityProfile,
  isWebGLAvailable,
} from '../three/webgl-utils';

interface Vault3DSafeCanvasProps {
  firearms: VaultFirearm[];
  onLoadInStudio: (item: VaultFirearm) => void;
  onTakeToRange: (item: VaultFirearm) => void;
}

interface RackEntry {
  firearm: VaultFirearm;
  pivot: THREE.Group;
  pool: StudioMaterialPool;
  reconstructedBuilt: BuiltReconstructedModel | null;
  modularRoot: THREE.Group | null;
  rackPos: THREE.Vector3;
  rackRot: THREE.Euler;
  rackScale: number;
}

export const Vault3DSafeCanvas: React.FC<Vault3DSafeCanvasProps> = ({
  firearms,
  onLoadInStudio,
  onTakeToRange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const renderQuality = usePreferencesStore((s) => s.renderQuality);

  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const displayedFirearms = firearms.slice(0, 6);
  const selectedFirearm = displayedFirearms.find((f) => f.id === selectedId) ?? null;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!isWebGLAvailable()) {
      setWebglError('WebGL is unavailable for the 3D Gun Safe view.');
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
      setWebglError('Unable to initialize WebGL for the 3D Gun Safe.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl && quality.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E131D');
    scene.fog = new THREE.Fog('#0E131D', 11, 24);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(
      36,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      50
    );
    camera.position.set(0, 2.2, 7.6);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.6;
    controls.maxDistance = 11.5;
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.target.set(0, 0.3, -0.4);
    controls.update();

    // Warm interior safe lighting + studio rim light
    const hemi = new THREE.HemisphereLight('#FFF7ED', '#1E293B', 0.55);
    scene.add(hemi);

    const ledStripLight = new THREE.SpotLight('#FFF4E0', 4.6, 16, Math.PI * 0.42, 0.55, 1.1);
    ledStripLight.position.set(0, 4.1, 1.4);
    ledStripLight.target.position.set(0, 0.1, -0.5);
    ledStripLight.castShadow = !isSoftwareGl && quality.shadows;
    if (ledStripLight.castShadow) {
      ledStripLight.shadow.mapSize.set(1024, 1024);
      ledStripLight.shadow.bias = -0.0005;
    }
    scene.add(ledStripLight);
    scene.add(ledStripLight.target);

    const inspectFill = new THREE.DirectionalLight('#E0E7FF', 1.35);
    inspectFill.position.set(3.4, 2.8, 4.2);
    scene.add(inspectFill);

    const safeRim = new THREE.DirectionalLight('#93C5FD', 0.75);
    safeRim.position.set(-4.0, 2.5, -2.5);
    scene.add(safeRim);

    // Safe Interior Architecture
    const safeGroup = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#1E2430',
      metalness: 0.72,
      roughness: 0.46,
    });
    const feltMat = new THREE.MeshStandardMaterial({
      color: '#252B36',
      metalness: 0.05,
      roughness: 0.94,
    });
    const walnutMat = new THREE.MeshStandardMaterial({
      color: '#5C3A21',
      metalness: 0.12,
      roughness: 0.58,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: '#FEF3C7' });

    // Back wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.2, 0.25), feltMat);
    backWall.position.set(0, 1.2, -2.6);
    backWall.receiveShadow = true;
    safeGroup.add(backWall);

    // Side steel walls
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.2, 5.2), steelMat);
    leftWall.position.set(-4.75, 1.2, -0.1);
    safeGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.2, 5.2), steelMat);
    rightWall.position.set(4.75, 1.2, -0.1);
    safeGroup.add(rightWall);

    // Ceiling + glowing warm LED light bar
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.28, 5.2), steelMat);
    ceiling.position.set(0, 3.85, -0.1);
    safeGroup.add(ceiling);

    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.06, 0.12), ledMat);
    ledBar.position.set(0, 3.68, -0.6);
    safeGroup.add(ledBar);

    // Bottom walnut shelf & charcoal inspection mat
    const floorBase = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.24, 5.2), steelMat);
    floorBase.position.set(0, -1.35, -0.1);
    floorBase.receiveShadow = true;
    safeGroup.add(floorBase);

    const rackShelf = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 1.8), walnutMat);
    rackShelf.position.set(0, -0.78, -1.35);
    rackShelf.receiveShadow = true;
    safeGroup.add(rackShelf);

    // Central inspection pad in front of rack
    const inspectPad = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.08, 48), feltMat);
    inspectPad.position.set(0, -1.19, 1.1);
    inspectPad.receiveShadow = true;
    safeGroup.add(inspectPad);

    const padTrim = new THREE.Mesh(
      new THREE.TorusGeometry(1.47, 0.025, 12, 64),
      new THREE.MeshStandardMaterial({ color: '#6366F1', metalness: 0.7, roughness: 0.3 })
    );
    padTrim.rotation.x = Math.PI / 2;
    padTrim.position.set(0, -1.15, 1.1);
    safeGroup.add(padTrim);

    // Build racked 3D firearms
    const entries: RackEntry[] = [];
    const pickTargets: THREE.Object3D[] = [];
    const count = Math.max(1, displayedFirearms.length);
    const spacing = Math.min(1.45, 7.2 / Math.max(1, count));
    const startX = -((count - 1) * spacing) / 2;

    displayedFirearms.forEach((item, idx) => {
      const slotX = startX + idx * spacing;

      // Walnut divider peg on rack
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 1.25), walnutMat);
      cradle.position.set(slotX, -0.58, -1.35);
      safeGroup.add(cradle);

      const pool = new StudioMaterialPool();
      const built = buildPlatformModel({
        platformId: item.platformId,
        equipped: item.equipped,
        previewComponentId: null,
        materialPool: pool,
      });
      pool.syncMaterials({
        globalFinish: item.globalFinish,
        slotFinishes: item.slotFinishes,
        visualMode: 'classic',
        selectedSlot: null,
        hoveredSlot: null,
        previewSlot: null,
      });

      const pivot = new THREE.Group();
      pivot.userData.vaultFirearmId = item.id;
      pivot.userData.vaultFirearmName = item.nickname;

      // Tag all child meshes for fast raycasting
      built.root.traverse((obj) => {
        obj.userData.vaultFirearmId = item.id;
        obj.userData.vaultFirearmName = item.nickname;
        if ((obj as THREE.Mesh).isMesh) {
          pickTargets.push(obj);
        }
      });

      pivot.add(built.root);

      const rackPos = new THREE.Vector3(slotX, 0.08, -1.35);
      // Stand angled vertically muzzle-forward/up on safe rack
      const rackRot = new THREE.Euler(0, Math.PI * 0.48, -0.18);
      const rackScale = 0.44;

      pivot.position.copy(rackPos);
      pivot.rotation.copy(rackRot);
      pivot.scale.setScalar(rackScale);
      scene.add(pivot);

      const entry: RackEntry = {
        firearm: item,
        pivot,
        pool,
        reconstructedBuilt: null,
        modularRoot: built.root,
        rackPos,
        rackRot,
        rackScale,
      };
      entries.push(entry);

      if (item.reconstructedModel) {
        const recon = item.reconstructedModel;
        void buildReconstructed3DModel({
          imageDataUrl: recon.imageDataUrl,
          viewImages: recon.viewImages,
          blueprint: recon.blueprint,
          detailPreset: recon.detailPreset,
          reliefMultiplier: recon.reliefMultiplier,
          maxAnisotropy: Math.min(renderer.capabilities.getMaxAnisotropy(), 4),
        })
          .then((reconBuilt) => {
            if (disposed) {
              reconBuilt.dispose();
              return;
            }
            // Remove temporary modular placeholder and swap in real 3D photo mesh
            if (entry.modularRoot) {
              pivot.remove(entry.modularRoot);
              for (let i = pickTargets.length - 1; i >= 0; i--) {
                if (pickTargets[i].userData.vaultFirearmId === item.id) {
                  pickTargets.splice(i, 1);
                }
              }
              disposeObject3D(entry.modularRoot, pool.getProtectedMaterialSet());
              entry.modularRoot = null;
            }
            reconBuilt.root.traverse((obj) => {
              obj.userData.vaultFirearmId = item.id;
              obj.userData.vaultFirearmName = item.nickname;
              if ((obj as THREE.Mesh).isMesh) {
                pickTargets.push(obj);
              }
            });
            pivot.add(reconBuilt.root);
            entry.reconstructedBuilt = reconBuilt;
          })
          .catch(() => {
            // Keep modular fallback on rack if image texture cannot decode
          });
      }
    });

    scene.add(safeGroup);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length > 0) {
        const name = hits[0].object.userData.vaultFirearmName as string | undefined;
        setHoveredName(name ?? null);
        canvas.style.cursor = 'pointer';
      } else {
        setHoveredName(null);
        canvas.style.cursor = 'grab';
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist > 6) return; // User was orbiting
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.vaultFirearmId as string | undefined;
        if (id) {
          setSelectedId((prev) => (prev === id ? null : id));
        }
      }
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(2, container.clientWidth);
      const h = Math.max(2, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);
    renderer.setSize(Math.max(2, container.clientWidth), Math.max(2, container.clientHeight), false);

    const glCtx = renderer.getContext();
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    const inspectPos = new THREE.Vector3(0, 0.25, 1.15);
    const inspectRot = new THREE.Euler(0, 0.22, 0);
    const targetCamPos = new THREE.Vector3();
    const targetLookAt = new THREE.Vector3();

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

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const lerpAlpha = 1 - Math.exp(-7.5 * dt);
      const activeId = selectedIdRef.current;

      for (const entry of entries) {
        const isSelected = entry.firearm.id === activeId;
        const dstPos = isSelected ? inspectPos : entry.rackPos;
        const dstScale = isSelected ? 0.72 : entry.rackScale;

        entry.pivot.position.lerp(dstPos, lerpAlpha);
        const curScale = entry.pivot.scale.x + (dstScale - entry.pivot.scale.x) * lerpAlpha;
        entry.pivot.scale.setScalar(curScale);

        const dstRotX = isSelected ? inspectRot.x : entry.rackRot.x;
        const dstRotY = isSelected ? inspectRot.y + Math.sin(now * 0.0007) * 0.14 : entry.rackRot.y;
        const dstRotZ = isSelected ? inspectRot.z : entry.rackRot.z;

        entry.pivot.rotation.x += (dstRotX - entry.pivot.rotation.x) * lerpAlpha;
        entry.pivot.rotation.y += (dstRotY - entry.pivot.rotation.y) * lerpAlpha;
        entry.pivot.rotation.z += (dstRotZ - entry.pivot.rotation.z) * lerpAlpha;
      }

      // Gently glide OrbitControls target toward pedestal when inspecting
      targetLookAt.set(0, activeId ? 0.22 : 0.25, activeId ? 1.05 : -0.45);
      controls.target.lerp(targetLookAt, lerpAlpha * 0.65);
      if (activeId && camera.position.distanceTo(controls.target) > 6.5) {
        targetCamPos.set(0.6, 1.45, 5.2);
        camera.position.lerp(targetCamPos, lerpAlpha * 0.45);
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      for (const e of entries) {
        if (e.reconstructedBuilt) {
          e.pivot.remove(e.reconstructedBuilt.root);
          e.reconstructedBuilt.dispose();
        }
        disposeObject3D(e.pivot, e.pool.getProtectedMaterialSet());
        e.pool.dispose();
      }
      disposeObject3D(safeGroup);
      envRT.dispose();
      renderer.dispose();
    };
  }, [firearms, renderQuality]);

  if (webglError) {
    return (
      <div className="mt-6 flex h-[380px] items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#0F172A] text-xs text-[#94A3B8]">
        {webglError}
      </div>
    );
  }

  return (
    <div className="mt-6 overflow-hidden rounded-xl border border-[#1E293B] bg-[#0E131D]">
      <div className="relative h-[470px] w-full">
        <div ref={mountRef} className="h-full w-full" />

        {/* Top-left safe telemetry bar (solid surface, zero backdrop-blur) */}
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-[#334155] bg-[#0F172A] px-3 py-2 text-white shadow-md">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#818CF8]">
            Interactive 3D Safe Rack
          </p>
          <p className="mt-0.5 text-xs text-[#CBD5E1]">
            {hoveredName
              ? `Click to inspect ${hoveredName}`
              : selectedFirearm
                ? `Inspecting ${selectedFirearm.nickname} · Drag to orbit 360°`
                : `Showing ${displayedFirearms.length} of ${firearms.length} vaulted firearms · Click any gun to pull from rack`}
          </p>
        </div>

        {/* Selected Firearm Inspection Card */}
        {selectedFirearm && (
          <div className="absolute top-3 right-3 w-64 rounded-xl border border-[#334155] bg-[#0F172A] p-3.5 text-white shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">{selectedFirearm.nickname}</h3>
                <p className="text-[11px] text-[#94A3B8]">
                  {selectedFirearm.manufacturer} · {PLATFORMS[selectedFirearm.platformId].code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-md border border-[#334155] p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white"
                title="Return to rack"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#1E293B] pt-2.5 text-[11px]">
              <div>
                <span className="block text-[#64748B]">Rounds</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {selectedFirearm.roundCount.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-[#64748B]">Status</span>
                <span className="font-medium text-[#A5B4FC]">
                  {VAULT_STATUS_LABELS[selectedFirearm.status]}
                </span>
              </div>
            </div>

            <div className="mt-3 flex gap-1.5">
              <button
                type="button"
                onClick={() => onLoadInStudio(selectedFirearm)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#6366F1] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#4F46E5]"
              >
                <ExternalLink className="h-3 w-3" />
                Studio
              </button>
              <button
                type="button"
                onClick={() => onTakeToRange(selectedFirearm)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#334155]"
              >
                <Crosshair className="h-3 w-3 text-[#818CF8]" />
                Range
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Safe Rack Slot Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B] bg-[#0B0F17] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {displayedFirearms.map((item, idx) => {
            const active = selectedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId((prev) => (prev === item.id ? null : item.id))}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#6366F1] bg-[#312E81] text-white'
                    : 'border-[#1E293B] bg-[#111827] text-[#94A3B8] hover:border-[#334155] hover:text-white'
                }`}
              >
                <span className="mr-1.5 font-mono text-[10px] text-[#64748B]">#{idx + 1}</span>
                {item.nickname}
              </button>
            );
          })}
        </div>
        {selectedId && (
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="text-xs font-medium text-[#818CF8] hover:underline"
          >
            Return to Safe Rack
          </button>
        )}
      </div>
    </div>
  );
};
