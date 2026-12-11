import React from 'react';
import { getFinishById } from '../../lib/catalog/finishes';
import type { SavedBuild } from '../../types/build';
import type { SlotCategory } from '../../types/component';

interface BuildSilhouettePreviewProps {
  build: SavedBuild;
}

export const BuildSilhouettePreview: React.FC<BuildSilhouettePreviewProps> = ({ build }) => {
  const getColor = (slot: SlotCategory) => {
    const fin = build.slotFinishes[slot] ?? build.globalFinish;
    return getFinishById(fin).swatchHex;
  };

  const isRimfire = build.platformId === 'rimfire';
  const isFullsize = build.platformId === 'fullsize';
  const isMicro = build.platformId === 'micro';

  const slideLen = isRimfire ? 72 : isFullsize ? 132 : isMicro ? 96 : 114;
  const barrelEnd = isRimfire ? 186 : 48 + slideLen + (build.equipped.BARREL?.includes('threaded') ? 12 : 3);
  const gripH = isFullsize ? 58 : isMicro ? 44 : 50;

  return (
    <div className="flex h-36 w-full items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3">
      <svg viewBox="0 0 220 120" className="h-full w-full" fill="none">
        {/* Subtle drafting ground line */}
        <line x1="20" y1="106" x2="200" y2="106" stroke="#E2E8F0" strokeWidth="1" />

        {/* Frame & Grip */}
        <path
          d={`M48 48 H${48 + slideLen - 6} V59 H104 L96 72 H78 L66 ${48 + gripH} H42 L52 62 H48 Z`}
          fill={getColor('FRAME')}
          fillOpacity="0.88"
          stroke="#111827"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Magazine extension */}
        {build.equipped.MAG && (
          <rect
            x="40"
            y={47 + gripH}
            width="28"
            height={
              build.equipped.MAG.includes('plus5')
                ? 11
                : build.equipped.MAG.includes('plus2')
                  ? 7
                  : 4
            }
            rx="1.5"
            fill={getColor('MAG')}
            stroke="#111827"
            strokeWidth="1.1"
          />
        )}

        {/* Trigger shoe */}
        {build.equipped.TRIGGER && (
          <rect
            x="84"
            y="57"
            width="4.5"
            height="12"
            rx="1.5"
            fill={getColor('TRIGGER')}
            stroke="#111827"
            strokeWidth="0.9"
          />
        )}

        {/* Barrel */}
        <rect
          x={isRimfire ? 105 : 70}
          y="36"
          width={Math.max(40, barrelEnd - (isRimfire ? 105 : 70))}
          height={isRimfire ? 12 : 9}
          rx="2"
          fill={getColor('BARREL')}
          stroke="#111827"
          strokeWidth="1.1"
        />

        {/* Upper Slide / Receiver */}
        <rect
          x="46"
          y="31"
          width={slideLen}
          height="17"
          rx={isRimfire ? 7 : 3}
          fill={getColor('SLIDE')}
          fillOpacity="0.92"
          stroke="#111827"
          strokeWidth="1.2"
        />

        {/* Muzzle device */}
        {build.equipped.MUZZLE && (
          <rect
            x={barrelEnd - 2}
            y="32"
            width={build.equipped.MUZZLE.includes('thread') ? 9 : 20}
            height="15"
            rx="2"
            fill={getColor('MUZZLE')}
            stroke="#111827"
            strokeWidth="1.1"
          />
        )}

        {/* Optic */}
        {build.equipped.OPTIC && !build.equipped.OPTIC.includes('iron') && (
          <g>
            <rect
              x="64"
              y="18"
              width={build.equipped.OPTIC.includes('enclosed') ? 28 : 22}
              height="13"
              rx="2.5"
              fill={getColor('OPTIC')}
              stroke="#111827"
              strokeWidth="1.1"
            />
            <rect x="70" y="21" width="12" height="7" rx="1" fill="#6366F1" fillOpacity="0.3" />
          </g>
        )}

        {/* Under-rail Accessory */}
        {build.equipped.ACCESSORY && (
          <rect
            x="114"
            y="59"
            width="34"
            height="11"
            rx="2.5"
            fill={getColor('ACCESSORY')}
            stroke="#111827"
            strokeWidth="1.1"
          />
        )}
      </svg>
    </div>
  );
};
