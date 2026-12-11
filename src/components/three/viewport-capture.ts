type CaptureFn = () => string | null;

let activeCaptureFn: CaptureFn | null = null;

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
