![ByteLens Processor](assets/brand/readme-banner.svg)

# ByteLens Processor

**Smaller images. Measured quality.**

Quality-aware image optimization for Node.js, built on Sharp.

ByteLens Processor automatically evaluates compressed images against
configurable structural similarity thresholds.

## Features

- Adaptive WebP compression
- Automatic lossless fallback
- Five quality presets
- Structural similarity assessment
- Transparency preservation
- EXIF orientation correction
- Metadata removal
- Bounded concurrency
- Batch processing
- TypeScript support

## Requirements

- Node.js 24+
- ESM-compatible project

## Installation

Public npm distribution is pending.

## Quick start

    import { ImageProcessor } from 'bytelens-processor';
    import { readFile, writeFile } from 'node:fs/promises';

    const processor = new ImageProcessor({
      concurrency: 2,
    });

    const input = await readFile('photo.jpg');

    const result = await processor.process(input, {
      preset: 'premium',
      maxDimension: 1920,
      targetBytes: 350 * 1024,
    });

    await writeFile('photo.webp', result.buffer);

    console.log(result.reductionPercent);
    console.log(result.similarity);

## Quality presets

| Preset | Initial quality | Minimum similarity |
|---|---:|---:|
| Archival | 100 | 1.000 |
| Ultra | 95 | 0.970 |
| Premium | 92 | 0.965 |
| Balanced | 85 | 0.950 |
| Compact | 80 | 0.940 |

## Batch processing

    const result = await processor.processBatch(images, {
      preset: 'premium',
    });

    console.log(result.completed);
    console.log(result.failed);

## Preliminary benchmark

Single photograph, Windows, maximum dimension 1920px.

| Metric | Standard Sharp | ByteLens Processor |
|---|---:|---:|
| Original size | 5191.32 KiB | 5191.32 KiB |
| Output size | 172.14 KiB | 127.93 KiB |
| Encoding quality | 92 | 90 |
| Similarity | 0.96909 | 0.96672 |
| Processing time | 266.72 ms | 533.43 ms |

ByteLens Processor reduced the original file size by 97.54%.

The output was 25.68% smaller than the tested Sharp
configuration, with additional processing overhead.

Sharp at quality 90 may produce comparable compression.

These results are preliminary and are not a general
performance guarantee.

## Limitations

- Experimental v0.1.0 release.
- WebP output only.
- Custom blockwise RGB SSIM assessment.
- Similarity is measured against normalized pixels.
- Similarity does not guarantee imperceptible quality loss.
- Archival mode does not preserve original metadata,
  resolution or bit depth in all cases.
- Output size targets are best-effort.
- Lossless fallback can increase file size.
- Queue limits apply per processor instance.
- Batch processing retains buffers in memory.
- Broader real-world validation is pending.

## Development

    npm ci
    npm run build
    npm run typecheck
    npm test
    npm run lint

## Licence

MIT License.

Copyright (c) 2026 Bobby Oratile Chepi.

See [LICENSE](LICENSE) for details.
