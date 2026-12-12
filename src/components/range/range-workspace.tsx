import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookmarkCheck,
  Crosshair,
  Download,
  Minus,
  Package,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Square,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { authFetch } from '../../lib/firebase';
import { studioAudio } from '../../lib/simulation/audio';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency } from '../../lib/utils/cn';
import { useAuthStore } from '../../stores/auth-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import {
  computeBallisticOffsetMm,
  computePaperGroupSizeMm,
  getCaliberLabel,
  getDrillById,
  RANGE_DRILLS,
  useRangeStore,
  type CaliberProfile,
  type RangeDrillId,
} from '../../stores/range-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import { useVaultStore } from '../../stores/vault-store';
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
  const zeroDistanceM = useRangeStore((s) => s.zeroDistanceM);
  const windageClicks = useRangeStore((s) => s.windageClicks);
  const elevationClicks = useRangeStore((s) => s.elevationClicks);
  const caliberProfile = useRangeStore((s) => s.caliberProfile);
  const linkedVaultFirearmId = useRangeStore((s) => s.linkedVaultFirearmId);
  const cleaningThresholdRounds = useRangeStore((s) => s.cleaningThresholdRounds);
  const linkedAmmoLotId = useRangeStore((s) => s.linkedAmmoLotId);
  const autoDeductAmmo = useRangeStore((s) => s.autoDeductAmmo);
  const sessionAmmoSpent = useRangeStore((s) => s.sessionAmmoSpent);
  const activeDrillId = useRangeStore((s) => s.activeDrillId);
  const drillStatus = useRangeStore((s) => s.drillStatus);
  const drillStartTimeMs = useRangeStore((s) => s.drillStartTimeMs);
  const drillElapsedMs = useRangeStore((s) => s.drillElapsedMs);
  const drillShotsTaken = useRangeStore((s) => s.drillShotsTaken);
  const drillHitsTaken = useRangeStore((s) => s.drillHitsTaken);
  const drillPassed = useRangeStore((s) => s.drillPassed);
  const drillIsNewPb = useRangeStore((s) => s.drillIsNewPb);
  const drillSplitsMs = useRangeStore((s) => s.drillSplitsMs);
  const drillPersonalBests = useRangeStore((s) => s.drillPersonalBests);
  const shots = useRangeStore((s) => s.shots);
  const paperHits = useRangeStore((s) => s.paperHits);
  const totalScore = useRangeStore((s) => s.totalScore);
  const firstShotTimeMs = useRangeStore((s) => s.firstShotTimeMs);
  const lastSplitMs = useRangeStore((s) => s.lastSplitMs);
  const setLayout = useRangeStore((s) => s.setLayout);
  const setDistanceM = useRangeStore((s) => s.setDistanceM);
  const setReticleStyle = useRangeStore((s) => s.setReticleStyle);
  const setZeroDistanceM = useRangeStore((s) => s.setZeroDistanceM);
  const adjustWindage = useRangeStore((s) => s.adjustWindage);
  const adjustElevation = useRangeStore((s) => s.adjustElevation);
  const resetSightZero = useRangeStore((s) => s.resetSightZero);
  const setCaliberProfile = useRangeStore((s) => s.setCaliberProfile);
  const setLinkedVaultFirearmId = useRangeStore((s) => s.setLinkedVaultFirearmId);
  const setCleaningThresholdRounds = useRangeStore((s) => s.setCleaningThresholdRounds);
  const setLinkedAmmoLotId = useRangeStore((s) => s.setLinkedAmmoLotId);
  const setAutoDeductAmmo = useRangeStore((s) => s.setAutoDeductAmmo);
  const selectDrill = useRangeStore((s) => s.selectDrill);
  const startDrillCountdown = useRangeStore((s) => s.startDrillCountdown);
  const activateDrillBuzzer = useRangeStore((s) => s.activateDrillBuzzer);
  const cancelDrill = useRangeStore((s) => s.cancelDrill);
  const resetSession = useRangeStore((s) => s.resetSession);

  const firearms = useVaultStore((s) => s.firearms);
  const ammoLots = useVaultLogisticsStore((s) => s.ammoLots);
  const linkedFirearm = useMemo(
    () => firearms.find((f) => f.id === linkedVaultFirearmId) ?? null,
    [firearms, linkedVaultFirearmId]
  );
  const linkedAmmoLot = useMemo(
    () => ammoLots.find((l) => l.id === linkedAmmoLotId) ?? null,
    [ammoLots, linkedAmmoLotId]
  );
  const activeDrill = useMemo(() => getDrillById(activeDrillId), [activeDrillId]);

  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const setAudioEnabled = usePreferencesStore((s) => s.setAudioEnabled);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const user = useAuthStore((s) => s.user);
  const signIn = useAuthStore((s) => s.signIn);

  const [savingSession, setSavingSession] = useState(false);
  const [savedSessions, setSavedSessions] = useState<SavedRangeSessionRecord[]>([]);
  const [liveDrillMs, setLiveDrillMs] = useState(0);
  const parBeepPlayedRef = useRef(false);

  // Standby countdown -> competition shot-timer buzzer
  useEffect(() => {
    if (drillStatus !== 'countdown') return;
    parBeepPlayedRef.current = false;
    const delayMs = 1200 + Math.round(Math.random() * 900);
    const tid = window.setTimeout(() => {
      studioAudio.playRangeBuzzer(audioEnabled, audioVolume);
      activateDrillBuzzer();
    }, delayMs);
    return () => window.clearTimeout(tid);
  }, [drillStatus, audioEnabled, audioVolume, activateDrillBuzzer]);

  // Live running par timer display + par expiration double-beep
  useEffect(() => {
    if (drillStatus !== 'running' || drillStartTimeMs === null) {
      if (drillStatus === 'complete') setLiveDrillMs(drillElapsedMs);
      else setLiveDrillMs(0);
      return;
    }
    const parMs = activeDrill.parTimeSec * 1000;
    const interval = window.setInterval(() => {
      const elapsed = Math.max(0, Math.round(performance.now() - drillStartTimeMs));
      setLiveDrillMs(elapsed);
      if (parMs > 0 && elapsed >= parMs && !parBeepPlayedRef.current) {
        parBeepPlayedRef.current = true;
        studioAudio.playParEndBeep(audioEnabled, audioVolume);
      }
    }, 33);
    return () => window.clearInterval(interval);
  }, [drillStatus, drillStartTimeMs, drillElapsedMs, activeDrill.parTimeSec, audioEnabled, audioVolume]);

  const paperPreviewRef = useRef<HTMLCanvasElement | null>(null);

  const ballisticOffset = useMemo(
    () =>
      computeBallisticOffsetMm(
        distanceM,
        zeroDistanceM,
        windageClicks,
        elevationClicks,
        caliberProfile
      ),
    [distanceM, zeroDistanceM, windageClicks, elevationClicks, caliberProfile]
  );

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

  const handleDownloadScorecard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 920;
    canvas.height = 1140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Archival white card stock
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top bar accent
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, canvas.width, 108);
    ctx.fillStyle = '#6366F1';
    ctx.fillRect(0, 104, canvas.width, 4);

    // Header text
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 26px "Inter", system-ui, sans-serif';
    ctx.fillText('TRUE PRECISION 3D PRO — RANGE SCORECARD', 44, 52);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 14px "IBM Plex Mono", monospace';
    const firearmTitle = linkedFirearm
      ? `${linkedFirearm.nickname} (${PLATFORMS[platformId].name})`
      : PLATFORMS[platformId].name;
    ctx.fillText(
      `${firearmTitle}  |  ${new Date().toLocaleDateString()}  |  ${distanceM}m (${zeroDistanceM}m Zero)`,
      44,
      82
    );

    // KPI summary row
    const kpis = [
      { label: 'SCORE', value: `${totalScore} pts` },
      { label: 'ACCURACY', value: `${accuracyPct}% (${totalHits}/${totalShots})` },
      { label: 'GROUP SIZE', value: groupSizeMm !== null ? `${groupSizeMm} mm` : '—' },
      {
        label: 'SIGHT ZERO',
        value: `W ${windageClicks >= 0 ? '+' : ''}${windageClicks} / E ${elevationClicks >= 0 ? '+' : ''}${elevationClicks}`,
      },
    ];

    kpis.forEach((kpi, idx) => {
      const bx = 44 + idx * 212;
      const by = 136;
      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.fillRect(bx, by, 198, 76);
      ctx.strokeRect(bx, by, 198, 76);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillText(kpi.label, bx + 14, by + 26);

      ctx.fillStyle = idx === 0 ? '#4F46E5' : '#0F172A';
      ctx.font = '700 20px "IBM Plex Mono", monospace';
      ctx.fillText(kpi.value, bx + 14, by + 56);
    });

    // Large crisp paper target graphic
    const targetCanvas = document.createElement('canvas');
    targetCanvas.width = 680;
    targetCanvas.height = 680;
    const targetCtx = targetCanvas.getContext('2d');
    if (targetCtx) {
      drawPaperTarget(targetCtx, 680, paperHits, 1);
      ctx.drawImage(targetCanvas, 120, 244, 680, 680);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(120, 244, 680, 680);
    }

    // Footer ballistic & session details
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(44, 956, 832, 136);
    ctx.strokeStyle = '#E2E8F0';
    ctx.strokeRect(44, 956, 832, 136);

    ctx.fillStyle = '#0F172A';
    ctx.font = '600 13px "Inter", system-ui, sans-serif';
    ctx.fillText('Ballistic & Session Diagnostics', 64, 988);

    ctx.fillStyle = '#475569';
    ctx.font = '500 13px "IBM Plex Mono", monospace';
    ctx.fillText(
      `Caliber Profile: ${getCaliberLabel(caliberProfile)} (${ballisticOffset.velocityFps} fps)   |   Predicted POI Shift: X ${ballisticOffset.dxMm >= 0 ? '+' : ''}${ballisticOffset.dxMm}mm, Y ${ballisticOffset.dyMm >= 0 ? '+' : ''}${ballisticOffset.dyMm}mm`,
      64,
      1018
    );
    ctx.fillText(
      `First Shot: ${firstShotTimeMs !== null ? `${(firstShotTimeMs / 1000).toFixed(2)}s` : '—'}   |   Last Split: ${lastSplitMs !== null ? `${(lastSplitMs / 1000).toFixed(2)}s` : '—'}   |   Paper Hits: ${paperHits.length}`,
      64,
      1044
    );
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 11px "Inter", system-ui, sans-serif';
    ctx.fillText(
      'Generated by True Precision 3D Pro Virtual Range Simulator (Deterministic 3D Raycast Simulation)',
      64,
      1074
    );

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `range-scorecard-${distanceM}m-${Date.now()}.png`;
    a.click();

    pushToast({
      title: 'Target scorecard exported',
      description: `Downloaded high-resolution ${distanceM}m scorecard PNG.`,
      tone: 'success',
    });
  };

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
              onClick={handleDownloadScorecard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
              title="Download printable target scorecard PNG"
            >
              <Download className="h-3.5 w-3.5 text-[#64748B]" />
              Scorecard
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
              Reset
            </button>
          </div>
        </div>

        {/* 3D Virtual Target Canvas + Floating Competition Drill Par Timer HUD */}
        <div className="relative min-h-[340px] flex-1">
          <RangeScene />

          {activeDrillId !== 'free' && drillStatus !== 'idle' && (
            <div className="pointer-events-auto absolute top-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-4 py-2.5 shadow-md">
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-semibold text-[#111827]">
                  {activeDrill.name}
                </span>

                {drillStatus === 'countdown' && (
                  <span className="rounded bg-[#FEF3C7] px-2 py-0.5 font-mono text-xs font-bold text-[#B45309]">
                    STANDBY... WAIT FOR BEEP
                  </span>
                )}

                {drillStatus === 'running' && (
                  <>
                    <span
                      className={`font-mono text-base font-bold tabular-nums ${
                        liveDrillMs > activeDrill.parTimeSec * 1000
                          ? 'text-[#DC2626]'
                          : 'text-[#4F46E5]'
                      }`}
                    >
                      {(liveDrillMs / 1000).toFixed(2)}s
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      PAR {activeDrill.parTimeSec.toFixed(2)}s · {drillHitsTaken}/
                      {activeDrill.requiredHits} hits
                    </span>
                  </>
                )}

                {drillStatus === 'complete' && (
                  <>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                        drillPassed
                          ? 'bg-[#DCFCE7] text-[#15803D]'
                          : 'bg-[#FEE2E2] text-[#B91C1C]'
                      }`}
                    >
                      {drillPassed ? 'PAR PASSED' : 'OVER PAR'} · {(drillElapsedMs / 1000).toFixed(2)}s
                    </span>
                    {drillIsNewPb && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4F46E5]">
                        <Trophy className="h-3 w-3" />
                        New PB
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={startDrillCountdown}
                      className="rounded-md bg-[#4F46E5] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#4338CA]"
                    >
                      Run Again
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={cancelDrill}
                  className="rounded-md border border-[#E5E7EB] px-2 py-0.5 text-[10px] font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Stop
                </button>
              </div>

              {drillStatus === 'running' && activeDrill.parTimeSec > 0 && (
                <div className="h-1.5 w-64 overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className={`h-full transition-all duration-75 ${
                      liveDrillMs > activeDrill.parTimeSec * 1000
                        ? 'bg-[#DC2626]'
                        : 'bg-[#4F46E5]'
                    }`}
                    style={{
                      width: `${Math.min(100, (liveDrillMs / (activeDrill.parTimeSec * 1000)) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Range Statistics, Vault Sync, Sight-Zero & Paper Target */}
      <aside className="studio-scroll flex w-full shrink-0 flex-col overflow-y-auto border-t border-[#E5E7EB] bg-white lg:w-[324px] lg:border-t-0 lg:border-l">
        <div className="border-b border-[#E5E7EB] p-4">
          <h2 className="text-xs font-semibold text-[#111827]">Virtual Range Telemetry</h2>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            {PLATFORMS[platformId].name} · Stability {buildStats.virtualAccuracyRating}/100
          </p>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg bg-[#F8FAFC] p-2.5">
              <span className="block text-[11px] text-[#64748B]">Session Score</span>
              <span className="mt-0.5 block font-mono text-xl font-semibold text-[#6366F1] tabular-nums">
                {totalScore}
              </span>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-2.5">
              <span className="block text-[11px] text-[#64748B]">Accuracy</span>
              <span className="mt-0.5 block font-mono text-xl font-semibold text-[#111827] tabular-nums">
                {accuracyPct}%
              </span>
            </div>
          </div>

          <dl className="mt-3.5 space-y-1.5 text-xs">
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
              <dt className="text-[#64748B]">First-Shot / Last Split</dt>
              <dd className="font-mono font-medium text-[#111827] tabular-nums">
                {firstShotTimeMs !== null ? `${(firstShotTimeMs / 1000).toFixed(2)}s` : '—'} /{' '}
                {lastSplitMs !== null ? `${(lastSplitMs / 1000).toFixed(2)}s` : '—'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Vault Round Counter Auto-Sync */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Shield className="h-3.5 w-3.5 text-[#6366F1]" />
              Vault Round Sync
            </h3>
            {linkedFirearm && (
              <span
                className={`font-mono text-[11px] font-medium tabular-nums ${
                  linkedFirearm.status === 'cleaning' ? 'text-[#D97706]' : 'text-[#6366F1]'
                }`}
              >
                {linkedFirearm.roundCount.toLocaleString()} rds
              </span>
            )}
          </div>

          <div className="mt-2.5 space-y-2">
            <select
              aria-label="Linked Gun Vault firearm"
              value={linkedVaultFirearmId ?? ''}
              onChange={(e) => setLinkedVaultFirearmId(e.target.value || null)}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
            >
              <option value="">No Vault firearm linked</option>
              {firearms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nickname} ({f.roundCount.toLocaleString()} rds)
                </option>
              ))}
            </select>

            <div className="flex items-center justify-between text-[11px] text-[#64748B]">
              <span>Cleaning flag interval</span>
              <select
                aria-label="Cleaning alert threshold"
                value={cleaningThresholdRounds}
                onChange={(e) => setCleaningThresholdRounds(Number(e.target.value))}
                className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#111827]"
              >
                <option value={250}>Every 250 rds</option>
                <option value={500}>Every 500 rds</option>
                <option value={1000}>Every 1,000 rds</option>
              </select>
            </div>

            {linkedFirearm?.status === 'cleaning' && (
              <p className="rounded-md bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] font-medium text-[#B45309]">
                Flagged Needs Cleaning in Gun Vault.
              </p>
            )}
          </div>
        </div>

        {/* Timed Drills & Competition Par Timer */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Timer className="h-3.5 w-3.5 text-[#6366F1]" />
              Timed Drills &amp; Par Timer
            </h3>
            {activeDrillId !== 'free' && drillPersonalBests[activeDrillId] && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4F46E5] tabular-nums">
                <Trophy className="h-3 w-3" />
                PB {(drillPersonalBests[activeDrillId] / 1000).toFixed(2)}s
              </span>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            {RANGE_DRILLS.map((drill) => {
              const active = activeDrillId === drill.id;
              return (
                <button
                  key={drill.id}
                  type="button"
                  onClick={() => selectDrill(drill.id as RangeDrillId)}
                  className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                    active
                      ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4338CA]'
                      : 'border-[#E5E7EB] bg-white text-[#475569] hover:border-[#CBD5E1] hover:text-[#111827]'
                  }`}
                >
                  <p className="truncate text-[11px] font-semibold">{drill.shortName}</p>
                  <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                    {drill.id === 'free'
                      ? 'Open range'
                      : `${drill.requiredHits} hits · ${drill.parTimeSec.toFixed(1)}s`}
                  </p>
                </button>
              );
            })}
          </div>

          {activeDrillId !== 'free' && (
            <div className="mt-2.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
              <p className="text-[11px] leading-snug text-[#475569]">{activeDrill.description}</p>
              <div className="mt-2 flex items-center gap-1.5">
                {drillStatus === 'idle' || drillStatus === 'complete' ? (
                  <button
                    type="button"
                    onClick={startDrillCountdown}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {drillStatus === 'complete' ? 'Run Drill Again' : 'Start Buzzer Timer'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={cancelDrill}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#334155]"
                  >
                    <Square className="h-3 w-3" />
                    Abort Drill
                  </button>
                )}
              </div>

              {/* Split-Time Horizontal Bar Chart */}
              {drillSplitsMs.length > 0 && (
                <div className="mt-2.5 space-y-1 border-t border-[#E2E8F0] pt-2">
                  <div className="flex items-center justify-between text-[10px] font-medium text-[#64748B]">
                    <span>Shot Splits ({drillShotsTaken} fired)</span>
                    <span className="font-mono tabular-nums">
                      Total {(drillElapsedMs / 1000).toFixed(2)}s
                    </span>
                  </div>
                  {drillSplitsMs.slice(0, 6).map((ms, i) => {
                    const maxSplit = Math.max(...drillSplitsMs, 400);
                    const pct = Math.max(8, Math.round((ms / maxSplit) * 100));
                    return (
                      <div key={`split-${i}`} className="flex items-center gap-2 text-[10px]">
                        <span className="w-7 font-mono text-[#94A3B8]">#{i + 1}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className="h-full rounded-full bg-[#4F46E5]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-11 text-right font-mono font-medium text-[#111827] tabular-nums">
                          {(ms / 1000).toFixed(2)}s
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Vault Ammo Stock Auto-Deduction */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Package className="h-3.5 w-3.5 text-[#6366F1]" />
              Ammo Stock Sync
            </h3>
            {linkedAmmoLot && (
              <span
                className={`font-mono text-[11px] font-semibold tabular-nums ${
                  linkedAmmoLot.roundsOnHand < 50 ? 'text-[#DC2626]' : 'text-[#111827]'
                }`}
              >
                {linkedAmmoLot.roundsOnHand.toLocaleString()} rds left
              </span>
            )}
          </div>

          <div className="mt-2.5 space-y-2">
            <select
              aria-label="Linked Vault ammo lot"
              value={linkedAmmoLotId ?? ''}
              onChange={(e) => setLinkedAmmoLotId(e.target.value || null)}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
            >
              <option value="">No Vault ammo lot linked</option>
              {ammoLots.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {lot.caliber} · {lot.brand} {lot.grain}gr ({lot.roundsOnHand} rds)
                </option>
              ))}
            </select>

            {linkedAmmoLot && (
              <>
                <label className="flex cursor-pointer items-center justify-between text-[11px] text-[#475569]">
                  <span>Auto-deduct 1 rd per shot</span>
                  <input
                    type="checkbox"
                    checked={autoDeductAmmo}
                    onChange={(e) => setAutoDeductAmmo(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#4F46E5]"
                  />
                </label>

                {(() => {
                  const cpr =
                    linkedAmmoLot.boxSize > 0
                      ? linkedAmmoLot.costPerBox / linkedAmmoLot.boxSize
                      : 0;
                  const sessionCost = sessionAmmoSpent * cpr;
                  const costPerHit = totalHits > 0 ? sessionCost / totalHits : 0;
                  return (
                    <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#F8FAFC] p-2 text-center">
                      <div>
                        <span className="block text-[9px] uppercase text-[#94A3B8]">Fired</span>
                        <span className="font-mono text-xs font-semibold text-[#111827] tabular-nums">
                          {sessionAmmoSpent}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] uppercase text-[#94A3B8]">Cost</span>
                        <span className="font-mono text-xs font-semibold text-[#111827] tabular-nums">
                          {formatCurrency(sessionCost)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] uppercase text-[#94A3B8]">Per Hit</span>
                        <span className="font-mono text-xs font-semibold text-[#4F46E5] tabular-nums">
                          {totalHits > 0 ? formatCurrency(costPerHit) : '—'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </div>

        {/* Ballistics & Sight-Zero Simulator */}
        <div className="border-b border-[#E5E7EB] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Crosshair className="h-3.5 w-3.5 text-[#6366F1]" />
              Sight-Zero & Ballistics
            </h3>
            {(windageClicks !== 0 || elevationClicks !== 0) && (
              <button
                type="button"
                onClick={resetSightZero}
                className="text-[11px] font-medium text-[#6366F1] hover:underline"
              >
                Reset Clicks
              </button>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-medium uppercase tracking-wide text-[#64748B]">
                Zero Dist
              </label>
              <div className="mt-1 flex gap-1">
                {DISTANCE_OPTIONS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZeroDistanceM(z)}
                    className={`flex-1 rounded border py-1 font-mono text-[11px] tabular-nums transition-colors ${
                      zeroDistanceM === z
                        ? 'border-[#6366F1] bg-[#EEF2FF] font-semibold text-[#4F46E5]'
                        : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {z}m
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="range-caliber-select"
                className="block text-[10px] font-medium uppercase tracking-wide text-[#64748B]"
              >
                Caliber
              </label>
              <select
                id="range-caliber-select"
                value={caliberProfile}
                onChange={(e) => setCaliberProfile(e.target.value as CaliberProfile)}
                className="mt-1 w-full rounded border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
              >
                <option value="9mm">9mm 124gr</option>
                <option value="40sw">.40 S&W</option>
                <option value="22lr">.22 LR</option>
              </select>
            </div>
          </div>

          {/* Windage & Elevation Turrets (1 MOA / click) */}
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2">
              <div className="flex items-center justify-between text-[10px] text-[#64748B]">
                <span>WINDAGE</span>
                <span className="font-mono font-semibold text-[#111827] tabular-nums">
                  {windageClicks === 0
                    ? '0'
                    : windageClicks > 0
                      ? `${windageClicks}R`
                      : `${Math.abs(windageClicks)}L`}
                </span>
              </div>
              <div className="mt-1.5 flex gap-1">
                <button
                  type="button"
                  onClick={() => adjustWindage(-1)}
                  className="flex flex-1 items-center justify-center rounded border border-[#E5E7EB] bg-white py-1 text-[#475569] hover:bg-[#F1F5F9]"
                  title="1 click Left"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustWindage(1)}
                  className="flex flex-1 items-center justify-center rounded border border-[#E5E7EB] bg-white py-1 text-[#475569] hover:bg-[#F1F5F9]"
                  title="1 click Right"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2">
              <div className="flex items-center justify-between text-[10px] text-[#64748B]">
                <span>ELEVATION</span>
                <span className="font-mono font-semibold text-[#111827] tabular-nums">
                  {elevationClicks === 0
                    ? '0'
                    : elevationClicks > 0
                      ? `${elevationClicks}U`
                      : `${Math.abs(elevationClicks)}D`}
                </span>
              </div>
              <div className="mt-1.5 flex gap-1">
                <button
                  type="button"
                  onClick={() => adjustElevation(-1)}
                  className="flex flex-1 items-center justify-center rounded border border-[#E5E7EB] bg-white py-1 text-[#475569] hover:bg-[#F1F5F9]"
                  title="1 click Down"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustElevation(1)}
                  className="flex flex-1 items-center justify-center rounded border border-[#E5E7EB] bg-white py-1 text-[#475569] hover:bg-[#F1F5F9]"
                  title="1 click Up"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#64748B] tabular-nums">
            <span>POI @ {distanceM}m</span>
            <span className="text-[#111827]">
              X {ballisticOffset.dxMm >= 0 ? '+' : ''}
              {ballisticOffset.dxMm}mm · Y {ballisticOffset.dyMm >= 0 ? '+' : ''}
              {ballisticOffset.dyMm}mm
            </span>
          </div>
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
            1 MOA turret clicks · Sight-over-bore drop curve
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
