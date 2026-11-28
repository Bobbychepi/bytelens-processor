import { InvalidImageError } from './errors.js';
import sharp from 'sharp';

export interface MediaQualityResult {
  ssim: number;
  width: number;
  height: number;
  identicalPixels: boolean;
  passed: boolean;
  threshold: number;
}


export class MediaQualityService {
  async compare(
    reference: Buffer,
    candidate: Buffer,
    threshold = 0.98,
  ): Promise<MediaQualityResult> {
    if (
      !reference.length ||
      !candidate.length ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 1
    ) {
      throw new InvalidImageError(
        'Invalid quality comparison input.',
      );
    }

    const options = {
      limitInputPixels: 20_000_000,
      failOn: 'warning' as const,
    };

    const decode = (buffer: Buffer) =>
      sharp(buffer, options)
        .autoOrient()
        .flatten({ background: '#ffffff' })
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    const original = await decode(reference);

    return this.compareDecoded(
      original,
      candidate,
      threshold,
    );
  }

  async compareDecoded(
    original: {
      data: Buffer;
      info: {
        width: number;
        height: number;
        channels: number;
      };
    },
    candidate: Buffer,
    threshold: number,
  ): Promise<MediaQualityResult> {
    if (
      !Buffer.isBuffer(original?.data) ||
      !Buffer.isBuffer(candidate) ||
      !candidate.length ||
      !Number.isSafeInteger(original.info?.width) ||
      !Number.isSafeInteger(original.info?.height) ||
      original.info.width <= 0 ||
      original.info.height <= 0 ||
      original.info.channels !== 3 ||
      original.info.width * original.info.height > 20_000_000 ||
      original.data.length !==
        original.info.width * original.info.height * 3 ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 1
    ) {
      throw new InvalidImageError(
        'Invalid decoded quality comparison input.',
      );
    }

    const optimized = await sharp(candidate, {
      limitInputPixels: 20_000_000,
      failOn: 'warning',
    })
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (
      original.info.width !== optimized.info.width ||
      original.info.height !== optimized.info.height ||
      original.info.channels !== 3 ||
      optimized.info.channels !== 3
    ) {
      throw new InvalidImageError(
        'Quality comparison requires matching RGB dimensions.',
      );
    }

    const width = original.info.width;
    const height = original.info.height;

    const identicalPixels = original.data.equals(
      optimized.data,
    );

    const ssim = identicalPixels
      ? 1
      : this.calculateSsim(
          original.data,
          optimized.data,
          width,
          height,
        );

    return {
      ssim,
      width,
      height,
      identicalPixels,
      passed: ssim >= threshold,
      threshold,
    };
  }

  private calculateSsim(
    reference: Buffer,
    candidate: Buffer,
    width: number,
    height: number,
  ): number {
    const blockSize = 8;

    const c1 = (0.01 * 255) ** 2;
    const c2 = (0.03 * 255) ** 2;

    let weightedScore = 0;
    let totalSamples = 0;

    for (let y = 0; y < height; y += blockSize) {
      for (let x = 0; x < width; x += blockSize) {
        const endY = Math.min(y + blockSize, height);
        const endX = Math.min(x + blockSize, width);

        for (let channel = 0; channel < 3; channel++) {
          let sumA = 0;
          let sumB = 0;
          let sumAA = 0;
          let sumBB = 0;
          let sumAB = 0;
          let count = 0;

          for (let py = y; py < endY; py++) {
            for (let px = x; px < endX; px++) {
              const index =
                (py * width + px) * 3 + channel;

              const a = reference[index];
              const b = candidate[index];

              sumA += a;
              sumB += b;
              sumAA += a * a;
              sumBB += b * b;
              sumAB += a * b;
              count++;
            }
          }

          const meanA = sumA / count;
          const meanB = sumB / count;

          const varianceA = Math.max(
            0,
            sumAA / count - meanA ** 2,
          );

          const varianceB = Math.max(
            0,
            sumBB / count - meanB ** 2,
          );

          const covariance =
            sumAB / count - meanA * meanB;

          const numerator =
            (2 * meanA * meanB + c1) *
            (2 * covariance + c2);

          const denominator =
            (meanA ** 2 + meanB ** 2 + c1) *
            (varianceA + varianceB + c2);

          weightedScore +=
            (numerator / denominator) * count;

          totalSamples += count;
        }
      }
    }

    return Math.max(
      -1,
      Math.min(1, weightedScore / totalSamples),
    );
  }
}


