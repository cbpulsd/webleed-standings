// Stats data kept in the repo for hours a track ran before this site recorded them.
import track1 from "./track1.js";
import track2 from "./track2.js";
import track3 from "./track3.js";
import track4 from "./track4.js";
import track5 from "./track5.js";
import track6 from "./track6.js";
import track7 from "./track7.js";

const SEEDS = { 1: track1, 2: track2, 3: track3, 4: track4, 5: track5, 6: track6, 7: track7 };

// Tests can pass their own seeds (env.STATS_SEEDS) in place of the real ones.
export const seedFor = (id, seeds = SEEDS) => seeds[id] || { history: [], events: [] };
