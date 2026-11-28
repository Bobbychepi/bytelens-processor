import {
  resolveProcessOptions,
  resolveProcessorOptions,
  type ProcessOptions,
  type ProcessorOptions,
} from './processor-options.js';

import { InvalidImageError, ImageProcessorError } from './errors.js';
import sharp from 'sharp';
import { getQualityPreset } from './media-quality-presets.js';
import { MediaQualityService } from './media-quality.service.js';
import { MediaProcessingQueue } from './media-processing-queue.js';
import {
  getMediaPolicy,
  type MediaCategory,
} from './media-policy.js';

export interface ProcessedMedia {
  buffer: Buffer;
  category: MediaCategory | 'CUSTOM';
  mimeType: 'image/webp';
  extension: 'webp';
  width: number;
  height: number;
  originalSize: number;
  fileSize: number;
  bytesSaved: number;
  reductionPercent: number;
  quality: number;
  targetMet: boolean | null;
  sensitive: boolean;
  similarity: number;
  qualityThreshold: number;
  qualityFallback: boolean;
  lossless: boolean;
}


export type BatchItemResult =
  | {
      index: number;
      status: 'fulfilled';
      result: ProcessedMedia;
    }
  | {
      index: number;
      status: 'rejected';
      error: {
        code: string;
        message: string;
      };
    };

export interface BatchResult {
  total: number;
  completed: number;
  failed: number;
  originalSize: number;
  fileSize: number;
  bytesSaved: number;
  reductionPercent: number;
  items: BatchItemResult[];
}

export class MediaProcessingService {
  private readonly queue: MediaProcessingQueue;
  private readonly concurrency: number;

  constructor(options: ProcessorOptions = {}) {
    const config = resolveProcessorOptions(options);
    this.concurrency = config.concurrency;

    this.queue = new MediaProcessingQueue(
      config.concurrency,
      config.maxQueueSize,
      config.maxQueueBytes,
      config.queueTimeoutMs,
    );
  }

  getQueueStats() {
    return this.queue.getStats();
  }
  private readonly qualityService = new MediaQualityService();

  async processBatch(
    images: readonly Buffer[],
    options: ProcessOptions = {},
  ): Promise<BatchResult> {
    const resolved = resolveProcessOptions(options);

    if (!Array.isArray(images) || images.length > 100) {
      throw new InvalidImageError(
        'A batch must contain at most 100 images.',
      );
    }

    const inputs = Array.from(images);

    let inputBytes = 0;

    for (const input of inputs) {
      if (Buffer.isBuffer(input)) {
        inputBytes += input.length;
      }
    }

    if (inputBytes > 128 * 1024 * 1024) {
      throw new InvalidImageError(
        'Batch input exceeds the 128 MiB limit.',
      );
    }

    const request: ProcessOptions = {
      preset: resolved.lossless ? 'archival' : 'premium',
      quality: resolved.quality,
      minQuality: resolved.minQuality,
      minSimilarity: resolved.minSimilarity,
      maxDimension: resolved.maxDimension,
      targetBytes: resolved.targetBytes,
      maxInputBytes: resolved.maxInputBytes,
      maxInputPixels: resolved.maxInputPixels,
      adaptiveCompression: resolved.adaptiveCompression,
    };

    const items: BatchItemResult[] = [];

    let nextIndex = 0;

    const worker = async (): Promise<void> => {
      while (nextIndex < inputs.length) {
        const index = nextIndex++;

        try {
          const result = await this.process(
            inputs[index],
            request,
          );

          items[index] = {
            index,
            status: 'fulfilled',
            result,
          };
        } catch (error) {
          items[index] = {
            index,
            status: 'rejected',
            error: {
              code: error instanceof ImageProcessorError
                ? error.code
                : 'PROCESSING_FAILED',
              message: error instanceof ImageProcessorError
                ? error.message
                : 'Unable to process image.',
            },
          };
        }
      }
    };

    const workerCount = Math.min(
      this.concurrency,
      inputs.length,
    );

    await Promise.all(
      Array.from(
        { length: workerCount },
        () => worker(),
      ),
    );

    let completed = 0;
    let originalSize = 0;
    let fileSize = 0;

    for (const item of items) {
      if (item.status === 'fulfilled') {
        completed++;
        originalSize += item.result.originalSize;
        fileSize += item.result.fileSize;
      }
    }

    const bytesSaved = originalSize - fileSize;

    return {
      total: inputs.length,
      completed,
      failed: inputs.length - completed,
      originalSize,
      fileSize,
      bytesSaved,
      reductionPercent: originalSize === 0
        ? 0
        : Math.round(
            (bytesSaved / originalSize) * 10000,
          ) / 100,
      items,
    };
  }

  async process(
    buffer: Buffer,
    request: MediaCategory | ProcessOptions = {},
  ): Promise<ProcessedMedia> {
    const category = typeof request === 'string'
      ? request
      : 'CUSTOM';

    const custom = typeof request === 'string'
      ? null
      : resolveProcessOptions(request);

    const policy = custom ?? getMediaPolicy(
      request as MediaCategory,
    );

    if (!policy) {
      throw new InvalidImageError('Unknown media category.');
    }

    if (
      !Buffer.isBuffer(buffer) || !buffer.length ||
      buffer.length > policy.maxInputBytes
    ) {
      throw new InvalidImageError(
        'Invalid image size.',
      );
    }

    const release = await this.queue.acquire(buffer.length);

    try {
      const options = {
        limitInputPixels: policy.maxInputPixels,
        failOn: 'warning' as const,
      };

      const metadata = await sharp(
        buffer,
        options,
      ).metadata();

      const identity =
        category === 'IDENTITY_DOCUMENT' ||
        category === 'IDENTITY_SELFIE';

      const allowedFormats = identity
        ? ['jpeg', 'png', 'webp']
        : ['jpeg', 'png', 'webp', 'heif', 'avif'];

      if (
        !metadata.width ||
        !metadata.height ||
        !allowedFormats.includes(metadata.format ?? '') ||
        (metadata.pages ?? 1) !== 1 ||
        metadata.width * metadata.height >
          policy.maxInputPixels
      ) {
        throw new InvalidImageError(
          'Invalid or unsupported image.',
        );
      }

      const pipeline = sharp(buffer, options)
        .autoOrient()
        .resize({
          width: policy.maxDimension,
          height: policy.maxDimension,
          fit: 'inside',
          withoutEnlargement: !policy.allowUpscaling,
        })
        .toColourspace('srgb');

      if (identity) {
        pipeline.flatten({
          background: '#ffffff',
        });
      }

      if (!policy.stripMetadata) {
        pipeline.keepMetadata();
      }

      // Preserve the established PNG path for alpha images.
      const useRawReference =
        !metadata.hasAlpha &&
        policy.stripMetadata;

      const rawReference = useRawReference
        ? await pipeline
            .removeAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true })
        : null;

      const reference = rawReference
        ? rawReference.data
        : await pipeline.png().toBuffer();

      const referenceMetadata = rawReference
        ? { hasAlpha: false }
        : await sharp(reference).metadata();

      const qualityThreshold =
        category === 'IDENTITY_DOCUMENT'
          ? 1
          : category === 'IDENTITY_SELFIE'
            ? 0.99
            : referenceMetadata.hasAlpha
              ? 1
              : (custom?.minSimilarity ?? getQualityPreset('PREMIUM').minSimilarity);

      let quality = policy.quality;
      let lossless =
        policy.lossless ||
        referenceMetadata.hasAlpha === true;

      if (lossless) {
        quality = 100;
      }

      let qualityFallback =
        lossless && !policy.lossless;

      const encode = async (
        currentQuality: number,
        useLossless: boolean,
      ) => {
        const encoder = rawReference
          ? sharp(reference, {
              raw: {
                width: rawReference.info.width,
                height: rawReference.info.height,
                channels: rawReference.info.channels,
              },
            })
          : sharp(reference);

        if (!policy.stripMetadata) {
          encoder.keepMetadata();
        }

        const encoded = await encoder
          .webp({
            quality: currentQuality,
            lossless: useLossless,
            effort: useLossless ? 3 : 4,
          })
          .toBuffer({
            resolveWithObject: true,
          });

        const assessment = rawReference
          ? await this.qualityService.compareDecoded(
              rawReference,
              encoded.data,
              qualityThreshold,
            )
          : await this.qualityService.compare(
              reference,
              encoded.data,
              qualityThreshold,
            );

        // Preserve transparent image pixels independently
        // of the white-background similarity comparison.
        if (referenceMetadata.hasAlpha) {
          const decode = (input: Buffer) =>
            sharp(input)
              .toColourspace('srgb')
              .ensureAlpha()
              .raw()
              .toBuffer();

          const before = await decode(reference);
          const after = await decode(encoded.data);

          if (before.length !== after.length) {
            throw new InvalidImageError(
              'Transparent image dimensions changed.',
            );
          }

          for (let i = 0; i < before.length; i += 4) {
            const originalAlpha = before[i + 3];
            const encodedAlpha = after[i + 3];

            // Alpha must always be preserved exactly.
            if (originalAlpha !== encodedAlpha) {
              throw new InvalidImageError(
                'Unable to preserve image transparency.',
              );
            }

            // RGB values beneath fully transparent
            // pixels do not affect rendered appearance.
            if (originalAlpha === 0) {
              continue;
            }

            // Preserve every visible RGB channel.
            if (
              before[i] !== after[i] ||
              before[i + 1] !== after[i + 1] ||
              before[i + 2] !== after[i + 2]
            ) {
              throw new InvalidImageError(
                'Unable to preserve visible image pixels.',
              );
            }
          }
        }

        return {
          encoded,
          assessment,
        };
      };

      let selected = await encode(quality, lossless);

      if (!selected.assessment.passed && !lossless) {
        qualityFallback = true;

        const retryQuality = Math.min(
          100,
          Math.max(95, quality + 5),
        );

        if (retryQuality > quality) {
          quality = retryQuality;

          selected = await encode(quality, false);
        }
      } else if (
        selected.assessment.passed &&
        !lossless &&
        policy.adaptiveCompression &&
        policy.targetBytes !== null &&
        quality > policy.minQuality
      ) {
        // One smaller candidate only. Never replace a
        // passing image with a failing candidate.
        const lowerQuality =
          selected.encoded.data.length > policy.targetBytes
            ? policy.minQuality
            : Math.max(policy.minQuality, quality - 2);

        const candidate = await encode(
          lowerQuality,
          false,
        );

        if (
          candidate.assessment.passed &&
          candidate.encoded.data.length <
            selected.encoded.data.length
        ) {
          selected = candidate;
          quality = lowerQuality;
        }
      }

      if (!selected.assessment.passed && !lossless) {
        quality = 100;
        lossless = true;
        qualityFallback = true;

        selected = await encode(quality, true);
      }

      if (!selected.assessment.passed) {
        throw new InvalidImageError(
          'Unable to preserve the required image quality.',
        );
      }

      const result = selected.encoded;
      const comparison = selected.assessment;

      const originalSize = buffer.length;
      const fileSize = result.data.length;
      const bytesSaved = originalSize - fileSize;

      const reductionPercent =
        Math.round(
          (bytesSaved / originalSize) * 10000,
        ) / 100;

      return {
        buffer: result.data,
        category,
        mimeType: 'image/webp',
        extension: 'webp',
        width: result.info.width,
        height: result.info.height,
        originalSize,
        fileSize,
        bytesSaved,
        reductionPercent,
        quality,
        targetMet:
          policy.targetBytes === null
            ? null
            : fileSize <= policy.targetBytes,
        sensitive: policy.sensitive,
        similarity: comparison.ssim,
        qualityThreshold,
        qualityFallback,
        lossless,
      };
    } catch (error) {
      if (error instanceof InvalidImageError) {
        throw error;
      }

      throw new InvalidImageError(
        'Unable to process image.',
      );
    } finally {
      release();
    }
  }
}









