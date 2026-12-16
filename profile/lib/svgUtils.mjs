import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import subsetFont from "subset-font";

const ROOT = path.resolve(import.meta.dirname, "../..");
const FONT_REG_PATH = path.join(
  ROOT,
  "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2"
);
const FONT_BOLD_PATH = path.join(
  ROOT,
  "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2"
);

const fontRegBuf = fs.readFileSync(FONT_REG_PATH);
const fontBoldBuf = fs.readFileSync(FONT_BOLD_PATH);

export function escXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function shortHash(text) {
  return crypto.createHash("sha1").update(String(text)).digest("hex").slice(0, 7);
}

export function seededRand(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Subset JetBrains Mono (Regular & Bold) to only the glyphs used inside this card.
 */
export async function buildEmbeddedFontCss(textUsed) {
  const uniqueChars = [...new Set(("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:-_/()[]•·→✓%+#&" + textUsed).split(""))].join("");
  const [subReg, subBold] = await Promise.all([
    subsetFont(fontRegBuf, uniqueChars, { targetFormat: "woff2" }),
    subsetFont(fontBoldBuf, uniqueChars, { targetFormat: "woff2" }),
  ]);
  return `
@font-face {
  font-family: 'JBMono';
  font-style: normal;
  font-weight: 400;
  src: url('data:font/woff2;base64,${subReg.toString("base64")}') format('woff2');
}
@font-face {
  font-family: 'JBMono';
  font-style: normal;
  font-weight: 700;
  src: url('data:font/woff2;base64,${subBold.toString("base64")}') format('woff2');
}`;
}

export function wrapCardSvg({ width, height, theme, cycleSeconds, textForFont, extraCss = "", body }) {
  return buildEmbeddedFontCss(textForFont).then((fontCss) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
<style>
${fontCss}
text { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, monospace; }
.card-bg { fill: ${theme.bg}; stroke: ${theme.border}; stroke-width: 1.5; }
.panel-bg { fill: ${theme.panelBg}; stroke: ${theme.border}; stroke-width: 1; }
.t-main { fill: ${theme.text}; }
.t-muted { fill: ${theme.muted}; }
.t-accent { fill: ${theme.squares[3]}; }
@keyframes sqPop {
  0%, 10% { opacity: 0.14; transform: scale(0.86); }
  20%, 84% { opacity: 1; transform: scale(1); }
  92%, 100% { opacity: 0.14; transform: scale(0.86); }
}
@keyframes rowSlide {
  0%, 8% { opacity: 0.12; transform: translateX(-6px); }
  18%, 85% { opacity: 1; transform: translateX(0); }
  93%, 100% { opacity: 0.12; transform: translateX(-6px); }
}
@keyframes pulseSq {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
.sq-anim {
  transform-box: fill-box;
  transform-origin: center;
  animation: sqPop ${cycleSeconds}s ease-in-out infinite;
}
.row-anim {
  animation: rowSlide ${cycleSeconds}s ease-out infinite;
}
.pulse-anim {
  animation: pulseSq 2.2s ease-in-out infinite;
}
${extraCss}
@media (prefers-reduced-motion: reduce) {
  .sq-anim, .row-anim, .pulse-anim, .sweeper { animation: none !important; opacity: 1 !important; transform: none !important; }
}
</style>
<rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14"/>
${body}
</svg>\n`);
}
