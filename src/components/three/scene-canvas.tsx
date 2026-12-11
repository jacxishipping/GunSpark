import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import { SLOT_LABELS, type SlotCategory } from '../../types/component';
import { CAMERA_PRESETS, SmoothCameraRig } from './camera-controller';
import { loadNormalizedSlotModel } from './custom-model-loader';
import { StudioMaterialPool } from './material-pool';
import {
  buildPlatformModel,
  getSlotFocusOffset,
  type BuiltPlatformModel,
} from './model-factory';
import { setupStudioEnvironment, type StudioRig } from './studio-environment';
import { registerViewportCapture } from './viewport-capture';
import {
  detectSoftwareWebGL,
  disposeObject3D,
  getQualityProfile,
  isWebGLAvailable,
} from './webgl-utils';

const _rayMouse = new THREE.Vector2();
const _targetPos = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _tmpBox = new THREE.Box3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();

const CAD_SLOTS: SlotCategory[] = ['OPTIC', 'MUZZLE', 'BARREL', 'SLIDE', 'TRIGGER', 'MAG'];

function buildCadDimensionGroup(modelRoot: THREE.Object3D): {
  group: THREE.Group;
  lengthAnchor: THREE.Vector3;
  heightAnchor: THREE.Vector3;
  lengthInches: number;
  heightInches: number;
} {
  modelRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  box.getSize(size);

  const group = new THREE.Group();
  group.name = 'cad-dimension-guides';
  const yFloor = Math.max(0.08, box.min.y - 0.16);
  const xBack = box.min.x - 0.24;
  const tick = 0.06;

  const verts = [
    // Overall length horizontal rail
    box.min.x, yFloor, 0, box.max.x, yFloor, 0,
    box.min.x, yFloor - tick, 0, box.min.x, yFloor + tick, 0,
    box.max.x, yFloor - tick, 0, box.max.x, yFloor + tick, 0,
    // Overall height vertical rail
    xBack, box.min.y, 0, xBack, box.max.y, 0,
    xBack - tick, box.min.y, 0, xBack + tick, box.min.y, 0,
    xBack - tick, box.max.y, 0, xBack + tick, box.max.y, 0,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.72 });
  const lines = new THREE.LineSegments(geo, mat);
  group.add(lines);

  // Convert stylized studio units to realistic CAD display dimensions (~3.15 inches per unit)
  const lengthInches = Number((size.x * 3.15).toFixed(2));
  const heightInches = Number((size.y * 3.15).toFixed(2));

  return {
    group,
    lengthAnchor: new THREE.Vector3((box.min.x + box.max.x) * 0.5, yFloor, 0),
    heightAnchor: new THREE.Vector3(xBack, (box.min.y + box.max.y) * 0.5, 0),
    lengthInches,
    heightInches,
  };
}

export const SceneCanvas: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Subscriptions to centralized Zustand stores
  const platformId = useCustomizationStore((s) => s.platformId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const previewComponentId = useCustomizationStore((s) => s.previewComponentId);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const customComponents = useCatalogStore((s) => s.customComponents);
  const customFinishes = useFinishStore((s) => s.customFinishes);

  const cameraPreset = useViewportStore((s) => s.cameraPreset);
  const cameraTransitionNonce = useViewportStore((s) => s.cameraTransitionNonce);
  const focusSlotNonce = useViewportStore((s) => s.focusSlotNonce);
  const visualMode = useViewportStore((s) => s.visualMode);
  const selectedSlot = useViewportStore((s) => s.selectedSlot);
  const hoveredSlot = useViewportStore((s) => s.hoveredSlot);
  const showCadCallouts = useViewportStore((s) => s.showCadCallouts);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const setHoveredSlot = useViewportStore((s) => s.setHoveredSlot);

  const renderQuality = usePreferencesStore((s) => s.renderQuality);
  const showGroundGrid = usePreferencesStore((s) => s.showGroundGrid);
  const autoRotate = usePreferencesStore((s) => s.autoRotate);
  const smoothCamera = usePreferencesStore((s) => s.smoothCamera);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const cadLayerRef = useRef<HTMLDivElement | null>(null);
  const [cadDimensions, setCadDimensions] = useState<{ lengthIn: number; heightIn: number }>({
    lengthIn: 7.3,
    heightIn: 5.0,
  });

  // Refs for persistent Three.js objects so React UI updates never recreate WebGLRenderer
  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    materialPool: StudioMaterialPool;
    studioRig: StudioRig;
    cameraRig: SmoothCameraRig;
    modelHolder: THREE.Group;
    currentModel: BuiltPlatformModel | null;
    cadGroup: THREE.Group | null;
    cadLengthAnchor: THREE.Vector3;
    cadHeightAnchor: THREE.Vector3;
    showCadCallouts: boolean;
    explodedFactor: number;
    targetExploded: number;
    isSoftwareGl: boolean;
    smoothCamera: boolean;
    autoRotate: boolean;
    requestRender: () => void;
  } | null>(null);

  // Keep latest callbacks in ref
  const callbacksRef = useRef({ selectSlot, setHoveredSlot });
  callbacksRef.current = { selectSlot, setHoveredSlot };

  // 1. Initialize WebGL engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!isWebGLAvailable()) {
      setWebglError(
        'WebGL is unavailable in this browser environment. Enable hardware acceleration to inspect the interactive 3D viewport.'
      );
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL();
    const qualityProfile = getQualityProfile(
      usePreferencesStore.getState().renderQuality,
      isSoftwareGl
    );

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    camera.position.set(...CAMERA_PRESETS.iso.position);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: qualityProfile.antialias,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch {
      setWebglError('Unable to initialize WebGL context.');
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(qualityProfile.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = qualityProfile.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.outline = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const studioRig = setupStudioEnvironment(scene, renderer, {
      shadows: qualityProfile.shadows,
      shadowMapSize: qualityProfile.shadowMapSize,
      useRectAreaLight: qualityProfile.useRectAreaLight,
      showGrid: usePreferencesStore.getState().showGroundGrid,
    });

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const materialPool = new StudioMaterialPool(Math.min(maxAniso, 8));

    const modelHolder = new THREE.Group();
    scene.add(modelHolder);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...CAMERA_PRESETS.iso.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 1.45;
    controls.maxDistance = 8.5;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.autoRotate = !isSoftwareGl && usePreferencesStore.getState().autoRotate;
    controls.autoRotateSpeed = 1.25;
    controls.update();

    const cameraRig = new SmoothCameraRig();
    controls.addEventListener('start', () => {
      cameraRig.cancel();
    });

    // Render-on-demand scheduler with software-WebGL fenceSync pacing
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 60);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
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

        const now = performance.now();
        const delta = Math.min((now - lastTime) / 1000, 0.08);
        lastTime = now;

        const eng = engineRef.current;
        let needsAnotherFrame = false;

        if (eng) {
          // 1. Camera transition damping
          if (eng.cameraRig.step(camera, controls.target, delta, eng.smoothCamera)) {
            needsAnotherFrame = true;
          }

          // 2. Smooth exploded-view transition
          if (Math.abs(eng.explodedFactor - eng.targetExploded) > 0.002) {
            eng.explodedFactor = THREE.MathUtils.damp(
              eng.explodedFactor,
              eng.targetExploded,
              8.0,
              delta
            );
            needsAnotherFrame = true;
          } else if (eng.explodedFactor !== eng.targetExploded) {
            eng.explodedFactor = eng.targetExploded;
          }

          // Apply exploded offsets to each slot group
          if (eng.currentModel) {
            for (const group of Object.values(eng.currentModel.slotGroups)) {
              if (!group) continue;
              const base: THREE.Vector3 = group.userData.basePosition;
              const offset: THREE.Vector3 = group.userData.explodedOffset;
              if (base && offset) {
                _targetPos.copy(base).addScaledVector(offset, eng.explodedFactor);
                group.position.copy(_targetPos);
                const mirror = group.userData.edgeMirror as THREE.Group | undefined;
                if (mirror) mirror.position.copy(_targetPos);
              }
            }
          }

          // Auto-rotate turntable
          if (!isSoftwareGl && eng.autoRotate) {
            needsAnotherFrame = true;
          }
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          needsAnotherFrame = true;
        }

        renderer.render(scene, camera);

        // Update screen-projected CAD callout labels directly via DOM transforms (zero React re-renders)
        if (eng?.showCadCallouts && eng.currentModel && cadLayerRef.current) {
          const w = canvas.clientWidth;
          const h = canvas.clientHeight;
          const placeEl = (el: HTMLElement | null, worldPos: THREE.Vector3) => {
            if (!el) return;
            _projVec.copy(worldPos).project(camera);
            if (_projVec.z > 1) {
              el.style.opacity = '0';
              return;
            }
            const sx = (_projVec.x * 0.5 + 0.5) * w;
            const sy = (-_projVec.y * 0.5 + 0.5) * h;
            el.style.opacity = '1';
            el.style.transform = `translate(-50%, -50%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
          };

          placeEl(
            cadLayerRef.current.querySelector<HTMLElement>('[data-cad-id="dim-length"]'),
            eng.cadLengthAnchor
          );
          placeEl(
            cadLayerRef.current.querySelector<HTMLElement>('[data-cad-id="dim-height"]'),
            eng.cadHeightAnchor
          );

          for (const slot of CAD_SLOTS) {
            const el = cadLayerRef.current.querySelector<HTMLElement>(`[data-cad-slot="${slot}"]`);
            const grp = eng.currentModel.slotGroups[slot];
            if (!el || !grp) {
              if (el) el.style.opacity = '0';
              continue;
            }
            grp.updateMatrixWorld(true);
            _tmpBox.setFromObject(grp);
            _tmpBox.getCenter(_tmpCenter);
            _tmpBox.getSize(_tmpSize);
            if (slot === 'OPTIC' || slot === 'SLIDE') _tmpCenter.y += _tmpSize.y * 0.65;
            if (slot === 'MAG') _tmpCenter.y -= _tmpSize.y * 0.45;
            placeEl(el, _tmpCenter);
          }
        }

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsAnotherFrame)) {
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

    // Raycasting for 3D hover & click component selection
    const raycaster = new THREE.Raycaster();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverCheck = 0;

    const getSlotUnderPointer = (e: PointerEvent): SlotCategory | null => {
      const eng = engineRef.current;
      if (!eng || !eng.currentModel) return null;
      const rect = canvas.getBoundingClientRect();
      _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(eng.currentModel.clickTargets, true);
      if (hits.length === 0) return null;
      const slot = hits[0].object.userData.slot as SlotCategory | undefined;
      return slot ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dist > 6) return; // Dragged orbit, not a click
      const slot = getSlotUnderPointer(e);
      if (slot) {
        callbacksRef.current.selectSlot(slot, null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const slot = getSlotUnderPointer(e);
      canvas.style.cursor = slot ? 'pointer' : 'grab';
      if (useViewportStore.getState().hoveredSlot !== slot) {
        callbacksRef.current.setHoveredSlot(slot);
      }
    };

    const onPointerLeave = () => {
      canvas.style.cursor = 'default';
      if (useViewportStore.getState().hoveredSlot !== null) {
        callbacksRef.current.setHoveredSlot(null);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL graphics context was interrupted. Click below to reload the viewport.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 200);
      const h = Math.max(Math.floor(entry.contentRect.height), 200);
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
      studioRig,
      cameraRig,
      modelHolder,
      currentModel: null,
      cadGroup: null,
      cadLengthAnchor: new THREE.Vector3(),
      cadHeightAnchor: new THREE.Vector3(),
      showCadCallouts: useViewportStore.getState().showCadCallouts,
      explodedFactor: 0,
      targetExploded: useViewportStore.getState().visualMode === 'exploded' ? 1 : 0,
      isSoftwareGl,
      smoothCamera: usePreferencesStore.getState().smoothCamera,
      autoRotate: usePreferencesStore.getState().autoRotate,
      requestRender,
    };

    registerViewportCapture(() => {
      const eng = engineRef.current;
      if (!eng) return null;
      // Render synchronously right before reading pixel buffer
      eng.renderer.render(eng.scene, eng.camera);
      return eng.renderer.domElement.toDataURL('image/png');
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    requestRender();

    return () => {
      disposed = true;
      registerViewportCapture(null);
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      if (engineRef.current?.cadGroup) {
        disposeObject3D(engineRef.current.cadGroup);
      }
      if (engineRef.current?.currentModel) {
        disposeObject3D(
          engineRef.current.currentModel.root,
          materialPool.getProtectedMaterialSet()
        );
      }
      materialPool.dispose();
      studioRig.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, []);

  // 2. Rebuild procedural 3D geometry only when platform, equipped parts, or preview component changes
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    if (eng.currentModel) {
      eng.modelHolder.remove(eng.currentModel.root);
      disposeObject3D(eng.currentModel.root, eng.materialPool.getProtectedMaterialSet());
      eng.currentModel = null;
    }

    if (eng.cadGroup) {
      eng.scene.remove(eng.cadGroup);
      disposeObject3D(eng.cadGroup);
      eng.cadGroup = null;
    }

    const built = buildPlatformModel({
      platformId,
      equipped,
      previewComponentId,
      materialPool: eng.materialPool,
    });
    built.xrayEdgesGroup.visible = visualMode === 'xray';

    eng.modelHolder.add(built.root);
    eng.currentModel = built;

    const cad = buildCadDimensionGroup(built.root);
    cad.group.visible = eng.showCadCallouts;
    eng.scene.add(cad.group);
    eng.cadGroup = cad.group;
    eng.cadLengthAnchor.copy(cad.lengthAnchor);
    eng.cadHeightAnchor.copy(cad.heightAnchor);
    setCadDimensions({ lengthIn: cad.lengthInches, heightIn: cad.heightInches });

    // Immediately sync materials on freshly created geometry
    const previewSlot = previewComponentId
      ? COMPONENT_BY_ID[previewComponentId]?.category ?? null
      : null;
    eng.materialPool.syncMaterials({
      globalFinish,
      slotFinishes,
      visualMode,
      selectedSlot,
      hoveredSlot,
      previewSlot,
    });

    eng.requestRender();

    // Load any attached custom .glb/.gltf 3D models into their corresponding slot groups
    let cancelled = false;
    const effectiveEquipped: Record<string, string | null> = { ...equipped };
    if (previewComponentId) {
      const previewComp = COMPONENT_BY_ID[previewComponentId];
      if (previewComp && previewComp.compatiblePlatforms.includes(platformId)) {
        effectiveEquipped[previewComp.category] = previewComp.id;
      }
    }

    for (const [slotKey, compId] of Object.entries(effectiveEquipped)) {
      if (!compId) continue;
      const comp = COMPONENT_BY_ID[compId];
      if (!comp?.modelDataUrl) continue;
      const slot = slotKey as SlotCategory;
      const slotGroup = built.slotGroups[slot];
      if (!slotGroup) continue;

      slotGroup.updateMatrixWorld(true);
      const targetBox = new THREE.Box3().setFromObject(slotGroup);
      // Transform world box back into slotGroup's local coordinates
      const invMat = new THREE.Matrix4().copy(slotGroup.matrixWorld).invert();
      targetBox.applyMatrix4(invMat);

      void loadNormalizedSlotModel(comp.modelDataUrl, slot, targetBox)
        .then((customGroup) => {
          if (cancelled || eng.currentModel !== built) {
            disposeObject3D(customGroup, eng.materialPool.getProtectedMaterialSet());
            return;
          }
          // Replace procedural placeholder meshes with uploaded 3D model
          while (slotGroup.children.length > 0) {
            const child = slotGroup.children[0];
            slotGroup.remove(child);
            disposeObject3D(child, eng.materialPool.getProtectedMaterialSet());
          }
          slotGroup.add(customGroup);
          eng.requestRender();
        })
        .catch(() => {
          // Keep procedural fallback geometry silently if model parsing fails
        });
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformId, equipped, previewComponentId, customComponents]);

  // 3. Instant material & visual mode updates without recreating scene or geometry
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const previewSlot = previewComponentId
      ? COMPONENT_BY_ID[previewComponentId]?.category ?? null
      : null;

    eng.materialPool.syncMaterials({
      globalFinish,
      slotFinishes,
      visualMode,
      selectedSlot,
      hoveredSlot,
      previewSlot,
    });

    if (eng.currentModel) {
      eng.currentModel.xrayEdgesGroup.visible = visualMode === 'xray';
    }
    if (eng.cadGroup) {
      eng.cadGroup.visible = showCadCallouts;
    }
    eng.showCadCallouts = showCadCallouts;

    eng.targetExploded = visualMode === 'exploded' ? 1 : 0;
    eng.requestRender();
  }, [
    globalFinish,
    slotFinishes,
    visualMode,
    selectedSlot,
    hoveredSlot,
    previewComponentId,
    customFinishes,
    showCadCallouts,
  ]);

  // 4. Camera presets
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const pose = CAMERA_PRESETS[cameraPreset];
    eng.cameraRig.setTarget(pose.position, pose.target);
    eng.requestRender();
  }, [cameraPreset, cameraTransitionNonce]);

  // 5. Focus specific slot in viewport
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || !selectedSlot || focusSlotNonce === 0) return;
    const focus = getSlotFocusOffset(selectedSlot);
    eng.cameraRig.setTarget(focus.offset, focus.target);
    eng.requestRender();
  }, [focusSlotNonce, selectedSlot]);

  // 6. Sync preferences (grid, autoRotate, smoothCamera, quality)
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.studioRig.gridHelper.visible = showGroundGrid;
    eng.autoRotate = autoRotate;
    eng.controls.autoRotate = !eng.isSoftwareGl && autoRotate;
    eng.smoothCamera = smoothCamera;

    const profile = getQualityProfile(renderQuality, eng.isSoftwareGl);
    eng.renderer.setPixelRatio(profile.pixelRatio);
    eng.renderer.shadowMap.enabled = profile.shadows;
    eng.studioRig.keyLight.castShadow = profile.shadows;
    eng.requestRender();
  }, [showGroundGrid, autoRotate, smoothCamera, renderQuality]);

  // Drag-and-drop catalog component into 3D viewport
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/x-tp-component')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDraggingOver) setIsDraggingOver(true);
    }
  };

  const handleDragLeave = () => {
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const componentId = e.dataTransfer.getData('application/x-tp-component');
    if (!componentId) return;
    const comp = COMPONENT_BY_ID[componentId];
    if (!comp) return;
    if (!comp.compatiblePlatforms.includes(platformId)) {
      pushToast({
        title: 'Incompatible component',
        description: `${comp.name} is not compatible with the active platform.`,
        tone: 'warning',
      });
      return;
    }
    equipComponent(comp.id);
    selectSlot(comp.category, null);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Equipped ${comp.name}`,
      description: `Applied to ${comp.category} slot.`,
      tone: 'success',
    });
  };

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F4F6FA] p-8">
        <div className="max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 text-center shadow-sm">
          <h3 className="text-base font-semibold text-[#111827]">3D Viewport Unavailable</h3>
          <p className="mt-2 text-sm text-[#64748B]">{webglError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-[#6366F1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#4F46E5]"
          >
            Reload Workspace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#F4F6FA]"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D Customization Viewport" />

      {/* Interactive CAD Dimensions & Slot Callout Overlay (solid surfaces, zero backdrop-filter) */}
      {showCadCallouts && (
        <div
          ref={cadLayerRef}
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
          aria-label="CAD dimensional callouts"
        >
          <div
            data-cad-id="dim-length"
            className="absolute top-0 left-0 rounded border border-[#6366F1] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5] shadow-xs tabular-nums"
            style={{ opacity: 0 }}
          >
            L:{' '}
            {unitSystem === 'metric'
              ? `${Math.round(cadDimensions.lengthIn * 25.4)} mm`
              : `${cadDimensions.lengthIn.toFixed(2)} in`}
          </div>
          <div
            data-cad-id="dim-height"
            className="absolute top-0 left-0 rounded border border-[#6366F1] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5] shadow-xs tabular-nums"
            style={{ opacity: 0 }}
          >
            H:{' '}
            {unitSystem === 'metric'
              ? `${Math.round(cadDimensions.heightIn * 25.4)} mm`
              : `${cadDimensions.heightIn.toFixed(2)} in`}
          </div>

          {CAD_SLOTS.map((slot) => {
            const compId = equipped[slot];
            const comp = compId ? COMPONENT_BY_ID[compId] : null;
            if (!comp) return null;
            const active = selectedSlot === slot;
            return (
              <button
                key={slot}
                type="button"
                data-cad-slot={slot}
                onClick={() => selectSlot(slot, comp.id)}
                style={{ opacity: 0 }}
                className={`pointer-events-auto absolute top-0 left-0 flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap shadow-xs transition-colors ${
                  active
                    ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                    : 'border-[#CBD5E1] bg-white text-[#111827] hover:border-[#6366F1]'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#6366F1]" />
                <span>{SLOT_LABELS[slot].short}</span>
                <span className="max-w-[110px] truncate text-[#64748B]">{comp.name}</span>
              </button>
            );
          })}

          <div className="absolute right-3 bottom-16 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 font-mono text-[10px] text-[#64748B] shadow-xs">
            {PLATFORMS[platformId].code} · CAD Callout Mode
          </div>
        </div>
      )}

      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-4 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-[#6366F1] bg-white/80">
          <div className="rounded-lg border border-[#E5E7EB] bg-white px-5 py-3 text-center shadow-sm">
            <p className="text-sm font-semibold text-[#111827]">Drop Component to Equip</p>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Instantly mounts onto the active platform assembly
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
