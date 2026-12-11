import React, { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Check,
  Image as ImageIcon,
  Loader2,
  Mic,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { COMPONENT_BY_ID } from '../../lib/catalog/components';
import { FINISHES } from '../../lib/catalog/finishes';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { studioAudio } from '../../lib/simulation/audio';
import { useCatalogStore } from '../../stores/catalog-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { PresetId } from '../../types/build';
import type { SlotCategory } from '../../types/component';
import type { FinishId } from '../../types/platform';

interface SmartSearchMatch {
  kind: 'component' | 'preset' | 'finish';
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category?: string;
  compatible: boolean;
  similarity: number;
  scorePercent: number;
}

interface SmartSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACCEPTED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
]);

const MAX_FILE_BYTES = 4.5 * 1024 * 1024;

const EXAMPLE_PROMPTS = [
  'dark polymer tactical threaded match barrel and micro optic',
  'lightweight gold competition styling with compensator',
  'minimalist brushed satin stainless studio setup',
  'warm copper bronze accent finish for everyday carry',
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read attached file.'));
    reader.readAsDataURL(file);
  });
}

export const SmartSearchDialog: React.FC<SmartSearchDialogProps> = ({ open, onOpenChange }) => {
  const platformId = useCustomizationStore((s) => s.platformId);
  const equipped = useCustomizationStore((s) => s.equipped);
  const globalFinish = useCustomizationStore((s) => s.globalFinish);
  const equipComponent = useCustomizationStore((s) => s.equipComponent);
  const setPlatform = useCustomizationStore((s) => s.setPlatform);
  const applyPreset = useCustomizationStore((s) => s.applyPreset);
  const setGlobalFinish = useCustomizationStore((s) => s.setGlobalFinish);
  const customComponents = useCatalogStore((s) => s.customComponents);

  const selectSlot = useViewportStore((s) => s.selectSlot);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl: string | null;
  } | null>(null);
  const [searching, setSearching] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [matches, setMatches] = useState<SmartSearchMatch[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clearAttachment = () => {
    if (attachedFile?.previewUrl) {
      URL.revokeObjectURL(attachedFile.previewUrl);
    }
    setAttachedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);

    if (!ACCEPTED_MIME_TYPES.has(file.type)) {
      setErrorMessage(
        'Unsupported file format. Please select a PNG, JPEG, WebP image or MP3, WAV, WebM, OGG audio clip.'
      );
      e.target.value = '';
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setErrorMessage('File is too large. Please attach media under 4.5 MB.');
      e.target.value = '';
      return;
    }

    try {
      const base64 = await fileToBase64(file);
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      if (attachedFile?.previewUrl) {
        URL.revokeObjectURL(attachedFile.previewUrl);
      }
      setAttachedFile({
        name: file.name,
        mimeType: file.type,
        base64,
        previewUrl,
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read media file.');
    }
  };

  const runSearch = async (overrideQuery?: string) => {
    const textToUse = (overrideQuery ?? query).trim();
    if (!textToUse && !attachedFile) {
      setErrorMessage('Enter a description or attach a reference image or audio clip.');
      return;
    }

    setSearching(true);
    setErrorMessage(null);

    try {
      const res = await fetch('/api/smart-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: textToUse || undefined,
          mediaBase64: attachedFile?.base64,
          mediaMimeType: attachedFile?.mimeType,
          platformId,
          limit: 12,
          customComponents: customComponents.slice(0, 60).map((c) => ({
            id: c.id,
            name: c.name,
            category: c.category,
            material: c.material,
            price: c.price,
            description: c.description,
            defaultFinish: c.defaultFinish,
            compatiblePlatforms: c.compatiblePlatforms,
          })),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        matches?: SmartSearchMatch[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || `Search request failed (${res.status}).`);
      }

      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setHasSearched(true);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Smart search request failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleApplyMatch = (match: SmartSearchMatch) => {
    if (match.kind === 'component') {
      const comp = COMPONENT_BY_ID[match.id];
      if (!comp) return;

      if (!comp.compatiblePlatforms.includes(platformId)) {
        const targetPlatform = comp.compatiblePlatforms[0];
        if (targetPlatform) {
          setPlatform(targetPlatform);
        }
      }
      equipComponent(comp.id);
      selectSlot(comp.category as SlotCategory, comp.id);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Equipped ${comp.name}`,
        description: `Applied from Smart Match (${match.scorePercent}% similarity).`,
        tone: 'success',
      });
      return;
    }

    if (match.kind === 'preset') {
      applyPreset(match.id as PresetId);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Applied ${match.title} preset`,
        description: '3D studio updated with matched configuration.',
        tone: 'success',
      });
      onOpenChange(false);
      return;
    }

    if (match.kind === 'finish') {
      const fin = FINISHES[match.id as FinishId];
      if (!fin) return;
      setGlobalFinish(fin.id);
      studioAudio.playEquipClick(audioEnabled, audioVolume);
      pushToast({
        title: `Applied ${fin.name} finish`,
        description: 'Global PBR material updated in the 3D viewport.',
        tone: 'success',
      });
    }
  };

  const isMatchActive = (match: SmartSearchMatch): boolean => {
    if (match.kind === 'component') {
      const comp = COMPONENT_BY_ID[match.id];
      return Boolean(comp && equipped[comp.category] === comp.id);
    }
    if (match.kind === 'finish') {
      return globalFinish === match.id;
    }
    return false;
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/25" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl focus:outline-none">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-[#111827]">
                <Sparkles className="h-4 w-4 text-[#6366F1]" />
                Smart Search &amp; Multimodal Match
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-[#64748B]">
                Describe a look, material, or build goal—or attach a reference image or voice clip to rank matching components, finishes, and presets for {PLATFORMS[platformId].code}.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close Smart Search"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Search Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="border-b border-[#E5E7EB] bg-[#F8FAFC] px-6 py-4"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. stealth dark polymer slide with threaded barrel..."
                  maxLength={400}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white py-2 pr-3 pl-9 text-sm text-[#111827] placeholder-[#94A3B8] transition-colors focus:border-[#6366F1] focus:outline-none"
                />
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/webm,audio/ogg"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F1F5F9]"
                title="Attach reference image or audio clip"
              >
                <Upload className="h-3.5 w-3.5 text-[#64748B]" />
                Image / Audio
              </button>

              <button
                type="submit"
                disabled={searching}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4F46E5] disabled:opacity-60"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Matching...
                  </>
                ) : (
                  'Find Matches'
                )}
              </button>
            </div>

            {/* Attached Media Preview */}
            {attachedFile && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {attachedFile.previewUrl ? (
                    <img
                      src={attachedFile.previewUrl}
                      alt="Reference preview"
                      className="h-9 w-9 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[#EEF2FF] text-[#4F46E5]">
                      {attachedFile.mimeType.startsWith('image/') ? (
                        <ImageIcon className="h-4 w-4" />
                      ) : (
                        <Mic className="h-4 w-4" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#111827]">
                      {attachedFile.name}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      Attached {attachedFile.mimeType.startsWith('image/') ? 'reference image' : 'audio clip'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearAttachment}
                  className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                  aria-label="Remove attachment"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Quick Example Prompts */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#64748B]">Try:</span>
              {EXAMPLE_PROMPTS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setQuery(example);
                    void runSearch(example);
                  }}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-[#64748B] transition-colors hover:border-[#C7D2FE] hover:text-[#4F46E5]"
                >
                  {example}
                </button>
              ))}
            </div>
          </form>

          {/* Results Area */}
          <div className="studio-scroll flex-1 overflow-y-auto px-6 py-4">
            {errorMessage && (
              <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>{errorMessage}</span>
              </div>
            )}

            {!hasSearched && !searching && (
              <div className="py-8 text-center">
                <p className="text-xs font-medium text-[#111827]">
                  Semantic ranking across 36 components, 8 presets, and 5 PBR finishes
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Search by aesthetic, finish tone, ergonomics, or drop in a reference color photo.
                </p>
              </div>
            )}

            {searching && (
              <div className="flex flex-col items-center justify-center py-10 text-xs text-[#64748B]">
                <Loader2 className="h-5 w-5 animate-spin text-[#6366F1]" />
                <p className="mt-2">Computing semantic similarity across the studio catalog...</p>
              </div>
            )}

            {!searching && hasSearched && matches.length === 0 && !errorMessage && (
              <div className="py-8 text-center text-xs text-[#64748B]">
                No matches returned. Try broadening your query.
              </div>
            )}

            {!searching && matches.length > 0 && (
              <div className="space-y-2.5">
                {matches.map((match) => {
                  const active = isMatchActive(match);
                  const kindLabel =
                    match.kind === 'component'
                      ? 'Component'
                      : match.kind === 'preset'
                        ? 'Design Preset'
                        : 'Surface Finish';

                  return (
                    <div
                      key={`${match.kind}-${match.id}`}
                      className="flex items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-white p-3.5 transition-colors hover:border-[#CBD5E1]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#111827]">
                            {match.title}
                          </span>
                          <span className="text-[11px] font-medium text-[#64748B]">
                            · {kindLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#64748B]">{match.subtitle}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-[#64748B]">
                          {match.description}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <span className="font-mono text-xs font-semibold text-[#4F46E5] tabular-nums">
                          {match.scorePercent}% match
                        </span>
                        <button
                          type="button"
                          onClick={() => handleApplyMatch(match)}
                          disabled={active}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            active
                              ? 'border border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]'
                              : 'bg-[#111827] text-white hover:bg-[#334155]'
                          }`}
                        >
                          {active ? (
                            <>
                              <Check className="h-3 w-3 text-[#16A34A]" />
                              Active
                            </>
                          ) : match.kind === 'component' ? (
                            match.compatible ? (
                              'Equip'
                            ) : (
                              'Switch & Equip'
                            )
                          ) : match.kind === 'preset' ? (
                            'Apply Preset'
                          ) : (
                            'Apply Finish'
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
