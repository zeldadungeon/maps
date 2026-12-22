// Cuts one large map image into the tiles used by a map, replacing its current tiles.
//
//   npm install --no-save sharp
//   node tools/make-tiles.mjs <image> <game directory> [background color]
//   e.g. node tools/make-tiles.mjs "C:\maps\hyrule.png" oot "#000000"
//
// Non-square images are centered on a square background.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";

const TILE_SIZE = 416;
const MAX_ZOOM = 6;

const [source, game, background = "#000000"] = process.argv.slice(2);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const infoFile = path.join(root, "src", `${game}-tiles.json`);
if (!source || !existsSync(source) || !/^[a-z]+$/.test(game ?? "")) {
  console.error("Usage: node tools/make-tiles.mjs <image> <game> [background]");
  process.exit(1);
}
if (!existsSync(infoFile)) {
  console.error(`${game} doesn't use this script (no src/${game}-tiles.json).`);
  process.exit(1);
}

const input = () => sharp(source, { limitInputPixels: false });
const { width, height } = await input().metadata();
const maxZoom = Math.min(
  MAX_ZOOM,
  Math.max(2, Math.round(Math.log2(Math.max(width, height) / TILE_SIZE)))
);
const dest = path.join(root, "public", game, "tiles");
rmSync(dest, { recursive: true, force: true });

for (let z = 0; z <= maxZoom; ++z) {
  const count = 2 ** z;
  const size = TILE_SIZE * count;
  const { data, info } = await input()
    .resize(size, size, { fit: "contain", background })
    .flatten({ background })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const dir = path.join(dest, `${z}`);
  mkdirSync(dir, { recursive: true });
  for (let x = 0; x < count; ++x) {
    await Promise.all(
      Array.from({ length: count }, (_, y) =>
        sharp(data, { raw: info, limitInputPixels: false })
          .extract({
            left: x * TILE_SIZE,
            top: y * TILE_SIZE,
            width: TILE_SIZE,
            height: TILE_SIZE,
          })
          .jpeg({ quality: 85 })
          .toFile(path.join(dir, `${x}_${y}.jpg`))
      )
    );
  }
  console.log(`Zoom ${z}: ${count * count} tiles`);
}

writeFileSync(
  infoFile,
  JSON.stringify(
    {
      mapSizePixels: TILE_SIZE * 2 ** maxZoom,
      tileSizePixels: TILE_SIZE,
      version: Date.now().toString(36),
    },
    null,
    2
  ) + "\n"
);
console.log(`Done: ${width}x${height} image, ${maxZoom + 1} zoom levels.`);
