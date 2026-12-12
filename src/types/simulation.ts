export type CameraPreset = 'iso' | 'side' | 'top' | 'front' | 'detail' | 'studio' | 'ads';

export type VisualMode = 'classic' | 'xray' | 'exploded' | 'simplified';

export type RenderQuality = 'low' | 'medium' | 'high' | 'ultra';

export type TargetLayoutId = 'standard' | 'precision-paper' | 'speed-steel' | 'moving-drill';

export type RangeDistanceM = 10 | 15 | 25;

export interface PaperHitPoint {
  id: string;
  u: number; // 0..1 on paper target
  v: number; // 0..1 on paper target
  mmX: number; // mm from bullseye center
  mmY: number; // mm from bullseye center
  ringScore: number; // 0..10
  timestamp: number;
}

export interface VirtualShotRecord {
  id: string;
  timestamp: number;
  hit: boolean;
  targetType: 'steel' | 'paper' | 'mover' | 'miss';
  points: number;
  splitMs: number | null;
}
