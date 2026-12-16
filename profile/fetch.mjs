import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIG_PATH = path.join(ROOT, "profile", "config.json");
const DATA_DIR = path.join(ROOT, "profile", "data");
const OUT_PATH = path.join(DATA_DIR, "github.json");

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const username = config.username;
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

const GRAPHQL_QUERY = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes {
        name
        isFork
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  let longest = { count: 0, start: "", end: "" };
  let curLen = 0;
  let curStart = "";
  for (const d of days) {
    if (d.contributionCount > 0) {
      if (curLen === 0) curStart = d.date;
      curLen += 1;
      if (curLen > longest.count) {
        longest = { count: curLen, start: curStart, end: d.date };
      }
    } else {
      curLen = 0;
      curStart = "";
    }
  }

  let current = { count: 0, start: "", end: "" };
  const nonEmpty = [...days];
  let idx = nonEmpty.length - 1;
  if (idx >= 0 && nonEmpty[idx].contributionCount === 0) {
    idx -= 1; // Today may have 0 commits yet while yesterday ended active streak
  }
  while (idx >= 0 && nonEmpty[idx].contributionCount > 0) {
    if (!current.end) current.end = nonEmpty[idx].date;
    current.start = nonEmpty[idx].date;
    current.count += 1;
    idx -= 1;
  }
  return { current, longest };
}

async function fetchGraphQL() {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "chandra-pwr-profile-cards",
    },
    body: JSON.stringify({ query: GRAPHQL_QUERY, variables: { login: username } }),
  });
  if (!res.ok) {
    throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
  const payload = await res.json();
  if (payload.errors?.length) {
    throw new Error(`GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }
  const user = payload.data.user;
  const cc = user.contributionsCollection;
  const weeks = cc.contributionCalendar.weeks;
  const days = weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(days);

  const repoNodes = user.repositories.nodes || [];
  let stars = 0;
  const langTotals = new Map();
  for (const repo of repoNodes) {
    stars += repo.stargazerCount || 0;
    if (repo.isFork) continue;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node.name;
      const prev = langTotals.get(name) || { name, color: edge.node.color || "#38BDF8", size: 0 };
      prev.size += edge.size;
      langTotals.set(name, prev);
    }
  }
  const sortedLangs = [...langTotals.values()].sort((a, b) => b.size - a.size);
  const totalBytes = sortedLangs.reduce((s, l) => s + l.size, 0) || 1;
  const languages = sortedLangs.slice(0, 6).map((l) => ({
    name: l.name,
    color: l.color,
    percent: Number(((l.size / totalBytes) * 100).toFixed(1)),
  }));

  return {
    fetchedAt: new Date().toISOString(),
    source: "graphql",
    isSampleStats: false,
    isSampleLanguages: false,
    isSampleStreak: false,
    stats: {
      commits: cc.totalCommitContributions + (cc.restrictedContributionsCount || 0),
      prs: cc.totalPullRequestContributions,
      issues: cc.totalIssueContributions,
      stars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    languages,
    streak: {
      totalContributions: cc.contributionCalendar.totalContributions,
      current: streaks.current,
      longest: streaks.longest,
      weeks,
    },
  };
}

async function fetchPublicContributions() {
  const res = await fetch(`https://github.com/users/${encodeURIComponent(username)}/contributions`, {
    headers: { "User-Agent": "chandra-pwr-profile" },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in the last year/i);
  const totalContributions = totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : 0;

  const cellRegex = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"/g;
  const days = [];
  const levelCounts = [0, 1, 3, 6, 9];
  let m;
  while ((m = cellRegex.exec(html)) !== null) {
    const levelNum = Number(m[2]);
    const levelNames = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
    days.push({
      date: m[1],
      contributionCount: levelCounts[levelNum] || 0,
      contributionLevel: levelNames[levelNum] || "NONE",
    });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push({ contributionDays: days.slice(i, i + 7) });
  }
  const streaks = computeStreaks(days);
  return {
    totalContributions,
    current: streaks.current,
    longest: streaks.longest,
    weeks,
  };
}

async function fetchPublicRestFallback() {
  const headers = { "User-Agent": "chandra-pwr-profile-cards", Accept: "application/vnd.github+json" };
  const [uRes, rRes, prRes, issueRes, streak] = await Promise.all([
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers }),
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100`, { headers }),
    fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`author:${username} type:pr`)}`, { headers }),
    fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`author:${username} type:issue`)}`, { headers }),
    fetchPublicContributions().catch(() => null),
  ]);
  if (!uRes.ok || !rRes.ok) {
    throw new Error(`REST HTTP ${uRes.status}/${rRes.status}`);
  }
  const user = await uRes.json();
  const repos = await rRes.json();
  const prJson = prRes.ok ? await prRes.json() : {};
  const issueJson = issueRes.ok ? await issueRes.json() : {};

  let stars = 0;
  const langBytes = new Map();
  const nonForks = repos.filter((r) => !r.fork);
  const langResults = await Promise.all(
    nonForks.map(async (r) => {
      try {
        const lr = await fetch(r.languages_url, { headers });
        return lr.ok ? await lr.json() : {};
      } catch {
        return {};
      }
    })
  );
  for (const r of repos) {
    stars += r.stargazers_count || 0;
  }
  for (const lmap of langResults) {
    for (const [lang, bytes] of Object.entries(lmap)) {
      langBytes.set(lang, (langBytes.get(lang) || 0) + Number(bytes || 0));
    }
  }
  const palette = {
    HCL: "#844FBA",
    JavaScript: "#F1E05A",
    TypeScript: "#3178C6",
    Shell: "#22C55E",
    Java: "#F97316",
    HTML: "#E34C26",
    CSS: "#A855F7",
    "Go Template": "#22D3EE",
    Go: "#00ADD8",
    Python: "#3572A5",
    Dockerfile: "#38BDF8",
  };
  const totalSize = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
  const languages = [...langBytes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, size]) => ({
      name,
      color: palette[name] || "#38BDF8",
      percent: Number(((size / totalSize) * 100).toFixed(1)),
    }));

  return {
    fetchedAt: new Date().toISOString(),
    source: "rest-public-live",
    isSampleStats: !streak,
    isSampleLanguages: languages.length === 0,
    isSampleStreak: !streak,
    stats: {
      commits: streak ? streak.totalContributions : null,
      prs: prJson.total_count ?? 0,
      issues: issueJson.total_count ?? 0,
      stars,
      repos: user.public_repos ?? repos.length,
      followers: user.followers ?? 0,
    },
    languages,
    streak,
  };
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!token) {
    console.log("No GITHUB_TOKEN found; trying public REST repo summary (GraphQL stats/streak remain Sample data until Actions runs with GITHUB_TOKEN).");
    try {
      const partial = await fetchPublicRestFallback();
      fs.writeFileSync(OUT_PATH, JSON.stringify(partial, null, 2) + "\n");
      console.log(`Saved partial REST data to ${OUT_PATH}`);
    } catch (err) {
      console.log(`Skipping live fetch (${err.message}); renderer will use Sample data cleanly.`);
    }
    return;
  }

  try {
    const data = await fetchGraphQL();
    fs.writeFileSync(OUT_PATH, JSON.stringify(data, null, 2) + "\n");
    console.log(`Fetched live GitHub GraphQL data for ${username} -> ${OUT_PATH}`);
  } catch (err) {
    console.warn(`GitHub GraphQL fetch failed (${err.message}); keeping previous or Sample data.`);
  }
}

await main();
