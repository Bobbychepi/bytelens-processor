import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import {
  ImageProcessor,
  InvalidImageError,
  resolveProcessorOptions,
  resolveProcessOptions,
} from './index.js';

async function image() {
  return sharp({
    create: {
      width: 640,
      height: 480,
      channels: 3,
      background: '#789060',
    },
  }).jpeg().toBuffer();
}

describe('Runtime validation', () => {
  it.each([
    null,
    [[]],
    'invalid',
    123,
    true,
  ])('rejects malformed constructor options: %j', value => {
    expect(() =>
      new ImageProcessor(value as never),
    ).toThrow(InvalidImageError);
  });

  it.each([
    null,
    [[]],
    123,
    true,
  ])('rejects malformed processing options: %j', async value => {
    const processor = new ImageProcessor();

    await expect(
      processor.process(await image(), value as never),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it.each([
    'UNKNOWN',
    'constructor',
    'toString',
    '__proto__',
  ])('rejects invalid media categories: %s', async category => {
    await expect(
      new ImageProcessor().process(
        await image(),
        category as never,
      ),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it.each([
    NaN,
    Infinity,
    -1,
    1.5,
    '2',
    null,
  ])('rejects invalid concurrency: %j', value => {
    expect(() =>
      resolveProcessorOptions({
        concurrency: value as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it.each([
    NaN,
    Infinity,
    -1,
    1.5,
    '1920',
    null,
  ])('rejects invalid dimensions: %j', value => {
    expect(() =>
      resolveProcessOptions({
        maxDimension: value as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it('rejects misspelled processing options', () => {
    expect(() =>
      resolveProcessOptions({
        maxDimention: 1920,
      } as never),
    ).toThrow(InvalidImageError);
  });

  it('rejects misspelled constructor options', () => {
    expect(() =>
      resolveProcessorOptions({
        concurency: 2,
      } as never),
    ).toThrow(InvalidImageError);
  });

  it('rejects non-buffer input', async () => {
    await expect(
      new ImageProcessor().process(
        'invalid' as never,
      ),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('does not corrupt queue state after invalid input', async () => {
    const processor = new ImageProcessor();

    await expect(
      processor.process(Buffer.alloc(0)),
    ).rejects.toBeInstanceOf(InvalidImageError);

    expect(processor.getQueueStats()).toEqual({
      active: 0,
      waiting: 0,
      waitingBytes: 0,
    });

    await expect(
      processor.process(await image()),
    ).resolves.toBeDefined();
  });
});


describe('Additional configuration safeguards', () => {
  it('allows omitted constructor options', () => {
    expect(() => new ImageProcessor()).not.toThrow();
    expect(() => new ImageProcessor(undefined)).not.toThrow();
  });

  it('allows null storage targets', () => {
    expect(resolveProcessOptions({
      targetBytes: null,
    }).targetBytes).toBeNull();
  });

  it('rejects inherited configuration objects', () => {
    const options = Object.create({
      maxDimension: 10000,
    });

    expect(() =>
      resolveProcessOptions(options),
    ).toThrow(InvalidImageError);
  });

  it('rejects configuration getters', () => {
    const options = {
      get maxDimension(): never {
        throw new Error('Getter must not execute');
      },
    };

    expect(() =>
      resolveProcessOptions(options),
    ).toThrow(InvalidImageError);
  });

  it('rejects null quality settings', () => {
    expect(() =>
      resolveProcessOptions({
        quality: null as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it('rejects null preset settings', () => {
    expect(() =>
      resolveProcessOptions({
        preset: null as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it('rejects null similarity settings', () => {
    expect(() =>
      resolveProcessOptions({
        minSimilarity: null as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it('rejects null queue limits', () => {
    expect(() =>
      resolveProcessorOptions({
        maxQueueSize: null as never,
      }),
    ).toThrow(InvalidImageError);
  });

  it('rejects prototype keys in JSON options', () => {
    const options = JSON.parse(
      '{"__proto__":{"maxDimension":10000}}',
    );

    expect(() =>
      resolveProcessOptions(options),
    ).toThrow(InvalidImageError);
  });

  it('protects exported policy settings', async () => {
    const { MEDIA_POLICIES, getMediaPolicy } =
      await import('./index.js');

    expect(Object.isFrozen(MEDIA_POLICIES)).toBe(true);

    expect(
      Object.isFrozen(MEDIA_POLICIES.PROPERTY),
    ).toBe(true);

    expect(() =>
      getMediaPolicy('__proto__' as never),
    ).toThrow(InvalidImageError);
  });

  it('protects exported quality presets', async () => {
    const { MEDIA_QUALITY_PRESETS, getQualityPreset } =
      await import('./index.js');

    expect(
      Object.isFrozen(MEDIA_QUALITY_PRESETS),
    ).toBe(true);

    expect(
      Object.isFrozen(MEDIA_QUALITY_PRESETS.PREMIUM),
    ).toBe(true);

    expect(() =>
      getQualityPreset('constructor' as never),
    ).toThrow(InvalidImageError);
  });
});

