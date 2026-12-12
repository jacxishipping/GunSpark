import type { SlotCategory } from './component';
import type { FinishId, PlatformId } from './platform';

export type ImageTo3DDetailPreset = 'photoreal-studio' | 'high-relief' | 'modular-cad';

export type ImageViewAngle = 'primary-side' | 'opposite-side' | 'top-profile' | 'front-detail';

export interface ReconstructedViewImage {
  dataUrl: string;
  viewAngle: ImageViewAngle;
  label?: string;
}

export type ImageTo3DSurfaceType =
  | 'matte-nitride'
  | 'brushed-steel'
  | 'polymer-stipple'
  | 'anodized-alloy'
  | 'cerakote-matte'
  | 'pvd-gloss';

export interface ImageTo3DMaterialZone {
  name: string;
  colorHex: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  anisotropy: number;
  surfaceType: ImageTo3DSurfaceType;
}

export interface ImageTo3DSculptedPart {
  name: string;
  slot: SlotCategory | 'DETAIL';
  shape: 'chamfered_box' | 'cylinder' | 'tube_ring' | 'sight_blade' | 'optic_hood';
  /** Normalized coordinates relative to centered 3D subject (-0.5..0.5 on X/Y, z offset in -0.25..0.25) */
  position: [number, number, number];
  /** Normalized dimensions relative to subject length [widthX, heightY, depthZ] */
  dimensions: [number, number, number];
  rotationDeg: [number, number, number];
  materialZone: 'primary' | 'secondary' | 'grip' | 'accent';
}

export interface ImageTo3DBoundingBox {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface ImageTo3DDetectedFeatures {
  hasOptic: boolean;
  hasAccessoryRail: boolean;
  hasThreadedBarrel: boolean;
  hasCompensator: boolean;
  hasExtendedMag: boolean;
  hasSlideWindows: boolean;
  hasFrontSerrations: boolean;
  isTubularReceiver: boolean;
}

export interface ImageTo3DBlueprint {
  title: string;
  manufacturer: string;
  modelName: string;
  summary: string;
  subjectType: 'firearm_platform' | 'component' | 'general_object';
  recommendedPlatformId: PlatformId;
  confidence: number;
  facingDirection: 'right' | 'left';
  backgroundMode: 'light' | 'dark' | 'complex';
  boundingBoxNorm: ImageTo3DBoundingBox;
  /** Physical Z-depth thickness as a fraction of the subject's primary width (0.09..0.38) */
  thicknessRatio: number;
  /** Chamfered bevel / organic curvature depth factor (0.08..0.28) */
  reliefDepth: number;
  /** Multi-view fusion metadata when 2–4 photographs are analyzed */
  primaryViewIndex?: number;
  reverseViewIndex?: number | null;
  reverseFacingDirection?: 'right' | 'left';
  reverseBackgroundMode?: 'light' | 'dark' | 'complex';
  reverseBoundingBoxNorm?: ImageTo3DBoundingBox | null;
  /** 8–12 sampled normalized Z-depth cross-section multipliers from rear (-X) to front (+X) */
  topWidthProfile?: number[];
  viewCountAnalyzed?: number;
  multiViewNotes?: string;
  materials: {
    primary: ImageTo3DMaterialZone;
    secondary: ImageTo3DMaterialZone;
    grip: ImageTo3DMaterialZone;
    accent: ImageTo3DMaterialZone;
  };
  detectedFeatures: ImageTo3DDetectedFeatures;
  markings: string[];
  sculptedParts: ImageTo3DSculptedPart[];
  suggestedGlobalFinish: FinishId;
}

export interface ActiveReconstructedModel {
  id: string;
  title: string;
  imageDataUrl: string;
  /** Full multi-angle views (including primary + opposite/top/front views) */
  viewImages?: ReconstructedViewImage[];
  detailPreset: ImageTo3DDetailPreset;
  reliefMultiplier?: number;
  blueprint: ImageTo3DBlueprint;
  modelUsed: string;
  createdAt: string;
}
