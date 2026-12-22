// Builds the logo, app icons and favicons from the transparent master logo.
//   node scripts/brand-assets.cjs <path-to-logo.png>
const sharp = require("sharp");
const path = require("node:path");
const SRC = process.argv[2];
const NAVY = [0x11, 0x1e, 0x46];
const out = (p) => path.join(__dirname, "..", p);

/** Recolours the navy parts white (for dark backgrounds), keeping alpha and the cyan/blue gradient. */
async function navyToWhite(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.hypot(data[i] - NAVY[0], data[i + 1] - NAVY[1], data[i + 2] - NAVY[2]);
    if (d < 70) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; }
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

(async () => {
  const full = await sharp(SRC).trim().png().toBuffer();
  const meta = await sharp(full).metadata();
  // The robot sits left of the first fully transparent column gap.
  const { data, info } = await sharp(full).raw().toBuffer({ resolveWithObject: true });
  let gap = 0;
  for (let x = 0, run = 0; x < info.width; x++) {
    let any = false;
    for (let y = 0; y < info.height && !any; y++) any = data[(y * info.width + x) * info.channels + 3] > 40;
    run = any ? 0 : run + 1;
    if (run >= 12) { gap = x - run; break; }
  }
  const mark = await sharp(full).extract({ left: 0, top: 0, width: gap + 1, height: meta.height }).trim().png().toBuffer();
  const markMeta = await sharp(mark).metadata();
  console.log("logo", meta.width, "x", meta.height, "| mark", markMeta.width, "x", markMeta.height);

  await sharp(full).resize({ width: 960 }).png({ compressionLevel: 9 }).toFile(out("public/brand/logo.png"));
  await sharp(await navyToWhite(full)).resize({ width: 960 }).png({ compressionLevel: 9 }).toFile(out("public/brand/logo-white.png"));
  await sharp(mark).resize({ height: 256 }).png().toFile(out("public/brand/mark.png"));
  await sharp(await navyToWhite(mark)).resize({ height: 256 }).png().toFile(out("public/brand/mark-white.png"));

  /** Square icon: the robot centred on a background at the given fill ratio. */
  const square = async (size, fill, bg) => {
    const inner = Math.round(size * fill);
    const m = await sharp(mark).resize({ width: inner, height: inner, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    return sharp({ create: { width: size, height: size, channels: 4, background: bg } }).composite([{ input: m, gravity: "centre" }]).png();
  };
  const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
  const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
  await (await square(192, 0.78, WHITE)).toFile(out("public/icons/icon-192.png"));
  await (await square(512, 0.78, WHITE)).toFile(out("public/icons/icon-512.png"));
  await (await square(512, 0.6, WHITE)).toFile(out("public/icons/maskable-512.png")); // inside the 80% safe zone
  await (await square(180, 0.8, WHITE)).toFile(out("app/apple-icon.png"));
  await (await square(64, 0.96, CLEAR)).toFile(out("app/icon.png"));
  console.log("done");
})();
