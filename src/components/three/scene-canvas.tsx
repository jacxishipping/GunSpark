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
import {
  buildReconstructed3DModel,
  exportGroupToGlbBlob,
  type BuiltReconstructedModel,
} from './image-to-3d-builder';
import { StudioMaterialPool } from './material-pool';
import {
  buildPlatformModel,
  getSlotFocusOffset,
  type BuiltPlatformModel,
} from './model-factory';
import { setupStudioEnvironment, type StudioRig } from './studio-environment';
import { registerTurntableRecorder, registerViewportCapture } from './viewport-capture';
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
  const cerakotePattern = useCustomizationStore((s) => s.cerakotePattern);
  const cerakoteSecondaryHex = useCustomizationStore((s) => s.cerakoteSecondaryHex);
  const cerakoteSlots = useCustomizationStore((s) => s.cerakoteSlots);
  const slideEngravingText = useCustomizationStore((s) => s.slideEngravingText);
  const slideEngravingFont = useCustomizationStore((s) => s.slideEngravingFont);
  const stipplePattern = useCustomizationStore((s) => s.stipplePattern);
  const frameUndercut = useCustomizationStore((s) => s.frameUndercut);
  const flaredMagwell = useCustomizationStore((s) => s.flaredMagwell);
  const previewComponentId = useCustomizationStore((s) => s.previewComponentId);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const customComponents = useCatalogStore((s) => s.customComponents);
  const customFinishes = useFinishStore((s) => s.customFinishes);

  const cameraPreset = useViewportStore((s) => s.cameraPreset);
  const setCameraPreset = useViewportStore((s) => s.setCameraPreset);
  const cameraTransitionNonce = useViewportStore((s) => s.cameraTransitionNonce);
  const focusSlotNonce = useViewportStore((s) => s.focusSlotNonce);
  const visualMode = useViewportStore((s) => s.visualMode);
  const selectedSlot = useViewportStore((s) => s.selectedSlot);
  const hoveredSlot = useViewportStore((s) => s.hoveredSlot);
  const showCadCallouts = useViewportStore((s) => s.showCadCallouts);
  const slideLocked = useViewportStore((s) => s.slideLocked);
  const slideLockActionNonce = useViewportStore((s) => s.slideLockActionNonce);
  const magDropped = useViewportStore((s) => s.magDropped);
  const magDropActionNonce = useViewportStore((s) => s.magDropActionNonce);
  const lightingMode = useViewportStore((s) => s.lightingMode);
  const weaponLightOn = useViewportStore((s) => s.weaponLightOn);
  const isRecordingTurntable = useViewportStore((s) => s.isRecordingTurntable);
  const setIsRecordingTurntable = useViewportStore((s) => s.setIsRecordingTurntable);
  const reconstructedModel = useViewportStore((s) => s.reconstructedModel);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const setHoveredSlot = useViewportStore((s) => s.setHoveredSlot);
  const toggleSlideLock = useViewportStore((s) => s.toggleSlideLock);
  const toggleMagDrop = useViewportStore((s) => s.toggleMagDrop);
  const clearReconstructedModel = useViewportStore((s) => s.clearReconstructedModel);
  const [exportingReconstructedGlb, setExportingReconstructedGlb] = useState(false);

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
    reconstructedBuilt: BuiltReconstructedModel | null;
    cadGroup: THREE.Group | null;
    cadLengthAnchor: THREE.Vector3;
    cadHeightAnchor: THREE.Vector3;
    showCadCallouts: boolean;
    explodedFactor: number;
    targetExploded: number;
    slideLockPos: number;
    slideLockVel: number;
    slideLockTarget: number;
    slideLockPhase: 'idle' | 'pulling-back' | 'seating-lock' | 'releasing';
    slideLockPhaseTimer: number;
    magDropPos: number;
    magDropTarget: number;
    magDropVel: number;
    recordingSpinActive: boolean;
    savedCameraPos: THREE.Vector3 | null;
    savedCameraTarget: THREE.Vector3 | null;
    userOrbitedWhileLocked: boolean;
    isSoftwareGl: boolean;
    smoothCamera: boolean;
    autoRotate: boolean;
    requestRender: () => void;
  } | null>(null);

  // Keep latest callbacks in ref
  const callbacksRef = useRef({ selectSlot, setHoveredSlot, toggleSlideLock, toggleMagDrop });
  callbacksRef.current = { selectSlot, setHoveredSlot, toggleSlideLock, toggleMagDrop };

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
      if (engineRef.current) {
        engineRef.current.userOrbitedWhileLocked = true;
      }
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

          // 3. Smooth multi-stage mechanical spring slide-lock chamber check kinematics
          if (eng.slideLockPhase !== 'idle') {
            eng.slideLockPhaseTimer += delta;
            const dt = Math.min(delta, 0.032);

            if (eng.slideLockPhase === 'pulling-back') {
              const stiffness = 150;
              const damping = 19.5;
              const accel =
                -stiffness * (eng.slideLockPos - eng.slideLockTarget) - damping * eng.slideLockVel;
              eng.slideLockVel += accel * dt;
              eng.slideLockPos += eng.slideLockVel * dt;

              // Once slide reaches slight rearward overtravel past lock notch, seat forward onto slide-stop
              if (eng.slideLockPos >= 1.035 || eng.slideLockPhaseTimer >= 0.255) {
                eng.slideLockPhase = 'seating-lock';
                eng.slideLockTarget = 1.0;
              }
              needsAnotherFrame = true;
            } else if (eng.slideLockPhase === 'seating-lock') {
              const stiffness = 230;
              const damping = 26;
              const accel =
                -stiffness * (eng.slideLockPos - eng.slideLockTarget) - damping * eng.slideLockVel;
              eng.slideLockVel += accel * dt;
              eng.slideLockPos += eng.slideLockVel * dt;

              if (
                Math.abs(eng.slideLockPos - eng.slideLockTarget) < 0.0012 &&
                Math.abs(eng.slideLockVel) < 0.006
              ) {
                eng.slideLockPos = 1.0;
                eng.slideLockVel = 0;
                eng.slideLockPhase = 'idle';
              } else {
                needsAnotherFrame = true;
              }
            } else if (eng.slideLockPhase === 'releasing') {
              const stiffness = 385;
              const damping = 30.5;
              const accel =
                -stiffness * (eng.slideLockPos - eng.slideLockTarget) - damping * eng.slideLockVel;
              eng.slideLockVel += accel * dt;
              eng.slideLockPos += eng.slideLockVel * dt;

              // Firm mechanical forward battery stop cushion
              if (eng.slideLockPos < -0.014) {
                eng.slideLockPos = -0.014;
                eng.slideLockVel = Math.max(0, -eng.slideLockVel * 0.22);
              }

              if (
                Math.abs(eng.slideLockPos) < 0.0012 &&
                Math.abs(eng.slideLockVel) < 0.008
              ) {
                eng.slideLockPos = 0;
                eng.slideLockVel = 0;
                eng.slideLockPhase = 'idle';
              } else {
                needsAnotherFrame = true;
              }
            }
          }

          // 3b. Smooth spring-damped magazine drop & reload kinematics
          if (
            Math.abs(eng.magDropPos - eng.magDropTarget) > 0.001 ||
            Math.abs(eng.magDropVel) > 0.005
          ) {
            const dt = Math.min(delta, 0.032);
            const stiffness = eng.magDropTarget > 0.5 ? 135 : 220;
            const damping = eng.magDropTarget > 0.5 ? 16.5 : 23;
            const accel =
              -stiffness * (eng.magDropPos - eng.magDropTarget) - damping * eng.magDropVel;
            eng.magDropVel += accel * dt;
            eng.magDropPos = THREE.MathUtils.clamp(eng.magDropPos + eng.magDropVel * dt, 0, 1.08);
            needsAnotherFrame = true;
          } else if (eng.magDropPos !== eng.magDropTarget) {
            eng.magDropPos = eng.magDropTarget;
            eng.magDropVel = 0;
          }

          // Apply exploded offsets + slide-lock + mag-drop kinematics to every slot group
          if (eng.currentModel) {
            const mech = eng.currentModel.mechanics;
            const lock = Math.max(0, eng.slideLockPos);
            const slideTravelX = -lock * mech.slideLockTravel;

            // Browning tilting-barrel unlock geometry (for non-tubular semi-auto platforms)
            const unlockT = mech.isTubularReceiver
              ? 0
              : THREE.MathUtils.smoothstep(lock, 0.02, 0.34);
            const barrelTiltZ = unlockT * 0.068;
            const barrelShiftX = -unlockT * 0.065;
            const barrelShiftY = -unlockT * 0.022;
            const cosTilt = Math.cos(barrelTiltZ);
            const sinTilt = Math.sin(barrelTiltZ);
            const px = mech.barrelPivotX;
            const py = mech.barrelPivotY;
            const pivotOffX = px - (px * cosTilt - py * sinTilt);
            const pivotOffY = py - (px * sinTilt + py * cosTilt);

            for (const [slotKey, group] of Object.entries(eng.currentModel.slotGroups)) {
              if (!group) continue;
              const base: THREE.Vector3 = group.userData.basePosition;
              const offset: THREE.Vector3 = group.userData.explodedOffset;
              if (!base || !offset) continue;

              _targetPos.copy(base).addScaledVector(offset, eng.explodedFactor);
              let rotZ = 0;

              if (!mech.isTubularReceiver) {
                if (slotKey === 'SLIDE' || slotKey === 'OPTIC') {
                  _targetPos.x += slideTravelX;
                } else if (slotKey === 'BARREL' || slotKey === 'MUZZLE') {
                  _targetPos.x += barrelShiftX + pivotOffX;
                  _targetPos.y += barrelShiftY + pivotOffY;
                  rotZ = barrelTiltZ;
                }
              }

              if (slotKey === 'MAG' && eng.magDropPos > 0.0005) {
                _targetPos.addScaledVector(
                  mech.magDropVector,
                  eng.magDropPos * mech.magDropTravel
                );
              }

              group.position.copy(_targetPos);
              group.rotation.z = rotZ;

              const mirror = group.userData.edgeMirror as THREE.Group | undefined;
              if (mirror) {
                mirror.position.copy(_targetPos);
                mirror.rotation.z = rotZ;
              }
            }

            // Articulated left-side slide-stop lever lifts into notch as slide reaches lock-back
            if (mech.slideStopPivot) {
              const leverT = THREE.MathUtils.smoothstep(lock, 0.72, 0.98);
              mech.slideStopPivot.rotation.z = leverT * 0.24;
            }

            // Rimfire tubular platform: retract inner bolt assembly while keeping receiver tube fixed
            if (mech.isTubularReceiver && mech.boltSubgroup) {
              mech.boltSubgroup.position.x = slideTravelX;
            }
          }

          // Auto-rotate turntable or active video recording spin
          if (eng.recordingSpinActive) {
            needsAnotherFrame = true;
          } else if (!isSoftwareGl && eng.autoRotate) {
            needsAnotherFrame = true;
          }
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          needsAnotherFrame = true;
        }

        renderer.render(scene, camera);

        // Update screen-projected CAD callout labels directly via DOM transforms (zero React re-renders)
        if (eng?.showCadCallouts && (eng.currentModel || eng.reconstructedBuilt) && cadLayerRef.current) {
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
            const grp = !eng.reconstructedBuilt ? eng.currentModel?.slotGroups[slot] : undefined;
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
      if (!eng || !eng.currentModel || eng.reconstructedBuilt) return null;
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
        if (slot === 'SLIDE') {
          callbacksRef.current.toggleSlideLock();
        } else if (slot === 'MAG') {
          callbacksRef.current.toggleMagDrop();
        }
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
      reconstructedBuilt: null,
      cadGroup: null,
      cadLengthAnchor: new THREE.Vector3(),
      cadHeightAnchor: new THREE.Vector3(),
      showCadCallouts: useViewportStore.getState().showCadCallouts,
      explodedFactor: 0,
      targetExploded: useViewportStore.getState().visualMode === 'exploded' ? 1 : 0,
      slideLockPos: useViewportStore.getState().slideLocked ? 1 : 0,
      slideLockVel: 0,
      slideLockTarget: useViewportStore.getState().slideLocked ? 1 : 0,
      slideLockPhase: 'idle',
      slideLockPhaseTimer: 0,
      magDropPos: useViewportStore.getState().magDropped ? 1 : 0,
      magDropTarget: useViewportStore.getState().magDropped ? 1 : 0,
      magDropVel: 0,
      recordingSpinActive: false,
      savedCameraPos: null,
      savedCameraTarget: null,
      userOrbitedWhileLocked: false,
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

    registerTurntableRecorder(async (mode) => {
      const eng = engineRef.current;
      if (!eng || eng.recordingSpinActive) return false;
      const canvasEl = eng.renderer.domElement;
      if (typeof canvasEl.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
        return false;
      }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      if (!mimeType) return false;

      const stream = canvasEl.captureStream(30);
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const prevAutoRotate = eng.controls.autoRotate;
      const prevAutoSpeed = eng.controls.autoRotateSpeed;
      const prevExploded = eng.targetExploded;

      eng.recordingSpinActive = true;
      useViewportStore.getState().setIsRecordingTurntable(true);
      eng.controls.autoRotate = true;
      eng.controls.autoRotateSpeed = 7.6; // ~1 full smooth 360° orbit over 4.2s
      if (mode === 'exploded') {
        eng.targetExploded = 1;
      }
      eng.requestRender();

      return await new Promise<boolean>((resolve) => {
        recorder.onstop = () => {
          eng.recordingSpinActive = false;
          eng.controls.autoRotate = prevAutoRotate;
          eng.controls.autoRotateSpeed = prevAutoSpeed;
          if (mode === 'exploded') {
            eng.targetExploded = prevExploded;
          }
          useViewportStore.getState().setIsRecordingTurntable(false);
          eng.requestRender();

          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: mimeType });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `true-precision-360-${mode}-${Date.now()}.webm`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          resolve(true);
        };

        recorder.start(100);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 4200);
      });
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    requestRender();

    return () => {
      disposed = true;
      registerViewportCapture(null);
      registerTurntableRecorder(null);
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
      if (engineRef.current?.reconstructedBuilt) {
        engineRef.current.reconstructedBuilt.dispose();
        engineRef.current.reconstructedBuilt = null;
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
      slideEngravingText,
      slideEngravingFont,
      frameErgonomics: {
        undercut: frameUndercut,
        flaredMagwell,
      },
    });
    built.xrayEdgesGroup.visible = visualMode === 'xray';
    built.root.visible = !eng.reconstructedBuilt;
    if (built.mechanics.weaponLightBeam) {
      built.mechanics.weaponLightBeam.visible = weaponLightOn && visualMode !== 'xray';
    }
    if (built.mechanics.suppressorBafflesGroup) {
      built.mechanics.suppressorBafflesGroup.visible = visualMode === 'xray';
    }

    eng.modelHolder.add(built.root);
    eng.currentModel = built;

    const cadTarget = eng.reconstructedBuilt ? eng.reconstructedBuilt.root : built.root;
    const cad = buildCadDimensionGroup(cadTarget);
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
      cerakotePattern,
      cerakoteSecondaryHex,
      cerakoteSlots,
      stipplePattern,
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
  }, [
    platformId,
    equipped,
    previewComponentId,
    customComponents,
    slideEngravingText,
    slideEngravingFont,
    frameUndercut,
    flaredMagwell,
  ]);

  // 3. Instant material, Cerakote pattern, stipple pattern, lighting mode, weapon light & X-Ray baffle updates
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
      cerakotePattern,
      cerakoteSecondaryHex,
      cerakoteSlots,
      stipplePattern,
    });

    eng.studioRig.setLightingMode(lightingMode);

    if (eng.currentModel) {
      eng.currentModel.xrayEdgesGroup.visible = visualMode === 'xray';
      if (eng.currentModel.mechanics.weaponLightBeam) {
        eng.currentModel.mechanics.weaponLightBeam.visible =
          weaponLightOn && visualMode !== 'xray';
      }
      if (eng.currentModel.mechanics.suppressorBafflesGroup) {
        eng.currentModel.mechanics.suppressorBafflesGroup.visible = visualMode === 'xray';
      }
    }
    if (eng.reconstructedBuilt) {
      eng.reconstructedBuilt.xrayEdgesGroup.visible = visualMode === 'xray';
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
    cerakotePattern,
    cerakoteSecondaryHex,
    cerakoteSlots,
    stipplePattern,
    visualMode,
    lightingMode,
    weaponLightOn,
    selectedSlot,
    hoveredSlot,
    previewComponentId,
    customFinishes,
    showCadCallouts,
  ]);

  // 3b. Mount / unmount photorealistic Image-to-3D reconstructed model in the Studio viewport
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    let cancelled = false;

    const clearCurrentReconstructed = () => {
      if (eng.reconstructedBuilt) {
        eng.modelHolder.remove(eng.reconstructedBuilt.root);
        eng.reconstructedBuilt.dispose();
        eng.reconstructedBuilt = null;
      }
    };

    const rebuildCadFor = (target: THREE.Object3D) => {
      if (eng.cadGroup) {
        eng.scene.remove(eng.cadGroup);
        disposeObject3D(eng.cadGroup);
        eng.cadGroup = null;
      }
      const cad = buildCadDimensionGroup(target);
      cad.group.visible = eng.showCadCallouts;
      eng.scene.add(cad.group);
      eng.cadGroup = cad.group;
      eng.cadLengthAnchor.copy(cad.lengthAnchor);
      eng.cadHeightAnchor.copy(cad.heightAnchor);
      setCadDimensions({ lengthIn: cad.lengthInches, heightIn: cad.heightInches });
    };

    if (!reconstructedModel) {
      clearCurrentReconstructed();
      if (eng.currentModel) {
        eng.currentModel.root.visible = true;
        rebuildCadFor(eng.currentModel.root);
      }
      eng.requestRender();
      return;
    }

    const maxAniso = eng.renderer.capabilities.getMaxAnisotropy();
    void buildReconstructed3DModel({
      imageDataUrl: reconstructedModel.imageDataUrl,
      viewImages: reconstructedModel.viewImages,
      blueprint: reconstructedModel.blueprint,
      detailPreset: reconstructedModel.detailPreset,
      reliefMultiplier: reconstructedModel.reliefMultiplier,
      maxAnisotropy: Math.min(maxAniso, 8),
    })
      .then((built) => {
        if (cancelled) {
          built.dispose();
          return;
        }
        clearCurrentReconstructed();
        built.xrayEdgesGroup.visible = useViewportStore.getState().visualMode === 'xray';
        eng.reconstructedBuilt = built;
        eng.modelHolder.add(built.root);
        if (eng.currentModel) {
          eng.currentModel.root.visible = false;
        }
        rebuildCadFor(built.root);
        eng.requestRender();
      })
      .catch(() => {
        if (!cancelled) {
          pushToast({
            title: '3D Model Load Failed',
            description: 'Could not mount the reconstructed 3D mesh in the Studio viewport.',
            tone: 'error',
          });
          clearReconstructedModel();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reconstructedModel, clearReconstructedModel, pushToast]);

  // 4. Camera presets (including calibrated Down-the-Sights co-witness alignment)
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.userOrbitedWhileLocked = true;

    if (cameraPreset === 'ads' && eng.currentModel && !eng.reconstructedBuilt) {
      eng.currentModel.root.updateMatrixWorld(true);
      const slideGrp = eng.currentModel.slotGroups.SLIDE;
      const opticGrp = eng.currentModel.slotGroups.OPTIC;
      const refObj = opticGrp ?? slideGrp ?? eng.currentModel.root;
      const box = new THREE.Box3().setFromObject(refObj);
      const slideBox = slideGrp ? new THREE.Box3().setFromObject(slideGrp) : box;
      const opticComp = equipped.OPTIC ? COMPONENT_BY_ID[equipped.OPTIC] : null;
      const isReflex = Boolean(
        opticComp &&
          (opticComp.geometryVariant === 'optic-micro-reflex' ||
            opticComp.geometryVariant === 'optic-enclosed-match')
      );
      // Aim directly down the optic window axis or iron sight blade centerline
      const sightLineY = isReflex
        ? slideBox.max.y + (box.max.y - slideBox.max.y) * 0.56
        : slideBox.max.y + 0.085;
      const eyeX = slideBox.min.x - 1.55;
      const aimX = slideBox.max.x + 1.85;
      eng.cameraRig.setTarget([eyeX, sightLineY + 0.015, 0], [aimX, sightLineY, 0]);
    } else {
      const pose = CAMERA_PRESETS[cameraPreset];
      eng.cameraRig.setTarget(pose.position, pose.target);
    }
    eng.requestRender();
  }, [cameraPreset, cameraTransitionNonce, platformId, equipped.OPTIC]);

  // 5. Focus specific slot in viewport
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || !selectedSlot || focusSlotNonce === 0) return;
    eng.userOrbitedWhileLocked = true;
    const focus = getSlotFocusOffset(selectedSlot);
    eng.cameraRig.setTarget(focus.offset, focus.target);
    eng.requestRender();
  }, [focusSlotNonce, selectedSlot]);

  // 5b. Slide-lock chamber check inspection animation, mechanical audio & inspection camera glide
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || slideLockActionNonce === 0) return;

    const { audioEnabled: isAudioOn, audioVolume: vol } = usePreferencesStore.getState();
    studioAudio.playSlideLockCheck(isAudioOn, vol, slideLocked);

    if (slideLocked) {
      eng.slideLockPhase = 'pulling-back';
      eng.slideLockPhaseTimer = 0;
      eng.slideLockTarget = 1.07;

      // Remember current camera framing and glide smoothly to elevated chamber inspection angle
      if (!eng.savedCameraPos) {
        eng.savedCameraPos = eng.camera.position.clone();
        eng.savedCameraTarget = eng.controls.target.clone();
      }
      eng.userOrbitedWhileLocked = false;
      eng.cameraRig.setTarget([1.36, 2.02, 2.18], [-0.04, 1.24, 0]);
    } else {
      eng.slideLockPhase = 'releasing';
      eng.slideLockPhaseTimer = 0;
      eng.slideLockTarget = 0.0;

      // Smoothly return camera if user did not manually orbit during chamber inspection
      if (!eng.userOrbitedWhileLocked && eng.savedCameraPos && eng.savedCameraTarget) {
        eng.cameraRig.setTarget(
          [eng.savedCameraPos.x, eng.savedCameraPos.y, eng.savedCameraPos.z],
          [eng.savedCameraTarget.x, eng.savedCameraTarget.y, eng.savedCameraTarget.z]
        );
      }
      eng.savedCameraPos = null;
      eng.savedCameraTarget = null;
      eng.userOrbitedWhileLocked = false;
    }

    eng.requestRender();
  }, [slideLocked, slideLockActionNonce]);

  // 5c. Magazine drop & reload inspection animation + audio + R keyboard shortcut
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || magDropActionNonce === 0) return;

    const { audioEnabled: isAudioOn, audioVolume: vol } = usePreferencesStore.getState();
    studioAudio.playMagDropCheck(isAudioOn, vol, magDropped);
    eng.magDropTarget = magDropped ? 1 : 0;
    eng.magDropVel = magDropped ? 2.4 : -2.6;
    eng.requestRender();
  }, [magDropped, magDropActionNonce]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'r' || e.key === 'R') {
        if (!useViewportStore.getState().reconstructedModel) {
          useViewportStore.getState().toggleMagDrop();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  const handleExportActiveReconstructedGlb = async () => {
    const eng = engineRef.current;
    if (!eng?.reconstructedBuilt || !reconstructedModel) return;
    setExportingReconstructedGlb(true);
    try {
      const blob = await exportGroupToGlbBlob(eng.reconstructedBuilt.root);
      const slug =
        reconstructedModel.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'reconstructed-3d-model';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.glb`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast({
        title: 'Exported .GLB 3D model',
        description: `Saved ${slug}.glb from the active 3D Studio viewport.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not export .GLB file.',
        tone: 'error',
      });
    } finally {
      setExportingReconstructedGlb(false);
    }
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
            {reconstructedModel
              ? `${reconstructedModel.title} · AI 3D CAD Mode`
              : `${PLATFORMS[platformId].code} · CAD Callout Mode`}
          </div>
        </div>
      )}

      {/* Active AI Image-to-3D Reconstructed Model Banner (solid surface, zero backdrop-filter) */}
      {reconstructedModel && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#C7D2FE] bg-white px-3 py-1.5 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#4F46E5]" aria-hidden="true" />
          <span className="max-w-[180px] truncate text-[11px] font-semibold text-[#111827] sm:max-w-[260px]">
            AI 3D Model · {reconstructedModel.title}
          </span>
          <button
            type="button"
            disabled={exportingReconstructedGlb}
            onClick={handleExportActiveReconstructedGlb}
            className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F1F5F9] disabled:opacity-50"
          >
            {exportingReconstructedGlb ? 'Exporting...' : 'Export .GLB'}
          </button>
          <button
            type="button"
            onClick={() => clearReconstructedModel()}
            className="rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-medium text-white whitespace-nowrap transition-colors hover:bg-[#334155]"
          >
            Return to Modular Build
          </button>
        </div>
      )}

      {/* Active Down-the-Sights Co-Witness Sight Picture Chip */}
      {cameraPreset === 'ads' && !reconstructedModel && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-[#6366F1]/40 bg-white px-3 py-1.5 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#4F46E5]" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-[#111827]">
            Down-the-Sights
          </span>
          <span className="hidden text-[11px] text-[#64748B] sm:inline">
            {(() => {
              const oc = equipped.OPTIC ? COMPONENT_BY_ID[equipped.OPTIC] : null;
              if (!oc || oc.geometryVariant === 'optic-iron-sights') {
                return 'Iron Sights · Center Hold Alignment';
              }
              if (oc.geometryVariant === 'optic-enclosed-match') {
                return `${oc.name} · Lower 1/3 Co-Witness`;
              }
              return `${oc.name} · Absolute Co-Witness`;
            })()}
          </span>
          <button
            type="button"
            onClick={() => setCameraPreset('iso')}
            className="ml-1 rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-medium text-white transition-colors hover:bg-[#334155]"
          >
            Exit Sights
          </button>
        </div>
      )}

      {/* Active Slide-Lock Chamber Check Inspection Status Chip (solid surface, non-occluding) */}
      {slideLocked && !reconstructedModel && (
        <div
          className={`pointer-events-auto absolute ${
            cameraPreset === 'ads' ? 'top-24' : 'top-14'
          } left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-[#6366F1]/40 bg-white px-3 py-1.5 shadow-sm`}
        >
          <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-[#111827]">
            Chamber Check · Clear
          </span>
          <span className="hidden text-[11px] text-[#64748B] sm:inline">
            {PLATFORMS[platformId].dimensions.isTubularReceiver
              ? 'Bolt locked open'
              : 'Slide locked open'}
          </span>
          <button
            type="button"
            onClick={toggleSlideLock}
            className="ml-1 rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-medium text-white transition-colors hover:bg-[#334155]"
          >
            Release Slide
          </button>
        </div>
      )}

      {/* Active Magazine Drop Inspection Chip */}
      {magDropped && !reconstructedModel && (
        <div
          className={`pointer-events-auto absolute ${
            slideLocked ? 'top-24' : 'top-14'
          } left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-white px-3 py-1.5 shadow-sm`}
        >
          <span className="h-2 w-2 rounded-full bg-[#D97706]" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-[#111827]">
            Magazine Dropped
          </span>
          <span className="hidden text-[11px] text-[#64748B] sm:inline">
            Brass dummy round &amp; feed lips exposed
          </span>
          <button
            type="button"
            onClick={toggleMagDrop}
            className="ml-1 rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-medium text-white transition-colors hover:bg-[#334155]"
          >
            Seat Mag (R)
          </button>
        </div>
      )}

      {/* Active 360 Turntable Recording Banner */}
      {isRecordingTurntable && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#DC2626]/30 bg-white px-3.5 py-1.5 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#DC2626]" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-[#111827]">
            Recording 360° Studio Turntable (.webm)...
          </span>
        </div>
      )}

      {/* Contextual hover hint when pointing at the 3D Slide or Magazine */}
      {(hoveredSlot === 'SLIDE' || hoveredSlot === 'MAG') && !isDraggingOver && !reconstructedModel && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 z-10 -translate-x-1/2 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] shadow-xs">
          {hoveredSlot === 'SLIDE'
            ? slideLocked
              ? 'Click slide to release back into battery'
              : 'Click slide for slide-lock chamber check'
            : magDropped
              ? 'Click magazine (or press R) to seat into magwell'
              : 'Click magazine (or press R) to drop & inspect dummy round'}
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
