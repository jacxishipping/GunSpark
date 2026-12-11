import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, ClipboardList, Loader2, ReceiptText, Send, X } from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { getFinishById } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { auth, authFetch } from '../../lib/firebase';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { formatCurrency } from '../../lib/utils/cn';
import { useAuthStore } from '../../stores/auth-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { ALL_SLOTS } from '../../types/component';

interface QuoteBomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface QuoteRecord {
  id: number;
  referenceCode: string;
  buildName: string;
  quantity: number;
  unitMsrp: number;
  estimatedTotal: number;
  status: string;
  createdAt: string;
}

export const QuoteBomDialog: React.FC<QuoteBomDialogProps> = ({ open, onOpenChange }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipped = useCustomizationStore((s) => s.equipped);
  const slotFinishes = useCustomizationStore((s) => s.slotFinishes);
  const activeBuildName = useCustomizationStore((s) => s.activeBuildName);

  const user = useAuthStore((s) => s.user);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [tab, setTab] = useState<'new' | 'history'>('new');
  const [quantity, setQuantity] = useState(1);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QuoteRecord[]>([]);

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

  const bomRows = useMemo(() => {
    return ALL_SLOTS.map((slot) => {
      const compId = equipped[slot];
      if (!compId) return null;
      const comp = COMPONENT_BY_ID[compId];
      if (!comp) return null;
      const fin = getFinishById(slotFinishes[slot] ?? globalFinish ?? comp.defaultFinish);
      return {
        slot,
        sku: comp.sku,
        name: comp.name,
        finishName: fin.name,
        unitPrice: comp.price,
        finishDelta: fin.priceDelta,
        lineTotal: comp.price + fin.priceDelta,
      };
    }).filter((r): r is NonNullable<typeof r> => r !== null);
  }, [equipped, slotFinishes, globalFinish]);

  const safeQty = Math.max(1, Math.min(500, Math.round(quantity || 1)));
  const unitMsrp = stats.totalMsrp;
  const estimatedTotal = unitMsrp * safeQty;

  const loadQuoteHistory = useCallback(async () => {
    if (!user) {
      setHistory([]);
      return;
    }
    try {
      const res = await authFetch('/api/quotes');
      if (!res.ok) return;
      const data = (await res.json()) as { quotes?: QuoteRecord[] };
      if (Array.isArray(data.quotes)) {
        setHistory(data.quotes);
      }
    } catch {
      // Non-blocking
    }
  }, [user]);

  useEffect(() => {
    if (open) {
      setSubmittedRef(null);
      setError(null);
      if (user) {
        if (!customerName && user.displayName) setCustomerName(user.displayName);
        if (!customerEmail && user.email) setCustomerEmail(user.email);
        void loadQuoteHistory();
      }
    }
  }, [open, user, customerName, customerEmail, loadQuoteHistory]);

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (bomRows.length === 0) {
      setError('Equip at least one component before requesting a quote.');
      return;
    }

    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken();
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          companyName: companyName.trim() || undefined,
          buildName: activeBuildName || `${PLATFORMS[platformId].code} Custom Build`,
          platformId,
          quantity: safeQty,
          unitMsrp,
          estimatedTotal,
          bom: bomRows,
          notes: notes.trim() || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        quote?: { referenceCode: string };
        error?: string;
      };
      if (!res.ok || !data.quote?.referenceCode) {
        throw new Error(data.error || 'Could not submit quote request.');
      }

      setSubmittedRef(data.quote.referenceCode);
      setNotes('');
      pushToast({
        title: `Quote ${data.quote.referenceCode} submitted`,
        description: `BOM recorded for ${safeQty} × ${activeBuildName || PLATFORMS[platformId].code}.`,
        tone: 'success',
      });
      await loadQuoteHistory();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit quote request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <ReceiptText className="h-4 w-4 text-[#6366F1]" />
                Quote &amp; Bill of Materials (BOM)
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                {activeBuildName || `${PLATFORMS[platformId].code} Studio Build`} ·{' '}
                {PLATFORMS[platformId].name}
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

          {/* Sub-tabs when signed in with quote history */}
          {user && (
            <div className="flex items-center gap-1 border-b border-[#E5E7EB] bg-[#F8FAFC] px-6 py-2">
              <button
                type="button"
                onClick={() => setTab('new')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  tab === 'new'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                New BOM Quote
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  tab === 'history'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Submitted Quotes ({history.length})
              </button>
            </div>
          )}

          <div className="studio-scroll flex-1 overflow-y-auto p-6">
            {tab === 'history' ? (
              history.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#64748B]">
                  No quote requests submitted under your account yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] rounded-xl border border-[#E5E7EB]">
                  {history.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#111827]">
                          {q.buildName}{' '}
                          <span className="ml-1.5 font-mono text-[11px] font-medium text-[#4F46E5]">
                            {q.referenceCode}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          Qty {q.quantity} × {formatCurrency(q.unitMsrp)} ·{' '}
                          {new Date(q.createdAt).toLocaleDateString()} · {q.status}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#111827] tabular-nums">
                        {formatCurrency(q.estimatedTotal)}
                      </span>
                    </div>
                  ))}
                </div>
              )
            ) : submittedRef ? (
              <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-6 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-[#16A34A]" />
                <h3 className="mt-2 text-base font-semibold text-[#111827]">
                  Quote Request Recorded
                </h3>
                <p className="mt-1 text-xs text-[#475569]">
                  Reference code:{' '}
                  <span className="font-mono font-semibold text-[#111827]">{submittedRef}</span>
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {safeQty} unit{safeQty === 1 ? '' : 's'} · Estimated total{' '}
                  <span className="font-mono font-semibold text-[#111827] tabular-nums">
                    {formatCurrency(estimatedTotal)}
                  </span>
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSubmittedRef(null)}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
                  >
                    Create Another
                  </button>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="rounded-lg bg-[#6366F1] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#4F46E5]"
                    >
                      Done
                    </button>
                  </Dialog.Close>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Itemized BOM Table */}
                <div className="overflow-hidden rounded-xl border border-[#E5E7EB]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-medium text-[#64748B]">
                      <tr>
                        <th className="px-3 py-2">Part &amp; SKU</th>
                        <th className="px-3 py-2">Finish</th>
                        <th className="px-3 py-2 text-right">Part</th>
                        <th className="px-3 py-2 text-right">Finish</th>
                        <th className="px-3 py-2 text-right">Line</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {bomRows.map((row) => (
                        <tr key={row.slot}>
                          <td className="px-3 py-2">
                            <p className="font-medium text-[#111827]">{row.name}</p>
                            <p className="font-mono text-[10px] text-[#64748B]">
                              {row.slot} · {row.sku}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-[#64748B]">{row.finishName}</td>
                          <td className="px-3 py-2 text-right font-mono text-[#111827] tabular-nums">
                            {formatCurrency(row.unitPrice)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[#64748B] tabular-nums">
                            {row.finishDelta > 0 ? `+${formatCurrency(row.finishDelta)}` : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-[#111827] tabular-nums">
                            {formatCurrency(row.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Quantity & Total Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3">
                  <div className="flex items-center gap-2.5 text-xs">
                    <label htmlFor="quote-qty" className="font-medium text-[#111827]">
                      Build Quantity
                    </label>
                    <input
                      id="quote-qty"
                      type="number"
                      min={1}
                      max={500}
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                      className="w-20 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 font-mono text-xs text-[#111827] tabular-nums focus:border-[#6366F1] focus:outline-none"
                    />
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] font-medium text-[#64748B]">
                      Estimated Total ({safeQty} × {formatCurrency(unitMsrp)})
                    </span>
                    <span className="font-mono text-lg font-semibold text-[#6366F1] tabular-nums">
                      {formatCurrency(estimatedTotal)}
                    </span>
                  </div>
                </div>

                {/* Inquiry Form */}
                <form onSubmit={(e) => void handleSubmitQuote(e)} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#111827]">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Alex Morgan"
                        className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#111827]">
                        Email *
                      </label>
                      <input
                        type="email"
                        required
                        maxLength={120}
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="alex@studio.com"
                        className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#111827]">
                        Company (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={90}
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="Precision Works LLC"
                        className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#6366F1] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#111827]">
                      Project Notes / Finish Requirements
                    </label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Target timeline, custom engraving notes, or batch packaging..."
                      className="mt-1 w-full resize-none rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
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
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5] disabled:opacity-60"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Submitting...
                        </>
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" />
                          Submit Quote Request
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
