import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { MediaProcessingService } from './media-processing.service.js';

async function createPhoto() {
  return sharp({
    create: {
      width: 1920,
      height: 1280,
      channels: 3,
      background: '#789060',
    },
  })
    .jpeg({ quality: 95 })
    .toBuffer();
}

describe('Media processor hardening', () => {
  it('preserves partially transparent pixels', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 640,
        height: 480,
        channels: 4,
        background: {
          r: 120,
          g: 80,
          b: 200,
          alpha: 0.5,
        },
      },
    })
      .png()
      .toBuffer();

    const result = await service.process(input, 'PROPERTY');

    const metadata = await sharp(result.buffer).metadata();

    expect(metadata.hasAlpha).toBe(true);
    expect(result.lossless).toBe(true);

    const before = await sharp(input)
      .ensureAlpha()
      .raw()
      .toBuffer();

    const after = await sharp(result.buffer)
      .ensureAlpha()
      .raw()
      .toBuffer();

    expect(after.equals(before)).toBe(true);
  });

  it('handles fully transparent images', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 4,
        background: {
          r: 255,
          g: 0,
          b: 0,
          alpha: 0,
        },
      },
    })
      .png()
      .toBuffer();

    const result = await service.process(input, 'PROPERTY');

    const pixels = await sharp(result.buffer)
      .ensureAlpha()
      .raw()
      .toBuffer();

    for (let i = 3; i < pixels.length; i += 4) {
      expect(pixels[i]).toBe(0);
    }
  });

  it('rejects truncated JPEG data', async () => {
    const service = new MediaProcessingService();
    const input = await createPhoto();

    const truncated = input.subarray(
      0,
      Math.floor(input.length / 2),
    );

    await expect(
      service.process(truncated, 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects unsupported GIF images', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 3,
        background: '#ffffff',
      },
    })
      .gif()
      .toBuffer();

    await expect(
      service.process(input, 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects animated WebP images', async () => {
    const service = new MediaProcessingService();

    const frames = Buffer.alloc(64 * 128 * 3);

    frames.fill(50, 0, 64 * 64 * 3);
    frames.fill(200, 64 * 64 * 3);

    const input = await sharp(frames, {
      raw: {
        width: 64,
        height: 128,
        channels: 3,
        pageHeight: 64,
      },
    })
      .webp({ delay: [100, 100], loop: 0 })
      .toBuffer();

    const metadata = await sharp(input).metadata();

    expect(metadata.pages).toBe(2);

    await expect(
      service.process(input, 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects excessive decoded resolution', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 7000,
        height: 7000,
        channels: 3,
        background: '#ffffff',
      },
    })
      .jpeg()
      .toBuffer();

    await expect(
      service.process(input, 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  }, 30000);

  it('handles 100 simultaneous processing requests', async () => {
    const service = new MediaProcessingService();
    const input = await createPhoto();

    const baseline = process.memoryUsage().rss;
    let peak = baseline;

    const sampler = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 10);

    const started = performance.now();

    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () =>
        service.process(input, 'PROPERTY'),
      ),
    ).finally(() => clearInterval(sampler));

    peak = Math.max(peak, process.memoryUsage().rss);

    const completed = results.filter(
      result => result.status === 'fulfilled',
    );

    const rejected = results.filter(
      result => result.status === 'rejected',
    );

    const unexpected = rejected.filter(
      result => result.reason?.status !== 503,
    );

    console.log(JSON.stringify({
      benchmark: '100 concurrent requests',
      totalRequests: results.length,
      completed: completed.length,
      controlledRejections: rejected.length,
      unexpectedFailures: unexpected.length,
      durationMs: Math.round(performance.now() - started),
      baselineMiB: Math.round(baseline / 1048576),
      sampledPeakMiB: Math.round(peak / 1048576),
      additionalMiB: Math.round((peak - baseline) / 1048576),
    }, null, 2));

    expect(completed.length).toBe(5);
    expect(rejected.length).toBe(95);
    expect(unexpected.length).toBe(0);

    // Verify that the processor recovers after overload.
    const recovery = await service.process(input, 'PROPERTY');

    expect(recovery.mimeType).toBe('image/webp');
  }, 60000);

  it('compares processor overhead against standard Sharp', async () => {
    const service = new MediaProcessingService();
    const input = await createPhoto();

    const iterations = 5;
    const sharpTimes: number[] = [];
    const processorTimes: number[] = [];

    const standard = () =>
      sharp(input)
        .autoOrient()
        .resize({
          width: 1920,
          height: 1920,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .toColourspace('srgb')
        .webp({ quality: 92, effort: 4 })
        .toBuffer();

    // Warm up both processing paths.
    await standard();
    await service.process(input, 'PROPERTY');

    let standardBytes = 0;
    let processorBytes = 0;

    for (let i = 0; i < iterations; i++) {
      const sharpStart = performance.now();

      const standardResult = await standard();

      sharpTimes.push(performance.now() - sharpStart);
      standardBytes = standardResult.length;

      const processorStart = performance.now();

      const result = await service.process(input, 'PROPERTY');

      processorTimes.push(performance.now() - processorStart);
      processorBytes = result.fileSize;

      expect(result.similarity)
        .toBeGreaterThanOrEqual(result.qualityThreshold);
    }

    const average = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) /
      values.length;

    const sharpAverage = average(sharpTimes);
    const processorAverage = average(processorTimes);

    console.log(JSON.stringify({
      benchmark: 'Sharp versus quality-aware processor',
      iterations,
      sharpAverageMs: Math.round(sharpAverage),
      processorAverageMs: Math.round(processorAverage),
      additionalOverheadMs: Math.round(
        processorAverage - sharpAverage,
      ),
      standardOutputBytes: standardBytes,
      processorOutputBytes: processorBytes,
    }, null, 2));

    expect(processorBytes).toBeGreaterThan(0);
  }, 60000);
});
