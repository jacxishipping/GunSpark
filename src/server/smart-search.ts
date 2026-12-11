import { GoogleGenAI } from '@google/genai';
import { CATALOG_COMPONENTS } from '../lib/catalog/components.ts';
import { FINISH_LIST } from '../lib/catalog/finishes.ts';
import { PRESET_LIST } from '../lib/catalog/presets.ts';
import type { PlatformId } from '../types/platform.ts';

export interface SearchableItem {
  kind: 'component' | 'preset' | 'finish';
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category?: string;
  compatiblePlatforms?: PlatformId[];
  textForEmbedding: string;
}

export interface SmartSearchMatch {
  kind: 'component' | 'preset' | 'finish';
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category?: string;
  compatible: boolean;
  similarity: number; // 0..1 cosine similarity
  scorePercent: number; // 0..100
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSearchCorpus(): SearchableItem[] {
  const items: SearchableItem[] = [];

  for (const comp of CATALOG_COMPONENTS) {
    items.push({
      kind: 'component',
      id: comp.id,
      title: comp.name,
      subtitle: `${comp.category} · ${comp.material} · $${comp.price}`,
      description: comp.description,
      category: comp.category,
      compatiblePlatforms: comp.compatiblePlatforms,
      textForEmbedding: [
        `Component: ${comp.name}`,
        `Slot category: ${comp.category}`,
        `Material: ${comp.material}`,
        `Default finish: ${comp.defaultFinish}`,
        `Description: ${comp.description}`,
        `Style note: ${comp.modifiers.ergonomicsNote}`,
        `Platforms: ${comp.compatiblePlatforms.join(', ')}`,
      ].join('. '),
    });
  }

  for (const preset of PRESET_LIST) {
    items.push({
      kind: 'preset',
      id: preset.id,
      title: preset.name,
      subtitle: `Design Preset · ${preset.globalFinish}`,
      description: preset.description,
      textForEmbedding: [
        `Pre-configured design preset: ${preset.name}`,
        `Global finish aesthetic: ${preset.globalFinish}`,
        `Visual style description: ${preset.description}`,
      ].join('. '),
    });
  }

  for (const fin of FINISH_LIST) {
    items.push({
      kind: 'finish',
      id: fin.id,
      title: fin.name,
      subtitle: `PBR Surface Finish · ${fin.priceDelta > 0 ? `+$${fin.priceDelta}` : 'Base'}`,
      description: fin.description,
      textForEmbedding: [
        `PBR Surface Finish coating: ${fin.name}`,
        `Color tone: ${fin.swatchHex}`,
        `Appearance description: ${fin.description}`,
      ].join('. '),
    });
  }

  return items;
}

interface EmbeddedCorpusEntry {
  item: SearchableItem;
  vector: number[];
  norm: number;
}

let corpusCachePromise: Promise<EmbeddedCorpusEntry[]> | null = null;

function vectorNorm(vec: number[]): number {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) {
    sum += vec[i] * vec[i];
  }
  return Math.sqrt(sum) || 1;
}

function cosineSimilarity(a: number[], normA: number, b: number[], normB: number): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot / (normA * normB);
}

async function getOrBuildCorpusEmbeddings(): Promise<EmbeddedCorpusEntry[]> {
  if (!corpusCachePromise) {
    corpusCachePromise = (async () => {
      const ai = getGeminiClient();
      const corpus = buildSearchCorpus();

      // Batch embed catalog descriptions using gemini-embedding-2 (one Content entry per item)
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: corpus.map((item) => ({
          parts: [{ text: item.textForEmbedding }],
        })),
      });

      const embeddings = result.embeddings ?? [];
      if (embeddings.length !== corpus.length) {
        throw new Error('Unexpected embedding count returned from gemini-embedding-2.');
      }

      return corpus.map((item, idx) => {
        const vector = embeddings[idx]?.values ?? [];
        return {
          item,
          vector,
          norm: vectorNorm(vector),
        };
      });
    })().catch((err) => {
      // Clear failed cache so subsequent requests can retry cleanly
      corpusCachePromise = null;
      throw err;
    });
  }
  return corpusCachePromise;
}

export interface SmartSearchCustomComponent {
  id: string;
  name: string;
  category: string;
  material: string;
  price: number;
  description: string;
  defaultFinish: string;
  compatiblePlatforms: PlatformId[];
}

export interface SmartSearchInput {
  query?: string;
  mediaBase64?: string;
  mediaMimeType?: string;
  platformId: PlatformId;
  limit?: number;
  customComponents?: SmartSearchCustomComponent[];
}

export async function runSmartSearch(input: SmartSearchInput): Promise<{
  matches: SmartSearchMatch[];
  model: string;
  modalities: string[];
}> {
  const ai = getGeminiClient();
  const baseEntries = await getOrBuildCorpusEmbeddings();

  let entries: EmbeddedCorpusEntry[] = baseEntries;

  // Embed user-uploaded custom catalog components dynamically alongside built-in items
  if (input.customComponents && input.customComponents.length > 0) {
    const customItems: SearchableItem[] = input.customComponents.slice(0, 60).map((comp) => ({
      kind: 'component',
      id: comp.id,
      title: comp.name,
      subtitle: `Custom ${comp.category} · ${comp.material} · $${comp.price}`,
      description: comp.description,
      category: comp.category,
      compatiblePlatforms: comp.compatiblePlatforms,
      textForEmbedding: [
        `Custom uploaded component: ${comp.name}`,
        `Slot category: ${comp.category}`,
        `Material: ${comp.material}`,
        `Default finish: ${comp.defaultFinish}`,
        `Description: ${comp.description}`,
        `Platforms: ${comp.compatiblePlatforms.join(', ')}`,
      ].join('. '),
    }));

    const customEmbedRes = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: customItems.map((item) => ({
        parts: [{ text: item.textForEmbedding }],
      })),
    });

    const customVectors = customEmbedRes.embeddings ?? [];
    if (customVectors.length === customItems.length) {
      const customEntries: EmbeddedCorpusEntry[] = customItems.map((item, idx) => {
        const vector = customVectors[idx]?.values ?? [];
        return {
          item,
          vector,
          norm: vectorNorm(vector),
        };
      });
      entries = [...customEntries, ...baseEntries];
    }
  }

  const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
  const modalities: string[] = [];

  const trimmedQuery = input.query?.trim();
  if (trimmedQuery) {
    parts.push(trimmedQuery);
    modalities.push('text');
  }

  if (input.mediaBase64 && input.mediaMimeType) {
    parts.push({
      inlineData: {
        data: input.mediaBase64,
        mimeType: input.mediaMimeType,
      },
    });
    modalities.push(input.mediaMimeType.startsWith('image/') ? 'image' : 'audio');
  }

  if (parts.length === 0) {
    throw new Error('Provide a text query, reference image, or audio clip to search.');
  }

  // Embed query (text, image, audio, or combined multimodal) via gemini-embedding-2
  const queryEmbeddingRes = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents:
      parts.length === 1 && typeof parts[0] === 'string'
        ? parts[0]
        : [
            {
              role: 'user',
              parts: parts.map((p) => (typeof p === 'string' ? { text: p } : p)),
            },
          ],
  });

  const queryVec = queryEmbeddingRes.embeddings?.[0]?.values;
  if (!queryVec || queryVec.length === 0) {
    throw new Error('Failed to generate query embedding.');
  }
  const qNorm = vectorNorm(queryVec);

  const scored: SmartSearchMatch[] = entries.map((entry) => {
    const sim = cosineSimilarity(queryVec, qNorm, entry.vector, entry.norm);
    const compatible =
      entry.item.kind !== 'component' ||
      !entry.item.compatiblePlatforms ||
      entry.item.compatiblePlatforms.includes(input.platformId);

    // Subtle compatibility boost in ranking while preserving true cosine similarity display
    return {
      kind: entry.item.kind,
      id: entry.item.id,
      title: entry.item.title,
      subtitle: entry.item.subtitle,
      description: entry.item.description,
      category: entry.item.category,
      compatible,
      similarity: Number(sim.toFixed(4)),
      scorePercent: Math.max(0, Math.min(100, Math.round(sim * 100))),
    };
  });

  scored.sort((a, b) => {
    const boostA = a.compatible ? 0.03 : 0;
    const boostB = b.compatible ? 0.03 : 0;
    return b.similarity + boostB - (a.similarity + boostA);
  });

  const limit = Math.min(Math.max(input.limit ?? 12, 1), 24);

  return {
    matches: scored.slice(0, limit),
    model: 'gemini-embedding-2',
    modalities,
  };
}
