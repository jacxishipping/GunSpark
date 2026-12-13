import { jsPDF } from 'jspdf';
import type {
  AlphaHistogramData,
  ChannelDistributionStats,
  HistogramChannel,
} from './edge-auto-crop';

export interface PrepressPhotoSummary {
  id: string;
  label: string;
  fileName?: string;
  featherPx?: number;
  alphaThreshold?: number;
  histogram: AlphaHistogramData;
}

export interface ExportPrepressPdfOptions {
  scopeLabel: string;
  activeChannel: HistogramChannel;
  scaleMode: 'log' | 'linear';
  inkLimitPct: number;
  inkProfileLabel?: string;
  aggregated: AlphaHistogramData;
  photos: PrepressPhotoSummary[];
}

function computeOverLimitPct(data: AlphaHistogramData, inkLimitPct: number): number {
  const mattePixels = data.cmyk.black.mattePixels;
  if (mattePixels <= 0) return 0;
  const thresholdIdx = Math.floor(inkLimitPct / 10);
  let overPixels = 0;
  for (let i = thresholdIdx; i < data.cmyk.tacBuckets.length; i++) {
    overPixels += data.cmyk.tacBuckets[i] ?? 0;
  }
  return Number(((overPixels / mattePixels) * 100).toFixed(1));
}

function getAuditVerdict(
  data: AlphaHistogramData,
  inkLimitPct: number
): { label: 'WITHIN LIMIT' | 'NEAR LIMIT' | 'OVER LIMIT'; rgb: [number, number, number] } {
  const overPct = computeOverLimitPct(data, inkLimitPct);
  const { meanTacPct, peakTacPct } = data.cmyk;
  if (overPct > 0 || peakTacPct > inkLimitPct) {
    return { label: 'OVER LIMIT', rgb: [220, 38, 38] };
  }
  if (peakTacPct >= inkLimitPct - 25 || meanTacPct >= inkLimitPct - 50) {
    return { label: 'NEAR LIMIT', rgb: [217, 119, 6] };
  }
  return { label: 'WITHIN LIMIT', rgb: [22, 163, 74] };
}

function drawHistogramBars(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  counts: number[],
  scaleMode: 'log' | 'linear',
  colorAtBin: (index: number, total: number) => [number, number, number]
) {
  // Dark chart well
  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 1.5, 1.5, 'FD');

  const padX = 2.5;
  const padY = 2.5;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;

  // Subtle horizontal reference gridlines
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.15);
  for (let row = 1; row <= 3; row++) {
    const gy = y + padY + (plotH * row) / 4;
    doc.line(x + padX, gy, x + padX + plotW, gy);
  }

  const maxCount = Math.max(1, ...counts);
  const logMax = Math.log10(maxCount + 1);
  const n = Math.max(1, counts.length);
  const step = plotW / n;
  const barW = Math.max(0.8, step * 0.72);

  for (let i = 0; i < n; i++) {
    const c = counts[i] ?? 0;
    const ratio =
      c === 0
        ? 0.03
        : Math.max(
            0.06,
            scaleMode === 'log'
              ? logMax > 0
                ? Math.log10(c + 1) / logMax
                : 0
              : c / maxCount
          );
    const barH = plotH * ratio;
    const bx = x + padX + i * step + (step - barW) * 0.5;
    const by = y + padY + (plotH - barH);
    const [r, g, b] = colorAtBin(i, n);
    doc.setFillColor(r, g, b);
    doc.rect(bx, by, barW, barH, 'F');
  }
}

export function exportPrepressPdfReport(options: ExportPrepressPdfOptions): string {
  const { scopeLabel, activeChannel, scaleMode, inkLimitPct, inkProfileLabel, aggregated, photos } = options;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 14;

  const verdict = getAuditVerdict(aggregated, inkLimitPct);
  const overLimitPct = computeOverLimitPct(aggregated, inkLimitPct);
  const generatedAt = new Date();
  const timestampStr = generatedAt.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Top Header Band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 28, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Pre-Press CMYK Ink Coverage & Alpha Matte Audit', margin, 11.5);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const profileText = inkProfileLabel ?? `${inkLimitPct}% TAC`;
  doc.text(
    `Scope: ${scopeLabel}  |  Generated: ${timestampStr}  |  Scale: ${scaleMode.toUpperCase()}  |  Profile: ${profileText}`,
    margin,
    18.5
  );

  doc.setTextColor(verdict.rgb[0] === 220 ? 252 : verdict.rgb[0] === 217 ? 253 : 134, verdict.rgb[1] === 38 ? 165 : verdict.rgb[1] === 119 ? 224 : 239, verdict.rgb[2] === 38 ? 165 : verdict.rgb[2] === 6 ? 71 : 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`STATUS: ${verdict.label}`, pageW - margin, 11.5, { align: 'right' });

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `${photos.length} ${photos.length === 1 ? 'view' : 'views'} · ${aggregated.totalPixels.toLocaleString()} sampled px`,
    pageW - margin,
    18.5,
    { align: 'right' }
  );

  y = 35;

  // Section 1: CMYK Total Area Coverage (TAC) Saturation Audit
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. CMYK Ink Coverage Saturation Meter (0–400% TAC)', margin, y);
  y += 4;

  // TAC Gauge Track
  const gaugeH = 7;
  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentW, gaugeH, 1, 1, 'FD');

  // Peak TAC extent
  const peakRatio = Math.min(1, aggregated.cmyk.peakTacPct / 400);
  if (peakRatio > 0) {
    doc.setFillColor(
      verdict.label === 'OVER LIMIT' ? 127 : verdict.label === 'NEAR LIMIT' ? 120 : 14,
      verdict.label === 'OVER LIMIT' ? 29 : verdict.label === 'NEAR LIMIT' ? 53 : 116,
      verdict.label === 'OVER LIMIT' ? 29 : verdict.label === 'NEAR LIMIT' ? 15 : 144
    );
    doc.rect(margin, y, contentW * peakRatio, gaugeH, 'F');
  }

  // Mean TAC fill
  const meanRatio = Math.min(1, aggregated.cmyk.meanTacPct / 400);
  if (meanRatio > 0) {
    doc.setFillColor(
      verdict.label === 'OVER LIMIT' ? 239 : verdict.label === 'NEAR LIMIT' ? 245 : 6,
      verdict.label === 'OVER LIMIT' ? 68 : verdict.label === 'NEAR LIMIT' ? 158 : 182,
      verdict.label === 'OVER LIMIT' ? 68 : verdict.label === 'NEAR LIMIT' ? 11 : 212
    );
    doc.rect(margin, y, contentW * meanRatio, gaugeH, 'F');
  }

  // Grid ticks at 100%, 200%, 300%
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.2);
  for (const pct of [100, 200, 300]) {
    const tx = margin + (pct / 400) * contentW;
    doc.line(tx, y, tx, y + gaugeH);
  }

  // Limit marker needle
  const limitX = margin + (inkLimitPct / 400) * contentW;
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.7);
  doc.line(limitX, y - 0.6, limitX, y + gaugeH + 0.6);

  y += gaugeH + 4;
  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('0% Paper', margin, y);
  doc.text('100%', margin + contentW * 0.25, y, { align: 'center' });
  doc.text('200%', margin + contentW * 0.5, y, { align: 'center' });
  doc.text(`Limit ${inkLimitPct}%`, limitX, y, { align: 'center' });
  doc.text('400% Max', margin + contentW, y, { align: 'right' });

  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Mean TAC: ${aggregated.cmyk.meanTacPct}%  ·  Peak TAC: ${aggregated.cmyk.peakTacPct}%  ·  >${inkLimitPct}%: ${overLimitPct}%  ·  Out-of-Gamut: ${(aggregated.cmyk.outOfGamutPct ?? 0).toFixed(1)}% (${aggregated.cmyk.black.mattePixels.toLocaleString()} matte px)`,
    margin,
    y
  );

  y += 7;

  // Section 2: Alpha Matte & CMYK Separation Distributions
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Alpha Transparency Matte & Color Space Histograms', margin, y);
  y += 4;

  const chartGap = 6;
  const chartW = (contentW - chartGap) / 2;
  const chartH = 26;

  // Left chart: Alpha Matte Histogram
  drawHistogramBars(doc, margin, y, chartW, chartH, aggregated.counts, scaleMode, (idx, total) => {
    const valMid = ((idx + 0.5) / total) * 255;
    if (valMid <= 15) return [148, 163, 184];
    if (valMid < 240) return [56, 189, 248];
    return [129, 140, 248];
  });

  // Right chart: Active Channel Histogram (or Key Black K if alpha is selected)
  const rightChannel: HistogramChannel = activeChannel === 'alpha' ? 'black' : activeChannel;
  const rightStats: ChannelDistributionStats =
    rightChannel === 'cyan' ||
    rightChannel === 'magenta' ||
    rightChannel === 'yellow' ||
    rightChannel === 'black'
      ? aggregated.cmyk[rightChannel]
      : rightChannel === 'red' || rightChannel === 'green' || rightChannel === 'blue'
        ? aggregated.rgb[rightChannel]
        : aggregated.cmyk.black;

  const rightBarColor = (idx: number, total: number): [number, number, number] => {
    const ratio = (idx + 0.5) / total;
    if (rightChannel === 'cyan') return ratio < 0.25 ? [125, 211, 252] : ratio <= 0.75 ? [56, 189, 248] : [6, 182, 212];
    if (rightChannel === 'magenta') return ratio < 0.25 ? [249, 168, 212] : ratio <= 0.75 ? [244, 114, 182] : [236, 72, 153];
    if (rightChannel === 'yellow') return ratio < 0.25 ? [253, 230, 138] : ratio <= 0.75 ? [250, 204, 21] : [234, 179, 8];
    if (rightChannel === 'black') return ratio < 0.25 ? [100, 116, 139] : ratio <= 0.75 ? [148, 163, 184] : [226, 232, 240];
    if (rightChannel === 'red') return ratio < 0.33 ? [252, 165, 165] : ratio <= 0.67 ? [248, 113, 113] : [239, 68, 68];
    if (rightChannel === 'green') return ratio < 0.33 ? [134, 239, 172] : ratio <= 0.67 ? [74, 222, 128] : [34, 197, 94];
    return ratio < 0.33 ? [147, 197, 253] : ratio <= 0.67 ? [96, 165, 250] : [59, 130, 246];
  };

  drawHistogramBars(doc, margin + chartW + chartGap, y, chartW, chartH, rightStats.counts, scaleMode, rightBarColor);

  y += chartH + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Alpha Matte: Clear ${aggregated.transparentPct}% · Feather ${aggregated.featheredPct}% · Solid ${aggregated.opaquePct}% (Mean ${aggregated.meanAlphaPct}%)`,
    margin,
    y
  );

  const rightChannelLabelMap: Record<Exclude<HistogramChannel, 'alpha'>, string> = {
    red: 'Red (R)',
    green: 'Green (G)',
    blue: 'Blue (B)',
    cyan: 'Cyan (C)',
    magenta: 'Magenta (M)',
    yellow: 'Yellow (Y)',
    black: 'Black / Key (K)',
  };
  const isRightCmyk =
    rightChannel === 'cyan' ||
    rightChannel === 'magenta' ||
    rightChannel === 'yellow' ||
    rightChannel === 'black';
  const rightUnit = isRightCmyk ? '%' : '/255';
  const rightRangeLabels = isRightCmyk
    ? `Light ${rightStats.lowPct}% · Mid ${rightStats.midPct}% · Heavy ${rightStats.highPct}%`
    : `Low ${rightStats.lowPct}% · Mid ${rightStats.midPct}% · High ${rightStats.highPct}%`;
  doc.text(
    `${rightChannelLabelMap[rightChannel as Exclude<HistogramChannel, 'alpha'>]}: ${rightRangeLabels} (Mean ${rightStats.meanValue}${rightUnit})`,
    margin + chartW + chartGap,
    y
  );

  y += 7;

  // Section 3: CMYK & RGB Channel Density Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Color Space Separation Statistics (Active Matte Pixels a > 15)', margin, y);
  y += 4;

  const colWidths = [46, 30, 35, 35, 36]; // sum = 182mm = contentW
  const drawTableRow = (
    rowY: number,
    cells: string[],
    isHeader: boolean,
    zebra = false
  ) => {
    if (isHeader) {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, rowY, contentW, 6.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 41, 59);
    } else {
      if (zebra) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, rowY, contentW, 6, 'F');
      }
      doc.setFont('courier', 'normal');
      doc.setTextColor(51, 65, 85);
    }
    doc.setFontSize(8);
    let cx = margin + 2;
    cells.forEach((cell, idx) => {
      if (idx === 0) {
        doc.setFont(isHeader ? 'helvetica' : 'helvetica', isHeader ? 'bold' : 'bold');
        doc.text(cell, cx, rowY + 4.3);
      } else {
        doc.setFont(isHeader ? 'helvetica' : 'courier', isHeader ? 'bold' : 'normal');
        doc.text(cell, cx + colWidths[idx] - 4, rowY + 4.3, { align: 'right' });
      }
      cx += colWidths[idx];
    });
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, rowY + (isHeader ? 6.5 : 6), margin + contentW, rowY + (isHeader ? 6.5 : 6));
  };

  drawTableRow(y, ['Channel / Plate', 'Mean Level', 'Low / Light (%)', 'Midtone (%)', 'High / Heavy (%)'], true);
  y += 6.5;

  const channelRows: Array<[string, ChannelDistributionStats, string]> = [
    ['Cyan (C)', aggregated.cmyk.cyan, '% ink'],
    ['Magenta (M)', aggregated.cmyk.magenta, '% ink'],
    ['Yellow (Y)', aggregated.cmyk.yellow, '% ink'],
    ['Black / Key (K)', aggregated.cmyk.black, '% ink'],
    ['Red (R)', aggregated.rgb.red, '/255'],
    ['Green (G)', aggregated.rgb.green, '/255'],
    ['Blue (B)', aggregated.rgb.blue, '/255'],
  ];

  channelRows.forEach(([name, stats, suffix], idx) => {
    drawTableRow(
      y,
      [
        name,
        `${stats.meanValue}${suffix}`,
        `${stats.lowPct.toFixed(1)}%`,
        `${stats.midPct.toFixed(1)}%`,
        `${stats.highPct.toFixed(1)}%`,
      ],
      false,
      idx % 2 === 1
    );
    y += 6;
  });

  y += 6;

  // Section 4: Per-View Matte & Ink Audit Summary
  if (photos.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('4. Per-View Matte & Ink Density Breakdown', margin, y);
    y += 4;

    const pCols = [44, 26, 22, 22, 20, 22, 26]; // 182mm
    const drawPhotoHeader = (ry: number) => {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, ry, contentW, 6.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(30, 41, 59);
      const headers = ['Profile View', 'Clear / Feather', 'Mean TAC', 'Peak TAC', `>${inkLimitPct}%`, 'Gamut OOG', 'Audit'];
      let cx = margin + 2;
      headers.forEach((hText, i) => {
        if (i === 0) doc.text(hText, cx, ry + 4.3);
        else doc.text(hText, cx + pCols[i] - 3, ry + 4.3, { align: 'right' });
        cx += pCols[i];
      });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, ry + 6.5, margin + contentW, ry + 6.5);
    };

    drawPhotoHeader(y);
    y += 6.5;

    photos.forEach((photo, idx) => {
      if (y > 268) {
        doc.addPage();
        y = 16;
        drawPhotoHeader(y);
        y += 6.5;
      }

      const hData = photo.histogram;
      const pVerdict = getAuditVerdict(hData, inkLimitPct);
      const pOverPct = computeOverLimitPct(hData, inkLimitPct);
      const pOogPct = (hData.cmyk.outOfGamutPct ?? 0).toFixed(1);

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 7.5, 'F');
      }

      const viewTitle = photo.fileName ? `${photo.label} (${photo.fileName})` : photo.label;
      const truncatedTitle = viewTitle.length > 26 ? `${viewTitle.slice(0, 23)}...` : viewTitle;

      let cx = margin + 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(15, 23, 42);
      doc.text(truncatedTitle, cx, y + 4.8);
      cx += pCols[0];

      doc.setFont('courier', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(`${hData.transparentPct}% / ${hData.featheredPct}%`, cx + pCols[1] - 3, y + 4.8, { align: 'right' });
      cx += pCols[1];

      doc.text(`${hData.cmyk.meanTacPct}%`, cx + pCols[2] - 3, y + 4.8, { align: 'right' });
      cx += pCols[2];

      doc.text(`${hData.cmyk.peakTacPct}%`, cx + pCols[3] - 3, y + 4.8, { align: 'right' });
      cx += pCols[3];

      doc.text(`${pOverPct}%`, cx + pCols[4] - 3, y + 4.8, { align: 'right' });
      cx += pCols[4];

      doc.text(`${pOogPct}%`, cx + pCols[5] - 3, y + 4.8, { align: 'right' });
      cx += pCols[5];

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(pVerdict.rgb[0], pVerdict.rgb[1], pVerdict.rgb[2]);
      doc.text(pVerdict.label, cx + pCols[6] - 3, y + 4.8, { align: 'right' });

      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 7.5, margin + contentW, y + 7.5);
      y += 7.5;
    });
  }

  // Optional single-view matte density mask preview if space remains on page
  if (photos.length === 1 && photos[0].histogram.matteOverlayDataUrl && y < 230) {
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('5. Alpha Matte Density Overlay Preview', margin, y);
    y += 3;
    try {
      const boxSize = 36;
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(margin, y, boxSize, boxSize, 1.5, 1.5, 'F');
      doc.addImage(photos[0].histogram.matteOverlayDataUrl, 'PNG', margin + 1, y + 1, boxSize - 2, boxSize - 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('Dark Slate: Transparent background (a <= 15)', margin + boxSize + 5, y + 8);
      doc.text('Sky Cyan: Feathered edge transition (15 < a < 240)', margin + boxSize + 5, y + 14);
      doc.text('Crisp White: Solid opaque subject matte (a >= 240)', margin + boxSize + 5, y + 20);
      if (photos[0].featherPx !== undefined && photos[0].alphaThreshold !== undefined) {
        doc.text(
          `Applied Feather: ${photos[0].featherPx}px  ·  Alpha Threshold: ${photos[0].alphaThreshold}%`,
          margin + boxSize + 5,
          y + 28
        );
      }
    } catch {
      // Ignore image decode errors if browser canvas export isn't embeddable
    }
  }

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('True Precision 3D Pro — Pre-Press CMYK & Alpha Matte Audit', margin, 287);
  doc.text('Page 1', pageW - margin, 287, { align: 'right' });

  const dateSlug = generatedAt.toISOString().slice(0, 10);
  const fileName = `prepress-cmyk-alpha-audit-${dateSlug}.pdf`;
  doc.save(fileName);
  return fileName;
}
