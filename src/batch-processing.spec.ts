import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import {
  ImageProcessor,
  InvalidImageError,
} from './index.js';

async function image(width = 640, height = 480) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#789060',
    },
  }).jpeg().toBuffer();
}

describe('Batch processing', () => {
  it('processes multiple images', async () => {
    const processor = new ImageProcessor();

    const result = await processor.processBatch([
      await image(),
      await image(),
      await image(),
    ]);

    expect(result.total).toBe(3);
    expect(result.completed).toBe(3);
    expect(result.failed).toBe(0);
  });

  it('preserves input order', async () => {
    const processor = new ImageProcessor({
      concurrency: 2,
    });

    const result = await processor.processBatch([
      await image(320, 240),
      await image(640, 480),
      await image(800, 600),
    ]);

    expect(result.items.map(item => item.index))
      .toEqual([0, 1, 2]);

    expect(result.items.map(item =>
      item.status === 'fulfilled'
        ? item.result.width
        : null,
    )).toEqual([320, 640, 800]);
  });

  it('isolates corrupted images', async () => {
    const result = await new ImageProcessor().processBatch([
      await image(),
      Buffer.from('invalid'),
      await image(),
    ]);

    expect(result.completed).toBe(2);
    expect(result.failed).toBe(1);

    expect(result.items[1]).toMatchObject({
      index: 1,
      status: 'rejected',
      error: {
        code: 'INVALID_IMAGE',
      },
    });
  });

  it('supports empty batches', async () => {
    const result = await new ImageProcessor().processBatch([]);

    expect(result.total).toBe(0);
    expect(result.completed).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.reductionPercent).toBe(0);
    expect(result.items).toEqual([]);
  });

  it('applies custom options to every image', async () => {
    const result = await new ImageProcessor().processBatch(
      [await image(), await image()],
      {
        maxDimension: 320,
        preset: 'ultra',
      },
    );

    for (const item of result.items) {
      expect(item.status).toBe('fulfilled');

      if (item.status === 'fulfilled') {
        expect(item.result.width).toBe(320);
        expect(item.result.qualityThreshold).toBe(0.97);
      }
    }
  });

  it('supports archival mode', async () => {
    const result = await new ImageProcessor().processBatch(
      [await image()],
      { preset: 'archival' },
    );

    expect(result.items[0]).toMatchObject({
      status: 'fulfilled',
      result: {
        lossless: true,
        similarity: 1,
      },
    });
  });

  it('calculates aggregate metrics', async () => {
    const result = await new ImageProcessor().processBatch([
      await image(),
      await image(),
    ]);

    expect(result.bytesSaved).toBe(
      result.originalSize - result.fileSize,
    );

    expect(result.reductionPercent).toBe(
      Math.round(
        result.bytesSaved / result.originalSize * 10000,
      ) / 100,
    );
  });

  it('rejects oversized batches', async () => {
    const input = await image();

    await expect(
      new ImageProcessor().processBatch(
        Array(101).fill(input),
      ),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('enforces the batch input byte limit', async () => {
    const input = Buffer.alloc(15 * 1024 * 1024);

    await expect(
      new ImageProcessor().processBatch(
        Array(9).fill(input),
      ),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('rejects invalid batch containers', async () => {
    await expect(
      new ImageProcessor().processBatch(null as never),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('rejects invalid batch options', async () => {
    await expect(
      new ImageProcessor().processBatch(
        [await image()],
        { quality: 200 },
      ),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('handles batches where every image fails', async () => {
    const result = await new ImageProcessor().processBatch([
      Buffer.alloc(0),
      Buffer.from('invalid'),
    ]);

    expect(result.completed).toBe(0);
    expect(result.failed).toBe(2);
    expect(result.reductionPercent).toBe(0);
  });

  it('processes batches without flooding the queue', async () => {
    const processor = new ImageProcessor({
      concurrency: 2,
      maxQueueSize: 0,
    });

    const inputs = [];

    for (let i = 0; i < 20; i++) {
      inputs.push(await image(320 + i, 240));
    }

    const result = await processor.processBatch(inputs);

    expect(result.completed).toBe(20);
    expect(result.failed).toBe(0);

    expect(processor.getQueueStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });
  });
});
