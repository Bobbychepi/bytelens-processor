import { ProcessorBusyError, InvalidImageError } from './errors.js';
interface WaitingJob {
  bytes: number;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class MediaProcessingQueue {
  private active = 0;
  private waitingBytes = 0;
  private readonly waiting: WaitingJob[] = [];

  constructor(
    private readonly concurrency = 1,
    private readonly maxWaiting = 4,
    private readonly maxWaitingBytes = 40 * 1024 * 1024,
    private readonly timeoutMs = 30_000,
  ) {
    const settings = [
      ['concurrency', concurrency, 1, 4],
      ['maxWaiting', maxWaiting, 0, 100],
      ['maxWaitingBytes', maxWaitingBytes, 0, 128 * 1024 * 1024],
      ['timeoutMs', timeoutMs, 1, 120000],
    ] as const;

    for (const [name, value, min, max] of settings) {
      if (
        !Number.isSafeInteger(value) ||
        value < min ||
        value > max
      ) {
        throw new InvalidImageError(
          `${name} must be an integer between ${min} and ${max}.`,
        );
      }
    }
  }

  acquire(bytes: number): Promise<() => void> {
    if (
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      bytes > 15 * 1024 * 1024
    ) {
      return Promise.reject(
        new InvalidImageError(
          'Invalid processing job size.',
        ),
      );
    }

    if (this.active < this.concurrency) {
      this.active++;
      return Promise.resolve(this.createRelease());
    }

    if (
      this.waiting.length >= this.maxWaiting ||
      this.waitingBytes + bytes > this.maxWaitingBytes
    ) {
      return Promise.reject(
        new ProcessorBusyError(
          'Image processing is busy. Please try again.',
        ),
      );
    }

    return new Promise((resolve, reject) => {
      const job: WaitingJob = {
        bytes,
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = this.waiting.indexOf(job);

          if (index === -1) return;

          this.waiting.splice(index, 1);
          this.waitingBytes -= job.bytes;

          reject(
            new ProcessorBusyError(
              'Image processing wait timed out. Please try again.',
            ),
          );
        }, this.timeoutMs),
      };

      this.waiting.push(job);
      this.waitingBytes += bytes;
    });
  }

  private createRelease(): () => void {
    let released = false;

    return () => {
      if (released) return;

      released = true;
      this.active--;

      const next = this.waiting.shift();

      if (!next) return;

      clearTimeout(next.timer);

      this.waitingBytes -= next.bytes;
      this.active++;

      next.resolve(this.createRelease());
    };
  }

  getStats() {
    return {
      active: this.active,
      waiting: this.waiting.length,
      waitingBytes: this.waitingBytes,
    };
  }
}


