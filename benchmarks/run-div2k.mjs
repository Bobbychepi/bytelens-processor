import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { performance } from "node:perf_hooks";
import sharp from "sharp";
import {
  ImageProcessor,
  MediaQualityService
} from "../dist/index.js";

const input = path.join(
  os.homedir(),
  "ByteLens-DIV2K",
  "DIV2K_valid_HR"
);

const output = path.join(
  os.homedir(),
  "ByteLens-DIV2K-Results"
);

await fs.mkdir(output, { recursive: true });

const processor = new ImageProcessor();
const quality = new MediaQualityService();

const files = (await fs.readdir(input))
  .filter(name => name.endsWith(".png"))
  .sort();

const results = [];
const failures = [];

async function baseline(buffer, reference, q) {
  const start = performance.now();

  const encoded = await sharp(buffer)
    .autoOrient()
    .resize({
      width: 1920,
      height: 1920,
      fit: "inside",
      withoutEnlargement: true
    })
    .toColourspace("srgb")
    .webp({ quality: q, effort: 4 })
    .toBuffer();

  const milliseconds = performance.now() - start;

  const comparison = await quality.compare(
    reference,
    encoded,
    0.965
  );

  return {
    bytes: encoded.length,
    ssim: comparison.ssim,
    milliseconds,
    passed: comparison.passed
  };
}

console.log("=== BYTELENS DIV2K BENCHMARK ===");
console.log("Images:", files.length);
console.log("Node:", process.version);
console.log("CPU:", os.cpus()[0].model);
console.log("RAM GB:", (os.totalmem() / 1024 ** 3).toFixed(2));

for (const [index, filename] of files.entries()) {
  try {
    const buffer = await fs.readFile(
      path.join(input, filename)
    );

    const reference = await sharp(buffer)
      .autoOrient()
      .resize({
        width: 1920,
        height: 1920,
        fit: "inside",
        withoutEnlargement: true
      })
      .toColourspace("srgb")
      .png()
      .toBuffer();

    const row = {
      filename,
      originalBytes: buffer.length
    };

    const methods = [
      "sharp92",
      "sharp90",
      "bytelens"
    ];

    const offset = index % methods.length;

    const order = [
      ...methods.slice(offset),
      ...methods.slice(0, offset)
    ];

    for (const method of order) {
      if (method === "bytelens") {
        const start = performance.now();

        const result = await processor.process(buffer, {
          preset: "premium",
          maxDimension: 1920,
          targetBytes: 350 * 1024
        });

        const milliseconds = performance.now() - start;

        row.bytelens = {
          bytes: result.fileSize,
          ssim: result.similarity,
          milliseconds,
          passed: result.similarity >= 0.965,
          quality: result.quality,
          fallback: result.qualityFallback,
          lossless: result.lossless,
          targetMet: result.targetMet
        };
      } else {
        row[method] = await baseline(
          buffer,
          reference,
          method === "sharp92" ? 92 : 90
        );
      }
    }

    results.push(row);

    console.log(
      `[${index + 1}/${files.length}] ${filename}` +
      ` | Sharp92: ${(row.sharp92.bytes / 1024).toFixed(1)} KB` +
      ` | Sharp90: ${(row.sharp90.bytes / 1024).toFixed(1)} KB` +
      ` | ByteLens: ${(row.bytelens.bytes / 1024).toFixed(1)} KB` +
      ` | SSIM: ${row.bytelens.ssim.toFixed(5)}` +
      ` | ${row.bytelens.milliseconds.toFixed(0)} ms`
    );

  } catch (error) {
    failures.push({
      filename,
      error: error.message
    });

    console.log(`FAILED: ${filename}: ${error.message}`);
  }

  await fs.writeFile(
    path.join(output, "results.json"),
    JSON.stringify({ results, failures }, null, 2)
  );
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}

const totalOriginal = results.reduce(
  (sum, row) => sum + row.originalBytes, 0
);

const summary = ["sharp92", "sharp90", "bytelens"].map(method => {
  const rows = results.map(row => row[method]);

  const totalBytes = rows.reduce(
    (sum, row) => sum + row.bytes, 0
  );

  return {
    method,
    images: rows.length,
    totalMB: (totalBytes / 1024 ** 2).toFixed(2),
    reductionPercent: (
      100 * (1 - totalBytes / totalOriginal)
    ).toFixed(2),
    averageSSIM: (
      rows.reduce((sum, row) => sum + row.ssim, 0)
      / rows.length
    ).toFixed(5),
    minimumSSIM: Math.min(
      ...rows.map(row => row.ssim)
    ).toFixed(5),
    qualityPassed: rows.filter(row => row.passed).length,
    medianMs: percentile(
      rows.map(row => row.milliseconds), 0.5
    )?.toFixed(2),
    p95Ms: percentile(
      rows.map(row => row.milliseconds), 0.95
    )?.toFixed(2)
  };
});

console.log("\n=== FINAL BENCHMARK RESULTS ===");
console.table(summary);

console.log("Completed:", results.length);
console.log("Failed:", failures.length);
console.log("Original MB:", (totalOriginal / 1024 ** 2).toFixed(2));

console.log("ByteLens fallbacks:",
  results.filter(row => row.bytelens.fallback).length
);

console.log("ByteLens lossless:",
  results.filter(row => row.bytelens.lossless).length
);

console.log("ByteLens target met:",
  results.filter(row => row.bytelens.targetMet).length
);

console.log("Final RSS MB:",
  (process.memoryUsage().rss / 1024 ** 2).toFixed(2)
);

await fs.writeFile(
  path.join(output, "summary.json"),
  JSON.stringify({
    node: process.version,
    cpu: os.cpus()[0].model,
    sharp: sharp.versions,
    summary,
    failures
  }, null, 2)
);

console.log("RESULTS DIRECTORY:", output);
