import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SlotCategory } from '../../types/component';

const loader = new GLTFLoader();

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Parses a validated base64 .glb or embedded .gltf data URL purely in-memory,
 * normalizes its bounding dimensions to fit the target procedural slot group,
 * and tags all child meshes for shadows and 3D click selection.
 */
export function loadNormalizedSlotModel(
  dataUrl: string,
  slot: SlotCategory,
  targetBox: THREE.Box3
): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    const isBinary = dataUrl.startsWith('data:model/gltf-binary;base64,');
    let payload: ArrayBuffer | string;
    try {
      const buf = dataUrlToArrayBuffer(dataUrl);
      payload = isBinary ? buf : new TextDecoder().decode(buf);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to decode 3D model data.'));
      return;
    }

    loader.parse(
      payload,
      '',
      (gltf) => {
        const wrapper = new THREE.Group();
        const sceneRoot = gltf.scene || new THREE.Group();
        sceneRoot.updateMatrixWorld(true);

        const srcBox = new THREE.Box3().setFromObject(sceneRoot);
        const srcSize = new THREE.Vector3();
        const srcCenter = new THREE.Vector3();
        srcBox.getSize(srcSize);
        srcBox.getCenter(srcCenter);

        const targetSize = new THREE.Vector3();
        const targetCenter = new THREE.Vector3();
        targetBox.getSize(targetSize);
        targetBox.getCenter(targetCenter);

        const srcMaxDim = Math.max(srcSize.x, srcSize.y, srcSize.z, 0.0001);
        const targetMaxDim = Math.max(targetSize.x, targetSize.y, targetSize.z, 0.12);
        const scale = targetMaxDim / srcMaxDim;

        sceneRoot.scale.setScalar(scale);
        sceneRoot.position.set(
          targetCenter.x - srcCenter.x * scale,
          targetCenter.y - srcCenter.y * scale,
          targetCenter.z - srcCenter.z * scale
        );

        sceneRoot.traverse((child) => {
          child.userData.slot = slot;
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });

        wrapper.userData.slot = slot;
        wrapper.add(sceneRoot);
        resolve(wrapper);
      },
      (error) => {
        reject(error instanceof Error ? error : new Error('Failed to parse 3D glTF model.'));
      }
    );
  });
}
