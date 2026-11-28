import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { MediaQualityService } from './media-quality.service.js';
import { getMediaPolicy } from './media-policy.js';

async function createImage(
  colour = '#789060',
  width = 256,
  height = 256,
) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: colour,
    },
  })
    .png()
    .toBuffer();
}

describe('MediaQualityService', () => {
  it('scores identical images as 1', async () => {
    const service = new MediaQualityService();
    const image = await createImage();

    const result = await service.compare(image, image);

    expect(result.ssim).toBe(1);
    expect(result.identicalPixels).toBe(true);
    expect(result.passed).toBe(true);
  });

  it('confirms lossless WebP pixel preservation', async () => {
    const service = new MediaQualityService();
    const input = await createImage();

    const webp = await sharp(input)
      .webp({ lossless: true })
      .toBuffer();

    const result = await service.compare(
      input,
      webp,
      1,
    );

    expect(result.identicalPixels).toBe(true);
    expect(result.ssim).toBe(1);
    expect(result.passed).toBe(true);
  });

  it('accepts a visually similar image', async () => {
    const service = new MediaQualityService();

    const input = await createImage('#789060');
    const candidate = await createImage('#799161');

    const result = await service.compare(
      input,
      candidate,
      0.98,
    );

    expect(result.ssim).toBeGreaterThan(0.98);
    expect(result.passed).toBe(true);
  });

  it('rejects a significantly different image', async () => {
    const service = new MediaQualityService();

    const input = await createImage('#ffffff');
    const candidate = await createImage('#000000');

    const result = await service.compare(
      input,
      candidate,
      0.98,
    );

    expect(result.ssim).toBeLessThan(0.98);
    expect(result.passed).toBe(false);
  });

  it('detects substantial colour changes', async () => {
    const service = new MediaQualityService();

    const input = await createImage('#ff0000');
    const candidate = await createImage('#00ff00');

    const result = await service.compare(
      input,
      candidate,
    );

    expect(result.passed).toBe(false);
  });

  it('rejects mismatched image dimensions', async () => {
    const service = new MediaQualityService();

    const input = await createImage('#ffffff', 256, 256);
    const candidate = await createImage('#ffffff', 128, 128);

    await expect(
      service.compare(input, candidate),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects invalid thresholds', async () => {
    const service = new MediaQualityService();
    const input = await createImage();

    await expect(
      service.compare(input, input, 1.5),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects empty images', async () => {
    const service = new MediaQualityService();

    await expect(
      service.compare(Buffer.alloc(0), Buffer.alloc(0)),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('enforces premium property image quality', () => {
    const policy = getMediaPolicy('PROPERTY');

    expect(policy.quality).toBe(92);
    expect(policy.minQuality).toBe(85);
  });

  it('retains lossless identity document settings', () => {
    const policy = getMediaPolicy('IDENTITY_DOCUMENT');

    expect(policy.lossless).toBe(true);
    expect(policy.quality).toBe(100);
    expect(policy.adaptiveCompression).toBe(false);
  });
});
