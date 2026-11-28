import { InvalidImageError } from './errors.js';

export type MediaCategory =
  | 'PROPERTY'
  | 'PROPERTY_THUMBNAIL'
  | 'PROFILE'
  | 'IDENTITY_DOCUMENT'
  | 'IDENTITY_SELFIE'
  | 'CHAT_ATTACHMENT'
  | 'COMMUNITY';

export interface MediaPolicy {
  maxDimension: number;
  quality: number;
  minQuality: number;
  lossless: boolean;
  targetBytes: number | null;
  maxInputBytes: number;
  maxInputPixels: number;
  sensitive: boolean;
  allowUpscaling: boolean;
  stripMetadata: boolean;
  adaptiveCompression: boolean;
}

const KB = 1024;
const MB = 1024 * KB;

export const MEDIA_POLICIES = {
  PROPERTY: {
    maxDimension: 1920,
    quality: 92,
    minQuality: 85,
    lossless: false,
    targetBytes: 350 * KB,
    maxInputBytes: 15 * MB,
    maxInputPixels: 40_000_000,
    sensitive: false,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: true,
  },

  PROPERTY_THUMBNAIL: {
    maxDimension: 480,
    quality: 85,
    minQuality: 80,
    lossless: false,
    targetBytes: 50 * KB,
    maxInputBytes: 15 * MB,
    maxInputPixels: 40_000_000,
    sensitive: false,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: true,
  },

  PROFILE: {
    maxDimension: 512,
    quality: 90,
    minQuality: 85,
    lossless: false,
    targetBytes: 60 * KB,
    maxInputBytes: 10 * MB,
    maxInputPixels: 20_000_000,
    sensitive: false,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: true,
  },

  IDENTITY_DOCUMENT: {
    maxDimension: 2400,
    quality: 100,
    minQuality: 100,
    lossless: true,
    targetBytes: null,
    maxInputBytes: 10 * MB,
    maxInputPixels: 20_000_000,
    sensitive: true,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: false,
  },

  IDENTITY_SELFIE: {
    maxDimension: 1600,
    quality: 95,
    minQuality: 95,
    lossless: false,
    targetBytes: null,
    maxInputBytes: 10 * MB,
    maxInputPixels: 20_000_000,
    sensitive: true,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: false,
  },

  CHAT_ATTACHMENT: {
    maxDimension: 1600,
    quality: 90,
    minQuality: 85,
    lossless: false,
    targetBytes: 300 * KB,
    maxInputBytes: 10 * MB,
    maxInputPixels: 20_000_000,
    sensitive: true,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: true,
  },

  COMMUNITY: {
    maxDimension: 1280,
    quality: 90,
    minQuality: 85,
    lossless: false,
    targetBytes: 200 * KB,
    maxInputBytes: 10 * MB,
    maxInputPixels: 20_000_000,
    sensitive: false,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression: true,
  },
} as const satisfies Record<MediaCategory, MediaPolicy>;

for (const policy of Object.values(MEDIA_POLICIES)) {
  Object.freeze(policy);
}

Object.freeze(MEDIA_POLICIES);

export function getMediaPolicy(
  category: MediaCategory,
): Readonly<MediaPolicy> {
  if (
    typeof category !== 'string' ||
    !Object.hasOwn(MEDIA_POLICIES, category)
  ) {
    throw new InvalidImageError(
      'Unknown media category.',
    );
  }

  return { ...MEDIA_POLICIES[category] };
}


