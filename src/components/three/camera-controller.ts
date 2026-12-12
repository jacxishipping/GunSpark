import * as THREE from 'three';
import type { CameraPreset } from '../../types/simulation';

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: Record<CameraPreset, CameraPose> = {
  iso: {
    position: [2.75, 1.92, 3.35],
    target: [0.05, 1.05, 0],
  },
  side: {
    position: [0.05, 1.08, 4.1],
    target: [0.05, 1.05, 0],
  },
  top: {
    position: [0.05, 4.5, 0.35],
    target: [0.05, 1.05, 0],
  },
  front: {
    position: [3.95, 1.25, 0.65],
    target: [0.05, 1.05, 0],
  },
  detail: {
    position: [1.55, 1.65, 2.05],
    target: [0.22, 1.24, 0],
  },
  studio: {
    position: [-2.45, 1.75, 3.35],
    target: [0.0, 1.05, 0],
  },
  ads: {
    position: [-2.55, 1.68, 0.0],
    target: [2.2, 1.66, 0.0],
  },
};

export class SmoothCameraRig {
  public targetPos = new THREE.Vector3();
  public targetLookAt = new THREE.Vector3();
  public active = false;

  public setTarget(pos: [number, number, number], lookAt: [number, number, number]): void {
    this.targetPos.set(pos[0], pos[1], pos[2]);
    this.targetLookAt.set(lookAt[0], lookAt[1], lookAt[2]);
    this.active = true;
  }

  public cancel(): void {
    this.active = false;
  }

  public step(
    camera: THREE.PerspectiveCamera,
    controlsTarget: THREE.Vector3,
    delta: number,
    smooth: boolean
  ): boolean {
    if (!this.active) return false;

    if (!smooth) {
      camera.position.copy(this.targetPos);
      controlsTarget.copy(this.targetLookAt);
      this.active = false;
      return true;
    }

    const lambda = 7.5;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, this.targetPos.x, lambda, delta);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, this.targetPos.y, lambda, delta);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, this.targetPos.z, lambda, delta);

    controlsTarget.x = THREE.MathUtils.damp(controlsTarget.x, this.targetLookAt.x, lambda, delta);
    controlsTarget.y = THREE.MathUtils.damp(controlsTarget.y, this.targetLookAt.y, lambda, delta);
    controlsTarget.z = THREE.MathUtils.damp(controlsTarget.z, this.targetLookAt.z, lambda, delta);

    const posDist = camera.position.distanceTo(this.targetPos);
    const tgtDist = controlsTarget.distanceTo(this.targetLookAt);
    if (posDist < 0.008 && tgtDist < 0.008) {
      camera.position.copy(this.targetPos);
      controlsTarget.copy(this.targetLookAt);
      this.active = false;
    }

    return true;
  }
}
