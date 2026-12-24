#!/usr/bin/env node
// Turns the original brand files into everything the site ships: public/brand/*.webp, the favicon set and the share image.
//   node scripts/make-assets.mjs --from "<folder with PEGION.png, PEGION.jpg and PEGION_BANNER.jpg>"
//     all of it, and prints OG_V for src/lib/seo.ts;
//   node scripts/make-assets.mjs
//     only the icons, rebuilt from public/brand;
//   add --scenes to also draw the engraved pictures of src/config/assets.ts, in code.
// The mark in the page itself is a vector path traced from PEGION.png.
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const p = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url));
for (const d of ["public/brand", "public/images"]) mkdirSync(p(d), { recursive: true });
const { MARK_PATH } = await import("../src/components/site/markPath.ts");
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

const at = process.argv.indexOf("--from");
if (at > 0) {
  const src = process.argv[at + 1];
  await sharp(`${src}/PEGION.png`).trim({ threshold: 1 }).webp({ quality: 92, alphaQuality: 100 }).toFile(p("public/brand/pegion-mark.webp"));
  await sharp(`${src}/PEGION.jpg`).resize(1024, 1024).webp({ quality: 92 }).toFile(p("public/brand/pegion-logo.webp"));
  // Share image 1200x630: the middle of the banner, a little closer.
  const banner = sharp(`${src}/PEGION_BANNER.jpg`);
  const { width, height } = await banner.metadata();
  const h = Math.round(height * 0.93); // leaves out the bird at the right edge
  const w = Math.round((h * 1200) / 630);
  await banner.extract({ left: Math.round((width - w) / 2), top: Math.round((height - h) / 2), width: w, height: h }).resize(1200, 630).jpeg({ quality: 90 }).toFile(p("src/app/opengraph-image.jpg"));
  console.log(`OG_V = "${createHash("sha256").update(readFileSync(p("src/app/opengraph-image.jpg"))).digest("hex").slice(0, 8)}" (src/lib/seo.ts)`);
}

const logo = readFileSync(p("public/brand/pegion-logo.webp"));
const crop = (keep) => {
  const side = Math.round(1024 * keep);
  const off = Math.round((1024 - side) / 2);
  return sharp(logo).extract({ left: off, top: off, width: side, height: side });
};
await crop(0.86).resize(192, 192).png().toFile(p("src/app/icon.png"));
await crop(0.86).resize(180, 180).png().toFile(p("src/app/apple-icon.png"));

// favicon.ico with 16, 32 and 48 px images, cropped tighter so the mark fills most of the square.
const tight = await crop(0.74).png().toBuffer();
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => sharp(tight).resize(s, s, { kernel: "lanczos3" }).ensureAlpha().png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(s, o);
  head.writeUInt8(s, o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pngs[i].length, o + 8);
  head.writeUInt32LE(offset, o + 12);
  offset += pngs[i].length;
});
writeFileSync(p("src/app/favicon.ico"), Buffer.concat([head, ...pngs]));

// ------------------------------------------------------- engraved pictures
/** Turns a grey drawing into engraving lines: darker areas get thicker lines, and the lines bend with the shapes. */
async function engrave(w, h, body, ink, paper, { pitch = 5, bend = 26 } = {}) {
  const src = svg(w, h, body);
  const grey = await sharp(src).greyscale().raw().toBuffer({ resolveWithObject: true });
  const soft = await sharp(src).greyscale().blur(16).raw().toBuffer({ resolveWithObject: true });
  const ch = grey.info.channels;
  const cs = soft.info.channels;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [hex(ink), hex(paper)];
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dark = 1 - grey.data[i * ch] / 255;
      const lift = (soft.data[i * cs] / 255) * bend;
      const phase = Math.abs((((y + lift) / pitch) % 1) - 0.5) * 2;
      const k = Math.min(1, Math.max(0, (dark * 1.12 - phase) * (pitch / 2) + 0.5));
      for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(a[c] * k + b[c] * (1 - k));
    }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } });
}

// A flying pigeon in a 200 x 150 box, facing right: near wing up, far wing behind, fanned tail, letter tube under the body.
const flying = (x, y, s, near = "#3a3a3a", far = "#777", flip = false) => `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">
  <path fill="${far}" d="M96 72 C104 40 128 16 166 6 C176 14 174 22 163 23 C172 30 168 37 157 37 C164 44 158 50 147 50 C146 58 138 66 126 78 Z"/>
  <path fill="${near}" d="M4 100 L44 88 C62 78 84 72 108 74 C124 74 136 68 146 62 C152 54 166 52 174 60 L188 65 L175 69 C172 82 160 92 142 100 C116 112 78 112 50 100 L10 114 Z"/>
  <path fill="${near}" d="M116 82 C108 48 84 20 40 4 C28 10 28 19 39 21 C28 25 29 34 41 35 C32 40 35 48 47 48 C40 54 45 61 57 61 C54 68 62 76 76 84 Z"/>
  <path fill="#f4f4f4" d="M60 84 C76 80 96 80 112 84 L108 90 C92 86 76 86 62 90 Z" opacity=".85"/><circle cx="164" cy="61" r="2.6" fill="#fff"/></g>`;
const sitting = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path fill-rule="evenodd" fill="${c}" d="${MARK_PATH}"/></g>`;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const windows = (x, y, w, h, dx, dy, c) => {
  let s = "";
  for (let yy = y + dy * 0.6; yy < y + h - dy * 0.6; yy += dy) for (let xx = x + dx * 0.4; xx < x + w - dx * 0.5; xx += dx) if (rnd() > 0.18) s += `<rect x="${xx}" y="${yy}" width="${dx * 0.5}" height="${dy * 0.55}" fill="${c}"/>`;
  return s;
};
const tower = (x, y, w, h, c, lit) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/><rect x="${x + w * 0.7}" y="${y}" width="${w * 0.3}" height="${h}" fill="#000" opacity=".22"/>${windows(x, y, w * 0.7, h, 26, 34, lit)}<path d="M${x - 6} ${y} h${w + 12} v-12 h${-w - 12}z" fill="${c}"/>`;
const sky = (w, h, top, bottom) => `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#s)"/>`;

const scenes = {
  // A street of towers seen from a roof, birds leaving: tall crop beside the hero.
  "hero-city": {
    w: 1080, h: 1520, ink: "#2c2486", paper: "#c3c0ea",
    body: () => sky(1080, 1520, "#8d8d8d", "#efefef") + `<circle cx="600" cy="430" r="170" fill="#fff"/>` + tower(440, 620, 130, 900, "#9a9a9a", "#d8d8d8") + tower(580, 520, 150, 1000, "#8a8a8a", "#cfcfcf") + tower(320, 380, 170, 1140, "#6a6a6a", "#b5b5b5") + tower(700, 300, 190, 1220, "#5c5c5c", "#a9a9a9") + tower(-40, 120, 330, 1400, "#333", "#8b8b8b") + tower(850, 60, 330, 1460, "#2a2a2a", "#858585") +
      flying(250, 210, 1.5, "#111", "#444") + flying(560, 330, 0.8, "#222", "#555") + flying(480, 160, 0.55, "#333", "#666") + flying(700, 190, 0.45, "#333", "#666") + flying(370, 480, 0.5, "#222", "#555") +
      `<path d="M0 1310 H1080 V1520 H0Z" fill="#141414"/><path d="M0 1310 h1080" stroke="#eee" stroke-width="5"/>` + sitting(110, 1174, 4.4, "#0c0c0c") + sitting(300, 1206, 3.4, "#0c0c0c") + sitting(700, 1190, 3.9, "#0c0c0c") + sitting(880, 1216, 3.1, "#0c0c0c"),
  },
  // One bird with a letter tube over a coast of roofs.
  "band-carrier": {
    w: 1200, h: 1060, ink: "#3a30a3", paper: "#eceafb",
    body: () => sky(1200, 1060, "#9b9b9b", "#fafafa") + [420, 340, 260, 180].map((r, i) => `<circle cx="760" cy="430" r="${r}" fill="#fff" opacity="${0.16 + i * 0.12}"/>`).join("") +
      Array.from({ length: 13 }, (_, i) => tower(i * 96 - 20, 800 - ((i * 173) % 170), 84, 420, ["#777", "#5f5f5f", "#8a8a8a"][i % 3], "#c9c9c9")).join("") +
      flying(150, 190, 4.4, "#1c1c1c", "#6a6a6a") + `<g transform="translate(560 660) rotate(-8)"><rect width="170" height="50" rx="25" fill="#2a2a2a"/><rect x="28" y="0" width="12" height="50" fill="#fff"/><rect x="130" y="0" width="12" height="50" fill="#fff"/></g><path d="M600 626 L612 668 M660 612 L672 658" stroke="#222" stroke-width="9"/>`,
  },
  // A dovecote wall: numbered holes, some with a bird, none with a name.
  "band-loft": {
    w: 1200, h: 1060, ink: "#1d1a4d", paper: "#aaa2ff",
    body: () => `<rect width="1200" height="1060" fill="#8c8c8c"/>` + Array.from({ length: 20 }, (_, i) => {
        const x = 40 + (i % 5) * 228;
        const y = 34 + Math.floor(i / 5) * 252;
        const bird = [0, 2, 3, 6, 9, 10, 12, 13, 16, 19].includes(i);
        return `<rect x="${x}" y="${y}" width="208" height="230" fill="#c4c4c4"/><path d="M${x + 24} ${y + 208} V${y + 104} a80 80 0 0 1 160 0 V${y + 208} Z" fill="#141414"/><rect x="${x + 8}" y="${y + 204}" width="192" height="16" fill="#eee"/>${bird ? `<g transform="translate(${x + (i % 2 ? 176 : 34)} ${y + 66}) scale(${i % 2 ? -4.5 : 4.5} 4.5)"><path fill-rule="evenodd" fill="${["#f4f4f4", "#cfcfcf", "#e2e2e2"][i % 3]}" d="${MARK_PATH}"/></g>` : ""}`;
      }).join(""),
  },
  // Birds on wires, all alike, going back into the distance.
  "band-wires": {
    w: 1200, h: 1060, ink: "#40379f", paper: "#f0effa",
    body: () => sky(1200, 1060, "#f6f6f6", "#a9a9a9") + `<circle cx="300" cy="300" r="190" fill="#fff"/>` + [0, 1, 2, 3, 4].map((r) => {
        const y = 250 + r * 185;
        const s = 2.4 + r * 1.05;
        const step = 34 * s;
        let row = `<path d="M-20 ${y} Q600 ${y + 46} 1220 ${y - 10}" stroke="#222" stroke-width="${3 + r}" fill="none"/>`;
        for (let x = -30 + ((r * 67) % 90); x < 1200; x += step) if (rnd() > 0.14) {
          const t = (x + 16 * s + 20) / 1240;
          const yy = (1 - t) * (1 - t) * y + 2 * t * (1 - t) * (y + 46) + t * t * (y - 10);
          row += sitting(x, yy - 28.6 * s, s, ["#8d8d8d", "#6e6e6e", "#505050", "#343434", "#1a1a1a"][r]);
        }
        return row;
      }).join(""),
  },
};
if (process.argv.includes("--scenes"))
  for (const [name, s] of Object.entries(scenes)) {
    seed = 7;
    await (await engrave(s.w, s.h, s.body(), s.ink, s.paper)).webp({ quality: 78, effort: 6 }).toFile(p(`public/images/${name}.webp`));
  }
