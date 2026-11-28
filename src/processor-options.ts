import { InvalidImageError } from './errors.js';
import { getQualityPreset } from './media-quality-presets.js';
import type { MediaPolicy } from './media-policy.js';

export type PresetName =
  | 'archival'
  | 'ultra'
  | 'premium'
  | 'balanced'
  | 'compact';

export interface ProcessorOptions {
  concurrency?: number;
  maxQueueSize?: number;
  maxQueueBytes?: number;
  queueTimeoutMs?: number;
}

export interface ProcessOptions {
  preset?: PresetName;
  maxDimension?: number;
  quality?: number;
  minQuality?: number;
  minSimilarity?: number;
  targetBytes?: number | null;
  maxInputBytes?: number;
  maxInputPixels?: number;
  adaptiveCompression?: boolean;
}

export interface ResolvedProcessOptions extends MediaPolicy {
  minSimilarity: number;
}

function validateOptions(
  options: unknown,
  allowedKeys: readonly string[],
  nullableKeys: readonly string[] = [],
): void {
  if (
    options === null ||
    typeof options !== 'object' ||
    Array.isArray(options)
  ) {
    throw new InvalidImageError(
      'Options must be a plain object.',
    );
  }

  const prototype = Object.getPrototypeOf(options);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) {
    throw new InvalidImageError(
      'Options must be a plain object.',
    );
  }

  for (const key of Reflect.ownKeys(options)) {
    if (
      typeof key !== 'string' ||
      !allowedKeys.includes(key)
    ) {
      throw new InvalidImageError(
        `Unknown option: ${String(key)}.`,
      );
    }

    const descriptor =
      Object.getOwnPropertyDescriptor(options, key);

    if (!descriptor || !('value' in descriptor)) {
      throw new InvalidImageError(
        `Invalid option: ${key}.`,
      );
    }

    if (
      descriptor.value === null &&
      !nullableKeys.includes(key)
    ) {
      throw new InvalidImageError(
        `${key} cannot be null.`,
      );
    }
  }
}

function integer(
  name: string,
  value: number,
  min: number,
  max: number,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new InvalidImageError(
      `${name} must be an integer between ${min} and ${max}.`,
    );
  }

  return value;
}

export function resolveProcessorOptions(
  options: ProcessorOptions = {},
): Required<ProcessorOptions> {
  validateOptions(options, [
    'concurrency',
    'maxQueueSize',
    'maxQueueBytes',
    'queueTimeoutMs',
  ]);

  return {
    concurrency: integer(
      'concurrency',
      options.concurrency ?? 1,
      1,
      4,
    ),
    maxQueueSize: integer(
      'maxQueueSize',
      options.maxQueueSize ?? 4,
      0,
      100,
    ),
    maxQueueBytes: integer(
      'maxQueueBytes',
      options.maxQueueBytes ?? 40 * 1024 * 1024,
      0,
      128 * 1024 * 1024,
    ),
    queueTimeoutMs: integer(
      'queueTimeoutMs',
      options.queueTimeoutMs ?? 30000,
      100,
      120000,
    ),
  };
}

export function resolveProcessOptions(
  options: ProcessOptions = {},
): ResolvedProcessOptions {
  validateOptions(
    options,
    [
      'preset',
      'maxDimension',
      'quality',
      'minQuality',
      'minSimilarity',
      'targetBytes',
      'maxInputBytes',
      'maxInputPixels',
      'adaptiveCompression',
    ],
    ['targetBytes'],
  );

  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options)
  ) {
    throw new InvalidImageError(
      'Invalid processing options.',
    );
  }

  const presetName = options.preset ?? 'premium';

  const supported = [
    'archival',
    'ultra',
    'premium',
    'balanced',
    'compact',
  ] as const;

  if (!supported.includes(presetName)) {
    throw new InvalidImageError('Unknown quality preset.');
  }

  const preset = getQualityPreset(
    presetName.toUpperCase() as
      Uppercase<PresetName>,
  );

  const quality = integer(
    'quality',
    options.quality ?? preset.quality,
    1,
    100,
  );

  const minQuality = integer(
    'minQuality',
    options.minQuality ?? Math.min(85, quality),
    1,
    quality,
  );

  const minSimilarity =
    options.minSimilarity ?? preset.minSimilarity;

  if (
    !Number.isFinite(minSimilarity) ||
    minSimilarity < 0.90 ||
    minSimilarity > 1
  ) {
    throw new InvalidImageError(
      'minSimilarity must be between 0.90 and 1.',
    );
  }

  if (
    options.adaptiveCompression !== undefined &&
    typeof options.adaptiveCompression !== 'boolean'
  ) {
    throw new InvalidImageError(
      'adaptiveCompression must be a boolean.',
    );
  }

  const targetBytes =
    options.targetBytes === undefined
      ? 350 * 1024
      : options.targetBytes;

  if (targetBytes !== null) {
    integer(
      'targetBytes',
      targetBytes,
      1024,
      15 * 1024 * 1024,
    );
  }

  if (
    preset.lossless &&
    (
      (options.quality !== undefined && quality !== 100) ||
      (options.minQuality !== undefined && minQuality !== 100) ||
      minSimilarity !== 1
    )
  ) {
    throw new InvalidImageError(
      'Archival mode requires lossless quality.',
    );
  }

  return {
    maxDimension: integer(
      'maxDimension',
      options.maxDimension ?? 1920,
      1,
      4096,
    ),
    quality: preset.lossless ? 100 : quality,
    minQuality: preset.lossless ? 100 : minQuality,
    minSimilarity,
    lossless: preset.lossless,
    targetBytes,
    maxInputBytes: integer(
      'maxInputBytes',
      options.maxInputBytes ?? 15 * 1024 * 1024,
      1,
      15 * 1024 * 1024,
    ),
    maxInputPixels: integer(
      'maxInputPixels',
      options.maxInputPixels ?? 40_000_000,
      1,
      40_000_000,
    ),
    sensitive: false,
    allowUpscaling: false,
    stripMetadata: true,
    adaptiveCompression:
      !preset.lossless &&
      (options.adaptiveCompression ?? true),
  };
}

