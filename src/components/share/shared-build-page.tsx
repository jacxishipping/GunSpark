import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Eye, Loader2 } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { ALL_SLOTS, SLOT_LABELS, type SlotCategory } from '../../types/component';
import type { FinishDefinition, FinishId, PlatformId } from '../../types/platform';
import { SceneCanvas } from '../three/scene-canvas';
import { ViewportToolbar } from '../studio/viewport-toolbar';

interface SharedBuildPayload {
  slug: string;
  creatorName: string | null;
  title: string;
  notes?: string;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  customFinishDefs: FinishDefinition[];
  totalMsrp: number;
  totalWeightOz: number;
  views: number;
  createdAt: string;
}

export const SharedBuildPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const loadSavedBuild = useCustomizationStore((s) => s.loadSavedBuild);
  const registerTemporaryFinishes = useFinishStore((s) => s.registerTemporaryFinishes);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<SharedBuildPayload | null>(null);

  useEffect(() => {
    let active = true;
    if (!slug) {
      setError('Missing share link code.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    fetch(`/api/shares/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          share?: SharedBuildPayload;
          error?: string;
        };
        if (!res.ok || !data.share) {
          throw new Error(data.error || 'Shared configuration could not be found.');
        }
        return data.share;
      })
      .then((loaded) => {
        if (!active) return;
        if (Array.isArray(loaded.customFinishDefs) && loaded.customFinishDefs.length > 0) {
          registerTemporaryFinishes(loaded.customFinishDefs);
        }
        setShare(loaded);
        // Load into 3D viewport for interactive inspection
        loadSavedBuild({
          schemaVersion: 1,
          id: `shared-${loaded.slug}`,
          name: loaded.title,
          notes: loaded.notes,
          platformId: loaded.platformId,
          globalFinish: loaded.globalFinish,
          equipped: loaded.equipped,
          slotFinishes: loaded.slotFinishes,
          createdAt: loaded.createdAt,
          updatedAt: loaded.createdAt,
          presetOrigin: null,
        });
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load shared build.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, loadSavedBuild, registerTemporaryFinishes]);

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-56px)] items-center justify-center bg-[#F8FAFC]">
        <div className="flex items-center gap-2 text-xs text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin text-[#6366F1]" />
          Loading shared 3D configuration...
        </div>
      </div>
    );
  }

  if (error || !share) {
    return (
      <div className="flex h-[calc(100vh-56px)] items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 text-center shadow-xs">
          <h1 className="text-base font-semibold text-[#111827]">Shared Build Unavailable</h1>
          <p className="mt-2 text-xs text-[#64748B]">{error || 'This link may have expired.'}</p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to 3D Studio
          </Link>
        </div>
      </div>
    );
  }

  const platform = PLATFORMS[share.platformId];

  return (
    <div className="flex h-[calc(100vh-56px)] w-full flex-col overflow-hidden bg-[#F8FAFC] lg:flex-row">
      {/* Interactive Read-Only 3D Showcase */}
      <div className="relative min-h-[360px] flex-1">
        <ViewportToolbar />
        <SceneCanvas />
      </div>

      {/* Right Read-Only Spec Summary Panel */}
      <aside className="studio-scroll flex w-full shrink-0 flex-col overflow-y-auto border-t border-[#E5E7EB] bg-white lg:w-[340px] lg:border-t-0 lg:border-l">
        <div className="border-b border-[#E5E7EB] p-5">
          <div className="flex items-center justify-between text-[11px] text-[#64748B]">
            <span className="font-medium text-[#4F46E5]">Read-Only Shared Build</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Eye className="h-3 w-3" />
              {share.views} views
            </span>
          </div>

          <h1 className="mt-2 text-lg font-semibold tracking-tight text-[#111827]">
            {share.title}
          </h1>
          <p className="mt-1 text-xs text-[#64748B]">
            {platform.name}
            {share.creatorName ? ` · Shared by ${share.creatorName}` : ''}
          </p>
          {share.notes && (
            <p className="mt-2.5 rounded-lg bg-[#F8FAFC] p-2.5 text-xs leading-relaxed text-[#475569]">
              {share.notes}
            </p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
              <span className="block text-[10px] font-medium text-[#64748B]">Est. MSRP</span>
              <span className="mt-0.5 block font-mono text-base font-semibold text-[#111827] tabular-nums">
                {formatCurrency(share.totalMsrp)}
              </span>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
              <span className="block text-[10px] font-medium text-[#64748B]">Est. Weight</span>
              <span className="mt-0.5 block font-mono text-base font-semibold text-[#111827] tabular-nums">
                {formatWeight(share.totalWeightOz, unitSystem)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              pushToast({
                title: `Loaded ${share.title}`,
                description: 'You can now customize and save your own copy in the 3D Studio.',
                tone: 'success',
              });
              navigate('/');
            }}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open &amp; Customize in Studio
          </button>
        </div>

        {/* Itemized Parts List */}
        <div className="p-5">
          <h2 className="text-xs font-semibold text-[#111827]">Configured Specification</h2>
          <div className="mt-2.5 divide-y divide-[#F1F5F9]">
            {ALL_SLOTS.map((slot) => {
              const compId = share.equipped[slot];
              if (!compId) return null;
              const comp = COMPONENT_BY_ID[compId];
              const fin = getFinishById(share.slotFinishes[slot] ?? share.globalFinish);
              return (
                <div key={slot} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#111827]">
                      {comp ? comp.name : compId}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {SLOT_LABELS[slot].short} · {fin.name}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[#111827] tabular-nums">
                    {comp ? formatCurrency(comp.price + fin.priceDelta) : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
};
