import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Switch from '@radix-ui/react-switch';
import { AlertTriangle, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { deleteAllAppData } from '../../lib/data-reset';
import { useAuthStore } from '../../stores/auth-store';
import { useBuildStore } from '../../stores/build-store';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useRangeBagStore } from '../../stores/range-bag-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import { useVaultStore } from '../../stores/vault-store';
import type { RenderQuality } from '../../types/simulation';

const QUALITY_LEVELS: Array<{ id: RenderQuality; label: string; detail: string }> = [
  { id: 'low', label: 'Low', detail: '1x pixel ratio, shadows off' },
  { id: 'medium', label: 'Medium', detail: '1.5x pixel ratio, soft shadows' },
  { id: 'high', label: 'High', detail: '2x pixel ratio, studio softboxes' },
  { id: 'ultra', label: 'Ultra', detail: '2x pixel ratio, 2048px shadows' },
];

export const SettingsPage: React.FC = () => {
  const renderQuality = usePreferencesStore((s) => s.renderQuality);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const showGroundGrid = usePreferencesStore((s) => s.showGroundGrid);
  const autoRotate = usePreferencesStore((s) => s.autoRotate);
  const smoothCamera = usePreferencesStore((s) => s.smoothCamera);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);

  const setRenderQuality = usePreferencesStore((s) => s.setRenderQuality);
  const setAudioEnabled = usePreferencesStore((s) => s.setAudioEnabled);
  const setAudioVolume = usePreferencesStore((s) => s.setAudioVolume);
  const setShowGroundGrid = usePreferencesStore((s) => s.setShowGroundGrid);
  const setAutoRotate = usePreferencesStore((s) => s.setAutoRotate);
  const setSmoothCamera = usePreferencesStore((s) => s.setSmoothCamera);
  const setUnitSystem = usePreferencesStore((s) => s.setUnitSystem);
  const resetPreferences = usePreferencesStore((s) => s.resetPreferences);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const resetAppearance = useCustomizationStore((s) => s.resetAppearance);
  const clearAllBuilds = useBuildStore((s) => s.clearAllBuilds);
  const restoreFactorySamples = useBuildStore((s) => s.restoreFactorySamples);
  const buildCount = useBuildStore((s) => s.builds.length);
  const vaultCount = useVaultStore((s) => s.firearms.length);
  const ammoLotCount = useVaultLogisticsStore((s) => s.ammoLots.length);
  const maintLogCount = useVaultLogisticsStore((s) => s.maintenanceLogs.length);
  const rangeBagCount = useRangeBagStore((s) => s.bags.length);
  const customPartCount = useCatalogStore((s) => s.customComponents.length);
  const customFinishCount = useFinishStore((s) => s.customFinishes.length);
  const user = useAuthStore((s) => s.user);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  const totalStoredRecords =
    buildCount +
    vaultCount +
    ammoLotCount +
    maintLogCount +
    rangeBagCount +
    customPartCount +
    customFinishCount;

  const handleDeleteAllData = async () => {
    setDeletingAll(true);
    try {
      const { cloudCleared } = await deleteAllAppData();
      setConfirmDeleteAllOpen(false);
      pushToast({
        title: 'All data deleted',
        description: cloudCleared
          ? 'Cleared all local storage and synced cloud records.'
          : 'Cleared all local builds, vault items, range bags, custom parts, and preferences.',
        tone: 'info',
      });
    } catch (error: unknown) {
      pushToast({
        title: 'Delete failed',
        description: error instanceof Error ? error.message : 'Unable to delete all data.',
        tone: 'error',
      });
    } finally {
      setDeletingAll(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 lg:px-6">
      <div className="border-b border-[#E5E7EB] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Settings</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Configure 3D rendering fidelity, synthesized Web Audio, studio viewport behavior, and local storage.
        </p>
      </div>

      <div className="mt-6 space-y-6">
        {/* Rendering & Performance */}
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">3D Rendering Quality</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Adaptive graphics profile applied immediately across the Studio and Virtual Range.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {QUALITY_LEVELS.map((q) => {
              const active = renderQuality === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setRenderQuality(q.id)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    active
                      ? 'border-[#6366F1] bg-[#EEF2FF]/60'
                      : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#111827]">{q.label}</p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{q.detail}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Studio Viewport & Display */}
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">Studio & Units</h2>
          <div className="mt-4 divide-y divide-[#F1F5F9]">
            <SettingToggleRow
              title="Architectural Studio Grid"
              description="Display the subtle drafting floor grid beneath the 3D platform."
              checked={showGroundGrid}
              onCheckedChange={setShowGroundGrid}
            />
            <SettingToggleRow
              title="Turntable Auto-Rotate"
              description="Slowly orbit the studio camera around the active model when idle."
              checked={autoRotate}
              onCheckedChange={setAutoRotate}
            />
            <SettingToggleRow
              title="Smooth Camera Transitions"
              description="Interpolate smoothly between camera presets and component focus targets."
              checked={smoothCamera}
              onCheckedChange={setSmoothCamera}
            />

            <div className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-xs font-medium text-[#111827]">Weight Measurement Units</p>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  Choose between Imperial ounces (oz) or Metric grams (g).
                </p>
              </div>
              <div className="flex items-center gap-0.5 rounded-lg bg-[#F1F5F9] p-0.5">
                <button
                  type="button"
                  onClick={() => setUnitSystem('imperial')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    unitSystem === 'imperial'
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  Imperial (oz)
                </button>
                <button
                  type="button"
                  onClick={() => setUnitSystem('metric')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    unitSystem === 'metric'
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  Metric (g)
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Web Audio Synthesis */}
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">Synthesized Audio</h2>
          <div className="mt-3 divide-y divide-[#F1F5F9]">
            <SettingToggleRow
              title="Enable Studio & Virtual Range Audio"
              description="Procedural Web Audio feedback for equipping components and virtual range impacts."
              checked={audioEnabled}
              onCheckedChange={setAudioEnabled}
            />
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-xs font-medium text-[#111827]">Master Volume</p>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  Applies to UI equip clicks and virtual target impacts.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioVolume}
                  disabled={!audioEnabled}
                  onChange={(e) => setAudioVolume(Number(e.target.value))}
                  aria-label="Master audio volume"
                  className="w-32 accent-[#6366F1] disabled:opacity-40"
                />
                <span className="w-10 text-right font-mono text-xs text-[#111827] tabular-nums">
                  {Math.round(audioVolume * 100)}%
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Local & Cloud Data Management */}
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111827]">Data Management</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Storing <span className="font-mono font-medium text-[#111827]">{buildCount}</span>{' '}
            build(s), <span className="font-mono font-medium text-[#111827]">{vaultCount}</span>{' '}
            vault firearm(s),{' '}
            <span className="font-mono font-medium text-[#111827]">{ammoLotCount}</span> ammo
            lot(s),{' '}
            <span className="font-mono font-medium text-[#111827]">{maintLogCount}</span>{' '}
            maintenance log(s),{' '}
            <span className="font-mono font-medium text-[#111827]">{rangeBagCount}</span> range
            bag(s),{' '}
            <span className="font-mono font-medium text-[#111827]">{customPartCount}</span> custom
            part(s), and{' '}
            <span className="font-mono font-medium text-[#111827]">{customFinishCount}</span>{' '}
            custom finish(es)
            {user ? ' (synced with your signed-in account).' : ' in browser localStorage.'}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                resetAppearance();
                pushToast({ title: 'Studio workspace reset', tone: 'info' });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Active Workspace
            </button>

            <button
              type="button"
              onClick={() => {
                restoreFactorySamples();
                pushToast({
                  title: 'Sample builds restored',
                  description: 'Added factory showcase builds to My Builds.',
                  tone: 'success',
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              Load Sample Builds
            </button>

            <button
              type="button"
              onClick={() => {
                resetPreferences();
                pushToast({ title: 'Preferences restored to defaults', tone: 'info' });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
            >
              Reset Preferences
            </button>

            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Saved Builds
            </button>

            <button
              type="button"
              onClick={() => setConfirmDeleteAllOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete All Data
            </button>
          </div>
        </section>
      </div>

      {/* Confirmation modal for clearing saved builds */}
      <Dialog.Root open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <Dialog.Title className="text-base font-semibold text-[#111827]">
              Clear All Saved Builds
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-[#64748B]">
              This removes all {buildCount} saved configurations from browser storage. Export any builds
              you wish to keep before continuing.
            </Dialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => {
                  clearAllBuilds();
                  setConfirmClearOpen(false);
                  pushToast({ title: 'All saved builds cleared', tone: 'info' });
                }}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-medium text-white hover:bg-[#B91C1C]"
              >
                Clear Library
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Confirmation modal for deleting ALL application data */}
      <Dialog.Root open={confirmDeleteAllOpen} onOpenChange={setConfirmDeleteAllOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/35" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div>
                <Dialog.Title className="text-base font-semibold text-[#111827]">
                  Delete All Application Data
                </Dialog.Title>
                <Dialog.Description className="mt-1.5 text-xs leading-relaxed text-[#64748B]">
                  Permanently erase all {totalStoredRecords} stored record(s) across Saved Builds,
                  Gun Vault firearms, ammo inventory, maintenance logs, range bags, custom catalog
                  parts, custom finishes, drill personal bests, and preferences
                  {user ? ' — including all records synced to your signed-in cloud account' : ''}.
                </Dialog.Description>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={deletingAll}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827] disabled:opacity-50"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={deletingAll}
                onClick={handleDeleteAllData}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
              >
                {deletingAll && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {deletingAll ? 'Deleting...' : 'Delete Everything'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};

interface SettingToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

const SettingToggleRow: React.FC<SettingToggleRowProps> = ({
  title,
  description,
  checked,
  onCheckedChange,
}) => (
  <div className="flex items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1">
    <div>
      <p className="text-xs font-medium text-[#111827]">{title}</p>
      <p className="mt-0.5 text-[11px] text-[#64748B]">{description}</p>
    </div>
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full bg-[#CBD5E1] transition-colors data-[state=checked]:bg-[#6366F1]"
    >
      <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform data-[state=checked]:translate-x-[18px]" />
    </Switch.Root>
  </div>
);
