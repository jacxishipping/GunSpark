import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookmarkCheck, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { authFetch } from '../../lib/firebase';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { useAuthStore } from '../../stores/auth-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { computePaperGroupSizeMm, useRangeStore } from '../../stores/range-store';
import type { RangeDistanceM, TargetLayoutId } from '../../types/simulation';
import { drawPaperTarget } from './paper-target-canvas';
import { RangeScene } from './range-scene';

interface SavedRangeSessionRecord {
  id: number;
  platformId: string;
  layout: string;
  distanceM: number;
  totalShots: number;
  totalHits: number;
  accuracyPct: number;
  totalScore: number;
  paperGroupMm: number | null;
  createdAt: string;
}

const LAYOUT_OPTIONS: Array<{ id: TargetLayoutId; label: string }> = [
  { id: 'standard', label: '3-Lane Standard' },
  { id: 'precision-paper', label: 'Precision Paper' },
  { id: 'speed-steel', label: 'Reactive Steel' },
  { id: 'moving-drill', label: 'Kinetic Mover' },
];

const DISTANCE_OPTIONS: RangeDistanceM[] = [10, 15, 25];

export const RangeWorkspace: React.FC = () => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);

  const layout = useRangeStore((s) => s.layout);
  const distanceM = useRangeStore((s) => s.distanceM);
  const reticleStyle = useRangeStore((s) => s.reticleStyle);
  const shots = useRangeStore((s) => s.shots);
  const paperHits = useRangeStore((s) => s.paperHits);
  const totalScore = useRangeStore((s) => s.totalScore);
  const firstShotTimeMs = useRangeStore((s) => s.firstShotTimeMs);
  const lastSplitMs = useRangeStore((s) => s.lastSplitMs);
  const setLayout = useRangeStore((s) => s.setLayout);
  const setDistanceM = useRangeStore((s) => s.setDistanceM);
  const setReticleStyle = useRangeStore((s) => s.setReticleStyle);
  const resetSession = useRangeStore((s) => s.resetSession);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const setAudioEnabled = usePreferencesStore((s) => s.setAudioEnabled);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const user = useAuthStore((s) => s.user);
  const signIn = useAuthStore((s) => s.signIn);

  const [savingSession, setSavingSession] = useState(false);
  const [savedSessions, setSavedSessions] = useState<SavedRangeSessionRecord[]>([]);

  const paperPreviewRef = useRef<HTMLCanvasElement | null>(null);

  const loadSavedSessions = useCallback(async () => {
    if (!user) {
      setSavedSessions([]);
      return;
    }
    try {
      const res = await authFetch('/api/range/sessions');
      if (!res.ok) return;
      const data = (await res.json()) as { sessions?: SavedRangeSessionRecord[] };
      if (Array.isArray(data.sessions)) {
        setSavedSessions(data.sessions);
      }
    } catch {
      // Non-blocking history fetch
    }
  }, [user]);

  useEffect(() => {
    void loadSavedSessions();
  }, [loadSavedSessions]);

  const buildStats = useMemo(
    () =>
      calculateBuildStatistics({
        platformId,
        globalFinish,
        equipped,
        slotFinishes,
      }),
    [platformId, globalFinish, equipped, slotFinishes]
  );

  // Live 2D canvas readout of the paper bullseye hits
  useEffect(() => {
    const canvas = paperPreviewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPaperTarget(ctx, canvas.width, paperHits);
  }, [paperHits]);

  const totalShots = shots.length;
  const totalHits = shots.filter((s) => s.hit).length;
  const accuracyPct = totalShots > 0 ? Math.round((totalHits / totalShots) * 100) : 0;
  const groupSizeMm = useMemo(() => computePaperGroupSizeMm(paperHits), [paperHits]);

  const handleSaveSession = async () => {
    if (totalShots === 0) {
      pushToast({
        title: 'No shots recorded yet',
        description: 'Fire at least one virtual shot before saving a session.',
        tone: 'info',
      });
      return;
    }

    if (!user) {
      await signIn();
      if (!useAuthStore.getState().user) return;
    }

    setSavingSession(true);
    try {
      const res = await authFetch('/api/range/sessions', {
        method: 'POST',
        body: JSON.stringify({
          platformId,
          layout,
          distanceM,
          totalShots,
          totalHits,
          accuracyPct,
          totalScore,
          paperGroupMm: groupSizeMm,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not save range session.');
      }
      pushToast({
        title: 'Range session saved',
        description: `Score ${totalScore} · ${accuracyPct}% accuracy recorded to your account.`,
        tone: 'success',
      });
      await loadSavedSessions();
    } catch (error: unknown) {
      pushToast({
        title: 'Unable to save session',
        description: error instanceof Error ? error.message : 'Please try again.',
        tone: 'error',
      });
    } finally {
      setSavingSession(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-56px)] w-full flex-col overflow-hidden bg-[#F8FAFC] lg:flex-row">
      {/* Main Interactive Range Column */}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Top Range Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Studio
            </Link>

            <div className="flex items-center gap-0.5 rounded-lg bg-[#F1F5F9] p-0.5">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    layout === opt.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 rounded-lg bg-[#F1F5F9] p-0.5">
              {DISTANCE_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDistanceM(d)}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors ${
                    distanceM === d
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {d}m
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Reticle style"
              value={reticleStyle}
              onChange={(e) => setReticleStyle(e.target.value as 'dot' | 'crosshair' | 'ring')}
              className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
            >
              <option value="ring">Reticle: Ring</option>
              <option value="dot">Reticle: Dot</option>
              <option value="crosshair">Reticle: Crosshair</option>
            </select>

            <button
              type="button"
              onClick={() => setAudioEnabled(!audioEnabled)}
              className="rounded-lg border border-[#E5E7EB] bg-white p-1.5 text-[#64748B] transition-colors hover:text-[#111827]"
              aria-label={audioEnabled ? 'Mute range audio' : 'Unmute range audio'}
              title={audioEnabled ? 'Mute audio' : 'Unmute audio'}
            >
              {audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => void handleSaveSession()}
              disabled={savingSession || totalShots === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              <BookmarkCheck className="h-3.5 w-3.5 text-[#6366F1]" />
              {savingSession ? 'Saving...' : 'Save Session'}
            </button>

            <button
              type="button"
              onClick={resetSession}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Session
            </button>
          </div>
        </div>

        {/* 3D Virtual Target Canvas */}
        <div className="relative min-h-[340px] flex-1">
          <RangeScene />
        </div>
      </div>

      {/* Right Column: Range Statistics & Live Paper Group Inspector */}
      <aside className="studio-scroll flex w-full shrink-0 flex-col overflow-y-auto border-t border-[#E5E7EB] bg-white lg:w-[310px] lg:border-t-0 lg:border-l">
        <div className="border-b border-[#E5E7EB] p-4">
          <h2 className="text-xs font-semibold text-[#111827]">Virtual Range Telemetry</h2>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            {PLATFORMS[platformId].name} · Fictional Stability {buildStats.virtualAccuracyRating}/100
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-[#F8FAFC] p-3">
              <span className="block text-[11px] text-[#64748B]">Session Score</span>
              <span className="mt-0.5 block font-mono text-xl font-semibold text-[#6366F1] tabular-nums">
                {totalScore}
              </span>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-3">
              <span className="block text-[11px] text-[#64748B]">Accuracy</span>
              <span className="mt-0.5 block font-mono text-xl font-semibold text-[#111827] tabular-nums">
                {accuracyPct}%
              </span>
            </div>
          </div>

          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Total Virtual Shots</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">{totalShots}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Target Hits</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">{totalHits}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Paper Group Size</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">
                {groupSizeMm !== null ? `${groupSizeMm} mm` : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">First-Shot Time</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">
                {firstShotTimeMs !== null ? `${(firstShotTimeMs / 1000).toFixed(2)} s` : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Last Split</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">
                {lastSplitMs !== null ? `${(lastSplitMs / 1000).toFixed(2)} s` : '—'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Paper Target Group Live Visualizer */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#111827]">Paper Target Readout</h3>
            <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
              {paperHits.length} hits
            </span>
          </div>
          <div className="mt-3 flex justify-center">
            <canvas
              ref={paperPreviewRef}
              width={220}
              height={220}
              className="h-[220px] w-[220px] rounded-lg border border-[#E5E7EB] bg-white"
            />
          </div>
          <p className="mt-2 text-center text-[11px] text-[#94A3B8]">
            Deterministic raycast scoring · Non-ballistic virtual simulation
          </p>
        </div>

        {/* Recent Virtual Shot History */}
        <div className="p-4">
          <h3 className="text-xs font-semibold text-[#111827]">Recent Splits</h3>
          {shots.length === 0 ? (
            <p className="mt-2 text-xs text-[#94A3B8]">
              Click any target in the range viewport to start timing splits.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-[#F1F5F9]">
              {shots.slice(0, 8).map((shot, idx) => (
                <div
                  key={shot.id}
                  className="flex items-center justify-between py-1.5 text-xs tabular-nums"
                >
                  <span className="font-mono text-[#94A3B8]">#{shots.length - idx}</span>
                  <span className="capitalize text-[#111827]">
                    {shot.targetType === 'miss' ? 'Miss' : `${shot.targetType} target`}
                  </span>
                  <span className="font-mono text-[#64748B]">
                    {shot.splitMs !== null ? `${(shot.splitMs / 1000).toFixed(2)}s` : '1st'}
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      shot.points > 0 ? 'text-[#4F46E5]' : 'text-[#94A3B8]'
                    }`}
                  >
                    +{shot.points}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Saved Account Range History */}
        {savedSessions.length > 0 && (
          <div className="border-t border-[#E5E7EB] p-4">
            <h3 className="text-xs font-semibold text-[#111827]">Saved Sessions</h3>
            <div className="mt-2 divide-y divide-[#F1F5F9]">
              {savedSessions.slice(0, 6).map((sess) => (
                <div
                  key={sess.id}
                  className="flex items-center justify-between py-1.5 text-xs tabular-nums"
                >
                  <span className="text-[#64748B]">
                    {sess.distanceM}m · {sess.totalShots} shots
                  </span>
                  <span className="font-mono text-[#111827]">{sess.accuracyPct}%</span>
                  <span className="font-mono font-semibold text-[#4F46E5]">
                    {sess.totalScore} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
