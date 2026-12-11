import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, ExternalLink, Link2, Loader2, X } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { auth } from '../../lib/firebase';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency } from '../../lib/utils/cn';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';

interface ShareBuildDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ShareBuildDialog: React.FC<ShareBuildDialogProps> = ({ open, onOpenChange }) => {
  const navigate = useNavigate();
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);

  const customFinishes = useFinishStore((s) => s.customFinishes);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [title, setTitle] = useState(activeBuildName);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [shareSlug, setShareSlug] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle(activeBuildName || `${PLATFORMS[platformId].code} Custom Build`);
      setShareSlug(null);
      setCopied(false);
      setError(null);
    }
  }, [open, activeBuildName, platformId]);

  const stats = calculateBuildStatistics({
    platformId,
    globalFinish,
    equipped,
    slotFinishes,
  });

  const shareUrl = shareSlug ? `${window.location.origin}/share/${shareSlug}` : '';

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    setCreating(true);
    setError(null);
    try {
      // Bundle any custom finishes used by this build so viewers see identical PBR materials
      const usedFinishIds = new Set<string>([
        globalFinish,
        ...Object.values(slotFinishes).filter((v): v is NonNullable<typeof v> => Boolean(v)),
      ]);
      const bundledCustomFinishes = customFinishes.filter((f) => usedFinishIds.has(f.id));

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken();
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/shares', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: trimmed,
          notes: notes.trim() || undefined,
          platformId,
          globalFinish,
          equipped,
          slotFinishes,
          customFinishDefs: bundledCustomFinishes,
          totalMsrp: stats.totalMsrp,
          totalWeightOz: stats.totalWeightOz,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        share?: { slug: string };
        error?: string;
      };
      if (!res.ok || !data.share?.slug) {
        throw new Error(data.error || 'Could not generate share link.');
      }

      setShareSlug(data.share.slug);
      pushToast({
        title: 'Shareable link created',
        description: 'Anyone with this read-only link can inspect the 3D build.',
        tone: 'success',
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({
        title: 'Copy manually',
        description: 'Select the URL in the box and copy.',
        tone: 'info',
      });
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Link2 className="h-4 w-4 text-[#6366F1]" />
                Share Build Link
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Publish a read-only interactive 3D snapshot ({PLATFORMS[platformId].code} ·{' '}
                {formatCurrency(stats.totalMsrp)}).
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {!shareSlug ? (
            <form onSubmit={(e) => void handleGenerate(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#111827]">Share Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={90}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#111827]">
                  Presentation Note (optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={280}
                  placeholder="Highlights or build goals for reviewers..."
                  className="mt-1 w-full resize-none rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              {error && <p className="text-xs text-[#DC2626]">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5] disabled:opacity-60"
                >
                  {creating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    'Generate Share Link'
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg border border-[#C7D2FE] bg-[#EEF2FF]/60 p-3">
                <p className="text-[11px] font-medium text-[#4F46E5]">Read-only interactive link</p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#111827] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#334155]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#4ADE80]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    navigate(`/share/${shareSlug}`);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-[#4338CA]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Preview shared page
                </button>

                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
                  >
                    Done
                  </button>
                </Dialog.Close>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
