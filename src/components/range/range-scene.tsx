import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { studioAudio } from '../../lib/simulation/audio';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useRangeStore } from '../../stores/range-store';
import { StudioMaterialPool } from '../three/material-pool';
import { buildPlatformModel } from '../three/model-factory';
import {
  detectSoftwareWebGL,
  disposeObject3D,
  getQualityProfile,
  isWebGLAvailable,
} from '../three/webgl-utils';
import {
  createPaperTargetTexture,
  drawPaperTarget,
  evaluatePaperHit,
} from './paper-target-canvas';

const _rayCenter = new THREE.Vector2(0, 0);

interface HitFlash {
  mesh: THREE.Mesh;
  life: number;
}

export const RangeScene: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<{ text: string; points: number } | null>(null);

  const platformId = useCustomizationStore((s) => s.platformId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);

  const layout = useRangeStore((s) => s.layout);
  const distanceM = useRangeStore((s) => s.distanceM);
  const reticleStyle = useRangeStore((s) => s.reticleStyle);
  const resetNonce = useRangeStore((s) => s.resetNonce);
  const recordShot = useRangeStore((s) => s.recordShot);

  const renderQuality = usePreferencesStore((s) => s.renderQuality);

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    paperCanvasCtx: CanvasRenderingContext2D;
    paperTexture: THREE.CanvasTexture;
    steelGroup: THREE.Group;
    paperGroup: THREE.Group;
    moverGroup: THREE.Group;
    steelPivot: THREE.Group;
    targetMeshes: THREE.Object3D[];
    hitFlashes: HitFlash[];
    aimYaw: number;
    aimPitch: number;
    targetYaw: number;
    targetPitch: number;
    recoilKick: number;
    steelTilt: number;
    moverPhase: number;
    viewModelHolder: THREE.Group;
    materialPool: StudioMaterialPool;
    fireVirtualShot: () => void;
  } | null>(null);

  const stateRefs = useRef({ layout, distanceM, recordShot });
  stateRefs.current = { layout, distanceM, recordShot };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!isWebGLAvailable()) {
      setWebglError('WebGL is unavailable in this browser environment.');
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL();
    const profile = getQualityProfile(renderQuality, isSoftwareGl);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFF3F8');
    scene.fog = new THREE.Fog('#EFF3F8', 16, 46);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(0, 1.65, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: profile.antialias,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(profile.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = profile.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.cursor = 'crosshair';
    container.innerHTML = '';
    container.appendChild(canvas);

    // Studio environment lighting
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 1.0);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#FFFDF8', 1.35);
    key.position.set(5, 9, 7);
    key.castShadow = profile.shadows;
    key.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    key.shadow.camera.left = -10;
    key.shadow.camera.right = 10;
    key.shadow.camera.top = 10;
    key.shadow.camera.bottom = -10;
    key.shadow.bias = -0.0005;
    scene.add(key);

    // Architectural bright studio indoor range hall
    const hallFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 48),
      new THREE.MeshStandardMaterial({ color: '#E8EDF4', roughness: 0.88, metalness: 0.05 })
    );
    hallFloor.rotation.x = -Math.PI / 2;
    hallFloor.receiveShadow = true;
    scene.add(hallFloor);

    const grid = new THREE.GridHelper(34, 34, 0xcbd5e1, 0xdbe3ee);
    grid.position.y = 0.01;
    scene.add(grid);

    // Light studio architectural side walls & backstop wall
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#F8FAFC',
      roughness: 0.92,
      metalness: 0.02,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), wallMat);
    backWall.position.set(0, 6, -24);
    scene.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(44, 12), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-9, 6, -6);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(44, 12), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(9, 6, -6);
    scene.add(rightWall);

    // Clean lane markers along floor
    const laneStripeMat = new THREE.MeshBasicMaterial({ color: '#CBD5E1' });
    [-2.5, 2.5].forEach((x) => {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 30), laneStripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(x, 0.015, -8);
      scene.add(stripe);
    });

    // Overhead studio light baffles
    const baffleMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      emissive: '#FFFFFF',
      emissiveIntensity: 0.55,
      roughness: 0.5,
    });
    for (let z = -2; z >= -20; z -= 6) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(10, 0.12, 0.9), baffleMat);
      panel.position.set(0, 5.4, z);
      scene.add(panel);
    }

    const standMat = new THREE.MeshStandardMaterial({
      color: '#64748B',
      metalness: 0.5,
      roughness: 0.45,
    });

    const targetMeshes: THREE.Object3D[] = [];

    // -------- TARGET 1 (Left): Reactive Steel Plate --------
    const steelGroup = new THREE.Group();
    steelGroup.position.set(-2.5, 0, -9);

    const steelBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.7), standMat);
    steelBase.position.y = 0.04;
    const steelPost = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.32, 16), standMat);
    steelPost.position.y = 0.7;
    steelGroup.add(steelBase, steelPost);

    const steelPivot = new THREE.Group();
    steelPivot.position.set(0, 1.38, 0);
    const steelPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.05, 32).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: '#E2E8F0',
        metalness: 0.85,
        roughness: 0.25,
      })
    );
    steelPlate.position.y = 0.36;
    steelPlate.castShadow = true;
    steelPlate.userData = { targetType: 'steel' };
    targetMeshes.push(steelPlate);

    const steelRing = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.14, 24),
      new THREE.MeshBasicMaterial({ color: '#6366F1' })
    );
    steelRing.position.set(0, 0.36, 0.032);
    steelPivot.add(steelPlate, steelRing);
    steelGroup.add(steelPivot);
    scene.add(steelGroup);

    // -------- TARGET 2 (Center): CanvasTexture Paper Target --------
    const paperGroup = new THREE.Group();
    paperGroup.position.set(0, 0, -9);

    const paperFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.48, 0.06), standMat);
    paperFrame.position.set(0, 1.68, -0.04);
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.7, 0.07), standMat);
    legL.position.set(-0.66, 0.85, -0.04);
    const legR = legL.clone();
    legR.position.x = 0.66;
    paperGroup.add(paperFrame, legL, legR);

    const paperTexBundle = createPaperTargetTexture(
      Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
    );
    const paperPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.38, 1.38),
      new THREE.MeshStandardMaterial({
        map: paperTexBundle.texture,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    paperPlane.position.set(0, 1.68, 0.005);
    paperPlane.userData = { targetType: 'paper' };
    targetMeshes.push(paperPlane);
    paperGroup.add(paperPlane);
    scene.add(paperGroup);

    // -------- TARGET 3 (Right): Animated Kinetic Mover --------
    const moverGroup = new THREE.Group();
    moverGroup.position.set(2.5, 0, -10.5);

    const railTrack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.12), standMat);
    railTrack.position.set(0, 0.96, 0);
    const railLegL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 0.08), standMat);
    railLegL.position.set(-1.5, 0.48, 0);
    const railLegR = railLegL.clone();
    railLegR.position.x = 1.5;

    const moverCarrier = new THREE.Group();
    moverCarrier.position.set(0, 1.0, 0);
    const moverNeck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.08), standMat);
    moverNeck.position.y = 0.21;
    const moverTarget = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.82, 0.06),
      new THREE.MeshStandardMaterial({
        color: '#6366F1',
        roughness: 0.45,
        metalness: 0.25,
      })
    );
    moverTarget.position.y = 0.72;
    moverTarget.castShadow = true;
    moverTarget.userData = { targetType: 'mover' };
    targetMeshes.push(moverTarget);

    const moverCenter = new THREE.Mesh(
      new THREE.CircleGeometry(0.15, 24),
      new THREE.MeshBasicMaterial({ color: '#FFFFFF' })
    );
    moverCenter.position.set(0, 0.72, 0.036);
    moverCarrier.add(moverNeck, moverTarget, moverCenter);
    moverGroup.userData.carrier = moverCarrier;
    moverGroup.add(railTrack, railLegL, railLegR, moverCarrier);
    scene.add(moverGroup);

    // Foreground stylized preview of user's active customized build attached to camera
    const materialPool = new StudioMaterialPool(Math.min(renderer.capabilities.getMaxAnisotropy(), 4));
    const viewModelHolder = new THREE.Group();
    viewModelHolder.position.set(0.32, -0.36, -0.95);
    viewModelHolder.rotation.set(0, Math.PI / 2, 0);
    viewModelHolder.scale.setScalar(0.18);
    camera.add(viewModelHolder);
    scene.add(camera);

    const hitFlashes: HitFlash[] = [];
    const flashGeo = new THREE.RingGeometry(0.035, 0.09, 20);
    const raycaster = new THREE.Raycaster();

    const spawnHitMarker = (pos: THREE.Vector3, colorHex: string) => {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(flashGeo, mat);
      ring.position.copy(pos);
      ring.position.z += 0.04;
      scene.add(ring);
      hitFlashes.push({ mesh: ring, life: 1.0 });
    };

    const fireVirtualShot = () => {
      const eng = engineRef.current;
      if (!eng) return;

      const prefs = usePreferencesStore.getState();
      const custom = useCustomizationStore.getState();
      const stats = calculateBuildStatistics({
        platformId: custom.platformId,
        globalFinish: custom.globalFinish,
        equipped: custom.equipped,
        slotFinishes: custom.slotFinishes,
      });

      // Deterministic fictional sway scaled by virtual accuracy rating (never random ballistics)
      const stabilityFactor = (100 - stats.virtualAccuracyRating) / 100;
      const swayPhase = performance.now() * 0.004;
      _rayCenter.set(
        Math.sin(swayPhase) * stabilityFactor * 0.012,
        Math.cos(swayPhase * 1.3) * stabilityFactor * 0.012
      );

      // Arcade recoil kick scaled gently by fictional recoil rating
      const recoilStrength = 0.055 + ((100 - stats.fictionalRecoilRating) / 100) * 0.06;
      eng.recoilKick = Math.min(0.18, eng.recoilKick + recoilStrength);

      studioAudio.playVirtualPulse(prefs.audioEnabled, prefs.audioVolume);

      raycaster.setFromCamera(_rayCenter, camera);
      const visibleTargets = targetMeshes.filter((m) => {
        let cur: THREE.Object3D | null = m;
        while (cur) {
          if (!cur.visible) return false;
          cur = cur.parent;
        }
        return true;
      });

      const hits = raycaster.intersectObjects(visibleTargets, false);
      if (hits.length === 0) {
        stateRefs.current.recordShot({ hit: false, targetType: 'miss', points: 0 });
        setLastFeedback({ text: 'Miss', points: 0 });
        return;
      }

      const hit = hits[0];
      const targetType = hit.object.userData.targetType as 'steel' | 'paper' | 'mover';

      if (targetType === 'steel') {
        eng.steelTilt = -0.68;
        spawnHitMarker(hit.point, '#6366F1');
        studioAudio.playSteelPing(prefs.audioEnabled, prefs.audioVolume);
        stateRefs.current.recordShot({ hit: true, targetType: 'steel', points: 10 });
        setLastFeedback({ text: 'Steel Ring +10', points: 10 });
      } else if (targetType === 'mover') {
        spawnHitMarker(hit.point, '#16A34A');
        studioAudio.playSteelPing(prefs.audioEnabled, prefs.audioVolume);
        stateRefs.current.recordShot({ hit: true, targetType: 'mover', points: 15 });
        setLastFeedback({ text: 'Kinetic Hit +15', points: 15 });
      } else if (targetType === 'paper' && hit.uv) {
        const evalRes = evaluatePaperHit(hit.uv.x, hit.uv.y);
        spawnHitMarker(hit.point, '#4F46E5');
        studioAudio.playPaperThud(prefs.audioEnabled, prefs.audioVolume);
        stateRefs.current.recordShot({
          hit: true,
          targetType: 'paper',
          points: evalRes.ringScore,
          paperHit: {
            u: hit.uv.x,
            v: hit.uv.y,
            mmX: evalRes.mmX,
            mmY: evalRes.mmY,
            ringScore: evalRes.ringScore,
          },
        });
        drawPaperTarget(eng.paperCanvasCtx, 512, useRangeStore.getState().paperHits);
        eng.paperTexture.needsUpdate = true;
        setLastFeedback({
          text: evalRes.ringScore === 10 ? 'Bullseye 10-Ring' : `Paper ${evalRes.ringScore}-Ring`,
          points: evalRes.ringScore,
        });
      }
    };

    engineRef.current = {
      scene,
      camera,
      renderer,
      paperCanvasCtx: paperTexBundle.ctx,
      paperTexture: paperTexBundle.texture,
      steelGroup,
      paperGroup,
      moverGroup,
      steelPivot,
      targetMeshes,
      hitFlashes,
      aimYaw: 0,
      aimPitch: 0,
      targetYaw: 0,
      targetPitch: 0,
      recoilKick: 0,
      steelTilt: 0,
      moverPhase: 0,
      viewModelHolder,
      materialPool,
      fireVirtualShot,
    };

    const onPointerMove = (e: PointerEvent) => {
      const eng = engineRef.current;
      if (!eng) return;
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      eng.targetYaw = -nx * 0.42;
      eng.targetPitch = -ny * 0.22;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      engineRef.current?.fireVirtualShot();
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 200);
      const h = Math.max(Math.floor(entry.contentRect.height), 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    // Paced animation loop (software-WebGL safe with afterDraw)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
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
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;

      const eng = engineRef.current;
      if (eng) {
        // Smooth virtual aiming camera
        eng.aimYaw = THREE.MathUtils.damp(eng.aimYaw, eng.targetYaw, 10, dt);
        eng.aimPitch = THREE.MathUtils.damp(eng.aimPitch, eng.targetPitch, 10, dt);
        eng.recoilKick = THREE.MathUtils.damp(eng.recoilKick, 0, 12, dt);

        camera.rotation.order = 'YXZ';
        camera.rotation.y = eng.aimYaw;
        camera.rotation.x = eng.aimPitch + eng.recoilKick * 0.45;

        // Subtle viewmodel recoil motion
        eng.viewModelHolder.position.z = -0.95 + eng.recoilKick * 0.25;
        eng.viewModelHolder.rotation.z = eng.recoilKick * 0.8;

        // Reactive steel plate spring return
        eng.steelTilt = THREE.MathUtils.damp(eng.steelTilt, 0, 5.5, dt);
        eng.steelPivot.rotation.x = eng.steelTilt;

        // Moving kinetic sled
        eng.moverPhase += dt * (stateRefs.current.layout === 'moving-drill' ? 1.85 : 1.05);
        const carrier = eng.moverGroup.userData.carrier as THREE.Group;
        if (carrier) {
          carrier.position.x = Math.sin(eng.moverPhase) * 1.15;
        }

        // Fade hit ring flashes
        for (let i = eng.hitFlashes.length - 1; i >= 0; i--) {
          const f = eng.hitFlashes[i];
          f.life -= dt * 2.2;
          if (f.life <= 0) {
            scene.remove(f.mesh);
            (f.mesh.material as THREE.Material).dispose();
            eng.hitFlashes.splice(i, 1);
          } else {
            const s = 1 + (1 - f.life) * 1.8;
            f.mesh.scale.setScalar(s);
            (f.mesh.material as THREE.MeshBasicMaterial).opacity = f.life;
          }
        }
      }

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
      disposeObject3D(viewModelHolder, materialPool.getProtectedMaterialSet());
      materialPool.dispose();
      paperTexBundle.texture.dispose();
      flashGeo.dispose();
      envRT.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, [renderQuality]);

  // Sync user's customized build into the foreground range preview model
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    while (eng.viewModelHolder.children.length > 0) {
      const child = eng.viewModelHolder.children[0];
      eng.viewModelHolder.remove(child);
      disposeObject3D(child, eng.materialPool.getProtectedMaterialSet());
    }

    const built = buildPlatformModel({
      platformId,
      equipped,
      previewComponentId: null,
      materialPool: eng.materialPool,
    });
    eng.materialPool.syncMaterials({
      globalFinish,
      slotFinishes,
      visualMode: 'classic',
      selectedSlot: null,
      hoveredSlot: null,
      previewSlot: null,
    });
    eng.viewModelHolder.add(built.root);
  }, [platformId, equipped, globalFinish, slotFinishes]);

  // Sync target layout and distance
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const zBase = distanceM === 10 ? -6.8 : distanceM === 15 ? -10.0 : -15.5;

    eng.steelGroup.visible = layout === 'standard' || layout === 'speed-steel';
    eng.paperGroup.visible = layout === 'standard' || layout === 'precision-paper';
    eng.moverGroup.visible = layout === 'standard' || layout === 'moving-drill';

    if (layout === 'precision-paper') {
      eng.paperGroup.position.set(0, 0, zBase);
    } else if (layout === 'speed-steel') {
      eng.steelGroup.position.set(0, 0, zBase);
    } else if (layout === 'moving-drill') {
      eng.moverGroup.position.set(0, 0, zBase);
    } else {
      eng.steelGroup.position.set(-2.45, 0, zBase);
      eng.paperGroup.position.set(0, 0, zBase);
      eng.moverGroup.position.set(2.55, 0, zBase - 1.2);
    }
  }, [layout, distanceM]);

  // Clear paper CanvasTexture when session resets
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    drawPaperTarget(eng.paperCanvasCtx, 512, []);
    eng.paperTexture.needsUpdate = true;
    setLastFeedback(null);
  }, [resetNonce]);

  if (webglError) {
    return (
      <div className="flex h-full items-center justify-center bg-[#F4F6FA] p-6">
        <p className="text-sm text-[#64748B]">{webglError}</p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-[#EFF3F8]">
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive Virtual Target Range" />

      {/* Crisp Minimal Center Aiming Reticle */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        {reticleStyle === 'ring' && (
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
            <circle cx="18" cy="18" r="11" stroke="#4F46E5" strokeWidth="1.5" strokeOpacity="0.85" />
            <circle cx="18" cy="18" r="2" fill="#4F46E5" />
            <path d="M18 3V8M18 28V33M3 18H8M28 18H33" stroke="#111827" strokeWidth="1.2" strokeOpacity="0.55" />
          </svg>
        )}
        {reticleStyle === 'dot' && (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="3" fill="#4F46E5" />
            <circle cx="12" cy="12" r="6" stroke="#111827" strokeWidth="1" strokeOpacity="0.35" />
          </svg>
        )}
        {reticleStyle === 'crosshair' && (
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
            <path
              d="M18 4V14M18 22V32M4 18H14M22 18H32"
              stroke="#111827"
              strokeWidth="1.4"
              strokeOpacity="0.75"
            />
            <circle cx="18" cy="18" r="1.5" fill="#4F46E5" />
          </svg>
        )}
      </div>

      {/* Subtle Bottom Aiming Hint & Last Shot Readout */}
      <div className="pointer-events-none absolute right-4 bottom-4 left-4 flex items-center justify-between">
        <div className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#64748B] shadow-xs">
          Move cursor to aim · Click viewport to trigger virtual shot (Fictional Arcade Simulation)
        </div>

        {lastFeedback && (
          <div className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs font-semibold text-[#111827] shadow-xs tabular-nums">
            <span className={lastFeedback.points > 0 ? 'text-[#4F46E5]' : 'text-[#94A3B8]'}>
              {lastFeedback.text}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
