import { InvalidImageError } from './errors.js';

export type MediaQualityPreset =
  | 'ARCHIVAL'
  | 'ULTRA'
  | 'PREMIUM'
  | 'BALANCED'
  | 'COMPACT';

export interface QualityPreset {
  quality: number;
  minSimilarity: number;
  lossless: boolean;
}

export const MEDIA_QUALITY_PRESETS = {
  ARCHIVAL: {
    quality: 100,
    minSimilarity: 1,
    lossless: true,
  },
  ULTRA: {
    quality: 95,
    minSimilarity: 0.97,
    lossless: false,
  },
  PREMIUM: {
    quality: 92,
    minSimilarity: 0.965,
    lossless: false,
  },
  BALANCED: {
    quality: 85,
    minSimilarity: 0.95,
    lossless: false,
  },
  COMPACT: {
    quality: 80,
    minSimilarity: 0.94,
    lossless: false,
  },
} as const satisfies Record<MediaQualityPreset, QualityPreset>;

for (const preset of Object.values(MEDIA_QUALITY_PRESETS)) {
  Object.freeze(preset);
}

Object.freeze(MEDIA_QUALITY_PRESETS);

export function getQualityPreset(
  preset: MediaQualityPreset,
): Readonly<QualityPreset> {
  if (
    typeof preset !== 'string' ||
    !Object.hasOwn(MEDIA_QUALITY_PRESETS, preset)
  ) {
    throw new InvalidImageError(
      'Unknown quality preset.',
    );
  }

  return { ...MEDIA_QUALITY_PRESETS[preset] };
}

