import { vi } from 'vitest';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { MediaProcessingService } from './media-processing.service.js';
import { getMediaPolicy } from './media-policy.js';

async function createImage(
  width = 1200,
  height = 800,
) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#789060',
    },
  })
    .jpeg({ quality: 95 })
    .toBuffer();
}

async function createDetailedImage() {
  const width = 1920;
  const height = 1280;
  const pixels = Buffer.alloc(width * height * 3);

  let seed = 123456789;

  for (let i = 0; i < pixels.length; i++) {
    seed = (
      Math.imul(seed, 1664525) + 1013904223
    ) >>> 0;

    pixels[i] = seed >>> 24;
  }

  return sharp(pixels, {
    raw: {
      width,
      height,
      channels: 3,
    },
  })
    .png()
    .toBuffer();
}

vi.setConfig({ testTimeout: 30000 });

describe('MediaProcessingService', () => {
  it('converts property images to valid WebP', async () => {
    const service = new MediaProcessingService();
    const input = await createImage();

    const result = await service.process(
      input,
      'PROPERTY',
    );

    const metadata = await sharp(result.buffer).metadata();

    expect(metadata.format).toBe('webp');
    expect(result.mimeType).toBe('image/webp');
    expect(result.extension).toBe('webp');
  });

  it('limits property images to 1920 pixels', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(4000, 3000);

    const result = await service.process(
      input,
      'PROPERTY',
    );

    expect(result.width).toBe(1920);
    expect(result.height).toBe(1440);
  });

  it('does not upscale small images', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(320, 240);

    const result = await service.process(
      input,
      'PROPERTY',
    );

    expect(result.width).toBe(320);
    expect(result.height).toBe(240);
  });

  it('generates compact property thumbnails', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(1920, 1280);

    const result = await service.process(
      input,
      'PROPERTY_THUMBNAIL',
    );

    expect(result.width).toBe(480);
    expect(result.height).toBe(320);
    expect(result.fileSize).toBeLessThanOrEqual(
      50 * 1024,
    );
  });

  it('limits profile pictures to 512 pixels', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(1600, 1600);

    const result = await service.process(
      input,
      'PROFILE',
    );

    expect(result.width).toBe(512);
    expect(result.height).toBe(512);
  });

  it('corrects orientation and strips EXIF', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 1200,
        height: 800,
        channels: 3,
        background: '#ffffff',
      },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const result = await service.process(
      input,
      'PROPERTY',
    );

    const metadata = await sharp(result.buffer).metadata();

    expect(result.width).toBe(800);
    expect(result.height).toBe(1200);
    expect(metadata.exif).toBeUndefined();
  });

  it('protects difficult images without crossing the quality floor', async () => {
    const service = new MediaProcessingService();
    const input = await createDetailedImage();
    const policy = getMediaPolicy('PROPERTY');

    const result = await service.process(
      input,
      'PROPERTY',
    );

    expect(result.quality).toBeLessThanOrEqual(100);
    expect(result.similarity).toBeGreaterThanOrEqual(
      result.qualityThreshold,
    );
    expect(result.quality).toBeGreaterThanOrEqual(
      policy.minQuality,
    );

    expect(result.targetMet).toBe(
      result.fileSize <= policy.targetBytes!,
    );
  });

  it('preserves identity document quality policy', async () => {
    const service = new MediaProcessingService();
    const input = await createImage();

    const result = await service.process(
      input,
      'IDENTITY_DOCUMENT',
    );

    expect(result.quality).toBe(100);
    expect(result.sensitive).toBe(true);
    expect(result.targetMet).toBeNull();

    const before = await sharp(input).raw().toBuffer();
    const after = await sharp(result.buffer).raw().toBuffer();

    expect(after.equals(before)).toBe(true);
  });

  it('does not adaptively compress identity selfies', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(2000, 3000);

    const result = await service.process(
      input,
      'IDENTITY_SELFIE',
    );

    expect(result.quality).toBeGreaterThanOrEqual(95);
    expect(result.height).toBe(1600);
    expect(result.sensitive).toBe(true);
    expect(result.targetMet).toBeNull();
  });

  it('calculates compression metrics accurately', async () => {
    const service = new MediaProcessingService();
    const input = await createImage();

    const result = await service.process(
      input,
      'PROPERTY',
    );

    expect(result.originalSize).toBe(input.length);
    expect(result.fileSize).toBe(result.buffer.length);

    expect(result.bytesSaved).toBe(
      input.length - result.buffer.length,
    );

    expect(result.reductionPercent).toBe(
      Math.round(
        (result.bytesSaved / input.length) * 10000,
      ) / 100,
    );
  });

  it('rejects empty images', async () => {
    const service = new MediaProcessingService();

    await expect(
      service.process(Buffer.alloc(0), 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects corrupted images', async () => {
    const service = new MediaProcessingService();

    await expect(
      service.process(Buffer.from('invalid'), 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects oversized uploads', async () => {
    const service = new MediaProcessingService();

    await expect(
      service.process(
        Buffer.alloc(15 * 1024 * 1024 + 1),
        'PROPERTY',
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects unsupported image formats', async () => {
    const service = new MediaProcessingService();

    const input = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 3,
        background: '#ffffff',
      },
    })
      .tiff()
      .toBuffer();

    await expect(
      service.process(input, 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects images exceeding the decoded pixel limit', async () => {
    const service = new MediaProcessingService();
    const input = await createImage(5000, 5000);

    await expect(
      service.process(input, 'IDENTITY_DOCUMENT'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('queues simultaneous processing requests', async () => {
    const service = new MediaProcessingService();
    const input = await createImage();

    const first = service.process(input, 'PROPERTY');

    const second = service.process(input, 'PROPERTY');

    await expect(first).resolves.toBeDefined();
    await expect(second).resolves.toBeDefined();

    await expect(
      service.process(input, 'PROPERTY'),
    ).resolves.toBeDefined();
  });

  it('releases processing capacity after failure', async () => {
    const service = new MediaProcessingService();

    await expect(
      service.process(Buffer.from('invalid'), 'PROPERTY'),
    ).rejects.toMatchObject({ status: 400 });

    const input = await createImage();

    await expect(
      service.process(input, 'PROPERTY'),
    ).resolves.toBeDefined();
  });

  it('reports synthetic compression benchmarks', async () => {
    const service = new MediaProcessingService();

    const input = await createDetailedImage();

    const categories = [
      'PROPERTY',
      'PROPERTY_THUMBNAIL',
      'PROFILE',
      'IDENTITY_DOCUMENT',
      'IDENTITY_SELFIE',
      'CHAT_ATTACHMENT',
      'COMMUNITY',
    ] as const;

    const results = [];

    for (const category of categories) {
      const start = performance.now();

      const result = await service.process(
        input,
        category,
      );

      results.push({
        category,
        inputKB: Math.round(result.originalSize / 1024),
        outputKB: Math.round(result.fileSize / 1024),
        savedPercent: result.reductionPercent,
        quality: result.quality,
        targetMet: result.targetMet,
        similarity: Number(result.similarity.toFixed(5)),
        fallback: result.qualityFallback,
        lossless: result.lossless,
        durationMs: Math.round(performance.now() - start),
      });
    }

    console.table(results);

    expect(results).toHaveLength(7);
  });
});


