import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import QRCode from 'qrcode';
import { Download, Image as ImageIcon, Link2, Loader2, RefreshCw, X } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { auth } from '../../lib/firebase';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency, formatWeight } from '../../lib/utils/cn';
import { useCustomizationStore } from '../../stores/customization-store';
import { useFinishStore } from '../../stores/finish-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { ALL_SLOTS, SLOT_LABELS } from '../../types/component';
import { captureStudioSnapshot } from '../three/viewport-capture';

interface BuildPosterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type PosterTheme = 'light' | 'dark';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const BuildPosterDialog: React.FC<BuildPosterDialogProps> = ({ open, onOpenChange }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);
  const cerakotePattern = useCustomizationStore((s) => s.cerakotePattern);
  const slideEngravingText = useCustomizationStore((s) => s.slideEngravingText);
  const stipplePattern = useCustomizationStore((s) => s.stipplePattern);
  const frameUndercut = useCustomizationStore((s) => s.frameUndercut);
  const flaredMagwell = useCustomizationStore((s) => s.flaredMagwell);

  const customFinishes = useFinishStore((s) => s.customFinishes);
  const unitSystem = usePreferencesStore((s) => s.unitSystem);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [theme, setTheme] = useState<PosterTheme>('light');
  const [posterTitle, setPosterTitle] = useState(activeBuildName);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [qrTargetUrl, setQrTargetUrl] = useState<string>('');
  const [shareSlug, setShareSlug] = useState<string | null>(null);
  const [creatingShare, setCreatingShare] = useState(false);
  const [renderingPoster, setRenderingPoster] = useState(false);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stats = useMemo(
    () =>
      calculateBuildStatistics({
        platformId,
        globalFinish,
        equipped,
        slotFinishes,
      }),
    [platformId, globalFinish, equipped, slotFinishes]
  );

  // Capture fresh viewport frame whenever dialog opens
  useEffect(() => {
    if (!open) return;
    setPosterTitle(activeBuildName || `${PLATFORMS[platformId].code} Custom Build`);
    setShareSlug(null);
    setQrTargetUrl(window.location.href);
    const shot = captureStudioSnapshot();
    setSnapshotUrl(shot);
  }, [open, activeBuildName, platformId]);

  const handleRecapture = () => {
    const shot = captureStudioSnapshot();
    setSnapshotUrl(shot);
  };

  const handleCreateLiveShareQr = async () => {
    setCreatingShare(true);
    try {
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
          title: posterTitle.trim() || `${PLATFORMS[platformId].code} Studio Build`,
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
        throw new Error(data.error || 'Could not generate live share link.');
      }
      const url = `${window.location.origin}/share/${data.share.slug}`;
      setShareSlug(data.share.slug);
      setQrTargetUrl(url);
      pushToast({
        title: 'Live QR share link embedded',
        description: 'Scanning the poster QR code now opens this exact 3D build.',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Share link unavailable',
        description: err instanceof Error ? err.message : 'Using current Studio URL for QR code.',
        tone: 'warning',
      });
    } finally {
      setCreatingShare(false);
    }
  };

  const renderPosterCanvas = useCallback(async () => {
    if (!open) return;
    setRenderingPoster(true);
    try {
      const W = 1200;
      const H = 1520;
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      canvasRef.current = canvas;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const isDark = theme === 'dark';
      const bg = isDark ? '#0B1120' : '#F8FAFC';
      const cardBg = isDark ? '#111827' : '#FFFFFF';
      const border = isDark ? '#1E293B' : '#E2E8F0';
      const ink = isDark ? '#F8FAFC' : '#0F172A';
      const muted = isDark ? '#94A3B8' : '#64748B';
      const accent = '#4F46E5';

      // Canvas Background
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle architectural top accent bar
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, W, 10);

      // Header Block
      const pad = 64;
      const platform = PLATFORMS[platformId];
      ctx.fillStyle = accent;
      ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`TRUE PRECISION 3D PRO · STUDIO SPEC CARD`, pad, 68);

      ctx.fillStyle = ink;
      ctx.font = '700 46px Inter, system-ui, sans-serif';
      const displayTitle = (posterTitle.trim() || `${platform.code} Custom Build`).slice(0, 34);
      ctx.fillText(displayTitle, pad, 124);

      ctx.fillStyle = muted;
      ctx.font = '500 21px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${platform.name} · ${platform.familyLabel} · ${stats.finishSummary}`,
        pad,
        160
      );

      // Top-right build code & date stamp
      ctx.textAlign = 'right';
      ctx.fillStyle = ink;
      ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(platform.code, W - pad, 118);
      ctx.fillStyle = muted;
      ctx.font = '500 17px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(new Date().toISOString().slice(0, 10), W - pad, 150);
      ctx.textAlign = 'left';

      // 3D Render Showcase Frame
      const imgX = pad;
      const imgY = 192;
      const imgW = W - pad * 2;
      const imgH = 540;
      roundRect(ctx, imgX, imgY, imgW, imgH, 20);
      ctx.fillStyle = isDark ? '#141B2D' : '#EEF2F7';
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (snapshotUrl) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            ctx.save();
            roundRect(ctx, imgX + 2, imgY + 2, imgW - 4, imgH - 4, 18);
            ctx.clip();
            const scale = Math.max((imgW - 4) / img.width, (imgH - 4) / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            const dx = imgX + (imgW - dw) / 2;
            const dy = imgY + (imgH - dh) / 2;
            ctx.drawImage(img, dx, dy, dw, dh);
            ctx.restore();
            resolve();
          };
          img.onerror = () => resolve();
          img.src = snapshotUrl;
        });
      }

      // 4-Column Metric Strip
      const statY = imgY + imgH + 28;
      const statH = 104;
      const statGap = 18;
      const statW = (imgW - statGap * 3) / 4;
      const metricItems = [
        { label: 'SIMULATED MSRP', value: formatCurrency(stats.totalMsrp) },
        { label: 'TOTAL WEIGHT', value: formatWeight(stats.totalWeightOz, unitSystem) },
        { label: 'RECOIL CONTROL', value: `${stats.fictionalRecoilRating} / 100` },
        { label: 'VIRTUAL ACCURACY', value: `${stats.virtualAccuracyRating} / 100` },
      ];

      metricItems.forEach((m, idx) => {
        const sx = pad + idx * (statW + statGap);
        roundRect(ctx, sx, statY, statW, statH, 14);
        ctx.fillStyle = cardBg;
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = muted;
        ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(m.label, sx + 20, statY + 34);

        ctx.fillStyle = ink;
        ctx.font = '700 28px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(m.value, sx + 20, statY + 76);
      });

      // Custom Shop Badges Strip (if active)
      const customTags: string[] = [];
      if (cerakotePattern !== 'none') customTags.push(`CERAKOTE: ${cerakotePattern.toUpperCase()}`);
      if (stipplePattern !== 'factory') customTags.push(`STIPPLE: ${stipplePattern.toUpperCase()}`);
      if (frameUndercut !== 'standard') customTags.push(`GUARD: ${frameUndercut.toUpperCase()}`);
      if (flaredMagwell) customTags.push('COMPETITION FLARED MAGWELL');
      if (slideEngravingText.trim()) customTags.push(`ENGRAVED: "${slideEngravingText.trim()}"`);

      const bomY = statY + statH + 28;
      const bomH = 382;
      roundRect(ctx, pad, bomY, imgW, bomH, 16);
      ctx.fillStyle = cardBg;
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = ink;
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillText('EQUIPPED COMPONENTS & FINISH SPECIFICATION', pad + 26, bomY + 38);

      if (customTags.length > 0) {
        ctx.fillStyle = accent;
        ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(customTags.slice(0, 3).join('  ·  '), pad + 26, bomY + 64);
      }

      // 2-Column Parts Manifest
      const colW = (imgW - 52 - 36) / 2;
      const startRowY = customTags.length > 0 ? bomY + 96 : bomY + 78;
      const rowStep = 56;

      ALL_SLOTS.forEach((slot, idx) => {
        const col = idx < 5 ? 0 : 1;
        const row = idx < 5 ? idx : idx - 5;
        const rx = pad + 26 + col * (colW + 36);
        const ry = startRowY + row * rowStep;

        const compId = equipped[slot];
        const comp = compId ? COMPONENT_BY_ID[compId] : null;
        const fin = getFinishById(slotFinishes[slot] ?? globalFinish);

        // Slot badge text
        ctx.fillStyle = muted;
        ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(SLOT_LABELS[slot].short.toUpperCase(), rx, ry);

        // Part name
        ctx.fillStyle = comp ? ink : muted;
        ctx.font = comp ? '600 17px Inter, system-ui, sans-serif' : '500 16px Inter, system-ui, sans-serif';
        const partLabel = comp ? comp.name.slice(0, 32) : '— None Equipped';
        ctx.fillText(partLabel, rx + 96, ry);

        // Finish + price subline
        if (comp) {
          ctx.fillStyle = muted;
          ctx.font = '500 14px Inter, system-ui, sans-serif';
          ctx.fillText(`${fin.name} · ${comp.sku}`, rx + 96, ry + 20);

          ctx.textAlign = 'right';
          ctx.fillStyle = ink;
          ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(formatCurrency(comp.price + fin.priceDelta), rx + colW, ry);
          ctx.textAlign = 'left';
        }

        // Subtle divider line
        if (row < 4) {
          ctx.strokeStyle = border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(rx, ry + 32);
          ctx.lineTo(rx + colW, ry + 32);
          ctx.stroke();
        }
      });

      // Footer Bar with Scannable QR Code
      const footY = bomY + bomH + 26;
      const footH = 160;
      roundRect(ctx, pad, footY, imgW, footH, 16);
      ctx.fillStyle = isDark ? '#111827' : '#0F172A';
      ctx.fill();

      // Generate QR code onto offscreen canvas
      const qrSize = 124;
      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, qrTargetUrl || window.location.origin, {
        width: qrSize,
        margin: 1,
        color: {
          dark: '#0F172A',
          light: '#FFFFFF',
        },
      });

      // White crisp frame around QR
      roundRect(ctx, pad + 18, footY + 18, qrSize + 8, qrSize + 8, 10);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.drawImage(qrCanvas, pad + 22, footY + 22, qrSize, qrSize);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 22px Inter, system-ui, sans-serif';
      ctx.fillText(
        shareSlug ? 'Scan to Open Live 3D Build' : 'Scan to Launch True Precision 3D Studio',
        pad + 172,
        footY + 62
      );

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, monospace';
      const displayUrl = (qrTargetUrl || window.location.origin).slice(0, 62);
      ctx.fillText(displayUrl, pad + 172, footY + 94);

      ctx.fillStyle = '#64748B';
      ctx.font = '500 14px Inter, system-ui, sans-serif';
      ctx.fillText(
        'Cosmetic 3D build specification · Simulated MSRP & ratings for studio visualization only.',
        pad + 172,
        footY + 128
      );

      setPosterPreviewUrl(canvas.toDataURL('image/png'));
    } finally {
      setRenderingPoster(false);
    }
  }, [
    open,
    theme,
    platformId,
    posterTitle,
    snapshotUrl,
    stats,
    unitSystem,
    cerakotePattern,
    stipplePattern,
    frameUndercut,
    flaredMagwell,
    slideEngravingText,
    equipped,
    slotFinishes,
    globalFinish,
    qrTargetUrl,
    shareSlug,
  ]);

  useEffect(() => {
    void renderPosterCanvas();
  }, [renderPosterCanvas]);

  const handleDownloadPng = () => {
    if (!posterPreviewUrl) return;
    const slug =
      (posterTitle.trim() || `${PLATFORMS[platformId].code}-spec-poster`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'studio-spec-poster';
    const a = document.createElement('a');
    a.href = posterPreviewUrl;
    a.download = `${slug}-poster.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    pushToast({
      title: 'Studio Poster Downloaded',
      description: `Saved high-resolution 1200×1520 spec card (${slug}-poster.png).`,
      tone: 'success',
    });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-2xl">
          <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <ImageIcon className="h-4 w-4 text-[#4F46E5]" />
                Studio Build Poster &amp; QR Spec Card
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-[#64748B]">
                Export a 1200×1520 high-resolution build poster combining your live 3D render, full parts BOM, and a scannable QR code.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close spec poster dialog"
                className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 md:grid-cols-[1fr_290px]">
            {/* Poster Live Preview */}
            <div className="flex items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F1F5F9] p-4">
              {posterPreviewUrl ? (
                <img
                  src={posterPreviewUrl}
                  alt="Generated Studio Spec Poster Preview"
                  className="max-h-[64vh] w-auto rounded-lg border border-black/10 shadow-md"
                />
              ) : (
                <div className="flex h-80 items-center justify-center text-xs text-[#64748B]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4F46E5]" />
                  Composing spec poster...
                </div>
              )}
            </div>

            {/* Poster Customization Controls */}
            <div className="flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="poster-title-input"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    Poster Headline
                  </label>
                  <input
                    id="poster-title-input"
                    type="text"
                    maxLength={36}
                    value={posterTitle}
                    onChange={(e) => setPosterTitle(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#111827]">Poster Theme</span>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTheme('light')}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        theme === 'light'
                          ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4338CA]'
                          : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Light Editorial
                    </button>
                    <button
                      type="button"
                      onClick={() => setTheme('dark')}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        theme === 'dark'
                          ? 'border-[#6366F1] bg-[#111827] text-white'
                          : 'border-[#E5E7EB] bg-white text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      Dark Obsidian
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                  <p className="text-xs font-semibold text-[#111827]">QR Code Destination</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#64748B]">
                    {shareSlug
                      ? `Embedded live share link (/share/${shareSlug}). Anyone scanning this card opens your exact 3D build.`
                      : 'Currently links to the Studio URL. Generate a live share link to embed this exact build into the QR code.'}
                  </p>
                  <button
                    type="button"
                    disabled={creatingShare || Boolean(shareSlug)}
                    onClick={handleCreateLiveShareQr}
                    className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-white px-3 py-1.5 text-xs font-medium text-[#4338CA] transition-colors hover:bg-[#EEF2FF] disabled:opacity-60"
                  >
                    {creatingShare ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    {shareSlug ? 'Live Build QR Embedded' : 'Generate Live Build QR Link'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRecapture}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#64748B]" />
                  Recapture Current 3D Angle
                </button>
              </div>

              <div className="border-t border-[#F1F5F9] pt-4">
                <button
                  type="button"
                  disabled={!posterPreviewUrl || renderingPoster}
                  onClick={handleDownloadPng}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Download High-Res PNG Poster
                </button>
                <p className="mt-2 text-center font-mono text-[10px] text-[#94A3B8] tabular-nums">
                  1200 × 1520 px · PNG · Scannable QR Spec Card
                </p>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
