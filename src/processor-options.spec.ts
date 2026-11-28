import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  ImageProcessor,
  resolveProcessOptions,
  resolveProcessorOptions,
} from './index.js';

async function image() {
  return sharp({
    create: {
      width: 1200,
      height: 800,
      channels: 3,
      background: '#789060',
    },
  }).jpeg().toBuffer();
}

describe('Configurable public API', () => {
  it('provides safe default settings', () => {
    const options = resolveProcessOptions();

    expect(options.quality).toBe(92);
    expect(options.maxDimension).toBe(1920);
    expect(options.minSimilarity).toBe(0.965);
    expect(options.stripMetadata).toBe(true);
  });

  it('processes images using default options', async () => {
    const processor = new ImageProcessor();
    const result = await processor.process(await image());

    expect(result.category).toBe('CUSTOM');
    expect(result.mimeType).toBe('image/webp');
  });

  it.each([
    ['ultra', 95, 0.97],
    ['premium', 92, 0.965],
    ['balanced', 85, 0.95],
    ['compact', 80, 0.94],
  ] as const)(
    'supports the %s preset',
    async (preset, quality, threshold) => {
      const options = resolveProcessOptions({ preset });

      expect(options.quality).toBe(quality);

      const result = await new ImageProcessor().process(
        await image(),
        { preset },
      );

      expect(result.qualityThreshold).toBe(threshold);
      expect(result.similarity)
        .toBeGreaterThanOrEqual(threshold);
    },
  );

  it('supports lossless archival processing', async () => {
    const result = await new ImageProcessor().process(
      await image(),
      { preset: 'archival' },
    );

    expect(result.lossless).toBe(true);
    expect(result.similarity).toBe(1);
    expect(result.quality).toBe(100);
  });

  it('supports custom dimensions and quality', async () => {
    const result = await new ImageProcessor().process(
      await image(),
      {
        maxDimension: 600,
        quality: 95,
        minQuality: 90,
        minSimilarity: 0.98,
        targetBytes: 50000,
      },
    );

    expect(result.width).toBe(600);
    expect(result.height).toBe(400);
    expect(result.qualityThreshold).toBe(0.98);
  });

  it('allows storage targets to be disabled', async () => {
    const result = await new ImageProcessor().process(
      await image(),
      { targetBytes: null },
    );

    expect(result.targetMet).toBeNull();
  });

  it('rejects excessive dimensions', () => {
    expect(() => resolveProcessOptions({
      maxDimension: 10000,
    })).toThrow();
  });

  it('rejects invalid quality settings', () => {
    expect(() => resolveProcessOptions({
      quality: 101,
    })).toThrow();

    expect(() => resolveProcessOptions({
      quality: 80,
      minQuality: 90,
    })).toThrow();
  });

  it('rejects invalid similarity thresholds', () => {
    expect(() => resolveProcessOptions({
      minSimilarity: 0.5,
    })).toThrow();
  });

  it('protects archival settings', () => {
    expect(() => resolveProcessOptions({
      preset: 'archival',
      quality: 80,
    })).toThrow();
  });

  it('enforces input limits', async () => {
    await expect(
      new ImageProcessor().process(
        await image(),
        { maxInputBytes: 100 },
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('validates queue configuration', () => {
    expect(() => resolveProcessorOptions({
      concurrency: 0,
    })).toThrow();

    expect(() => resolveProcessorOptions({
      concurrency: 100,
    })).toThrow();
  });

  it('supports configurable concurrency', async () => {
    const processor = new ImageProcessor({
      concurrency: 2,
      maxQueueSize: 0,
    });

    const input = await image();

    const results = await Promise.allSettled([
      processor.process(input),
      processor.process(input),
      processor.process(input),
    ]);

    expect(results.filter(
      result => result.status === 'fulfilled',
    )).toHaveLength(2);

    expect(results[2]).toMatchObject({
      status: 'rejected',
      reason: { status: 503 },
    });

    expect(processor.getQueueStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });
  });

  it('preserves legacy category compatibility', async () => {
    const result = await new ImageProcessor().process(
      await image(),
      'PROPERTY',
    );

    expect(result.category).toBe('PROPERTY');
    expect(result.qualityThreshold).toBe(0.965);
  });
});
