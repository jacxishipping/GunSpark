import React from 'react';
import { getFinishById } from '../../lib/catalog/finishes';
import type { GeometryVariant, SlotCategory } from '../../types/component';
import type { FinishId } from '../../types/platform';

interface ComponentThumbnailProps {
  category: SlotCategory;
  variant?: GeometryVariant;
  finishId?: FinishId;
  className?: string;
}

export const ComponentThumbnail: React.FC<ComponentThumbnailProps> = ({
  category,
  variant,
  finishId = 'black-nitride',
  className = 'h-10 w-14',
}) => {
  const finish = getFinishById(finishId);
  const strokeColor = '#334155';
  const fillColor =
    finishId === 'black-nitride'
      ? '#334155'
      : finishId === 'satin-stainless'
        ? '#CBD5E1'
        : finish.swatchHex;

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] ${className}`}
    >
      <svg viewBox="0 0 64 40" className="h-full w-full p-1.5" fill="none">
        {category === 'MUZZLE' && (
          <>
            <rect
              x="12"
              y="13"
              width={variant === 'muzzle-thread-protector' ? 18 : 38}
              height="14"
              rx="2.5"
              fill={fillColor}
              fillOpacity="0.28"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            {variant !== 'muzzle-thread-protector' && (
              <>
                <rect x="24" y="13" width="6" height="5" fill={strokeColor} />
                <rect x="36" y="13" width="6" height="5" fill={strokeColor} />
              </>
            )}
            <line x1="12" y1="20" x2="50" y2="20" stroke={strokeColor} strokeOpacity="0.3" />
          </>
        )}

        {category === 'OPTIC' &&
          (variant === 'optic-iron-sights' ? (
            <>
              <path
                d="M12 27H24V19H21V23H15V19H12V27Z"
                fill={fillColor}
                fillOpacity="0.35"
                stroke={strokeColor}
                strokeWidth="1.5"
              />
              <rect
                x="44"
                y="17"
                width="6"
                height="10"
                rx="1"
                fill={fillColor}
                fillOpacity="0.35"
                stroke={strokeColor}
                strokeWidth="1.5"
              />
              <circle cx="47" cy="20" r="1.5" fill="#6366F1" />
            </>
          ) : (
            <>
              <path
                d="M14 28H50V14C50 11 46 10 42 10H24C18 10 14 14 14 20V28Z"
                fill={fillColor}
                fillOpacity="0.26"
                stroke={strokeColor}
                strokeWidth="1.5"
              />
              <rect
                x="23"
                y="14"
                width="18"
                height="10"
                rx="1.5"
                fill="#6366F1"
                fillOpacity="0.16"
                stroke="#6366F1"
                strokeWidth="1.2"
              />
              <circle cx="32" cy="19" r="1.6" fill="#6366F1" />
            </>
          ))}

        {category === 'BARREL' && (
          <>
            <path
              d="M8 14H22V16H54V24H22V26H8V14Z"
              fill={fillColor}
              fillOpacity="0.35"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            {variant !== 'barrel-standard' && (
              <>
                <line x1="25" y1="18.5" x2="48" y2="18.5" stroke={strokeColor} strokeWidth="1.2" />
                <line x1="25" y1="21.5" x2="48" y2="21.5" stroke={strokeColor} strokeWidth="1.2" />
              </>
            )}
          </>
        )}

        {category === 'SLIDE' && (
          <>
            <path
              d="M8 14L12 11H54L56 14V27H8V14Z"
              fill={fillColor}
              fillOpacity="0.26"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            <path d="M14 14V25M18 14V25M22 14V25" stroke={strokeColor} strokeWidth="1.3" />
            {variant !== 'slide-oem' && (
              <rect
                x="35"
                y="16"
                width="12"
                height="5"
                rx="1.5"
                fill="#FFFFFF"
                stroke={strokeColor}
                strokeWidth="1.2"
              />
            )}
          </>
        )}

        {category === 'FRAME' && (
          <path
            d="M12 12H54V19H37L34 26H25L20 34H10L15 20H12V12Z"
            fill={fillColor}
            fillOpacity="0.28"
            stroke={strokeColor}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        )}

        {category === 'TRIGGER' && (
          <path
            d={
              variant === 'trigger-curved'
                ? 'M34 9C27 16 27 25 35 31H29C22 25 22 15 28 9H34Z'
                : 'M28 9H35L36 31H29L28 9Z'
            }
            fill={fillColor}
            fillOpacity="0.4"
            stroke={strokeColor}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        )}

        {category === 'MAG' && (
          <>
            <path
              d="M24 8H38L34 24H20L24 8Z"
              fill="#E2E8F0"
              stroke={strokeColor}
              strokeWidth="1.3"
            />
            <rect
              x="17"
              y="24"
              width="20"
              height={variant === 'mag-plus5-comp' ? 10 : variant === 'mag-plus2-billet' ? 7 : 5}
              rx="1.5"
              fill={fillColor}
              fillOpacity="0.42"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
          </>
        )}

        {category === 'RAIL' && (
          <>
            <rect
              x="10"
              y="17"
              width="44"
              height="7"
              rx="1.5"
              fill={fillColor}
              fillOpacity="0.32"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            <path
              d="M16 24V27M24 24V27M32 24V27M40 24V27M48 24V27"
              stroke={strokeColor}
              strokeWidth="2"
            />
          </>
        )}

        {category === 'ACCESSORY' && (
          <>
            <rect
              x="13"
              y="14"
              width="26"
              height="12"
              rx="2.5"
              fill={fillColor}
              fillOpacity="0.32"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            <rect
              x="39"
              y="15"
              width="12"
              height="10"
              rx="2"
              fill={fillColor}
              fillOpacity="0.18"
              stroke={strokeColor}
              strokeWidth="1.5"
            />
            <line x1="51" y1="16" x2="51" y2="24" stroke="#6366F1" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  );
};
