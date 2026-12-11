import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, Loader2, Shield, Sparkles, Wrench, X } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { GunsmithAdvisorResponse } from '../../types/vault-logistics';

interface GunsmithAdvisorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type IntendedRole = 'range-precision' | 'edc' | 'competition' | 'home-defense';

const ROLES: Array<{ id: IntendedRole; label: string }> = [
  { id: 'range-precision', label: 'Range & Precision' },
  { id: 'edc', label: 'Everyday Carry' },
  { id: 'competition', label: 'Competition' },
  { id: 'home-defense', label: 'Home Defense' },
];

export const GunsmithAdvisorDialog: React.FC<GunsmithAdvisorDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const selectSlot = useViewportStore((s) => s.selectSlot);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [role, setRole] = useState<IntendedRole>('range-precision');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advice, setAdvice] = useState<GunsmithAdvisorResponse | null>(null);

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/gunsmith-advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platformId,
          globalFinish,
          equipped,
          slotFinishes,
          buildName: activeBuildName,
          intendedRole: role,
        }),
      });
      const data = (await res.json()) as { advice?: GunsmithAdvisorResponse; error?: string };
      if (!res.ok || !data.advice) {
        throw new Error(data.error || 'Unable to run gunsmith analysis.');
      }
      setAdvice(data.advice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach advisor service.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplySuggestion = (componentId: string) => {
    const comp = COMPONENT_BY_ID[componentId];
    if (!comp) return;
    equipComponent(comp.id);
    selectSlot(comp.category, null);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Equipped ${comp.name}`,
      description: 'Applied recommended pairing directly to your 3D Studio build.',
      tone: 'success',
    });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/35" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
          <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Sparkles className="h-4 w-4 text-[#4F46E5]" />
                AI Gunsmith Loadout Advisor
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Analyze your {PLATFORMS[platformId].name} configuration for balanced part pairings, holster clearance, and preventive maintenance intervals.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close advisor"
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Role Picker & Analyze Trigger */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    role === r.id
                      ? 'bg-[#111827] text-white'
                      : 'bg-white text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={handleAnalyze}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {loading ? 'Analyzing Build...' : advice ? 'Re-Analyze Build' : 'Analyze Current Build'}
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
              {error}
            </div>
          )}

          {!advice && !loading && !error && (
            <div className="mt-5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center">
              <p className="text-sm font-semibold text-[#111827]">
                Ready to inspect {activeBuildName || PLATFORMS[platformId].name}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Choose your target shooting role above and run an instant loadout review with one-click catalog upgrade suggestions.
              </p>
            </div>
          )}

          {advice && (
            <div className="mt-5 space-y-5">
              {/* Overview & Synergy Score */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#111827]">Loadout Assessment</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    {advice.loadoutSummary}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#64748B]">{advice.balanceAssessment}</p>
                </div>
                <div className="shrink-0 text-right">
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
                    Synergy
                  </span>
                  <span className="font-mono text-2xl font-semibold text-[#4F46E5] tabular-nums">
                    {advice.compatibilityScore}
                    <span className="text-xs text-[#94A3B8]">/100</span>
                  </span>
                </div>
              </div>

              {/* Recommended Part Pairings */}
              {advice.recommendedPairings.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-[#111827]">Recommended Part Pairings</h3>
                  <div className="mt-2 space-y-2">
                    {advice.recommendedPairings.map((p, idx) => {
                      const comp = p.suggestedComponentId
                        ? COMPONENT_BY_ID[p.suggestedComponentId]
                        : null;
                      const alreadyEquipped = comp ? equipped[comp.category] === comp.id : false;

                      return (
                        <div
                          key={`${p.slot}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-white p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#111827]">
                              <span className="mr-1.5 font-mono text-[10px] uppercase text-[#6366F1]">
                                {p.slot}
                              </span>
                              {p.title}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">
                              {p.rationale}
                            </p>
                          </div>
                          {comp && !alreadyEquipped && (
                            <button
                              type="button"
                              onClick={() => handleApplySuggestion(comp.id)}
                              className="shrink-0 rounded-lg bg-[#111827] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#334155]"
                            >
                              Equip (${comp.price})
                            </button>
                          )}
                          {alreadyEquipped && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Equipped
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Holster Fitment & Maintenance Grid */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[#E5E7EB] bg-white p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                    <Shield className="h-3.5 w-3.5 text-[#4F46E5]" />
                    Holster Fitment Notes
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-[#475569]">
                    {advice.holsterFitNotes.map((note, idx) => (
                      <li key={idx}>• {note}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-[#E5E7EB] bg-white p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                    <Wrench className="h-3.5 w-3.5 text-[#4F46E5]" />
                    Maintenance Schedule
                  </h3>
                  <div className="mt-2 space-y-2 text-[11px]">
                    {advice.maintenanceSchedule.map((m, idx) => (
                      <div key={idx}>
                        <span className="font-mono font-semibold text-[#111827]">{m.interval}:</span>{' '}
                        <span className="text-[#475569]">{m.task}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {advice.ergonomicTips.length > 0 && (
                <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                  <h3 className="text-xs font-semibold text-[#111827]">Bench &amp; Ergonomic Notes</h3>
                  <ul className="mt-1.5 space-y-1 text-[11px] text-[#475569]">
                    {advice.ergonomicTips.map((tip, idx) => (
                      <li key={idx}>• {tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
