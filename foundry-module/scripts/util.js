/**
 * Small helpers shared by the bridge core (main.js) and the system adapters.
 * Nothing here depends on a particular game system.
 */

export const MODULE_ID = "ai-dm-bridge";
export const MAX_TEXT = 4000; // cap on characters returned per document, keeps small local models happy

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Localize a key, or fall back when the key has no translation. */
export const loc = (key, fallback) => {
  if (!key) return fallback;
  const t = game.i18n.localize(key);
  return t && t !== key ? t : fallback;
};

/** Drop undefined / null / "" / {} values, so results stay short for small models. */
export const nonEmpty = (o) => Object.fromEntries(
  Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" &&
    !(typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0)));

export function stripHtml(html) {
  if (!html) return "";
  const div = document.createElement("div");
  // Keep paragraph/heading/list structure: break lines around block elements
  div.innerHTML = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|table|ul|ol)>/gi, "$&\n")
    .replace(/<li[^>]*>/gi, "$&• ");
  // Turn Foundry content links @UUID[...]{Label} into just the label
  return (div.textContent || "")
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function truncate(s, n = MAX_TEXT) {
  return s.length > n ? s.slice(0, n) + " …[truncated]" : s;
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Turn a Foundry Roll into something an AI can reason about. */
export function describeRoll(roll) {
  return {
    formula: roll.formula,
    total: roll.total,
    dice: roll.dice.map((d) => ({
      die: `d${d.faces}`,
      results: d.results.filter((r) => r.active !== false).map((r) => r.result),
      ...(d.results.some((r) => r.success !== undefined) ? {
        successes: d.results.filter((r) => r.success).length,
        failures: d.results.filter((r) => r.failure).length,
      } : {}),
    })),
  };
}

/** All results of dice with the given number of faces, from rolls or a chat message's rolls, as plain numbers. */
export function dieResults(rolls, faces) {
  return (rolls ?? []).flatMap((roll) => roll.dice.filter((d) => d.faces === faces)
    .flatMap((d) => d.results.filter((x) => x.active !== false).map((x) => x.result)));
}

/** Loose name matching: "Blood Pool" = "bloodpool" = "BLOOD-POOL". */
export const norm = (x) => String(x ?? "").toLowerCase().replace(/[^a-z]/g, "");
