/**
 * System adapters, keyed by game.system.id. Each adapter is the source of rules and policies for its
 * game system; whatever it leaves out comes from the generic adapter.
 *
 * Adding a system: write adapters/<system-id>.js (start from generic.js, which documents the contract)
 * and register it below.
 */

import generic from "./generic.js";
import worldofdarkness from "./worldofdarkness.js";
import lastArc from "./last-arc-tactics-analogue.js";

const ADAPTERS = { worldofdarkness, [lastArc.id]: lastArc };

let cached = null;

export { generic };

/** The adapter for the current game system, merged over the generic one. */
export function systemAdapter() {
  if (cached?.forSystem === game.system.id) return cached;
  const own = ADAPTERS[game.system.id];
  cached = { ...generic, ...(own ?? {}), forSystem: game.system.id, builtIn: !!own };
  return cached;
}
