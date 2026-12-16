import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { resolveIconSvgPath } from "./lib/icons.mjs";
import { buildPixelTextGrid } from "./lib/pixelFont.mjs";
import { escXml, seededRand, shortHash, wrapCardSvg } from "./lib/svgUtils.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "profile", "config.json"), "utf8"));
const DATA_PATH = path.join(ROOT, "profile", "data", "github.json");
const CARDS_DIR = path.join(ROOT, "profile", "cards");
const CYCLE = CONFIG.animation?.cycleSeconds || 12;

fs.mkdirSync(CARDS_DIR, { recursive: true });

function loadMetrics() {
  let raw = {};
  if (fs.existsSync(DATA_PATH)) {
    raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  }
  const rand = seededRand(CONFIG.username + "-sample");
  const sampleWeeks = Array.from({ length: 52 }, () => ({
    contributionDays: Array.from({ length: 7 }, () => {
      const r = rand();
      const count = r > 0.78 ? Math.floor(r * 9) : r > 0.55 ? 2 : r > 0.38 ? 1 : 0;
      const level = count >= 7 ? "FOURTH_QUARTILE" : count >= 4 ? "THIRD_QUARTILE" : count >= 2 ? "SECOND_QUARTILE" : count >= 1 ? "FIRST_QUARTILE" : "NONE";
      return { date: "2026-01-01", contributionCount: count, contributionLevel: level };
    }),
  }));

  return {
    isSampleStats: raw.isSampleStats ?? true,
    isSampleLanguages: raw.isSampleLanguages ?? !(raw.languages?.length > 0),
    isSampleStreak: raw.isSampleStreak ?? !raw.streak,
    source: raw.source || "sample",
    stats: {
      commits: raw.stats?.commits ?? 41,
      prs: raw.stats?.prs ?? 3,
      issues: raw.stats?.issues ?? 0,
      stars: raw.stats?.stars ?? 0,
      repos: raw.stats?.repos ?? 19,
    },
    languages:
      raw.languages?.length > 0
        ? raw.languages
        : [
            { name: "JavaScript", color: "#F1E05A", percent: 55.7 },
            { name: "HCL", color: "#844FBA", percent: 24.9 },
            { name: "CSS", color: "#A855F7", percent: 11.1 },
            { name: "Go Template", color: "#22D3EE", percent: 2.0 },
            { name: "Go", color: "#00ADD8", percent: 1.9 },
            { name: "Dockerfile", color: "#38BDF8", percent: 1.5 },
          ],
    streak: raw.streak ?? {
      totalContributions: 41,
      current: { count: 0, start: "", end: "" },
      longest: { count: 4, start: "2026-12-02", end: "2026-12-05" },
      weeks: sampleWeeks,
    },
  };
}

async function sampleAvatarGrid() {
  const avatarPath = path.join(ROOT, CONFIG.header.avatar || "profile/avatar.jpg");
  const size = 40;
  if (!fs.existsSync(avatarPath)) {
    return Array.from({ length: size }, () => Array(size).fill(-1));
  }
  const img = sharp(avatarPath);
  const meta = await img.metadata();
  const crop = CONFIG.header.avatarCrop || { top: 0.02, left: 0.14, size: 0.72, bgThreshold: 220 };
  const minDim = Math.min(meta.width || 460, meta.height || 460);
  const extractSize = Math.max(40, Math.round(minDim * (crop.size ?? 1)));
  const left = Math.min(Math.max(0, Math.round((meta.width || 460) * (crop.left ?? 0))), (meta.width || 460) - extractSize);
  const top = Math.min(Math.max(0, Math.round((meta.height || 460) * (crop.top ?? 0))), (meta.height || 460) - extractSize);

  const { data } = await img
    .extract({ left, top, width: extractSize, height: extractSize })
    .resize(size, size, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const threshold = crop.bgThreshold ?? 220;
  const cornerIdx = [0, (size - 1) * 3, size * (size - 1) * 3];
  let bgR = 0, bgG = 0, bgB = 0;
  for (const ci of cornerIdx) {
    bgR += data[ci];
    bgG += data[ci + 1];
    bgB += data[ci + 2];
  }
  bgR /= cornerIdx.length;
  bgG /= cornerIdx.length;
  bgB /= cornerIdx.length;

  const grid = [];
  for (let r = 0; r < size; r += 1) {
    const row = [];
    for (let c = 0; c < size; c += 1) {
      const idx = (r * size + c) * 3;
      const R = data[idx], G = data[idx + 1], B = data[idx + 2];
      const luma = 0.299 * R + 0.587 * G + 0.114 * B;
      const dist = Math.hypot(R - bgR, G - bgG, B - bgB);
      if (dist < 32 || luma >= threshold) {
        row.push(-1);
      } else {
        const norm = Math.max(0, Math.min(1, luma / threshold));
        row.push(Math.min(6, Math.floor(norm * 7)));
      }
    }
    grid.push(row);
  }
  return grid;
}

/**
 * Generates an animated square-pixel DevOps Infinity Loop inside the left header panel.
 */
function buildDevOpsInfinityPanel(mode, theme) {
  const lp = CONFIG.header.leftPanel || {};
  const colors = lp.colors || theme.rainbow;
  const cols = 38;
  const rows = 26;
  const cell = 7.4;
  const gap = 1.6;
  const step = cell + gap; // 9.0 -> 38*9 = 342px wide, 26*9 = 234px tall
  const x0 = 44;
  const y0 = 78;

  // Sample dense parametric lemniscate points (figure-8 infinity curve)
  const samples = [];
  const N = 420;
  const a = 15.6;
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  for (let i = 0; i < N; i += 1) {
    const t = (i / N) * Math.PI * 2;
    const denom = 1 + Math.sin(t) * Math.sin(t);
    const sx = cx + (a * Math.cos(t)) / denom;
    const sy = cy + (a * 1.18 * Math.sin(t) * Math.cos(t)) / denom;
    samples.push({ sx, sy, tNorm: i / N });
  }

  const rects = [];
  const rand = seededRand("devops-infinity");
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let minDist = Infinity;
      let nearestT = 0;
      for (const s of samples) {
        const d = Math.hypot(c - s.sx, r - s.sy);
        if (d < minDist) {
          minDist = d;
          nearestT = s.tNorm;
        }
      }
      const px = (x0 + c * step).toFixed(1);
      const py = (y0 + r * step).toFixed(1);
      if (minDist <= 1.55) {
        const colorIdx = Math.floor(nearestT * colors.length) % colors.length;
        const fill = colors[colorIdx];
        const isCore = minDist <= 0.85;
        const delay = (nearestT * 2.2).toFixed(2);
        rects.push(
          `<rect class="sq-anim" style="animation-delay:${delay}s" x="${px}" y="${py}" width="${cell}" height="${cell}" rx="2" fill="${fill}" opacity="${isCore ? 1 : 0.58}"/>`
        );
      } else {
        const bgLvl = rand() > 0.84 ? 1 : 0;
        rects.push(
          `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="2" fill="${theme.squares[bgLvl]}" opacity="${mode === "dark" ? (bgLvl ? 0.32 : 0.18) : (bgLvl ? 0.5 : 0.3)}"/>`
        );
      }
    }
  }

  const leftTag = lp.leftTag || "DEV";
  const rightTag = lp.rightTag || "OPS";
  const caption = lp.caption || "CONTINUOUS INTEGRATION  ∞  CONTINUOUS DELIVERY";

  return `
    ${rects.join("\n")}
    <rect x="86" y="177" width="66" height="28" rx="6" fill="${theme.bg}" stroke="${colors[0]}" stroke-width="1.3"/>
    <text x="119" y="196" font-size="14" font-weight="700" text-anchor="middle" fill="${colors[0]}">${escXml(leftTag)}</text>
    <rect x="278" y="177" width="66" height="28" rx="6" fill="${theme.bg}" stroke="${colors[5]}" stroke-width="1.3"/>
    <text x="311" y="196" font-size="14" font-weight="700" text-anchor="middle" fill="${colors[5]}">${escXml(rightTag)}</text>
    <rect x="42" y="352" width="346" height="34" rx="7" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>
    <text x="215" y="373" font-size="10.5" font-weight="700" text-anchor="middle" class="t-muted">${escXml(caption)}</text>
  `;
}

function terminalTopBar(command, theme, width) {
  return `
    <circle cx="28" cy="24" r="5.5" fill="#FF5F56"/>
    <circle cx="46" cy="24" r="5.5" fill="#FFBD2E"/>
    <circle cx="64" cy="24" r="5.5" fill="#27C93F"/>
    <rect x="84" y="18" width="9" height="12" rx="2" fill="${theme.rainbow[0]}"/>
    <text x="101" y="28" font-size="13" font-weight="700" class="t-muted">${escXml(command)}</text>
    <line x1="20" y1="42" x2="${width - 20}" y2="42" stroke="${theme.border}" stroke-width="1"/>
  `;
}

function sampleBadge(theme, x, y) {
  return `
    <rect x="${x}" y="${y}" width="92" height="20" rx="5" fill="${theme.panelBg}" stroke="${theme.border}" stroke-width="1"/>
    <text x="${x + 46}" y="${y + 13.5}" font-size="10" font-weight="700" text-anchor="middle" class="t-muted">Sample data</text>
  `;
}

async function renderHeader(mode, theme, avatarGrid) {
  const width = 1280;
  const height = 420;
  const lpMode = CONFIG.header.leftPanel?.mode || "devops-infinity";
  const rainbow = theme.rainbow;

  let leftPanelXml = "";
  if (lpMode === "avatar") {
    const cell = 7.2, gap = 1.2, stepAv = cell + gap, avX0 = 47, avY0 = 57;
    const avRects = [];
    for (let r = 0; r < avatarGrid.length; r += 1) {
      for (let c = 0; c < avatarGrid[r].length; c += 1) {
        const shadeIdx = avatarGrid[r][c];
        const x = (avX0 + c * stepAv).toFixed(1);
        const y = (avY0 + r * stepAv).toFixed(1);
        if (shadeIdx < 0) {
          avRects.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="1.8" fill="${theme.squares[0]}" opacity="${mode === "dark" ? 0.22 : 0.35}"/>`);
        } else {
          const mapped = mode === "dark" ? Math.max(1, shadeIdx) : Math.max(1, 6 - shadeIdx);
          const delay = ((c + r * 0.35) * 0.02).toFixed(2);
          avRects.push(`<rect class="sq-anim" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="1.8" fill="${theme.avatarShades[mapped]}"/>`);
        }
      }
    }
    leftPanelXml = avRects.join("\n");
  } else {
    leftPanelXml = buildDevOpsInfinityPanel(mode, theme);
  }

  const pxText = buildPixelTextGrid(CONFIG.header.pixelName, 1, 1, 1);
  const availW = 796;
  const step = Math.min(17, Math.floor(availW / pxText.cols));
  const sqSize = Math.max(9, step - 3);
  const gridX0 = 442;
  const gridY0 = 64;
  const rand = seededRand("header-" + CONFIG.header.pixelName);
  const nameRects = [];

  for (let r = 0; r < pxText.rows; r += 1) {
    for (let c = 0; c < pxText.cols; c += 1) {
      const x = gridX0 + c * step;
      const y = gridY0 + r * step;
      const lit = pxText.grid[r][c];
      if (lit) {
        const delay = (0.1 + c * 0.03).toFixed(2);
        const shade = rainbow[Math.floor((c / pxText.cols) * rainbow.length) % rainbow.length];
        nameRects.push(
          `<rect class="sq-anim" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${shade}"/>`
        );
      } else {
        const bgLevel = rand() > 0.74 ? 1 : 0;
        nameRects.push(
          `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${theme.squares[bgLevel]}" opacity="${bgLevel ? 0.45 : 0.25}"/>`
        );
      }
    }
  }

  const textY = gridY0 + pxText.rows * step + 34;
  const roleLine = `${CONFIG.header.role}  ·  ${CONFIG.header.focus}`;
  const metaLine = `${CONFIG.header.company}   ·   ${CONFIG.header.location}`;
  const termLine = `$ ${CONFIG.header.terminalPrompt}`;

  const textForFont = [
    CONFIG.header.terminalPrompt,
    CONFIG.header.fullName,
    roleLine,
    metaLine,
    termLine,
    CONFIG.username,
    "ONLINE DEV OPS CONTINUOUS INTEGRATION DELIVERY",
  ].join("");

  const onlineFill = mode === "dark" ? "#064E3B" : "#D1FAE5";
  const onlineStroke = "#10B981";
  const onlineText = mode === "dark" ? "#34D399" : "#065F46";

  const body = `
    ${terminalTopBar(`${CONFIG.username}@cloud:~$ ./profile --init`, theme, width)}
    <rect x="${width - 104}" y="12" width="78" height="20" rx="5" fill="${onlineFill}" stroke="${onlineStroke}" stroke-width="1"/>
    <circle class="pulse-anim" cx="${width - 90}" cy="22" r="3.5" fill="#10B981"/>
    <text x="${width - 77}" y="26" font-size="10.5" font-weight="700" fill="${onlineText}">ONLINE</text>
    <rect class="panel-bg" x="24" y="48" width="382" height="354" rx="10"/>
    ${leftPanelXml}
    <rect class="panel-bg" x="424" y="48" width="832" height="190" rx="10"/>
    ${nameRects.join("\n")}
    <text x="436" y="${textY}" font-size="25" font-weight="700" class="t-main">${escXml(CONFIG.header.fullName)}</text>
    <text x="436" y="${textY + 30}" font-size="14.5" font-weight="700" fill="${rainbow[0]}">${escXml(roleLine)}</text>
    <text x="436" y="${textY + 56}" font-size="13" class="t-muted">${escXml(metaLine)}</text>
    <rect class="panel-bg" x="424" y="${textY + 72}" width="832" height="36" rx="8"/>
    <rect class="pulse-anim" x="438" y="${textY + 84}" width="10" height="12" rx="2" fill="#10B981"/>
    <text x="458" y="${textY + 95}" font-size="13" class="t-main">${escXml(termLine)}</text>
  `;

  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont, body });
}

async function renderPipeline(mode, theme) {
  const width = 1280;
  const height = 212;
  const stages = CONFIG.pipeline.stages.slice(0, 6);
  const startX = 28;
  const cardW = 178;
  const gap = 31;
  const y0 = 62;
  const nodes = [];
  const textParts = [CONFIG.pipeline.command, "READY"];

  stages.forEach((st, i) => {
    const x = startX + i * (cardW + gap);
    const delay = (i * 0.2).toFixed(2);
    const iconPath = resolveIconSvgPath(st.icon);
    const col = st.color || theme.rainbow[i % theme.rainbow.length];
    textParts.push(st.title, st.sub, `0${i + 1}`);
    if (i < stages.length - 1) {
      const nextCol = stages[i + 1].color || col;
      const cx = x + cardW + 4;
      for (let b = 0; b < 3; b += 1) {
        const bx = cx + b * 8;
        const bDelay = (i * 0.2 + b * 0.08).toFixed(2);
        nodes.push(
          `<rect class="sq-anim" style="animation-delay:${bDelay}s" x="${bx}" y="${y0 + 55}" width="6" height="6" rx="1.5" fill="${b === 2 ? nextCol : col}"/>`
        );
      }
    }
    nodes.push(`
      <g class="sq-anim" style="animation-delay:${delay}s">
        <rect class="panel-bg" x="${x}" y="${y0}" width="${cardW}" height="120" rx="10"/>
        <rect x="${x + 12}" y="${y0 + 12}" width="10" height="10" rx="2" fill="${col}"/>
        <text x="${x + 28}" y="${y0 + 21}" font-size="11" font-weight="700" class="t-muted">0${i + 1}</text>
        <g transform="translate(${x + 73}, ${y0 + 30}) scale(1.35)">
          <path d="${iconPath}" fill="${col}"/>
        </g>
        <text x="${x + cardW / 2}" y="${y0 + 82}" font-size="14" font-weight="700" text-anchor="middle" class="t-main">${escXml(st.title)}</text>
        <text x="${x + cardW / 2}" y="${y0 + 102}" font-size="11.5" text-anchor="middle" class="t-muted">${escXml(st.sub)}</text>
      </g>
    `);
  });

  const readyFill = mode === "dark" ? "#064E3B" : "#D1FAE5";
  const readyText = mode === "dark" ? "#34D399" : "#065F46";

  const body = `
    ${terminalTopBar(CONFIG.pipeline.command, theme, width)}
    <rect x="${width - 96}" y="12" width="70" height="20" rx="5" fill="${readyFill}" stroke="#10B981" stroke-width="1"/>
    <text x="${width - 61}" y="26" font-size="10.5" font-weight="700" text-anchor="middle" fill="${readyText}">READY</text>
    ${nodes.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderAbout(mode, theme) {
  const width = 1280;
  const commits = CONFIG.about.commits;
  const rowH = 66;
  const height = 74 + commits.length * rowH;
  const textParts = [CONFIG.about.command, "(HEAD -> main)"];
  const rows = [];

  const lineH = (commits.length - 1) * rowH;
  rows.push(`<line x1="42" y1="88" x2="42" y2="${88 + lineH}" stroke="${theme.rainbow[1]}" stroke-width="2.5" stroke-dasharray="4 3"/>`);

  commits.forEach((c, idx) => {
    const y = 88 + idx * rowH;
    const h = shortHash(c.message + c.date);
    const delay = (0.15 + idx * 0.22).toFixed(2);
    const col = c.color || theme.rainbow[idx % theme.rainbow.length];
    const headTag = idx === 0 ? " (HEAD -> main)" : "";
    textParts.push(h, c.message, c.date, headTag);

    rows.push(`
      <g class="row-anim" style="animation-delay:${delay}s">
        <rect x="33" y="${y - 9}" width="18" height="18" rx="4" fill="${col}"/>
        <rect x="68" y="${y - 22}" width="1184" height="46" rx="8" class="panel-bg"/>
        <text x="86" y="${y + 5}" font-size="13.5" font-weight="700" fill="${col}">${h}</text>
        ${idx === 0 ? `<text x="156" y="${y + 5}" font-size="13" font-weight="700" fill="#10B981">(HEAD -&gt; main)</text>` : ""}
        <text x="${idx === 0 ? 290 : 162}" y="${y + 5}" font-size="13.5" class="t-main">${escXml(c.message)}</text>
        <text x="1232" y="${y + 5}" font-size="12.5" text-anchor="end" class="t-muted">${escXml(c.date)}</text>
      </g>
    `);
  });

  const body = `
    ${terminalTopBar(CONFIG.about.command, theme, width)}
    ${rows.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderStack(mode, theme) {
  const tools = CONFIG.stack.tools.slice(0, 16);
  const cols = 8;
  const rowsCount = Math.ceil(tools.length / cols);
  const tileW = 142;
  const tileH = 116;
  const gapX = 13;
  const gapY = 14;
  const width = 1280;
  const height = 74 + rowsCount * (tileH + gapY);
  const startX = 28;
  const startY = 62;
  const tiles = [];
  const textParts = [CONFIG.stack.command, String(tools.length)];

  tools.forEach((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gapX);
    const y = startY + r * (tileH + gapY);
    const delay = (idx * 0.08).toFixed(2);
    const iconPath = resolveIconSvgPath(tool.slug);
    const col = tool.color || theme.rainbow[idx % theme.rainbow.length];
    textParts.push(tool.name);

    tiles.push(`
      <g class="sq-anim" style="animation-delay:${delay}s">
        <rect class="panel-bg" x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10"/>
        <rect x="${x + 10}" y="${y + 10}" width="8" height="8" rx="2" fill="${col}"/>
        <g transform="translate(${x + tileW / 2 - 18}, ${y + 24}) scale(1.5)">
          <path d="${iconPath}" fill="${col}"/>
        </g>
        <text x="${x + tileW / 2}" y="${y + 93}" font-size="13" font-weight="700" text-anchor="middle" class="t-main">${escXml(tool.name)}</text>
      </g>
    `);
  });

  const body = `
    ${terminalTopBar(`${CONFIG.stack.command}  →  ${tools.length}`, theme, width)}
    ${tiles.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderStats(mode, theme, metrics) {
  const width = 630;
  const height = 340;
  const items = [
    { label: metrics.source === "graphql" ? "Commits" : "Contribs", value: metrics.stats.commits, color: "#10B981" },
    { label: "PRs", value: metrics.stats.prs, color: "#38BDF8" },
    { label: "Issues", value: metrics.stats.issues, color: "#F59E0B" },
    { label: "Stars", value: metrics.stats.stars, color: "#FACC15" },
    { label: "Repos", value: metrics.stats.repos, color: "#A855F7" },
  ];
  const maxBlocks = 10;
  const blockH = 14;
  const blockGap = 4;
  const colW = 86;
  const startX = 48;
  const gapX = 28;
  const baseY = 282;
  const towers = [];
  const textParts = ["gh stats --summary", "Sample data"];

  items.forEach((item, i) => {
    const val = Number(item.value ?? 0);
    const blocks = val <= 0 ? 1 : Math.min(maxBlocks, Math.max(2, Math.round(Math.log10(val + 1) * 3.4)));
    const x = startX + i * (colW + gapX);
    textParts.push(item.label, String(val));

    for (let b = 0; b < maxBlocks; b += 1) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      if (b < blocks) {
        const delay = (i * 0.14 + b * 0.06).toFixed(2);
        const opacity = (0.48 + ((b + 1) / blocks) * 0.52).toFixed(2);
        towers.push(
          `<rect class="sq-anim" style="animation-delay:${delay}s" x="${x + 14}" y="${y}" width="${colW - 28}" height="${blockH}" rx="3" fill="${item.color}" opacity="${opacity}"/>`
        );
      } else {
        towers.push(
          `<rect x="${x + 14}" y="${y}" width="${colW - 28}" height="${blockH}" rx="3" fill="${theme.squares[0]}" opacity="0.35"/>`
        );
      }
    }

    const numY = baseY - blocks * (blockH + blockGap) - 10;
    towers.push(`
      <text x="${x + colW / 2}" y="${numY}" font-size="16" font-weight="700" text-anchor="middle" fill="${item.color}">${val}</text>
      <text x="${x + colW / 2}" y="308" font-size="13" font-weight="700" text-anchor="middle" class="t-muted">${escXml(item.label)}</text>
    `);
  });

  const body = `
    ${terminalTopBar("gh stats --summary", theme, width)}
    ${metrics.isSampleStats ? sampleBadge(theme, width - 112, 13) : ""}
    ${towers.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderLanguages(mode, theme, metrics) {
  const width = 630;
  const height = 340;
  const langs = metrics.languages.slice(0, 6);
  const sum = langs.reduce((s, l) => s + l.percent, 0) || 100;
  const counts = langs.map((l) => Math.max(1, Math.round((l.percent / sum) * 100)));
  const diff = 100 - counts.reduce((a, b) => a + b, 0);
  if (counts.length > 0) counts[0] = Math.max(1, counts[0] + diff);

  const flatColors = [];
  langs.forEach((l, idx) => {
    for (let k = 0; k < counts[idx]; k += 1) {
      flatColors.push(l.color);
    }
  });
  while (flatColors.length < 100) flatColors.push(theme.squares[0]);

  const cell = 19;
  const gap = 3;
  const x0 = 32;
  const y0 = 72;
  const cells = [];
  for (let r = 0; r < 10; r += 1) {
    for (let c = 0; c < 10; c += 1) {
      const idx = r * 10 + c;
      const delay = (idx * 0.015).toFixed(2);
      cells.push(
        `<rect class="sq-anim" style="animation-delay:${delay}s" x="${x0 + c * (cell + gap)}" y="${y0 + r * (cell + gap)}" width="${cell}" height="${cell}" rx="4" fill="${flatColors[idx]}"/>`
      );
    }
  }

  const textParts = ["cloc --by-lang --grid-10x10", "Sample data"];
  const legend = [];
  langs.forEach((l, idx) => {
    const ly = 88 + idx * 38;
    const pctStr = `${Number(l.percent).toFixed(1)}%`;
    textParts.push(l.name, pctStr);
    legend.push(`
      <rect x="288" y="${ly - 13}" width="16" height="16" rx="4" fill="${l.color}"/>
      <text x="314" y="${ly}" font-size="14" font-weight="700" class="t-main">${escXml(l.name)}</text>
      <text x="592" y="${ly}" font-size="13.5" text-anchor="end" class="t-muted">${pctStr}</text>
      <rect x="288" y="${ly + 7}" width="304" height="4" rx="2" fill="${theme.squares[0]}"/>
      <rect x="288" y="${ly + 7}" width="${Math.max(8, Math.round((l.percent / 100) * 304))}" height="4" rx="2" fill="${l.color}"/>
    `);
  });

  const body = `
    ${terminalTopBar("cloc --by-lang --grid-10x10", theme, width)}
    ${metrics.isSampleLanguages ? sampleBadge(theme, width - 112, 13) : ""}
    ${cells.join("\n")}
    ${legend.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderStreak(mode, theme, metrics) {
  const width = 1280;
  const height = 286;
  const weeks = metrics.streak.weeks.slice(-52);
  const cell = 13;
  const gap = 3.5;
  const x0 = 32;
  const y0 = 78;
  const palette = theme.streakSquares || theme.squares;
  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };
  const rects = [];
  const longestStart = metrics.streak.longest.start;
  const longestEnd = metrics.streak.longest.end;

  weeks.forEach((w, wi) => {
    (w.contributionDays || []).forEach((d, di) => {
      const lvl = levelMap[d.contributionLevel] ?? (d.contributionCount > 0 ? 2 : 0);
      const inLongest = longestStart && longestEnd && d.date >= longestStart && d.date <= longestEnd && d.contributionCount > 0;
      const delay = inLongest ? (0.4 + wi * 0.03).toFixed(2) : (wi * 0.015).toFixed(2);
      const fill = inLongest ? palette[4] : palette[lvl];
      rects.push(
        `<rect class="${inLongest ? "sq-anim" : ""}" ${inLongest ? `style="animation-delay:${delay}s"` : ""} x="${(x0 + wi * (cell + gap)).toFixed(1)}" y="${(y0 + di * (cell + gap)).toFixed(1)}" width="${cell}" height="${cell}" rx="3" fill="${fill}" opacity="${lvl === 0 ? 0.5 : 1}"/>`
      );
    });
  });

  const statBoxes = [
    { label: "Total Contributions", val: String(metrics.streak.totalContributions), sub: "Past 365 days", color: "#10B981" },
    { label: "Current Streak", val: `${metrics.streak.current.count} days`, sub: metrics.streak.current.start ? `${metrics.streak.current.start} → ${metrics.streak.current.end}` : "Active window", color: "#38BDF8" },
    { label: "Longest Streak", val: `${metrics.streak.longest.count} days`, sub: metrics.streak.longest.start ? `${metrics.streak.longest.start} → ${metrics.streak.longest.end}` : "Peak sprint", color: "#A855F7" },
  ];

  const textParts = ["gh contributions --streak", "Sample data"];
  const boxesXml = statBoxes.map((b, i) => {
    const bx = 918;
    const by = 62 + i * 70;
    textParts.push(b.label, b.val, b.sub);
    return `
      <rect class="panel-bg" x="${bx}" y="${by}" width="334" height="60" rx="9"/>
      <rect x="${bx + 12}" y="${by + 16}" width="10" height="28" rx="3" fill="${b.color}"/>
      <text x="${bx + 32}" y="${by + 24}" font-size="12" class="t-muted">${escXml(b.label)}</text>
      <text x="${bx + 32}" y="${by + 45}" font-size="16" font-weight="700" class="t-main">${escXml(b.val)}</text>
      <text x="${bx + 320}" y="${by + 44}" font-size="11" text-anchor="end" class="t-muted">${escXml(b.sub)}</text>
    `;
  });

  const body = `
    ${terminalTopBar("gh contributions --streak", theme, width)}
    ${metrics.isSampleStreak ? sampleBadge(theme, width - 112, 13) : ""}
    <rect class="panel-bg" x="22" y="62" width="878" height="198" rx="10"/>
    ${rects.join("\n")}
    ${boxesXml.join("\n")}
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts.join(""), body });
}

async function renderProjectsHeader(mode, theme) {
  const width = 1280;
  const height = 82;
  const cmd = CONFIG.projects.command;
  const body = `
    ${terminalTopBar(cmd, theme, width)}
    <rect class="sq-anim" x="28" y="54" width="12" height="12" rx="3" fill="${theme.rainbow[2]}"/>
    <text x="50" y="65" font-size="14" font-weight="700" class="t-main">Featured Cloud, Kubernetes &amp; IaC Repositories</text>
    <text x="${width - 28}" y="65" font-size="12.5" text-anchor="end" class="t-muted">Click any card to inspect repository →</text>
  `;
  return wrapCardSvg({
    width,
    height,
    theme,
    cycleSeconds: CYCLE,
    textForFont: cmd + "Featured Cloud, Kubernetes & IaC Repositories Click any card to inspect repository →",
    body,
  });
}

async function renderProjectCard(mode, theme, proj, idx) {
  const width = 630;
  const height = 228;
  const delay = (idx * 0.16).toFixed(2);
  const accent = proj.accent || theme.rainbow[idx % theme.rainbow.length];
  const words = proj.description.split(" ");
  const lines = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > 52) {
      lines.push(current.trim());
      current = w;
    } else {
      current += " " + w;
    }
  }
  if (current.trim()) lines.push(current.trim());

  const tagsXml = (proj.tags || []).slice(0, 3).map((tag, ti) => {
    const tx = 180 + ti * 138;
    return `
      <rect x="${tx}" y="170" width="126" height="26" rx="6" fill="${theme.panelBg}" stroke="${accent}" stroke-opacity="0.45" stroke-width="1"/>
      <text x="${tx + 63}" y="187" font-size="11.5" font-weight="700" text-anchor="middle" class="t-main">${escXml(tag)}</text>
    `;
  });

  const body = `
    ${terminalTopBar(`repo://${CONFIG.username}/${proj.name}`, theme, width)}
    <g class="row-anim" style="animation-delay:${delay}s">
      <rect x="24" y="64" width="14" height="14" rx="3" fill="${accent}"/>
      <text x="48" y="77" font-size="19" font-weight="700" class="t-main">${escXml(proj.name)}</text>
      <text x="24" y="114" font-size="13.5" class="t-muted">${escXml(lines[0] || "")}</text>
      <text x="24" y="136" font-size="13.5" class="t-muted">${escXml(lines[1] || "")}</text>
      <circle cx="32" cy="183" r="6" fill="${proj.languageColor || accent}"/>
      <text x="46" y="188" font-size="13" font-weight="700" class="t-main">${escXml(proj.language)}</text>
      ${tagsXml.join("\n")}
    </g>
  `;
  const textParts = [CONFIG.username, proj.name, proj.description, proj.language, ...(proj.tags || [])].join("");
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: textParts, body });
}

async function renderLinkCard(mode, theme, link, idx) {
  const width = 300;
  const height = 94;
  const iconPath = resolveIconSvgPath(link.slug);
  const col = link.color || theme.rainbow[idx % theme.rainbow.length];
  const delay = (idx * 0.12).toFixed(2);
  const body = `
    <g class="sq-anim" style="animation-delay:${delay}s">
      <rect x="18" y="21" width="52" height="52" rx="10" class="panel-bg"/>
      <g transform="translate(30, 33) scale(1.15)">
        <path d="${iconPath}" fill="${col}"/>
      </g>
      <text x="86" y="42" font-size="16" font-weight="700" class="t-main">${escXml(link.label)}</text>
      <text x="86" y="65" font-size="12.5" class="t-muted">${escXml(link.handle)}</text>
      <rect x="266" y="38" width="14" height="14" rx="3" fill="${col}"/>
    </g>
  `;
  return wrapCardSvg({ width, height, theme, cycleSeconds: CYCLE, textForFont: link.label + link.handle, body });
}

async function renderFooter(mode, theme) {
  const width = 1280;
  const height = 108;
  const rainbow = theme.rainbow;
  const squares = [];
  for (let i = 0; i < 24; i += 1) {
    const col = rainbow[Math.floor((i / 24) * rainbow.length) % rainbow.length];
    const delay = (i * 0.045).toFixed(2);
    squares.push(
      `<rect class="sq-anim" style="animation-delay:${delay}s" x="${26 + i * 22}" y="62" width="16" height="16" rx="3" fill="${col}"/>`
    );
  }
  const doneCol = mode === "dark" ? "#34D399" : "#059669";
  const body = `
    ${terminalTopBar(CONFIG.footer.command, theme, width)}
    ${squares.join("\n")}
    <text x="${width - 28}" y="75" font-size="14" font-weight="700" text-anchor="end" fill="${doneCol}">${escXml(CONFIG.footer.doneText)} ✓</text>
  `;
  return wrapCardSvg({
    width,
    height,
    theme,
    cycleSeconds: CYCLE,
    textForFont: CONFIG.footer.command + CONFIG.footer.doneText + "✓",
    body,
  });
}

function pictureTag(name, alt, widthAttr) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />
  <img alt="${escXml(alt)}" src="profile/cards/${name}-dark.svg" width="${widthAttr}" />
</picture>`;
}

function buildReadme() {
  const projPairs = [
    [0, 1],
    [2, 3],
  ].map(([a, b]) => `<p align="center">
  <a href="${escXml(CONFIG.projects.items[a].url)}">${pictureTag(`project-${a + 1}`, CONFIG.projects.items[a].name, "49%")}</a>
  <a href="${escXml(CONFIG.projects.items[b].url)}">${pictureTag(`project-${b + 1}`, CONFIG.projects.items[b].name, "49%")}</a>
</p>`).join("\n\n");

  const linkRow = CONFIG.links
    .map((lnk, idx) => `  <a href="${escXml(lnk.url)}">${pictureTag(`link-${idx + 1}`, lnk.label, "23%")}</a>`)
    .join("\n");

  return `<p align="center">
  ${pictureTag("header", `${CONFIG.header.fullName} — Cloud & DevOps Engineer`, "100%")}
</p>

<p align="center">
  ${pictureTag("pipeline", "Live Cloud CI/CD & Kubernetes Architecture Pipeline", "100%")}
</p>

<p align="center">
  ${pictureTag("about", "About Me — git log --graph", "100%")}
</p>

<p align="center">
  ${pictureTag("stack", "Cloud & DevOps Tech Stack", "100%")}
</p>

<p align="center">
  ${pictureTag("stats", "GitHub Stats", "49%")}
  ${pictureTag("languages", "Top Languages 10x10 Grid", "49%")}
</p>

<p align="center">
  ${pictureTag("streak", "GitHub Contribution Graph & Streaks", "100%")}
</p>

<p align="center">
  ${pictureTag("projects-header", "Flagship Cloud & DevOps Projects", "100%")}
</p>

${projPairs}

<p align="center">
${linkRow}
</p>

<p align="center">
  ${pictureTag("footer", "Deployment Complete", "100%")}
</p>
`;
}

function buildPreviewHtml() {
  const cardRows = (suffix) => `
    <img src="profile/cards/header-${suffix}.svg" style="width:100%" />
    <img src="profile/cards/pipeline-${suffix}.svg" style="width:100%" />
    <img src="profile/cards/about-${suffix}.svg" style="width:100%" />
    <img src="profile/cards/stack-${suffix}.svg" style="width:100%" />
    <div class="pair">
      <img src="profile/cards/stats-${suffix}.svg" />
      <img src="profile/cards/languages-${suffix}.svg" />
    </div>
    <img src="profile/cards/streak-${suffix}.svg" style="width:100%" />
    <img src="profile/cards/projects-header-${suffix}.svg" style="width:100%" />
    <div class="pair">
      <img src="profile/cards/project-1-${suffix}.svg" />
      <img src="profile/cards/project-2-${suffix}.svg" />
    </div>
    <div class="pair">
      <img src="profile/cards/project-3-${suffix}.svg" />
      <img src="profile/cards/project-4-${suffix}.svg" />
    </div>
    <div class="links">
      <img src="profile/cards/link-1-${suffix}.svg" />
      <img src="profile/cards/link-2-${suffix}.svg" />
      <img src="profile/cards/link-3-${suffix}.svg" />
      <img src="profile/cards/link-4-${suffix}.svg" />
    </div>
    <img src="profile/cards/footer-${suffix}.svg" style="width:100%" />
  `;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escXml(CONFIG.username)} — GitHub Profile Preview</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0d1117; color: #e6edf3; padding: 24px; }
    .wrap { max-width: 920px; margin: 0 auto 48px; padding: 24px; border-radius: 16px; }
    .dark-box { background: #0d1117; border: 1px solid #30363d; }
    .light-box { background: #ffffff; color: #1f2328; border: 1px solid #d0d7de; }
    h2 { margin: 0 0 16px; font-size: 16px; letter-spacing: 0.02em; }
    .stack { display: flex; flex-direction: column; gap: 10px; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .pair img { width: 100%; }
    .links { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .links img { width: 100%; }
  </style>
</head>
<body>
  <div class="wrap dark-box">
    <h2>Dark Mode Preview (GitHub README width: 896px)</h2>
    <div class="stack">${cardRows("dark")}</div>
  </div>
  <div class="wrap light-box">
    <h2>Light Mode Preview (GitHub README width: 896px)</h2>
    <div class="stack">${cardRows("light")}</div>
  </div>
</body>
</html>
`;
}

async function main() {
  const metrics = loadMetrics();
  const avatarGrid = await sampleAvatarGrid();

  for (const mode of ["light", "dark"]) {
    const theme = CONFIG.theme[mode];
    const outputs = [
      ["header", await renderHeader(mode, theme, avatarGrid)],
      ["pipeline", await renderPipeline(mode, theme)],
      ["about", await renderAbout(mode, theme)],
      ["stack", await renderStack(mode, theme)],
      ["stats", await renderStats(mode, theme, metrics)],
      ["languages", await renderLanguages(mode, theme, metrics)],
      ["streak", await renderStreak(mode, theme, metrics)],
      ["projects-header", await renderProjectsHeader(mode, theme)],
      ["footer", await renderFooter(mode, theme)],
    ];
    for (let i = 0; i < 4; i += 1) {
      outputs.push([`project-${i + 1}`, await renderProjectCard(mode, theme, CONFIG.projects.items[i], i)]);
      outputs.push([`link-${i + 1}`, await renderLinkCard(mode, theme, CONFIG.links[i], i)]);
    }
    for (const [name, svg] of outputs) {
      fs.writeFileSync(path.join(CARDS_DIR, `${name}-${mode}.svg`), svg, "utf8");
    }
  }

  fs.writeFileSync(path.join(ROOT, "README.md"), buildReadme(), "utf8");
  fs.writeFileSync(path.join(ROOT, "preview.html"), buildPreviewHtml(), "utf8");
  console.log(`Rendered ${fs.readdirSync(CARDS_DIR).length} SVG cards, README.md, and preview.html cleanly.`);
}

await main();
