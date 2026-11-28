import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';

import {
  ImageProcessor,
  MediaQualityService,
} from './dist/index.js';

const inputFolder = process.argv[2];
const outputFolder = process.argv[3];

const processor = new ImageProcessor({
  concurrency: 1,
});

const qualityService = new MediaQualityService();

const files = (await fs.readdir(inputFolder, {
  withFileTypes: true,
}))
  .filter(file =>
    file.isFile() &&
    /\.(jpg|jpeg|png|webp|heic|heif|avif)$/i.test(file.name),
  );

if (files.length === 0) {
  throw new Error('No benchmark images found.');
}

if (files.length < 20) {
  console.warn(
    `WARNING: Only ${files.length} images available. ` +
    'Results are preliminary.',
  );
}

const rows = [];
const failures = [];

const round = value => Math.round(value * 100) / 100;
const mib = bytes => round(bytes / 1024 / 1024);
const kib = bytes => round(bytes / 1024);

await fs.mkdir(outputFolder, { recursive: true });

for (const [index, file] of files.entries()) {
  console.log(
    `Processing ${index + 1}/${files.length}: ${file.name}`,
  );

  try {
    const input = await fs.readFile(
      path.join(inputFolder, file.name),
    );

    const baseline = process.memoryUsage().rss;
    let peak = baseline;

    const timer = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 10);

    let result;
    let processorMs;

    try {
      const start = performance.now();

      result = await processor.process(input, {
        preset: 'premium',
        maxDimension: 1920,
        targetBytes: 350 * 1024,
      });

      processorMs = performance.now() - start;

      peak = Math.max(peak, process.memoryUsage().rss);
    } finally {
      clearInterval(timer);
    }

    const reference = await sharp(input)
      .autoOrient()
      .resize({
        width: 1920,
        height: 1920,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .png()
      .toBuffer();

    const sharpStart = performance.now();

    const standard = await sharp(input)
      .autoOrient()
      .resize({
        width: 1920,
        height: 1920,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .webp({
        quality: 92,
        effort: 4,
      })
      .toBuffer();

    const sharpMs = performance.now() - sharpStart;

    const standardQuality = await qualityService.compare(
      reference,
      standard,
      result.qualityThreshold,
    );

    const prefix = String(index + 1).padStart(3, '0');

    await fs.writeFile(
      path.join(outputFolder, `${prefix}-reference.png`),
      reference,
    );

    await fs.writeFile(
      path.join(outputFolder, `${prefix}-optimized.webp`),
      result.buffer,
    );

    await fs.writeFile(
      path.join(outputFolder, `${prefix}-sharp.webp`),
      standard,
    );

    rows.push({
      file: file.name,
      prefix,
      originalBytes: input.length,
      optimizedBytes: result.fileSize,
      sharpBytes: standard.length,
      originalKiB: kib(input.length),
      optimizedKiB: kib(result.fileSize),
      sharpKiB: kib(standard.length),
      savedPercent: round(result.reductionPercent),
      similarity: result.similarity,
      sharpSimilarity: standardQuality.ssim,
      threshold: result.qualityThreshold,
      sharpPassed: standardQuality.passed,
      quality: result.quality,
      lossless: result.lossless,
      fallback: result.qualityFallback,
      targetMet: result.targetMet,
      width: result.width,
      height: result.height,
      processorMs: round(processorMs),
      sharpMs: round(sharpMs),
      baselineMiB: mib(baseline),
      sampledPeakMiB: mib(peak),
    });

  } catch (error) {
    failures.push({
      file: file.name,
      message: error instanceof Error
        ? error.message
        : 'Unknown failure',
    });
  }
}

const totalOriginal = rows.reduce(
  (sum, row) => sum + row.originalBytes, 0,
);

const totalOptimized = rows.reduce(
  (sum, row) => sum + row.optimizedBytes, 0,
);

const average = key => rows.length
  ? round(rows.reduce((sum, row) => sum + row[key], 0) / rows.length)
  : null;

const summary = {
  totalImages: files.length,
  completed: rows.length,
  failed: failures.length,
  originalMiB: mib(totalOriginal),
  optimizedMiB: mib(totalOptimized),
  storageReductionPercent: totalOriginal
    ? round((1 - totalOptimized / totalOriginal) * 100)
    : null,
  averageSimilarity: rows.length
    ? rows.reduce((sum, row) => sum + row.similarity, 0) / rows.length
    : null,
  averageProcessorMs: average('processorMs'),
  averageSharpMs: average('sharpMs'),
  losslessFallbacks: rows.filter(row => row.fallback).length,
  targetsMet: rows.filter(row => row.targetMet).length,
  sharpQualityFailures: rows.filter(row => !row.sharpPassed).length,
  sampledPeakMiB: rows.length
    ? Math.max(...rows.map(row => row.sampledPeakMiB))
    : null,
};

console.table(rows.map(row => ({
  file: row.file,
  inputKiB: row.originalKiB,
  outputKiB: row.optimizedKiB,
  savedPercent: row.savedPercent,
  similarity: row.similarity.toFixed(5),
  sharpSimilarity: row.sharpSimilarity.toFixed(5),
  quality: row.quality,
  fallback: row.fallback,
  durationMs: row.processorMs,
  peakMiB: row.sampledPeakMiB,
})));

console.log('\n=== BENCHMARK SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));

if (failures.length) {
  console.log('\n=== FAILED IMAGES ===');
  console.table(failures);
}

await fs.writeFile(
  path.join(outputFolder, 'benchmark.json'),
  JSON.stringify({ summary, rows, failures }, null, 2),
);

const escape = value => String(value).replace(
  /[&<>"']/g,
  character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character],
);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Image Processor Benchmark</title>
<style>
* { box-sizing: border-box; }
body {
  background: #101010;
  color: #f4f4f4;
  font-family: system-ui, sans-serif;
  margin: 0;
  padding: 32px;
}
h1 { font-size: 30px; }
p { color: #aaa; }
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit,minmax(180px,1fr));
  gap: 16px;
}
.metric, article {
  background: #191919;
  border: 1px solid #333;
  border-radius: 22px;
  padding: 20px;
}
.metric strong {
  display: block;
  font-size: 26px;
  margin-top: 8px;
}
article { margin-top: 24px; }
.images {
  display: grid;
  grid-template-columns: repeat(3,minmax(0,1fr));
  gap: 12px;
}
img {
  width: 100%;
  height: 420px;
  object-fit: contain;
  border-radius: 12px;
  background: #252525;
}
a { color: #ddd; }
@media(max-width:800px) {
  .images { grid-template-columns: 1fr; }
}
</style>
</head>
<body>
<h1>Image Processor Benchmark</h1>
<p>Premium preset / 1920px / 350 KiB target</p>
<p>${files.length < 20 ? 'Preliminary dataset: fewer than 20 images.' : 'Initial real-world dataset.'}</p>

<div class="metrics">
${[
  ['Images processed', summary.completed],
  ['Original size (MiB)', summary.originalMiB],
  ['Optimized size (MiB)', summary.optimizedMiB],
  ['Storage saved (%)', summary.storageReductionPercent],
  ['Average similarity', summary.averageSimilarity?.toFixed(5)],
  ['Average processing (ms)', summary.averageProcessorMs],
  ['Standard Sharp (ms)', summary.averageSharpMs],
  ['Lossless fallbacks', summary.losslessFallbacks],
  ['Peak sampled RAM (MiB)', summary.sampledPeakMiB],
].map(([label,value]) =>
  `<div class="metric">${label}<strong>${value ?? 'N/A'}</strong></div>`
).join('')}
</div>

${rows.map(row => `
<article>
<h2>${escape(row.file)}</h2>
<p>${row.width} x ${row.height} |
${row.savedPercent}% saved |
Similarity ${row.similarity.toFixed(5)} |
${row.processorMs} ms</p>
<div class="images">
  <div>
    <h3>Normalized reference</h3>
    <a href="${row.prefix}-reference.png">
      <img loading="lazy" src="${row.prefix}-reference.png">
    </a>
    <p>Original input: ${row.originalKiB} KiB</p>
  </div>
  <div>
    <h3>Our processor</h3>
    <a href="${row.prefix}-optimized.webp">
      <img loading="lazy" src="${row.prefix}-optimized.webp">
    </a>
    <p>${row.optimizedKiB} KiB |
    Quality ${row.quality} |
    SSIM ${row.similarity.toFixed(5)}</p>
  </div>
  <div>
    <h3>Standard Sharp</h3>
    <a href="${row.prefix}-sharp.webp">
      <img loading="lazy" src="${row.prefix}-sharp.webp">
    </a>
    <p>${row.sharpKiB} KiB |
    Quality 92 |
    SSIM ${row.sharpSimilarity.toFixed(5)}</p>
  </div>
</div>
</article>
`).join('')}
</body>
</html>`;

await fs.writeFile(
  path.join(outputFolder, 'index.html'),
  html,
);

if (failures.length) {
  process.exitCode = 1;
}

