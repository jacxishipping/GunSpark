import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  GitCompare,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { parseImportedBuildsJson } from '../../lib/validation/build-schema';
import { useBuildStore } from '../../stores/build-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import type { SavedBuild } from '../../types/build';
import { BuildComparison } from './build-comparison';
import { BuildSilhouettePreview } from './build-silhouette-preview';

export const BuildsPage: React.FC = () => {
  const navigate = useNavigate();
  const builds = useBuildStore((s) => s.builds);
  const compareIds = useBuildStore((s) => s.compareIds);
  const duplicateBuild = useBuildStore((s) => s.duplicateBuild);
  const renameBuild = useBuildStore((s) => s.renameBuild);
  const deleteBuild = useBuildStore((s) => s.deleteBuild);
  const importBuilds = useBuildStore((s) => s.importBuilds);
  const toggleCompareBuild = useBuildStore((s) => s.toggleCompareBuild);
  const setCompareSlot = useBuildStore((s) => s.setCompareSlot);

  const loadSavedBuild = useCustomizationStore((s) => s.loadSavedBuild);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SavedBuild | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredBuilds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return builds;
    return builds.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        PLATFORMS[b.platformId].name.toLowerCase().includes(q) ||
        (b.notes ?? '').toLowerCase().includes(q)
    );
  }, [builds, query]);

  const compareA = builds.find((b) => b.id === compareIds[0]) ?? null;
  const compareB = builds.find((b) => b.id === compareIds[1]) ?? null;

  const handleLoadInStudio = (build: SavedBuild) => {
    loadSavedBuild(build);
    pushToast({
      title: `Loaded ${build.name}`,
      description: 'Opened configuration in the 3D Studio.',
      tone: 'success',
    });
    navigate('/');
  };

  const handleExportSingle = (build: SavedBuild) => {
    const blob = new Blob([JSON.stringify(build, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${build.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAll = () => {
    const payload = {
      schemaVersion: 1 as const,
      exportedAt: new Date().toISOString(),
      builds,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'true-precision-3d-pro-builds.json';
    a.click();
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Library exported',
      description: `Exported ${builds.length} saved build(s).`,
      tone: 'success',
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { builds: parsed, error } = parseImportedBuildsJson(text);
    e.target.value = '';

    if (error || parsed.length === 0) {
      pushToast({
        title: 'Import failed',
        description: error ?? 'No valid builds found in file.',
        tone: 'error',
      });
      return;
    }

    const count = importBuilds(parsed);
    pushToast({
      title: `Imported ${count} build${count === 1 ? '' : 's'}`,
      description: 'Validated against schema v1 and added to your library.',
      tone: 'success',
    });
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">My Builds</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Saved configurations · Sign in with Google to sync across sessions, or select any two builds to compare specifications side by side.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter builds..."
              className="w-48 rounded-lg border border-[#E5E7EB] bg-white py-2 pr-3 pl-8 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={handleExportAll}
            disabled={builds.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export All
          </button>
        </div>
      </div>

      {/* Active Comparison Panel */}
      {compareA && compareB && (
        <div className="mt-6">
          <BuildComparison
            buildA={compareA}
            buildB={compareB}
            onClose={() => {
              setCompareSlot(0, null);
              setCompareSlot(1, null);
            }}
          />
        </div>
      )}

      {/* Selection prompt if 1 build chosen for comparison */}
      {((compareA && !compareB) || (!compareA && compareB)) && (
        <div className="mt-6 flex items-center justify-between rounded-xl border border-[#C7D2FE] bg-[#EEF2FF]/60 px-4 py-3 text-xs text-[#4F46E5]">
          <span>
            Comparing <strong>{(compareA ?? compareB)?.name}</strong> — select one more build to
            open side-by-side comparison.
          </span>
          <button
            type="button"
            onClick={() => {
              setCompareSlot(0, null);
              setCompareSlot(1, null);
            }}
            className="font-medium underline"
          >
            Clear
          </button>
        </div>
      )}

      {/* Saved Build Grid */}
      {filteredBuilds.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-[#E5E7EB] bg-white p-12 text-center">
          <p className="text-sm font-semibold text-[#111827]">No saved builds found</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Customize a platform in the 3D Studio and click Save Build, or import a JSON build file.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-4 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5]"
          >
            Return to Studio
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredBuilds.map((build) => {
            const stats = calculateBuildStatistics(build);
            const isComparing = compareIds.includes(build.id);
            const isRenaming = renamingId === build.id;
            const dateStr = new Date(build.updatedAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });

            return (
              <article
                key={build.id}
                className={`flex flex-col rounded-xl border bg-white p-4 transition-colors ${
                  isComparing ? 'border-[#6366F1] ring-1 ring-[#6366F1]/25' : 'border-[#E5E7EB]'
                }`}
              >
                <BuildSilhouettePreview build={build} />

                <div className="mt-3.5 flex-1">
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        renameBuild(build.id, renameDraft);
                        setRenamingId(null);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        maxLength={80}
                        className="flex-1 rounded-md border border-[#6366F1] px-2 py-1 text-xs font-semibold text-[#111827] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-[#6366F1] p-1.5 text-white hover:bg-[#4F46E5]"
                        aria-label="Confirm rename"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <h3 className="truncate text-sm font-semibold text-[#111827]">{build.name}</h3>
                  )}

                  <p className="mt-1 text-xs text-[#64748B]">
                    {PLATFORMS[build.platformId].name} · Updated {dateStr}
                  </p>

                  {build.notes && (
                    <p className="mt-2 line-clamp-2 text-xs text-[#64748B]">{build.notes}</p>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-[#F1F5F9] pt-3 text-xs">
                    <span className="font-mono font-semibold text-[#111827] tabular-nums">
                      {formatCurrency(stats.totalMsrp)}
                    </span>
                    <span className="font-mono text-[#64748B] tabular-nums">
                      {formatWeight(stats.totalWeightOz, unitSystem)} · {stats.equippedCount}/9 parts
                    </span>
                  </div>
                </div>

                {/* Card Action Bar */}
                <div className="mt-4 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-3">
                  <button
                    type="button"
                    onClick={() => handleLoadInStudio(build)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#334155]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Load
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleCompareBuild(build.id)}
                      title="Compare build"
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                        isComparing
                          ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                          : 'border-[#E5E7EB] text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      <GitCompare className="h-3.5 w-3.5" />
                      Compare
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(build.id);
                        setRenameDraft(build.name);
                      }}
                      title="Rename build"
                      aria-label="Rename build"
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const copy = duplicateBuild(build.id);
                        if (copy) {
                          pushToast({
                            title: 'Build duplicated',
                            description: copy.name,
                            tone: 'info',
                          });
                        }
                      }}
                      title="Duplicate build"
                      aria-label="Duplicate build"
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleExportSingle(build)}
                      title="Export JSON"
                      aria-label="Export JSON"
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(build)}
                      title="Delete build"
                      aria-label="Delete build"
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* In-App Delete Confirmation Dialog */}
      <Dialog.Root open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <Dialog.Title className="text-base font-semibold text-[#111827]">
              Delete Saved Build
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-[#64748B]">
              Are you sure you want to permanently remove{' '}
              <strong className="text-[#111827]">{deleteTarget?.name}</strong> from your saved builds?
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
                  if (deleteTarget) {
                    deleteBuild(deleteTarget.id);
                    pushToast({
                      title: 'Build deleted',
                      description: deleteTarget.name,
                      tone: 'info',
                    });
                    setDeleteTarget(null);
                  }
                }}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-medium text-white hover:bg-[#B91C1C]"
              >
                Delete
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
