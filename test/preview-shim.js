// Test-preview only: runs the real backend in the browser against sample times,
// with a simulated clock, so the page can be reviewed without touching anything live.
import { route } from "../src/index.js";
import { runSchedule } from "../src/sync.js";
import { RACES, TEAMS, TRACKS } from "../src/config.js";
import sample from "./fixtures/sample-leaderboard.json";
import pilotFixture from "./fixtures/pilot-weeks.json";
import { fixtureWeeks } from "./pilot-fixture.js";

const HOUR = 3_600_000;
const LOCK = Date.parse(TRACKS[0].locksAt);

class MemoryKV {
  constructor() { this.data = new Map(); }
  async get(k, type) { const v = this.data.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; }
  async put(k, v) { this.data.set(k, v); }
}

const page = (rows) =>
  "<table>" + rows.map((r) => `<tr><td>${r.rank}</td><td>${r.time.toFixed(3)}</td><td>${r.name}</td></tr>`).join("") + "</table>";

// Each scenario replays the hourly timer up to a moment in the week.
const SCENARIOS = {
  pilots: { label: "Stats tab (real Weeks 1–3)", at: () => LOCK + 26 * HOUR, hash: "#stats", note: "The Stats tab (renamed from Pilots) with the real Weeks 1–3: Spotlight, Race and Smash stats (season or one week, pilots or teams). Click any pilot for their own page." },
  live: { label: "Live now", at: () => Math.min(Date.now(), LOCK - 30 * HOUR - 17 * 60_000) },
  closing: { label: "Sat 11:20 PM, just before lock", at: () => LOCK - 39 * 60_000 },
  final: { label: "After the lock (final)", at: () => LOCK + 26 * HOUR },
  stats: { label: "Smash Stats (real Track 1 week)", at: () => LOCK + 26 * HOUR, view: "stats", note: "Smash Stats tab with the real Track 1 week: hourly team totals and every new best from Nov 2 to the lock." },
  racestats: { label: "Race Stats (real Week 1)", at: () => LOCK + 26 * HOUR, view: "racestats", note: "Race Stats tab with the real Week 1 race day: sit-outs, tiers and all 320 heat times." },
  week1: { label: "Races, real Week 1 + bonus round", at: () => LOCK + 26 * HOUR, view: "races", note: "The real Week 1 race day with the bonus round. Use the Race director button at the bottom of the Races tab to try editing (password: webleedadmin). Edits stay in this preview." },
  copilot: { label: "Race day notices (example)", at: () => LOCK + 26 * HOUR, view: "races", note: "Week 1's races with made-up race-day notices from the Copilot import, to show how issues appear. The Race director page (password: webleedadmin) shows the import panel." },
  finals: { label: "Finals tab (sample times)", at: () => Date.parse("2026-12-27T20:00:00Z"), hash: "#track-7", note: "The new Finals tab with made-up leaderboard times, as it will look once its leaderboard link is set. It has Smash, Leaderboard and Smash Stats, and no race views. The season tables leave it out." },
  race: { label: "Race day example", at: () => LOCK + 15 * HOUR, view: "races", note: "Made-up lineups and race times, to show how the Races tab fills in. Use the Race director button at the bottom of the Races tab to try editing (password: webleedadmin). Edits stay in this preview." },
};

// Made-up race day: every team has a sit-out picked; tiers 1-3 finished all races, tier 4 is mid-way.
function sampleRaces() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const at = new Date(LOCK + 15 * HOUR).toISOString();
  const sitting = Object.fromEntries(TEAMS.map((t, i) => [t.sponsor, [t.captain, ...t.pilots][[3, 4, 2, 4, 1, 3, 4, 0, 2, 3][i]]]));
  const tiers = {};
  for (let tier = 1; tier <= RACES.tiers; tier++) {
    const results = {};
    const run = tier === 4 ? 5 : RACES.racesPerTier;
    for (let race = 1; race <= run; race++) {
      results[race] = Object.fromEntries(TEAMS.map((t) => [t.sponsor, rand() < 0.03 ? "dnf" : Math.round((40 + tier * 1.5 + rand() * 8) * 1000) / 1000]));
    }
    tiers[tier] = { updatedAt: at, results };
  }
  return { lineup: { updatedAt: at, sitting }, tiers };
}

let clockOffset = 0;
let env = null;

async function setup(name) {
  const target = SCENARIOS[name].at();
  env = { STANDINGS: new MemoryKV() };
  // Preview only: give the Finals a stand-in leaderboard link in its own scenario.
  const fin = TRACKS.find((t) => t.finals);
  if (fin) { if (name === "finals") fin.leaderboardUrl = "https://www.velocidrone.com/leaderboard/0/0/All"; else delete fin.leaderboardUrl; }
  const real = (name === "stats" || name === "racestats" || name === "week1" || name === "copilot") && window.STATS_FIXTURE;
  const fetchImpl = async () => new Response(page(real ? window.STATS_FIXTURE.finalRows : sample.rows), { status: 200 });
  // Two hourly runs before the target moment.
  const lastHour = Math.floor(target / HOUR) * HOUR;
  for (const t of [lastHour - HOUR, lastHour]) await runSchedule(env, t, { fetchImpl, retryDelayMs: 0 });
  if (target >= LOCK) await runSchedule(env, LOCK + 3000, { fetchImpl, retryDelayMs: 0 });
  if (real) {
    await env.STANDINGS.put("history:1", JSON.stringify(window.STATS_FIXTURE.history));
    await env.STANDINGS.put("events:1", JSON.stringify(window.STATS_FIXTURE.events));
    if (window.STATS_FIXTURE.races) {
      const at = new Date(LOCK + 20 * HOUR).toISOString();
      await env.STANDINGS.put("races:1:lineup", JSON.stringify({ sitting: window.STATS_FIXTURE.races.sitting, updatedAt: at }));
      for (const [n, results] of Object.entries(window.STATS_FIXTURE.races.tiers)) await env.STANDINGS.put(`races:1:tier:${n}`, JSON.stringify({ results, updatedAt: at }));
      if (window.STATS_FIXTURE.races.bonus) await env.STANDINGS.put("races:1:bonus", JSON.stringify({ results: window.STATS_FIXTURE.races.bonus, updatedAt: at }));
    }
  }
  if (name === "copilot") {
    const t = (m) => new Date(LOCK + 20 * HOUR + m * 60_000).toISOString();
    await env.STANDINGS.put("races:1:copilot", JSON.stringify({
      enabled: true, phase: "checking", event: "WB-S5-R1", selected: "WB-S5-R1", startedAt: t(-180), lastPollAt: t(0), lastChangeAt: t(-6), cells: {}, decisions: {},
      check: { at: t(0), checked: 416, differences: 1 },
      flags: [
        { level: "error", code: "tie-third", message: "3rd place is tied 54–54 (Wasted Ram v Zeeb team 5) and Copilot doesn't show a clear winner. It needs a league decision before the bonus places count." },
        { level: "warn", code: "hand-edits", message: "1 time was typed in by hand and differs from Copilot, so the hand-entered one was kept: Tier 4 race 1, Two Weeks (here 126.000, Copilot 127.077)." },
        { level: "error", code: "verify", message: "Final check: 1 of 416 times differ from Copilot's results: Tier 4 race 1, Two Weeks (here 126.000, Copilot 127.077)." },
        { level: "info", code: "selected", message: "Copilot's selected event matched (WB-S5-R1) all race day." },
      ],
    }));
  }
  if (name === "race") {
    const sample = sampleRaces();
    await env.STANDINGS.put("races:1:lineup", JSON.stringify(sample.lineup));
    for (const [tier, doc] of Object.entries(sample.tiers)) await env.STANDINGS.put(`races:1:tier:${tier}`, JSON.stringify(doc));
  }
  clockOffset = target - Date.now();
  window.STANDINGS_DEPS = { fetchImpl, retryDelayMs: 0, pilotWeeks: async () => fixtureWeeks(pilotFixture) };
}

window.STANDINGS_NOW = () => Date.now() + clockOffset;
window.STANDINGS_FETCH = async (path, init = {}) => {
  const url = new URL(path, "https://preview.local");
  const ctx = { waitUntil: () => {} };
  const { cache, ...rest } = init;
  return route(new Request(url, rest), url, env, ctx, window.STANDINGS_NOW(), window.STANDINGS_DEPS);
};

window.STANDINGS_PREVIEW = { scenarios: SCENARIOS, setup };
