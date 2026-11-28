import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import sharp from "sharp";

const directory = path.join(
  os.homedir(),
  "ByteLens-Benchmark-Dataset"
);

const categories = [
  ["portraits", "portrait photography", 20],
  ["landscapes", "mountain landscape photography", 15],
  ["architecture", "architecture interior photography", 15],
  ["products", "object photography", 15],
  ["low-light", "night photography", 10],
  ["screenshots", "software screenshots", 10],
  ["transparent", "transparent background PNG", 10],
  ["textures", "natural surface textures", 5],
];

const headers = {
  "User-Agent":
    "ByteLensProcessorBenchmark/0.1.0 (https://github.com/Bobbychepi/bytelens-processor)"
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function request(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(60000)
    });

    if (response.ok) return response;

    if (![429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(`HTTP ${response.status}`);
    }

    await sleep(5000 * (attempt + 1));
  }

  throw new Error("Request retry limit reached");
}

await fs.mkdir(directory, { recursive: true });

const manifestPath = path.join(directory, "manifest.json");

let manifest = [];

try {
  manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const seen = new Set(manifest.map(item => item.source));
const hashes = new Set(manifest.map(item => item.sha256));

for (const [category, query, target] of categories) {
  let count = manifest.filter(item => item.category === category).length;
  let continuation = {};

  console.log(`\n=== ${category.toUpperCase()} ===`);

  for (let batch = 0; batch < 20 && count < target; batch++) {
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: query + " filetype:bitmap",
      gsrnamespace: "6",
      gsrlimit: "10",
      prop: "imageinfo",
      iiprop: "url|size|mime|extmetadata",
      iiextmetadatafilter:
        "LicenseShortName|LicenseUrl|Artist|Credit|Restrictions|AttributionRequired",
      format: "json",
      formatversion: "2",
      ...continuation
    });

    const endpoint =
      "https://commons.wikimedia.org/w/api.php?" + params;

    const response = await request(endpoint);
    const data = await response.json();

    if (data.error) {
      throw new Error(JSON.stringify(data.error));
    }

    for (const page of data.query?.pages ?? []) {
      if (count >= target) break;

      const info = page.imageinfo?.[0];
      if (!info) continue;

      const meta = info.extmetadata ?? {};
      const license = meta.LicenseShortName?.value ?? "";

      if (!/^(CC0(?: 1\.0)?|Public domain)$/i.test(license)) continue;
      if (meta.Restrictions?.value) continue;
      if (meta.AttributionRequired?.value === "true") continue;
      if (seen.has(info.url)) continue;

      if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime)) continue;
      if (info.size > 15 * 1024 * 1024) continue;
      if (info.width * info.height > 40000000) continue;
      if (Math.min(info.width, info.height) < 400) continue;

      try {
        const download = await request(info.url);
        const buffer = Buffer.from(await download.arrayBuffer());

        if (buffer.length > 15 * 1024 * 1024) continue;

        const image = await sharp(buffer, {
          limitInputPixels: 40000000,
          failOn: "warning"
        }).metadata();

        if ((image.pages ?? 1) > 1) continue;
        if (category === "transparent" && !image.hasAlpha) continue;

        const sha256 = crypto
          .createHash("sha256")
          .update(buffer)
          .digest("hex");

        if (hashes.has(sha256)) continue;

        const extension = {
          jpeg: "jpg",
          png: "png",
          webp: "webp"
        }[image.format];

        if (!extension) continue;

        const filename =
          `${category}-${String(count + 1).padStart(3, "0")}.${extension}`;

        await fs.writeFile(path.join(directory, filename), buffer);

        manifest.push({
          filename,
          category,
          title: page.title,
          source: info.url,
          sourcePage: info.descriptionurl,
          license,
          licenseUrl: meta.LicenseUrl?.value ?? null,
          artist: meta.Artist?.value ?? null,
          credit: meta.Credit?.value ?? null,
          sha256,
          bytes: buffer.length,
          width: image.width,
          height: image.height
        });

        seen.add(info.url);
        hashes.add(sha256);
        count++;

        await fs.writeFile(
          manifestPath,
          JSON.stringify(manifest, null, 2)
        );

        console.log(
          `[${count}/${target}] ${filename} - ` +
          `${Math.round(buffer.length / 1024)} KB`
        );

      } catch (error) {
        console.log(`SKIPPED: ${error.message}`);
      }

      await sleep(1500);
    }

    if (!data.continue) break;
    continuation = data.continue;

    await sleep(1500);
  }

  console.log(`Collected ${count}/${target}`);
}

console.log("\n=== DATASET SUMMARY ===");

console.table(
  categories.map(([category, , target]) => ({
    category,
    target,
    collected: manifest.filter(
      item => item.category === category
    ).length
  }))
);

console.log("TOTAL IMAGES:", manifest.length);
console.log("TOTAL MB:", (
  manifest.reduce((sum, item) => sum + item.bytes, 0)
  / 1024 / 1024
).toFixed(2));

console.log("DATASET DIRECTORY:", directory);
console.log("MANIFEST:", manifestPath);
