import { describe, expect, it } from 'vitest';
import { MediaProcessingQueue } from './media-processing-queue.js';

describe('MediaProcessingQueue', () => {
  it('queues jobs and processes them in FIFO order', async () => {
    const queue = new MediaProcessingQueue();
    const first = await queue.acquire(100);

    const second = queue.acquire(200);
    const third = queue.acquire(300);

    expect(queue.getStats()).toEqual({
      active: 1,
      waiting: 2,
      waitingBytes: 500,
    });

    first();

    const releaseSecond = await second;

    expect(queue.getStats().waiting).toBe(1);

    releaseSecond();

    const releaseThird = await third;
    releaseThird();

    expect(queue.getStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });
  });

  it('rejects requests beyond the waiting limit', async () => {
    const queue = new MediaProcessingQueue(1, 1);
    const first = await queue.acquire(100);
    const second = queue.acquire(100);

    await expect(
      queue.acquire(100),
    ).rejects.toMatchObject({ status: 503 });

    first();
    (await second)();
  });

  it('enforces the waiting byte budget', async () => {
    const queue = new MediaProcessingQueue(1, 4, 1000);
    const first = await queue.acquire(100);
    const second = queue.acquire(800);

    await expect(
      queue.acquire(300),
    ).rejects.toMatchObject({ status: 503 });

    first();
    (await second)();
  });

  it('removes timed-out jobs from the queue', async () => {
    const queue = new MediaProcessingQueue(1, 4, 1000, 20);
    const first = await queue.acquire(100);

    await expect(
      queue.acquire(200),
    ).rejects.toMatchObject({ status: 503 });

    expect(queue.getStats().waiting).toBe(0);
    expect(queue.getStats().waitingBytes).toBe(0);

    first();
  });

  it('prevents duplicate release from corrupting capacity', async () => {
    const queue = new MediaProcessingQueue();
    const release = await queue.acquire(100);

    release();
    release();

    expect(queue.getStats().active).toBe(0);
  });
});
