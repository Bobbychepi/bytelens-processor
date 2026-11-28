import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import {
  ImageProcessor,
  MediaQualityService,
} from './index.js';

async function createImage() {
  return sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: '#789060',
    },
  }).jpeg({ quality: 95 }).toBuffer();
}

describe('Compression optimization', () => {
  it('matches decoded and encoded quality assessments', async () => {
    const input = await createImage();

    const reference = await sharp(input)
      .toColourspace('srgb')
      .png()
      .toBuffer();

    const raw = await sharp(reference)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const candidate = await sharp(reference)
      .webp({ quality: 90 })
      .toBuffer();

    const service = new MediaQualityService();

    const original = await service.compare(
      reference,
      candidate,
      0.965,
    );

    const optimized = await service.compareDecoded(
      raw,
      candidate,
      0.965,
    );

    expect(optimized).toEqual(original);
  });

  it('preserves the quality threshold', async () => {
    const result = await new ImageProcessor().process(
      await createImage(),
      { preset: 'premium' },
    );

    expect(result.qualityThreshold).toBe(0.965);
    expect(result.similarity).toBeGreaterThanOrEqual(0.965);
    expect(result.quality).toBeGreaterThanOrEqual(85);
  });

  it('does not increase output size through adaptation', async () => {
    const input = await createImage();
    const processor = new ImageProcessor();

    const fixed = await processor.process(input, {
      preset: 'premium',
      adaptiveCompression: false,
    });

    const adaptive = await processor.process(input, {
      preset: 'premium',
      adaptiveCompression: true,
    });

    expect(adaptive.fileSize).toBeLessThanOrEqual(
      fixed.fileSize,
    );
  });

  it('preserves explicitly disabled adaptation', async () => {
    const result = await new ImageProcessor().process(
      await createImage(),
      {
        preset: 'premium',
        adaptiveCompression: false,
      },
    );

    expect(result.quality).toBe(92);
  });

  it('preserves archival normalized pixels', async () => {
    const input = await createImage();

    const result = await new ImageProcessor().process(
      input,
      { preset: 'archival' },
    );

    const before = await sharp(input)
      .toColourspace('srgb')
      .raw()
      .toBuffer();

    const after = await sharp(result.buffer)
      .raw()
      .toBuffer();

    expect(after.equals(before)).toBe(true);
    expect(result.lossless).toBe(true);
    expect(result.similarity).toBe(1);
  });

  it('rejects malformed decoded pixel buffers', async () => {
    const service = new MediaQualityService();

    await expect(
      service.compareDecoded(
        {
          data: Buffer.alloc(10),
          info: {
            width: 100,
            height: 100,
            channels: 3,
          },
        },
        await createImage(),
        0.965,
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_IMAGE',
    });
  });
});
