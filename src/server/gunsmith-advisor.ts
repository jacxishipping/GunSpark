import { GoogleGenAI, Type } from '@google/genai';
import { CATALOG_COMPONENTS, COMPONENT_BY_ID } from '../lib/catalog/components.ts';
import { getFinishById } from '../lib/catalog/finishes.ts';
import { PLATFORMS } from '../lib/catalog/platforms.ts';
import { calculateBuildStatistics } from '../lib/statistics/calculate-stats.ts';
import type { SlotCategory } from '../types/component.ts';
import type { FinishId, PlatformId } from '../types/platform.ts';
import type { GunsmithAdvisorResponse } from '../types/vault-logistics.ts';

export interface GunsmithAdvisorInput {
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  buildName?: string;
  intendedRole?: 'edc' | 'competition' | 'range-precision' | 'home-defense';
  roundCount?: number;
}

const ADVISOR_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    loadoutSummary: {
      type: Type.STRING,
      description: 'Concise 2-sentence engineering overview of the active configuration.',
    },
    compatibilityScore: {
      type: Type.INTEGER,
      description: 'Overall mechanical & ergonomic synergy score from 60 to 100.',
    },
    balanceAssessment: {
      type: Type.STRING,
      description: 'Brief note on weight distribution, sight radius, muzzle balance, and carry profile.',
    },
    recommendedPairings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          slot: { type: Type.STRING },
          suggestedComponentId: {
            type: Type.STRING,
            nullable: true,
            description: 'Exact catalog component ID from the provided compatible catalog if upgrading a slot, otherwise null.',
          },
          title: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: ['slot', 'suggestedComponentId', 'title', 'rationale'],
      },
    },
    holsterFitNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    maintenanceSchedule: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          interval: { type: Type.STRING },
          task: { type: Type.STRING },
        },
        required: ['interval', 'task'],
      },
    },
    ergonomicTips: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'loadoutSummary',
    'compatibilityScore',
    'balanceAssessment',
    'recommendedPairings',
    'holsterFitNotes',
    'maintenanceSchedule',
    'ergonomicTips',
  ],
};

function buildDeterministicFallback(input: GunsmithAdvisorInput): GunsmithAdvisorResponse {
  const platform = PLATFORMS[input.platformId];
  const stats = calculateBuildStatistics({
    platformId: input.platformId,
    globalFinish: input.globalFinish,
    equipped: input.equipped,
    slotFinishes: input.slotFinishes,
  });

  const hasOptic = Boolean(input.equipped.OPTIC);
  const hasMuzzle = Boolean(input.equipped.MUZZLE);
  const hasAccessory = Boolean(input.equipped.ACCESSORY);
  const compatible = CATALOG_COMPONENTS.filter((c) =>
    c.compatiblePlatforms.includes(input.platformId)
  );

  const pairings: GunsmithAdvisorResponse['recommendedPairings'] = [];

  if (!hasOptic) {
    const opt = compatible.find((c) => c.category === 'OPTIC');
    if (opt) {
      pairings.push({
        slot: 'OPTIC',
        suggestedComponentId: opt.id,
        title: `Add ${opt.name}`,
        rationale: 'Direct-milled reflex optics speed up target acquisition and tighten 15m–25m sight groups.',
      });
    }
  }
  if (!hasMuzzle) {
    const muz = compatible.find((c) => c.category === 'MUZZLE');
    if (muz) {
      pairings.push({
        slot: 'MUZZLE',
        suggestedComponentId: muz.id,
        title: `Pair ${muz.name}`,
        rationale: 'Reduces simulated muzzle flip and keeps the reticle tracking flat through rapid follow-ups.',
      });
    }
  }
  const matchTrigger = compatible.find(
    (c) => c.category === 'TRIGGER' && c.id !== input.equipped.TRIGGER
  );
  if (matchTrigger && pairings.length < 3) {
    pairings.push({
      slot: 'TRIGGER',
      suggestedComponentId: matchTrigger.id,
      title: `Upgrade to ${matchTrigger.name}`,
      rationale: 'Flat-face geometry improves consistent finger placement and crisp break feel.',
    });
  }

  const holsterNotes: string[] = [];
  if (hasOptic) {
    holsterNotes.push('Requires an optic-cut Kydex shell with low-profile sweat guard clearance.');
  } else {
    holsterNotes.push('Standard iron-sight Kydex profile fits cleanly without slide-top relief cuts.');
  }
  if (hasMuzzle) {
    holsterNotes.push('Select an open-bottom holster shell to accommodate extended barrel threads or compensator length.');
  }
  if (hasAccessory) {
    holsterNotes.push('Light-bearing holster mold is required—retention indexes on the under-rail housing instead of trigger guard.');
  }

  const roundCount = input.roundCount ?? 0;
  return {
    loadoutSummary: `${input.buildName || platform.name} weighs ${stats.totalWeightOz.toFixed(1)} oz (${stats.totalMsrp.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} est.) with ${stats.fictionalRecoilRating}/100 stability balance.`,
    compatibilityScore: Math.min(98, Math.max(74, Math.round((stats.fictionalRecoilRating + stats.virtualAccuracyRating) / 2) + 8)),
    balanceAssessment: hasMuzzle || hasAccessory
      ? 'Forward-biased mass distribution minimizes muzzle rise while slightly increasing front-end draw weight.'
      : 'Neutral center-of-gravity over the trigger guard provides quick presentation and balanced carry comfort.',
    recommendedPairings: pairings,
    holsterFitNotes: holsterNotes,
    maintenanceSchedule: [
      { interval: 'Every 500 rounds', task: 'Field strip, clean breech face & feed ramp, inspect slide rails and re-lube.' },
      { interval: 'Every 12 months', task: hasOptic ? 'Replace optic CR2032 battery and verify mounting screw witness marks.' : 'Inspect iron sight dovetail alignment and frame pins.' },
      { interval: 'Every 3,000–5,000 rounds', task: `Replace recoil spring assembly (current log: ${roundCount.toLocaleString()} rds).` },
    ],
    ergonomicTips: [
      'Apply blue threadlocker and witness-mark optic fasteners after zeroing at 15 meters.',
      'Match magazine basepad profile to holster ride height to avoid printing during concealment.',
    ],
  };
}

export async function runGunsmithAdvisor(
  input: GunsmithAdvisorInput
): Promise<GunsmithAdvisorResponse> {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    return buildDeterministicFallback(input);
  }

  const platform = PLATFORMS[input.platformId];
  const stats = calculateBuildStatistics({
    platformId: input.platformId,
    globalFinish: input.globalFinish,
    equipped: input.equipped,
    slotFinishes: input.slotFinishes,
  });

  const equippedSummary = Object.entries(input.equipped)
    .map(([slot, compId]) => {
      const comp = compId ? COMPONENT_BY_ID[compId] : null;
      const fin = getFinishById(input.slotFinishes[slot as SlotCategory] ?? input.globalFinish);
      return `${slot}: ${comp ? `${comp.name} (${comp.material}, ${comp.weightOz} oz)` : 'Empty'} | Finish: ${fin.name}`;
    })
    .join('\n');

  const availableCatalog = CATALOG_COMPONENTS.filter((c) =>
    c.compatiblePlatforms.includes(input.platformId)
  )
    .map((c) => `${c.id} [${c.category}]: ${c.name} ($${c.price}, ${c.weightOz}oz)`)
    .join('\n');

  const prompt = [
    'You are an expert precision studio gunsmith & ergonomic configurator advisor for a 3D modular pistol design studio.',
    'Analyze the following modular pistol configuration and return practical, safe, lawful ergonomic, accessory pairing, holster fitment, and routine maintenance guidance.',
    'Never provide manufacturing, modification, or unlawful instructions — focus strictly on commercial aftermarket part ergonomics, sight zeroing, holster compatibility, and routine cleaning/maintenance.',
    '',
    `Build Name: ${input.buildName || platform.name}`,
    `Platform: ${platform.name} (${platform.code}, ${platform.familyLabel})`,
    `Intended Role: ${input.intendedRole || 'range-precision'}`,
    `Logged Round Count: ${input.roundCount ?? 0}`,
    `Estimated Weight: ${stats.totalWeightOz.toFixed(1)} oz | Est. MSRP: $${stats.totalMsrp}`,
    '',
    'Equipped Components:',
    equippedSummary,
    '',
    'Compatible Catalog Components (use exact IDs in suggestedComponentId when recommending an upgrade not currently equipped):',
    availableCatalog,
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: ADVISOR_RESPONSE_SCHEMA,
        temperature: 0.35,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return buildDeterministicFallback(input);
    }

    const parsed = JSON.parse(rawText) as GunsmithAdvisorResponse;
    // Sanitize suggestedComponentId so only valid compatible catalog IDs are returned
    const validIds = new Set(
      CATALOG_COMPONENTS.filter((c) => c.compatiblePlatforms.includes(input.platformId)).map(
        (c) => c.id
      )
    );
    const sanitizedPairings = (parsed.recommendedPairings || []).slice(0, 4).map((p) => ({
      slot: String(p.slot || 'OPTIC'),
      suggestedComponentId:
        p.suggestedComponentId && validIds.has(p.suggestedComponentId)
          ? p.suggestedComponentId
          : null,
      title: String(p.title || 'Recommended Pairing'),
      rationale: String(p.rationale || ''),
    }));

    return {
      loadoutSummary: String(parsed.loadoutSummary || ''),
      compatibilityScore: Math.min(100, Math.max(50, Math.round(Number(parsed.compatibilityScore) || 85))),
      balanceAssessment: String(parsed.balanceAssessment || ''),
      recommendedPairings: sanitizedPairings,
      holsterFitNotes: (parsed.holsterFitNotes || []).slice(0, 4).map(String),
      maintenanceSchedule: (parsed.maintenanceSchedule || []).slice(0, 4).map((m) => ({
        interval: String(m.interval || 'Routine'),
        task: String(m.task || ''),
      })),
      ergonomicTips: (parsed.ergonomicTips || []).slice(0, 4).map(String),
    };
  } catch (err) {
    console.error('AI Gunsmith Advisor fallback triggered:', err);
    return buildDeterministicFallback(input);
  }
}
