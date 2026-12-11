import React from 'react';
import { Eye, EyeOff, RotateCcw, Ruler } from 'lucide-react';
import { PRESET_LIST } from '../../lib/catalog/presets';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { PresetId } from '../../types/build';
import type { CameraPreset, VisualMode } from '../../types/simulation';

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'iso', label: '3D ISO' },
  { id: 'side', label: 'SIDE' },
  { id: 'top', label: 'TOP' },
  { id: 'front', label: 'FRONT' },
  { id: 'detail', label: 'DETAIL' },
  { id: 'studio', label: 'STUDIO' },
];

const VISUAL_MODES: Array<{ id: VisualMode; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'xray', label: 'X-Ray' },
  { id: 'exploded', label: 'Exploded' },
  { id: 'simplified', label: 'Simplified' },
];

export const ViewportToolbar: React.FC = () => {
  const cameraPreset = useViewportStore((s) => s.cameraPreset);
  const visualMode = useViewportStore((s) => s.visualMode);
  const zenMode = useViewportStore((s) => s.zenMode);
  const showCadCallouts = useViewportStore((s) => s.showCadCallouts);
  const setCameraPreset = useViewportStore((s) => s.setCameraPreset);
  const resetCamera = useViewportStore((s) => s.resetCamera);
  const setVisualMode = useViewportStore((s) => s.setVisualMode);
  const toggleZenMode = useViewportStore((s) => s.toggleZenMode);
  const toggleCadCallouts = useViewportStore((s) => s.toggleCadCallouts);

  const activePresetId = useCustomizationStore((s) => s.activePresetId);
  const applyPreset = useCustomizationStore((s) => s.applyPreset);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const handlePresetChange = (presetId: PresetId) => {
    applyPreset(presetId);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    const chosen = PRESET_LIST.find((p) => p.id === presetId);
    if (chosen) {
      pushToast({
        title: `Applied ${chosen.name} preset`,
        description: chosen.description,
        tone: 'info',
      });
    }
  };

  const handleVisualModeSelect = (requestedMode: VisualMode) => {
    // Clicking active X-Ray or Exploded toggles it cleanly back to Classic
    const nextMode: VisualMode =
      visualMode === requestedMode && (requestedMode === 'xray' || requestedMode === 'exploded')
        ? 'classic'
        : requestedMode;

    if (nextMode === visualMode) return;

    const prevMode = visualMode;
    setVisualMode(nextMode);

    if (nextMode === 'exploded') {
      studioAudio.playExplodedToggle(audioEnabled, audioVolume, true);
    } else if (prevMode === 'exploded') {
      studioAudio.playExplodedToggle(audioEnabled, audioVolume, false);
      if (nextMode === 'xray') {
        window.setTimeout(() => {
          studioAudio.playXRayToggle(audioEnabled, audioVolume, true);
        }, 170);
      }
    } else if (nextMode === 'xray') {
      studioAudio.playXRayToggle(audioEnabled, audioVolume, true);
    } else if (prevMode === 'xray') {
      studioAudio.playXRayToggle(audioEnabled, audioVolume, false);
    } else {
      studioAudio.playEquipClick(audioEnabled, audioVolume);
    }
  };

  return (
    <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex flex-wrap items-center justify-between gap-2">
      {/* Camera Presets */}
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-xs">
        {CAMERA_OPTIONS.map((cam) => {
          const active = cameraPreset === cam.id;
          return (
            <button
              key={cam.id}
              type="button"
              onClick={() => setCameraPreset(cam.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#6366F1] text-white'
                  : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]'
              }`}
            >
              {cam.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={resetCamera}
          title="Reset Camera View"
          aria-label="Reset Camera View"
          className="ml-0.5 rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Visual Modes + Preset Selector */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-xs">
          {VISUAL_MODES.map((mode) => {
            const active = visualMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => handleVisualModeSelect(mode.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#111827] text-white'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>

        <select
          aria-label="Apply visual style preset"
          value={activePresetId ?? ''}
          onChange={(e) => {
            if (e.target.value) {
              handlePresetChange(e.target.value as PresetId);
            }
          }}
          className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] shadow-xs focus:border-[#6366F1] focus:outline-none"
        >
          <option value="" disabled>
            Presets
          </option>
          {PRESET_LIST.map((p) => (
            <option key={p.id} value={p.id}>
              Preset: {p.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={toggleCadCallouts}
          title={showCadCallouts ? 'Hide CAD dimensions & callouts' : 'Show CAD dimensions & callouts'}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            showCadCallouts
              ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Ruler className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">CAD</span>
        </button>

        <button
          type="button"
          onClick={toggleZenMode}
          title={zenMode ? 'Show studio panels' : 'Focus 3D viewport'}
          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#64748B] shadow-xs transition-colors hover:text-[#111827]"
        >
          {zenMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{zenMode ? 'Show Dock' : 'Clean View'}</span>
        </button>
      </div>
    </div>
  );
};
