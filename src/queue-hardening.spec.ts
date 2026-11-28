import { describe, expect, it } from 'vitest';

import {
  MediaProcessingQueue,
  InvalidImageError,
  ProcessorBusyError,
} from './index.js';

describe('Queue hardening', () => {
  it.each([
    0,
    -1,
    5,
    1.5,
    NaN,
    Infinity,
  ])('rejects invalid concurrency: %s', value => {
    expect(() =>
      new MediaProcessingQueue(value),
    ).toThrow(InvalidImageError);
  });

  it.each([
    0,
    -1,
    NaN,
    Infinity,
    1.5,
    15 * 1024 * 1024 + 1,
  ])('rejects invalid job sizes: %s', async bytes => {
    const queue = new MediaProcessingQueue();

    await expect(
      queue.acquire(bytes),
    ).rejects.toBeInstanceOf(InvalidImageError);

    expect(queue.getStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });
  });

  it('rejects invalid queue limits', () => {
    expect(() =>
      new MediaProcessingQueue(1, -1),
    ).toThrow(InvalidImageError);

    expect(() =>
      new MediaProcessingQueue(1, 101),
    ).toThrow(InvalidImageError);

    expect(() =>
      new MediaProcessingQueue(1, 4, -1),
    ).toThrow(InvalidImageError);

    expect(() =>
      new MediaProcessingQueue(1, 4, 1024, 0),
    ).toThrow(InvalidImageError);
  });

  it('supports disabling the waiting queue', async () => {
    const queue = new MediaProcessingQueue(1, 0);

    const release = await queue.acquire(1024);

    try {
      await expect(
        queue.acquire(1024),
      ).rejects.toBeInstanceOf(ProcessorBusyError);
    } finally {
      release();
    }

    expect(queue.getStats().active).toBe(0);
  });

  it('recovers capacity after rejected jobs', async () => {
    const queue = new MediaProcessingQueue(1, 0);

    const release = await queue.acquire(1024);

    await expect(
      queue.acquire(1024),
    ).rejects.toBeInstanceOf(ProcessorBusyError);

    release();

    const nextRelease = await queue.acquire(1024);
    nextRelease();

    expect(queue.getStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });
  });
});
