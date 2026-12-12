import React from 'react';
import {
  ArrowDownToLine,
  Box,
  Eye,
  EyeOff,
  Flashlight,
  Lock,
  LockOpen,
  Moon,
  RotateCcw,
  Ruler,
  Sun,
  Video,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { PRESET_LIST } from '../../lib/catalog/presets';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { PresetId } from '../../types/build';
import type { CameraPreset, VisualMode } from '../../types/simulation';
import { recordStudioTurntable } from '../three/viewport-capture';

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'iso', label: '3D ISO' },
  { id: 'side', label: 'SIDE' },
  { id: 'top', label: 'TOP' },
  { id: 'front', label: 'FRONT' },
  { id: 'detail', label: 'DETAIL' },
  { id: 'studio', label: 'STUDIO' },
  { id: 'ads', label: 'SIGHTS' },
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
  const slideLocked = useViewportStore((s) => s.slideLocked);
  const magDropped = useViewportStore((s) => s.magDropped);
  const lightingMode = useViewportStore((s) => s.lightingMode);
  const weaponLightOn = useViewportStore((s) => s.weaponLightOn);
  const isRecordingTurntable = useViewportStore((s) => s.isRecordingTurntable);
  const reconstructedModel = useViewportStore((s) => s.reconstructedModel);
  const setCameraPreset = useViewportStore((s) => s.setCameraPreset);
  const resetCamera = useViewportStore((s) => s.resetCamera);
  const setVisualMode = useViewportStore((s) => s.setVisualMode);
  const toggleZenMode = useViewportStore((s) => s.toggleZenMode);
  const toggleCadCallouts = useViewportStore((s) => s.toggleCadCallouts);
  const toggleSlideLock = useViewportStore((s) => s.toggleSlideLock);
  const toggleMagDrop = useViewportStore((s) => s.toggleMagDrop);
  const toggleLightingMode = useViewportStore((s) => s.toggleLightingMode);
  const toggleWeaponLight = useViewportStore((s) => s.toggleWeaponLight);
  const setImageTo3DOpen = useViewportStore((s) => s.setImageTo3DOpen);

  const activePresetId = useCustomizationStore((s) => s.activePresetId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const applyPreset = useCustomizationStore((s) => s.applyPreset);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const accComp = equipped.ACCESSORY ? COMPONENT_BY_ID[equipped.ACCESSORY] : null;
  const hasBeamAccessory = Boolean(
    accComp &&
      (accComp.geometryVariant === 'acc-compact-light' ||
        accComp.geometryVariant === 'acc-laser-module')
  );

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

  const handleRecord360 = async () => {
    if (isRecordingTurntable) return;
    pushToast({
      title: 'Recording 360° turntable',
      description: 'Capturing a 4-second studio showcase clip (.webm)...',
      tone: 'info',
    });
    const ok = await recordStudioTurntable(visualMode === 'exploded' ? 'exploded' : 'spin');
    if (ok) {
      pushToast({
        title: 'Turntable video saved',
        description: 'Downloaded 360° studio showcase .webm clip.',
        tone: 'success',
      });
    } else {
      pushToast({
        title: 'Video recording unavailable',
        description: 'Your browser does not support WebM canvas video recording.',
        tone: 'warning',
      });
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

      {/* Visual Modes + Inspection & Studio Tools */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-0.5 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-xs">
          {VISUAL_MODES.map((mode) => {
            const active = visualMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => handleVisualModeSelect(mode.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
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
          className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1.5 text-[11px] font-medium text-[#111827] shadow-xs focus:border-[#6366F1] focus:outline-none"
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
          onClick={() => setImageTo3DOpen(true)}
          title="Reconstruct a realistic 3D model from any photograph"
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold shadow-xs transition-colors ${
            reconstructedModel
              ? 'border-[#6366F1] bg-[#4F46E5] text-white hover:bg-[#4338CA]'
              : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA] hover:bg-[#E0E7FF]'
          }`}
        >
          <Box className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Image to 3D</span>
        </button>

        <button
          type="button"
          onClick={toggleSlideLock}
          title={
            slideLocked
              ? 'Release slide back into battery (or click the 3D slide)'
              : 'Engage slide-lock chamber check inspection (or click the 3D slide)'
          }
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            slideLocked
              ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          {slideLocked ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          <span className="hidden xl:inline">{slideLocked ? 'Locked' : 'Chamber'}</span>
        </button>

        <button
          type="button"
          onClick={toggleMagDrop}
          title={
            magDropped
              ? 'Seat magazine back into magwell (or press R)'
              : 'Drop magazine to inspect brass dummy round (or press R)'
          }
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            magDropped
              ? 'border-[#F59E0B] bg-[#FEF3C7] text-[#B45309]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{magDropped ? 'Seat Mag' : 'Mag Drop'}</span>
        </button>

        <button
          type="button"
          onClick={toggleLightingMode}
          title={
            lightingMode === 'low-light'
              ? 'Switch back to bright Studio daylight'
              : 'Switch to Low-Light dark-room mode to inspect weapon light beam'
          }
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            lightingMode === 'low-light'
              ? 'border-[#334155] bg-[#0F172A] text-white'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          {lightingMode === 'low-light' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
          <span className="hidden 2xl:inline">
            {lightingMode === 'low-light' ? 'Studio Light' : 'Low-Light'}
          </span>
        </button>

        {hasBeamAccessory && (
          <button
            type="button"
            onClick={toggleWeaponLight}
            title={weaponLightOn ? 'Turn off under-rail light beam' : 'Turn on under-rail light beam'}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
              weaponLightOn
                ? 'border-[#0EA5E9] bg-[#E0F2FE] text-[#0369A1]'
                : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
            }`}
          >
            <Flashlight className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={handleRecord360}
          disabled={isRecordingTurntable}
          title="Record a 360° studio turntable showcase video (.webm)"
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            isRecordingTurntable
              ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Video className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{isRecordingTurntable ? 'Rec...' : '360° Clip'}</span>
        </button>

        <button
          type="button"
          onClick={toggleCadCallouts}
          title={showCadCallouts ? 'Hide CAD dimensions & callouts' : 'Show CAD dimensions & callouts'}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shadow-xs transition-colors ${
            showCadCallouts
              ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
              : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Ruler className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleZenMode}
          title={zenMode ? 'Show studio panels' : 'Focus 3D viewport'}
          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1.5 text-[11px] font-medium text-[#64748B] shadow-xs transition-colors hover:text-[#111827]"
        >
          {zenMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
};
