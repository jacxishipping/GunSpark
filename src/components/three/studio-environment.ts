import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createContactShadowTexture } from './webgl-utils';

export interface StudioRig {
  envTexture: THREE.Texture;
  keyLight: THREE.DirectionalLight;
  gridHelper: THREE.GridHelper;
  contactShadowMesh: THREE.Mesh;
  setLightingMode: (mode: 'studio' | 'low-light') => void;
  dispose: () => void;
}

export function setupStudioEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options: {
    shadows: boolean;
    shadowMapSize: number;
    useRectAreaLight: boolean;
    showGrid: boolean;
  }
): StudioRig {
  // Neutral luminous CAD studio background + matching horizon fog
  scene.background = new THREE.Color('#F4F6FA');
  scene.fog = new THREE.Fog('#F4F6FA', 11, 24);

  // Zero-dependency procedural RoomEnvironment reflections (mandatory for crisp PBR metals)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // Balanced 3-point warm/cool studio lighting
  const hemi = new THREE.HemisphereLight('#FFFFFF', '#DCE3EE', 0.95);
  hemi.position.set(0, 8, 0);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#FFFBF4', 1.55);
  keyLight.position.set(4.2, 6.8, 5.2);
  keyLight.castShadow = options.shadows;
  keyLight.shadow.mapSize.set(options.shadowMapSize, options.shadowMapSize);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 18;
  const d = 3.2;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#E0EBFF', 0.72);
  fillLight.position.set(-5.0, 3.2, 3.8);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#EEF2FF', 0.85);
  rimLight.position.set(-2.5, 4.4, -5.2);
  scene.add(rimLight);

  let rectLight: THREE.RectAreaLight | null = null;
  if (options.useRectAreaLight) {
    RectAreaLightUniformsLib.init();
    rectLight = new THREE.RectAreaLight('#FFFFFF', 2.4, 5.5, 2.2);
    rectLight.position.set(0, 4.4, 2.2);
    rectLight.lookAt(0, 1.0, 0);
    scene.add(rectLight);
  }

  // Ground studio floor plane receiving soft shadows (plus dark-room reflective mat)
  const floorGeo = new THREE.PlaneGeometry(36, 36);
  const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  const darkFloorGeo = new THREE.PlaneGeometry(36, 36);
  const darkFloorMat = new THREE.MeshStandardMaterial({
    color: '#0F172A',
    roughness: 0.72,
    metalness: 0.2,
  });
  const darkFloor = new THREE.Mesh(darkFloorGeo, darkFloorMat);
  darkFloor.rotation.x = -Math.PI / 2;
  darkFloor.position.y = -0.002;
  darkFloor.receiveShadow = true;
  darkFloor.visible = false;
  scene.add(darkFloor);

  // Subtle radial contact shadow grounding the model
  const shadowTex = createContactShadowTexture();
  const contactGeo = new THREE.PlaneGeometry(4.4, 2.6);
  const contactMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const contactShadowMesh = new THREE.Mesh(contactGeo, contactMat);
  contactShadowMesh.rotation.x = -Math.PI / 2;
  contactShadowMesh.position.set(0, 0.008, 0);
  scene.add(contactShadowMesh);

  // Minimal architectural CAD drafting grid
  const gridHelper = new THREE.GridHelper(18, 36, 0xcbd5e1, 0xe2e8f0);
  gridHelper.position.y = 0.004;
  const gridMat = gridHelper.material as THREE.Material;
  gridMat.transparent = true;
  gridMat.opacity = 0.55;
  gridHelper.visible = options.showGrid;
  scene.add(gridHelper);

  // Subtle precision turntable ring under product
  const ringGeo = new THREE.RingGeometry(1.72, 1.745, 72);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.012;
  scene.add(ring);

  const setLightingMode = (mode: 'studio' | 'low-light') => {
    const isLowLight = mode === 'low-light';
    scene.background = new THREE.Color(isLowLight ? '#0B1120' : '#F4F6FA');
    scene.fog = new THREE.Fog(isLowLight ? '#0B1120' : '#F4F6FA', 11, 24);
    scene.environmentIntensity = isLowLight ? 0.32 : 1.0;

    hemi.intensity = isLowLight ? 0.24 : 0.95;
    keyLight.intensity = isLowLight ? 0.34 : 1.55;
    fillLight.intensity = isLowLight ? 0.18 : 0.72;
    rimLight.intensity = isLowLight ? 0.62 : 0.85;
    if (rectLight) {
      rectLight.intensity = isLowLight ? 0.28 : 2.4;
    }

    darkFloor.visible = isLowLight;
    floorMat.opacity = isLowLight ? 0.32 : 0.14;
    contactMat.opacity = isLowLight ? 0.35 : 0.85;
    ringMat.color.setHex(isLowLight ? 0x334155 : 0xcbd5e1);
    ringMat.opacity = isLowLight ? 0.45 : 0.6;
    gridMat.opacity = isLowLight ? 0.16 : 0.55;
  };

  return {
    envTexture: envRT.texture,
    keyLight,
    gridHelper,
    contactShadowMesh,
    setLightingMode,
    dispose: () => {
      envRT.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      darkFloorGeo.dispose();
      darkFloorMat.dispose();
      shadowTex.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      gridHelper.geometry.dispose();
      if (Array.isArray(gridHelper.material)) {
        gridHelper.material.forEach((m) => m.dispose());
      } else {
        gridHelper.material.dispose();
      }
      if (rectLight) {
        scene.remove(rectLight);
      }
    },
  };
}
