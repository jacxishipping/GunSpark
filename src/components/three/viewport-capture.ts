type CaptureFn = () => string | null;
type TurntableRecordFn = (mode: 'spin' | 'exploded') => Promise<boolean>;

let activeCaptureFn: CaptureFn | null = null;
let activeTurntableRecordFn: TurntableRecordFn | null = null;

export function registerViewportCapture(fn: CaptureFn | null): void {
  activeCaptureFn = fn;
}

export function captureStudioSnapshot(): string | null {
  if (!activeCaptureFn) return null;
  try {
    return activeCaptureFn();
  } catch {
    return null;
  }
}

export function registerTurntableRecorder(fn: TurntableRecordFn | null): void {
  activeTurntableRecordFn = fn;
}

export async function recordStudioTurntable(mode: 'spin' | 'exploded' = 'spin'): Promise<boolean> {
  if (!activeTurntableRecordFn) return false;
  try {
    return await activeTurntableRecordFn(mode);
  } catch {
    return false;
  }
}
