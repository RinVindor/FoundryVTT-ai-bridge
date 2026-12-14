/**
 * Generic adapter: used for any game system without its own adapter, and for anything a system's
 * adapter leaves out. HP-style health, plain dice formulas, D&D-style personality fields, and no
 * built-in rules summary (the AI uses compendiums and the GM's House Rules journal instead).
 *
 * The adapter contract (every adapter is an object with these members; see worldofdarkness.js for a full one):
 *   id, title
 *   summarize(actor)            compact stats for get_actor_summary
 *   coveredItemTypes            item types already folded into the summary
 *   summaryExtras(actor)        extra fields for get_actor_summary (e.g. how to roll)
 *   combatStatus(actor)         one-glance status for get_combat_state (conditions are added by the core)
 *   personality(actor)          personality / background fields from the sheet (HTML allowed) for get_npc_profile
 *   primer()                    short rules primer for get_world_info, or null
 *   rules                       { topic: () => string[] } for get_rules, or null
 *   instructions()              system-specific lines added to the Storyteller instructions
 *   prepareRoll(formula, diff)  validate a roll_dice / roll_public formula -> { formula, difficulty }
 *   scoreRoll(roll, opts)       scored result for a roll, or null to return the raw dice
 *   checks                      character rolls (roll_pool / request_roll), or null if unsupported:
 *     resolve(args) -> { what, difficulty, rule, needsRuling, description, data }
 *     buttons(actor), spendOption, roll(actor, data, option), outcome({ successes, dice, data, option })
 *   health(actor, amount, type) -> { summary, apply(undo) }, or null if unknown
 *   resource(actor, name, delta) -> { summary, apply(undo) }, or null if unsupported
 *   attack(attacker, target, { weapon, ability, damage, damageType, difficulty }) -> { summary, apply(undo) },
 *                               a whole attack in one step (resolve_attack), or null if unsupported
 *   speed(actor) -> squares the actor can move in one turn (move_token), or null if the system has none
 */

import { isNum, nonEmpty, stripHtml, truncate } from "../util.js";

export default {
  id: "generic",
  title: "Generic",

  /** Common D&D-style paths, numeric leaves only. */
  summarize(actor) {
    const s = actor.system ?? {};
    const out = {};
    const hp = s.attributes?.hp ?? s.hp;
    if (hp && isNum(hp.value)) out.hp = nonEmpty({ value: hp.value, max: hp.max, temp: hp.temp || undefined });
    const ac = s.attributes?.ac?.value ?? s.attributes?.ac ?? s.ac?.value;
    if (isNum(ac)) out.ac = ac;
    if (s.abilities && typeof s.abilities === "object") {
      const ab = {};
      for (const [k, v] of Object.entries(s.abilities)) {
        const n = isNum(v) ? v : v?.value ?? v?.mod;
        if (isNum(n)) ab[k] = n;
      }
      if (Object.keys(ab).length) out.abilities = ab;
    }
    const level = s.details?.level?.value ?? s.details?.level ?? s.details?.cr;
    if (isNum(level)) out.level = level;
    const bio = s.details?.biography?.value ?? s.details?.publicNotes ?? s.biography;
    if (typeof bio === "string" && bio) out.biography = truncate(stripHtml(bio), 1500);
    return out;
  },
  coveredItemTypes: [],
  summaryExtras: () => ({}),

  combatStatus(actor) {
    const s = actor.system ?? {};
    const out = {};
    const hp = s.attributes?.hp ?? s.hp;
    if (hp && isNum(hp.value)) out.hp = `${hp.value}/${hp.max}${hp.temp ? ` (+${hp.temp} temp)` : ""}`;
    const ac = s.attributes?.ac?.value ?? s.ac?.value;
    if (isNum(ac)) out.ac = ac;
    return out;
  },

  personality(actor) {
    const s = actor.system ?? {};
    const d = s.details ?? {};
    const v = (x) => (typeof x === "object" ? x?.value : x);
    return { personality: v(d.trait), ideals: v(d.ideal), bonds: v(d.bond), flaws: v(d.flaw),
      appearance: v(d.appearance), biography: v(d.biography ?? s.biography), notes: v(d.privateNotes ?? d.publicNotes) };
  },

  primer: () => null,
  rules: null,
  instructions: () => [
    "This game system has no built-in rules summary: look rules up with search_compendiums, and follow the GM's House Rules.",
  ],

  prepareRoll(formula, difficulty) {
    const f = String(formula ?? "").trim();
    if (!f) throw new Error("formula is required");
    if (difficulty !== undefined && difficulty !== null) {
      throw new Error(`difficulty is only used by game systems with scored dice pools; ${game.system.title} rolls give a total. Roll "${f}" without it.`);
    }
    return { formula: f, difficulty: undefined };
  },
  scoreRoll: () => null,

  checks: null,

  /** HP systems (dnd5e, pf2e, ...): positive amount = damage. */
  health(a, amount) {
    const s = a.system;
    const path = isNum(s.attributes?.hp?.value) ? "system.attributes.hp" : isNum(s.hp?.value) ? "system.hp" : null;
    if (!path) return null;
    const hp = foundry.utils.getProperty(a, path);
    const before = hp.value;
    const after = Math.max(0, Math.min(before - amount, hp.max ?? Infinity));
    if (after === before) {
      throw new Error(`No change possible: ${a.name} is at ${before}/${hp.max}`);
    }
    return {
      summary: `${a.name} ${amount > 0 ? `takes ${before - after} damage` : `heals ${after - before}`} (HP ${before} → ${after})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: a.uuid, data: { [`${path}.value`]: before } });
        await a.update({ [`${path}.value`]: after });
        return { hp: `${after}/${hp.max}` };
      },
    };
  },

  resource: () => null,

  attack: () => null,
  speed: () => null,
};
