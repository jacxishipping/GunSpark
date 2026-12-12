import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { studioAudio } from '../../lib/simulation/audio';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { computeBallisticOffsetMm, useRangeStore } from '../../stores/range-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import { useVaultStore } from '../../stores/vault-store';
import { StudioMaterialPool } from '../three/material-pool';
import { buildPlatformModel, type BuiltPlatformModel } from '../three/model-factory';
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
const _particleDummy = new THREE.Object3D();
const _particleColor = new THREE.Color();
const MAX_PAPER_PARTICLES = 120;

interface HitFlash {
  mesh: THREE.Mesh;
  life: number;
}

interface PaperParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  age: number;
  maxAge: number;
}

export const RangeScene: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<{ text: string; points: number } | null>(null);

  const platformId = useCustomizationStore((s) => s.platformId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const customFinishes = useFinishStore((s) => s.customFinishes);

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
    // Procedural second-order spring kinematics for the 3D viewmodel
    recoilBackPos: number;
    recoilBackVel: number;
    recoilPitchPos: number;
    recoilPitchVel: number;
    recoilRollPos: number;
    recoilRollVel: number;
    recoilYawPos: number;
    recoilYawVel: number;
    slideCycleTime: number; // < 0 when idle; advances from 0..0.14s on shot
    triggerCycleTime: number; // < 0 when idle; advances from 0..0.12s on shot
    muzzleFlashLife: number; // 1 -> 0
    shotCountParity: number;
    idlePhase: number;
    steelTilt: number;
    paperTilt: number;
    paperTiltVel: number;
    paperTearProgress: number; // < 1 while latest paper tear is ripping open
    paperParticles: PaperParticle[];
    paperParticleCursor: number;
    paperParticleMesh: THREE.InstancedMesh;
    moverPhase: number;
    viewModelHolder: THREE.Group;
    recoilRig: THREE.Group;
    muzzlePulseMesh: THREE.Mesh;
    muzzlePulseLight: THREE.PointLight;
    activeModel: BuiltPlatformModel | null;
    activePlatformId: string;
    slideBaseX: number;
    opticBaseX: number;
    triggerBaseX: number;
    barrelBaseRotZ: number;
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

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.04, 80);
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
    // Framed cleanly inside the lower-right frustum (halfHeight ≈ 0.36 at z = -0.94)
    viewModelHolder.position.set(0.24, -0.175, -0.94);
    // +X of model points downrange (-Z in camera space), angled inward to reveal side profile & slide action
    viewModelHolder.rotation.set(0, Math.PI / 2 + 0.15, 0);
    viewModelHolder.scale.setScalar(0.175);

    // Dedicated local-axis recoil rig (+X forward/muzzle, +Y up, +Z right)
    const recoilRig = new THREE.Group();
    viewModelHolder.add(recoilRig);

    // Stylized CAD/arcade muzzle impulse flare & transient studio rim glow
    const muzzlePulseGeo = new THREE.ConeGeometry(0.22, 0.72, 12, 1, true);
    muzzlePulseGeo.rotateZ(-Math.PI / 2);
    const muzzlePulseMat = new THREE.MeshBasicMaterial({
      color: '#818CF8',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const muzzlePulseMesh = new THREE.Mesh(muzzlePulseGeo, muzzlePulseMat);
    muzzlePulseMesh.position.set(1.75, 0.34, 0);
    muzzlePulseMesh.visible = false;
    recoilRig.add(muzzlePulseMesh);

    const muzzlePulseLight = new THREE.PointLight('#A5B4FC', 0, 2.8);
    muzzlePulseLight.position.set(1.85, 0.36, 0);
    recoilRig.add(muzzlePulseLight);

    camera.add(viewModelHolder);
    scene.add(camera);

    const hitFlashes: HitFlash[] = [];
    const flashGeo = new THREE.RingGeometry(0.035, 0.09, 20);
    const raycaster = new THREE.Raycaster();

    // Pooled InstancedMesh for subtle fluttering paper shreds & fiber dust spray
    const paperParticleGeo = new THREE.PlaneGeometry(0.024, 0.013);
    const paperParticleMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const paperParticleMesh = new THREE.InstancedMesh(
      paperParticleGeo,
      paperParticleMat,
      MAX_PAPER_PARTICLES
    );
    paperParticleMesh.frustumCulled = false;
    paperParticleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const paperParticles: PaperParticle[] = [];
    _particleDummy.position.set(0, -100, 0);
    _particleDummy.scale.setScalar(0);
    _particleDummy.updateMatrix();
    for (let i = 0; i < MAX_PAPER_PARTICLES; i++) {
      paperParticles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        scale: 0,
        age: 0,
        maxAge: 0.6,
      });
      paperParticleMesh.setMatrixAt(i, _particleDummy.matrix);
      paperParticleMesh.setColorAt(i, _particleColor.set('#FFFFFF'));
    }
    paperParticleMesh.instanceMatrix.needsUpdate = true;
    if (paperParticleMesh.instanceColor) paperParticleMesh.instanceColor.needsUpdate = true;
    scene.add(paperParticleMesh);

    const spawnPaperSpray = (pos: THREE.Vector3, ringScore: number) => {
      const eng = engineRef.current;
      if (!eng) return;

      const burstCount = 18;
      for (let i = 0; i < burstCount; i++) {
        const idx = eng.paperParticleCursor % MAX_PAPER_PARTICLES;
        eng.paperParticleCursor++;
        const p = eng.paperParticles[idx];

        const angle = Math.random() * Math.PI * 2;
        const radialSpeed = 0.25 + Math.random() * 1.15;
        // Mix of crisp entry-side paper flecks (+Z) and exit-side fiber puff (-Z)
        const forwardSpray = i < 11 ? 0.35 + Math.random() * 0.95 : -(0.55 + Math.random() * 1.45);

        p.active = true;
        p.x = pos.x + (Math.random() - 0.5) * 0.025;
        p.y = pos.y + (Math.random() - 0.5) * 0.025;
        p.z = pos.z + (i < 11 ? 0.022 : -0.028);
        p.vx = Math.cos(angle) * radialSpeed;
        p.vy = Math.sin(angle) * radialSpeed + 0.28 + Math.random() * 0.35;
        p.vz = forwardSpray;
        p.rx = Math.random() * Math.PI;
        p.ry = Math.random() * Math.PI;
        p.rz = Math.random() * Math.PI;
        p.vrx = (Math.random() - 0.5) * 14;
        p.vry = (Math.random() - 0.5) * 14;
        p.vrz = (Math.random() - 0.5) * 12;
        p.scale = 0.55 + Math.random() * 1.05;
        p.age = 0;
        p.maxAge = 0.42 + Math.random() * 0.45;

        // Archival paper white, soft slate flecks, plus subtle indigo shreds on 10-ring hits
        if (ringScore === 10 && i % 3 === 0) {
          _particleColor.set('#6366F1');
        } else if (i % 4 === 0) {
          _particleColor.set('#CBD5E1');
        } else if (i % 5 === 0) {
          _particleColor.set('#94A3B8');
        } else {
          _particleColor.set('#FCFDFE');
        }
        eng.paperParticleMesh.setColorAt(idx, _particleColor);
      }
      if (eng.paperParticleMesh.instanceColor) {
        eng.paperParticleMesh.instanceColor.needsUpdate = true;
      }
    };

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

      const rangeState = useRangeStore.getState();

      // Deterministic sway + sight-zero / ballistic POI shift
      const stabilityFactor = (100 - stats.virtualAccuracyRating) / 100;
      const swayPhase = performance.now() * 0.004;
      const ballistic = computeBallisticOffsetMm(
        rangeState.distanceM,
        rangeState.zeroDistanceM,
        rangeState.windageClicks,
        rangeState.elevationClicks,
        rangeState.caliberProfile
      );
      const zDist = rangeState.distanceM === 10 ? 6.8 : rangeState.distanceM === 15 ? 10.0 : 15.5;
      const halfHeightWorld = zDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const worldPerMm = 1.55 / 420;
      const ndcBallisticX = (ballistic.dxMm * worldPerMm) / Math.max(0.1, halfHeightWorld * camera.aspect);
      const ndcBallisticY = (ballistic.dyMm * worldPerMm) / Math.max(0.1, halfHeightWorld);

      _rayCenter.set(
        Math.sin(swayPhase) * stabilityFactor * 0.012 + ndcBallisticX,
        Math.cos(swayPhase * 1.3) * stabilityFactor * 0.012 + ndcBallisticY
      );

      // Automatic Range-to-Vault round count tracking & cleaning alert flag
      if (rangeState.linkedVaultFirearmId) {
        const vault = useVaultStore.getState();
        const linked = vault.firearms.find((f) => f.id === rangeState.linkedVaultFirearmId);
        if (linked) {
          const prevRounds = linked.roundCount;
          const nextRounds = prevRounds + 1;
          vault.addRounds(linked.id, 1);
          const threshold = Math.max(50, rangeState.cleaningThresholdRounds);
          if (Math.floor(prevRounds / threshold) < Math.floor(nextRounds / threshold)) {
            if (linked.status !== 'cleaning') {
              vault.updateStatus(linked.id, 'cleaning');
            }
            prefs.pushToast({
              title: `${linked.nickname} due for cleaning`,
              description: `Reached ${nextRounds.toLocaleString()} rounds (${threshold}-round maintenance interval). Status flagged in Gun Vault.`,
              tone: 'info',
            });
          }
        }
      }

      // Automatic Virtual Range -> Vault Ammo Stock deduction
      if (rangeState.linkedAmmoLotId && rangeState.autoDeductAmmo) {
        const logistics = useVaultLogisticsStore.getState();
        const linkedLot = logistics.ammoLots.find((l) => l.id === rangeState.linkedAmmoLotId);
        if (linkedLot && linkedLot.roundsOnHand > 0) {
          logistics.adjustAmmoRounds(linkedLot.id, -1);
          rangeState.incrementSessionAmmoSpent();
          if (linkedLot.roundsOnHand === 1) {
            prefs.pushToast({
              title: `${linkedLot.brand} ${linkedLot.caliber} depleted`,
              description: 'Ammo lot reached 0 rounds on hand in Gun Vault inventory.',
              tone: 'warning',
            });
          }
        }
      }

      // Arcade recoil kick scaled by fictional recoil control rating & build mass
      const recoilScale = 0.72 + ((100 - stats.fictionalRecoilRating) / 100) * 0.78;
      const recoilStrength = 0.048 * recoilScale;
      eng.recoilKick = Math.min(0.16, eng.recoilKick + recoilStrength);

      // Inject crisp physical spring impulses into the 3D pistol recoil rig
      eng.shotCountParity *= -1;
      eng.recoilBackVel += 5.4 * recoilScale; // sharp rearward kickback (-X)
      eng.recoilPitchVel += 7.4 * recoilScale; // unmistakable muzzle rise (+Z rotation)
      eng.recoilRollVel += (0.65 + (eng.shotCountParity > 0 ? 0.25 : -0.16)) * recoilScale;
      eng.recoilYawVel += eng.shotCountParity * 0.45 * recoilScale;

      // Trigger slide blowback cycle, trigger pull, and brief optical muzzle pulse
      eng.slideCycleTime = 0;
      eng.triggerCycleTime = 0;
      eng.muzzleFlashLife = 1.0;

      studioAudio.playVirtualShotBlast(prefs.audioEnabled, prefs.audioVolume, {
        platformId: custom.platformId,
        muzzleId: custom.equipped.MUZZLE,
        recoilRating: stats.fictionalRecoilRating,
      });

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
        spawnPaperSpray(hit.point, evalRes.ringScore);
        eng.paperTiltVel -= 1.45;
        eng.paperTearProgress = 0.08;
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
        drawPaperTarget(eng.paperCanvasCtx, 512, useRangeStore.getState().paperHits, eng.paperTearProgress);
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
      recoilBackPos: 0,
      recoilBackVel: 0,
      recoilPitchPos: 0,
      recoilPitchVel: 0,
      recoilRollPos: 0,
      recoilRollVel: 0,
      recoilYawPos: 0,
      recoilYawVel: 0,
      slideCycleTime: -1,
      triggerCycleTime: -1,
      muzzleFlashLife: 0,
      shotCountParity: 1,
      idlePhase: 0,
      steelTilt: 0,
      paperTilt: 0,
      paperTiltVel: 0,
      paperTearProgress: 1,
      paperParticles,
      paperParticleCursor: 0,
      paperParticleMesh,
      moverPhase: 0,
      viewModelHolder,
      recoilRig,
      muzzlePulseMesh,
      muzzlePulseLight,
      activeModel: null,
      activePlatformId: 'compact',
      slideBaseX: 0,
      opticBaseX: 0,
      triggerBaseX: 0,
      barrelBaseRotZ: 0,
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

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      engineRef.current?.fireVirtualShot();
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);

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
        const prevYaw = eng.aimYaw;
        const prevPitch = eng.aimPitch;
        eng.aimYaw = THREE.MathUtils.damp(eng.aimYaw, eng.targetYaw, 10, dt);
        eng.aimPitch = THREE.MathUtils.damp(eng.aimPitch, eng.targetPitch, 10, dt);
        eng.recoilKick = THREE.MathUtils.damp(eng.recoilKick, 0, 12, dt);

        camera.rotation.order = 'YXZ';
        camera.rotation.y = eng.aimYaw;
        camera.rotation.x = eng.aimPitch + eng.recoilKick * 0.42;

        // Second-order damped spring physics for procedural recoil kickback & recovery
        // Sub-step integration keeps springs rock-solid even on slower software WebGL frames
        const steps = dt > 0.03 ? 2 : 1;
        const subDt = dt / steps;
        for (let s = 0; s < steps; s++) {
          // Rearward linear recoil spring (stiff return, slight crisp settle)
          const backAcc = -260 * eng.recoilBackPos - 24 * eng.recoilBackVel;
          eng.recoilBackVel += backAcc * subDt;
          eng.recoilBackPos = Math.max(-0.18, Math.min(0.75, eng.recoilBackPos + eng.recoilBackVel * subDt));

          // Muzzle flip pitch spring (fast upward snap, weighted wrist recovery)
          const pitchAcc = -195 * eng.recoilPitchPos - 19 * eng.recoilPitchVel;
          eng.recoilPitchVel += pitchAcc * subDt;
          eng.recoilPitchPos = Math.max(-0.08, Math.min(0.55, eng.recoilPitchPos + eng.recoilPitchVel * subDt));

          // Subtle wrist torque roll & yaw recovery
          const rollAcc = -210 * eng.recoilRollPos - 22 * eng.recoilRollVel;
          eng.recoilRollVel += rollAcc * subDt;
          eng.recoilRollPos += eng.recoilRollVel * subDt;

          const yawAcc = -220 * eng.recoilYawPos - 23 * eng.recoilYawVel;
          eng.recoilYawVel += yawAcc * subDt;
          eng.recoilYawPos += eng.recoilYawVel * subDt;
        }

        // Subtle organic breathing sway + aiming drag inertia
        eng.idlePhase += dt * 1.9;
        const swayY = Math.sin(eng.idlePhase) * 0.018;
        const swayZ = Math.cos(eng.idlePhase * 0.7) * 0.012;
        const aimDragYaw = THREE.MathUtils.clamp((eng.aimYaw - prevYaw) * 1.4, -0.06, 0.06);
        const aimDragPitch = THREE.MathUtils.clamp((eng.aimPitch - prevPitch) * 1.2, -0.05, 0.05);

        // Apply spring kickback, muzzle rise, and wrist torque to local-axis recoilRig
        eng.recoilRig.position.set(
          -eng.recoilBackPos * 1.25,
          swayY + eng.recoilPitchPos * 0.42,
          swayZ
        );
        eng.recoilRig.rotation.set(
          eng.recoilRollPos * 0.24,
          eng.recoilYawPos * 0.16 - aimDragYaw,
          eng.recoilPitchPos * 0.88 - aimDragPitch
        );

        // Procedural slide blowback, slide-ride optic travel, and barrel micro-tilt
        if (eng.activeModel && eng.slideCycleTime >= 0) {
          eng.slideCycleTime += dt;
          const totalSlideDur = 0.155;
          const t = eng.slideCycleTime / totalSlideDur;
          let slideFactor = 0;
          if (t < 0.26) {
            // Rapid rearward blowback impulse
            const k = t / 0.26;
            slideFactor = 1 - (1 - k) * (1 - k);
          } else if (t < 1.0) {
            // Brisk recoil spring return forward into battery
            const k = (t - 0.26) / 0.74;
            slideFactor = Math.max(0, 1 - k * k * (3 - 2 * k));
          } else {
            eng.slideCycleTime = -1;
            slideFactor = 0;
          }

          const isRimfire = eng.activePlatformId === 'rimfire';
          const travelDist = isRimfire ? 0.24 : 0.62;
          const slideGroup = eng.activeModel.slotGroups.SLIDE;
          if (slideGroup) {
            slideGroup.position.x = eng.slideBaseX - slideFactor * travelDist;
          }
          const opticGroup = eng.activeModel.slotGroups.OPTIC;
          if (opticGroup && !isRimfire) {
            opticGroup.position.x = eng.opticBaseX - slideFactor * travelDist;
          }
          const barrelGroup = eng.activeModel.slotGroups.BARREL;
          if (barrelGroup && !isRimfire) {
            barrelGroup.rotation.z = eng.barrelBaseRotZ + slideFactor * 0.038;
          }
        }

        // Procedural trigger pull & crisp reset
        if (eng.activeModel && eng.triggerCycleTime >= 0) {
          eng.triggerCycleTime += dt;
          const trigDur = 0.115;
          const tt = eng.triggerCycleTime / trigDur;
          let trigPull = 0;
          if (tt < 0.3) {
            trigPull = tt / 0.3;
          } else if (tt < 1.0) {
            trigPull = 1 - (tt - 0.3) / 0.7;
          } else {
            eng.triggerCycleTime = -1;
            trigPull = 0;
          }
          const triggerGroup = eng.activeModel.slotGroups.TRIGGER;
          if (triggerGroup) {
            triggerGroup.position.x = eng.triggerBaseX - trigPull * 0.12;
          }
        }

        // Stylized studio muzzle impulse flash decay
        if (eng.muzzleFlashLife > 0) {
          eng.muzzleFlashLife = Math.max(0, eng.muzzleFlashLife - dt * 15);
          const f = eng.muzzleFlashLife;
          eng.muzzlePulseMesh.visible = f > 0.02;
          eng.muzzlePulseMesh.scale.set(0.75 + (1 - f) * 0.85, 0.55 + f * 0.7, 0.55 + f * 0.7);
          (eng.muzzlePulseMesh.material as THREE.MeshBasicMaterial).opacity = f * 0.78;
          eng.muzzlePulseLight.intensity = f * 2.6;
        } else if (eng.muzzlePulseMesh.visible) {
          eng.muzzlePulseMesh.visible = false;
          eng.muzzlePulseLight.intensity = 0;
        }

        // Reactive steel plate spring return
        eng.steelTilt = THREE.MathUtils.damp(eng.steelTilt, 0, 5.5, dt);
        eng.steelPivot.rotation.x = eng.steelTilt;

        // Subtle paper target stand impact flutter spring
        if (Math.abs(eng.paperTilt) > 0.0005 || Math.abs(eng.paperTiltVel) > 0.0005) {
          const paperAcc = -180 * eng.paperTilt - 18 * eng.paperTiltVel;
          eng.paperTiltVel += paperAcc * dt;
          eng.paperTilt = THREE.MathUtils.clamp(eng.paperTilt + eng.paperTiltVel * dt, -0.1, 0.06);
          eng.paperGroup.rotation.x = eng.paperTilt;
        } else if (eng.paperGroup.rotation.x !== 0) {
          eng.paperTilt = 0;
          eng.paperTiltVel = 0;
          eng.paperGroup.rotation.x = 0;
        }

        // Progressive paper tear-open animation on the 512px CanvasTexture (~190ms)
        if (eng.paperTearProgress < 1) {
          eng.paperTearProgress = Math.min(1, eng.paperTearProgress + dt / 0.19);
          drawPaperTarget(
            eng.paperCanvasCtx,
            512,
            useRangeStore.getState().paperHits,
            eng.paperTearProgress
          );
          eng.paperTexture.needsUpdate = true;
        }

        // Update fluttering 3D paper-shred particle spray (zero allocations)
        let particlesDirty = false;
        const airDrag = Math.exp(-3.6 * dt);
        for (let i = 0; i < MAX_PAPER_PARTICLES; i++) {
          const p = eng.paperParticles[i];
          if (!p.active) continue;
          particlesDirty = true;
          p.age += dt;
          if (p.age >= p.maxAge) {
            p.active = false;
            _particleDummy.position.set(0, -100, 0);
            _particleDummy.scale.setScalar(0);
            _particleDummy.updateMatrix();
            eng.paperParticleMesh.setMatrixAt(i, _particleDummy.matrix);
            continue;
          }

          p.vx *= airDrag;
          p.vz *= airDrag;
          p.vy = p.vy * airDrag - 2.35 * dt; // light paper flutter gravity
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;
          p.rz += p.vrz * dt;

          const lifeRatio = 1 - p.age / p.maxAge;
          const s = p.scale * Math.min(1, lifeRatio * 2.2);
          _particleDummy.position.set(p.x, p.y, p.z);
          _particleDummy.rotation.set(p.rx, p.ry, p.rz);
          _particleDummy.scale.set(s, s * 0.72, s);
          _particleDummy.updateMatrix();
          eng.paperParticleMesh.setMatrixAt(i, _particleDummy.matrix);
        }
        if (particlesDirty) {
          eng.paperParticleMesh.instanceMatrix.needsUpdate = true;
        }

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
      window.removeEventListener('keydown', onKeyDown);
      disposeObject3D(recoilRig, materialPool.getProtectedMaterialSet());
      muzzlePulseGeo.dispose();
      muzzlePulseMat.dispose();
      paperParticleGeo.dispose();
      paperParticleMat.dispose();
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

    if (eng.activeModel) {
      eng.recoilRig.remove(eng.activeModel.root);
      disposeObject3D(eng.activeModel.root, eng.materialPool.getProtectedMaterialSet());
      eng.activeModel = null;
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
    eng.recoilRig.add(built.root);
    eng.activeModel = built;
    eng.activePlatformId = platformId;
    eng.slideBaseX = built.slotGroups.SLIDE?.position.x ?? 0;
    eng.opticBaseX = built.slotGroups.OPTIC?.position.x ?? 0;
    eng.triggerBaseX = built.slotGroups.TRIGGER?.position.x ?? 0;
    eng.barrelBaseRotZ = built.slotGroups.BARREL?.rotation.z ?? 0;
    eng.slideCycleTime = -1;
    eng.triggerCycleTime = -1;

    // Position stylized muzzle pulse right at the front tip of the current build
    const bounds = new THREE.Box3().setFromObject(built.root);
    const muzzleX = Number.isFinite(bounds.max.x) ? bounds.max.x + 0.34 : 1.75;
    eng.muzzlePulseMesh.position.set(muzzleX, 0.34, 0);
    eng.muzzlePulseLight.position.set(muzzleX + 0.12, 0.36, 0);
  }, [platformId, equipped, globalFinish, slotFinishes, customFinishes]);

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
    eng.paperTearProgress = 1;
    eng.paperTilt = 0;
    eng.paperTiltVel = 0;
    eng.paperGroup.rotation.x = 0;
    drawPaperTarget(eng.paperCanvasCtx, 512, [], 1);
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
