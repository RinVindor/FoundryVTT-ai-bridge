/**
 * World of Darkness 20th adapter (system id "worldofdarkness").
 * The source of rules and policies for WoD: stats, d10 pool scoring, untrained Abilities,
 * health levels, Advantages (Willpower, Blood...), and the V20 rules summary.
 * PC-type actors only for character rolls; older actor types are not supported.
 */

import { isNum, loc, nonEmpty, stripHtml, truncate, describeRoll, dieResults, norm } from "../util.js";

/** Compact stats for a WoD actor. */
function summarizeWoD(actor) {
  const s = actor.system ?? {};
  const out = {};

  // Identity fields (only those filled in)
  out.profile = nonEmpty({
    concept: s.concept, nature: s.nature, demeanor: s.demeanor,
    clan: s.clan, generation: s.generation || undefined, sect: s.sect,
    tribe: s.tribe, auspice: s.auspice, breed: s.breed,
    affiliation: s.affiliation, kith: s.kith, seeming: s.seeming, court: s.court,
    creed: s.creed, house: s.house, caste: s.caste,
  });

  // Attributes grouped by physical/social/mental
  if (s.attributes) {
    const groups = {};
    for (const [k, a] of Object.entries(s.attributes)) {
      if (!a || !isNum(a.value)) continue;
      const g = (groups[a.type ?? "other"] ??= {});
      g[loc(a.label, k)] = a.total ?? a.value;
    }
    out.attributes = groups;
  }

  // Abilities: only those with dots, grouped by talent/skill/knowledge
  if (s.abilities) {
    const groups = {};
    for (const [k, a] of Object.entries(s.abilities)) {
      if (!a || !isNum(a.value) || a.value <= 0) continue;
      const name = loc(a.label, a.altlabel || k) + (a.speciality ? ` (${a.speciality})` : "");
      (groups[a.type ?? "other"] ??= {})[name] = a.value;
    }
    out.abilities = groups;
  }

  // Health: levels, damage taken, current wound penalty
  const h = s.health;
  if (h?.damage) {
    const levels = Object.entries(h)
      .filter(([, v]) => v && isNum(v.total) && v.total > 0 && "penalty" in v)
      .map(([k, v]) => `${loc(v.label, k)}${v.total > 1 ? ` x${v.total}` : ""} (${v.penalty === -99 ? "out" : v.penalty})`);
    out.health = nonEmpty({
      levels,
      damage: { bashing: h.damage.bashing, lethal: h.damage.lethal, aggravated: h.damage.aggravated },
      woundLevel: h.damage.woundlevel ? loc(h.damage.woundlevel, h.damage.woundlevel) : "Healthy",
      woundPenalty: h.damage.woundpenalty,
    });
  }

  // Advantages (willpower, rage, gnosis, blood pool, virtues, path, ...)
  const adv = {};
  const addPool = (k, v) => {
    if (!v || typeof v !== "object") return;
    if (isNum(v.permanent) || isNum(v.temporary)) {
      if (!v.permanent && !v.temporary && !(s.settings?.[`has${k}`])) return;
      adv[loc(v.label, k)] = nonEmpty({ permanent: v.permanent, current: v.temporary, max: v.max });
    } else {
      for (const [k2, v2] of Object.entries(v)) addPool(k2, v2); // e.g. virtues
    }
  };
  // PC-type actors keep advantages as Items; system.advantages is then only a derived copy.
  const hasAdvantageItems = actor.items.some((i) => i.type === "Advantage");
  if (!hasAdvantageItems) for (const [k, v] of Object.entries(s.advantages ?? {})) addPool(k, v);
  // Type-specific top-level pools (mage quintessence/paradox, werewolf renown)
  for (const k of ["quintessence", "paradox"]) addPool(k, s[k]);
  if (s.renown) {
    for (const [k, v] of Object.entries(s.renown)) {
      if (k === "rank") { if (v) adv.Rank = v; } else addPool(k, v);
    }
  }
  out.advantages = adv;

  /* ---- Newer "PC" actor type: abilities, advantages, powers and splat live as Items ---- */
  const groupName = (t) => loc(t, t)?.replace(/^wod\.\w+\./, "") ?? "other";
  const items = actor.items;
  const splat = items.find((i) => i.type === "Splat");
  if (splat) out.profile = { splat: splat.name, ...(out.profile ?? {}) };

  // Abilities on the sheet with no dots, by type, so the AI knows what the character can't do
  const untrained = items.filter((i) => i.type === "Ability" && !(i.system?.value > 0) && i.system?.settings?.isvisible !== false);
  if (untrained.length) {
    const groups = {};
    for (const i of untrained) (groups[groupName(i.system.type)] ??= []).push(i.name);
    out.untrained = groups;
  }

  // Bio fields (PC type keeps them under system.bio, splat-specific ones in splatfields)
  if (s.bio) {
    const sf = {};
    for (const [k, v] of Object.entries(s.bio.splatfields ?? {})) {
      const val = typeof v === "object" ? v?.value : v;
      if (val !== undefined && val !== "" && val !== 0) sf[loc(v?.label, k)] = val;
    }
    out.profile = nonEmpty({ ...(out.profile ?? {}),
      concept: s.bio.concept, nature: s.bio.nature, demeanor: s.bio.demeanor,
      derangement: s.bio.derangement, ...sf });
  }

  const abilityItems = items.filter((i) => i.type === "Ability" && i.system?.value > 0);
  if (abilityItems.length) {
    const groups = out.abilities ?? {};
    for (const i of abilityItems) {
      const name = i.name + (i.system.speciality ? ` (${i.system.speciality})` : "");
      (groups[groupName(i.system.type)] ??= {})[name] = i.system.total || i.system.value;
    }
    out.abilities = groups;
  }

  for (const i of items.filter((x) => x.type === "Advantage")) {
    // Every Advantage item is on the sheet on purpose, so show it even at 0 (e.g. an empty Blood Pool)
    const v = i.system ?? {};
    adv[i.name] = { permanent: v.permanent ?? 0, current: v.temporary ?? 0, max: v.max };
  }

  const powers = items.filter((i) => i.type === "Power");
  if (powers.length) {
    const groups = {};
    for (const p of powers) {
      const g = groupName(p.system?.type ?? "powers");
      const lvl = p.system?.value;
      (groups[g] ??= []).push(isNum(lvl) && lvl > 0 ? `${p.name} ${lvl}` : p.name);
    }
    out.powers = groups;
  }

  const features = items.filter((i) => i.type === "Feature" || i.type === "Trait");
  if (features.length) {
    out.features = features.map((f) => {
      const v = f.system?.value;
      const t = f.system?.type ? `${groupName(f.system.type)}: ` : "";
      return `${t}${f.name}${isNum(v) && v > 0 ? ` ${v}` : ""}`;
    });
  }

  if (s.bio) {
    const bioNotes = [s.bio.background, s.bio.notes, s.bio.appearance]
      .filter((x) => typeof x === "string" && x.trim()).map(stripHtml).join("\n\n");
    if (bioNotes) out.notes = truncate(bioNotes, 1500);
  }

  // Werewolf/changing breed current form
  if (s.shapes) {
    const active = Object.entries(s.shapes).find(([, v]) => v?.isactive);
    if (active) out.form = loc(active[1].label, active[0]);
  }

  // Conditions currently on
  const cond = Object.entries(s.conditions ?? {}).filter(([, v]) => v === true).map(([k]) => k.replace(/^is/, ""));
  if (cond.length) out.conditions = cond;

  const notes = [s.background, s.notes, s.appearance].filter((x) => typeof x === "string" && x.trim())
    .map(stripHtml).join("\n\n");
  if (notes) out.notes = truncate(notes, 1500);
  return nonEmpty(out);
}


/* ---------------- Dice: the table's own dice settings ---------------- */

/** The table's dice rules: the WoD system's own settings. */
function wodRules() {
  const c = CONFIG.worldofdarkness ?? {};
  return {
    usehandleOnes: c.usehandleOnes ?? true, handleOnes: c.handleOnes ?? 1,
    usespecialityAddSuccess: c.usespecialityAddSuccess ?? true, specialityAddSuccess: c.specialityAddSuccess ?? 2,
    usetenAddSuccess: c.usetenAddSuccess ?? false, tenAddSuccess: c.tenAddSuccess ?? 0,
    specialityAllowBotch: c.specialityAllowBotch ?? true, willpowerBonusDice: c.willpowerBonusDice ?? false,
    useexplodingDice: c.useexplodingDice ?? false, lowestDifficulty: c.lowestDifficulty ?? 2,
  };
}

/** The table's dice rules in plain words, for the AI. */
function describeWodRules() {
  const r = wodRules();
  return [
    "Each die showing the difficulty or higher is a success.",
    r.usehandleOnes ? `Each 1 cancels ${r.handleOnes === 1 ? "one success" : `${r.handleOnes} successes`}.` : "1s don't cancel successes.",
    r.usehandleOnes ? "Botch: no die succeeded and at least one 1 was rolled." : "Botch: at least one 1 and no successes left.",
    r.usespecialityAddSuccess ? `With a relevant specialty (Ability 4+), each 10 counts as ${r.specialityAddSuccess} successes.` : "Specialties give no extra successes on 10s.",
    r.usetenAddSuccess ? `Every 10 counts as ${r.tenAddSuccess} successes.` : null,
    r.useexplodingDice ? "10s are re-rolled for more successes (table setting)." : null,
    r.willpowerBonusDice ? "Spending Willpower adds 3 dice and the roll can't botch (table setting)."
      : "Spending Willpower adds one automatic success that 1s can't cancel.",
    r.specialityAllowBotch ? null : "A roll with a specialty can't botch (table setting).",
    `Difficulty is ${r.lowestDifficulty}–10.`,
  ].filter(Boolean);
}

const outcomeText = (n, botch) => botch ? "botch" : n <= 0 ? "failure" : `${n} success${n === 1 ? "" : "es"}`;

/** Score a WoD pool the way the system's roller does (minus re-rolls). */
export function scoreWoD(results, difficulty, { speciality = false, willpower = false } = {}) {
  const r = wodRules();
  difficulty = Math.max(difficulty, r.lowestDifficulty);
  const canBotch = !(willpower && r.willpowerBonusDice);
  let successes = willpower && !r.willpowerBonusDice ? 1 : 0;
  let rolledAny = successes > 0, rolledOne = false;
  for (const v of results) {
    if (v === 10) {
      successes += speciality && r.usespecialityAddSuccess ? r.specialityAddSuccess : r.usetenAddSuccess ? r.tenAddSuccess : 1;
      rolledAny = true;
    } else if (v >= difficulty) {
      successes += 1; rolledAny = true;
    } else if (v === 1) {
      if (r.usehandleOnes && canBotch) successes -= r.handleOnes;
      rolledOne = true;
    }
  }
  if (willpower && !r.willpowerBonusDice && successes < 1) successes = 1;
  else if (successes < 0) successes = 0;
  let botch = successes === 0 && canBotch && rolledOne && (r.usehandleOnes ? !rolledAny : true);
  if (botch && speciality && !r.specialityAllowBotch) botch = false;
  return { successes, outcome: outcomeText(successes, botch), botch };
}

/** WoD: find an Advantage item (Willpower, Bloodpool, Rage...) by loose name. */
function findAdvantage(actor, name) {
  const n = norm(name);
  const advs = actor.items.filter((i) => i.type === "Advantage");
  return advs.find((i) => norm(i.name) === n)
    ?? advs.find((i) => norm(i.name).startsWith(n))
    ?? advs.find((i) => n.startsWith(norm(i.name).slice(0, 5)));
}

/* ---------------- Combat helpers for resolve_attack ---------------- */

/** Who soaks what (V20): mortals soak bashing; vampires bashing and lethal (aggravated with Fortitude only); shifters everything. */
function soakPool(actor, type) {
  const s = actor.system;
  const stamina = Number(s.attributes?.stamina?.total || s.attributes?.stamina?.value) || 0;
  const splat = norm(actor.items.find((i) => i.type === "Splat")?.name ?? "");
  const fortitude = Number(actor.items.find((i) => i.type === "Power" && norm(i.name) === "fortitude")?.system?.value) || 0;
  if (/vampire/.test(splat)) {
    if (type === "aggravated") return { dice: fortitude, what: fortitude ? `Fortitude ${fortitude}` : "no Fortitude: aggravated can't be soaked" };
    return { dice: stamina + fortitude, what: `Stamina ${stamina}${fortitude ? ` + Fortitude ${fortitude}` : ""}` };
  }
  if (/werewolf|changingbreed|shifter|fera/.test(splat)) return { dice: stamina, what: `Stamina ${stamina}` };
  if (type !== "bashing") return { dice: 0, what: `a mortal can't soak ${type}` };
  return { dice: stamina, what: `Stamina ${stamina}` };
}

/** Roll a d10 pool at difficulty 6 to chat (damage and soak rolls never botch). */
async function rollD10s(n, flavor, actor, undo) {
  const roll = await new Roll(`${n}d10`).evaluate();
  const msg = await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${flavor}, difficulty 6` });
  if (msg) undo.push({ op: "delete", uuid: msg.uuid });
  const dice = dieResults([roll], 10);
  return { successes: scoreWoD(dice, 6).successes, dice };
}

/* ---------------- Rules summary (our own words, one topic at a time) ---------------- */

const RULES = {
  dice: () => [
    "A dice pool is Attribute + Ability, rolled as d10s against a difficulty.",
    ...describeWodRules(),
    "How well it went: 1 success marginal, 2 moderate, 3 complete, 4 exceptional, 5+ phenomenal.",
    "Wound penalties remove dice from the pool (the sheet's roller applies them).",
    "Never count dice yourself: use roll_pool / request_roll for characters, or roll_dice / roll_public with a difficulty for any other pool.",
  ],
  difficulty: () => [
    "3 easy, 4 routine, 5 straightforward, 6 standard (the default), 7 challenging, 8 difficult, 9 extremely difficult.",
    "Circumstances raise or lower the difficulty, usually by 1 or 2. It never goes above 10; extra penalties remove dice instead.",
    "Use bonus dice for help (good tools, aid, preparation) and negative bonus for hindrances.",
    "If the pool is at least the difficulty and nothing is at stake, the Storyteller may simply let it succeed without a roll.",
  ],
  untrained: () => [
    "Talents (Alertness, Athletics, Brawl, Empathy…): untrained, roll the Attribute alone at the normal difficulty.",
    "Skills (Drive, Firearms, Melee, Stealth…): untrained, difficulty +1.",
    "Knowledges (Academics, Investigation, Medicine, Occult…): can't be rolled untrained; the character simply doesn't know.",
    "roll_pool and request_roll apply these automatically; for a Knowledge the Storyteller allows anyway, pass untrained_ok: true.",
  ],
  willpower: () => [
    ...describeWodRules().filter((l) => /Willpower/.test(l)),
    "Only one Willpower point per turn for an automatic success, and it must be spent before the roll.",
    "Willpower can also let a character resist a mental or emotional effect for a turn (Storyteller's call).",
    "Characters regain Willpower slowly: a point a session, or by acting to their Nature (Storyteller's call).",
  ],
  specialty: () => [
    "An Ability (or Attribute) at 4+ can have a specialty. It only applies when the roll fits it.",
    ...describeWodRules().filter((l) => /specialty/i.test(l)),
  ],
  actions: () => [
    "Simple action: one roll decides it.",
    "Extended action: roll repeatedly and add up successes until a target total is reached (the Storyteller sets it, often 5-15); a botch can lose the progress.",
    "Resisted action: both sides roll; the one with more successes wins by the difference. Ties go to the defender or the status quo.",
    "Teamwork: helpers roll separately and their successes are added together.",
    "Multiple actions in one turn: the character splits their effort; the first action's pool loses dice for each extra action, and the later actions lose more.",
  ],
  combat: () => [
    "Turn order: Initiative is Dexterity + Wits + 1d10, highest first.",
    "Attack: Dexterity + Brawl (unarmed), Dexterity + Melee (hand weapons), Dexterity + Firearms (guns), usually difficulty 6.",
    "Dodge: Dexterity + Athletics, difficulty 6; each success removes one attack success. Blocking or parrying uses Brawl or Melee.",
    "Damage: roll the weapon's damage dice (Strength-based for punches, kicks and hand weapons) plus one die per attack success beyond the first, difficulty 6. Damage rolls never botch.",
    "Typical damage: punch Strength bashing, kick Strength +1 bashing, knife Strength +1 lethal, sword Strength +2 lethal, pistol 4 lethal.",
    "Soak: roll Stamina at difficulty 6; each success removes one level of damage.",
    "resolve_attack does all of this in one step (attack, damage, soak, apply). Apply other damage with deal_damage and healing with heal (bashing / lethal / aggravated).",
  ],
  damage: () => [
    "Health levels: Bruised (no penalty), Hurt (-1), Injured (-1), Wounded (-2), Mauled (-2), Crippled (-5), Incapacitated.",
    "Bashing: fists, falls. Lethal: blades, bullets. Aggravated: fire, sunlight, claws and fangs of supernatural creatures.",
    "Mortals soak only bashing damage. Vampires soak bashing and lethal with Stamina; aggravated only with Fortitude.",
    "A vampire reduced past Incapacitated by bashing or lethal damage falls into torpor; aggravated damage can destroy them.",
  ],
  healing: () => [
    "Vampires: spend 1 blood point to heal one level of bashing or lethal damage (about one per turn, outside combat or as their action).",
    "Aggravated damage heals far slower for vampires: several blood points and a full day's rest per level.",
    "Mortals heal naturally over days or weeks depending on how badly hurt; medical help (Intelligence + Medicine) speeds it.",
  ],
};

/* ---------------- The adapter ---------------- */

export default {
  id: "worldofdarkness",
  title: "World of Darkness 20th",

  summarize: summarizeWoD,
  /** Item types folded into the summary, so they're left out of the raw item list. */
  coveredItemTypes: ["Ability", "Advantage", "Splat", "Power", "Feature", "Trait"],

  summaryExtras(actor) {
    if (actor.type !== "PC") return {};
    return { howToRoll: "'untrained' lists Abilities with no dots: Talents roll the Attribute alone, Skills at +1 difficulty, Knowledges not at all. " +
      "To roll, call roll_pool (or request_roll for a player's character) with the Attribute and Ability names; it handles untrained Abilities " +
      "and scoring. Never work out dice yourself." };
  },

  combatStatus(actor) {
    const d = actor.system?.health?.damage;
    if (!d) return {};
    const out = {
      damage: `${d.bashing}B/${d.lethal}L/${d.aggravated}A`,
      wound: d.woundlevel ? loc(d.woundlevel, d.woundlevel) : "Healthy",
      woundPenalty: d.woundpenalty,
    };
    const pool = (n) => actor.items.find((i) => i.type === "Advantage" && i.name.toLowerCase().startsWith(n));
    const wp = pool("willpower"), bp = pool("bloodpool") ?? pool("blood pool"), rage = pool("rage"), gnosis = pool("gnosis");
    for (const [k, it] of [["willpower", wp], ["blood", bp], ["rage", rage], ["gnosis", gnosis]]) {
      if (it) out[k] = `${it.system.temporary}/${it.system.permanent || it.system.max}`;
    }
    return out;
  },

  /** Personality fields from the sheet (HTML allowed; the core cleans it). */
  personality(actor) {
    const b = actor.system?.bio ?? {};
    return { concept: b.concept, nature: b.nature, demeanor: b.demeanor, derangement: b.derangement,
      appearance: b.appearance, background: b.background, notes: b.notes };
  },

  /* ---- Rules ---- */

  primer: () => [
    "Dice: pools of d10s (Attribute + Ability) against a difficulty, 6 by default.",
    ...describeWodRules().slice(0, 3),
    "Never count dice or invent rules: roll_pool / request_roll for characters, roll_dice / roll_public with a difficulty for other pools. Results come back already scored.",
  ],
  rules: RULES,
  instructions: () => [
    "World of Darkness dice are never added up: every pool is scored against a difficulty (6 by default) by the tools.",
  ],

  /* ---- roll_dice / roll_public ---- */

  /** With a difficulty a formula must be a plain d10 pool; a pool without one is refused. */
  prepareRoll(formula, difficulty) {
    let f = String(formula ?? "").trim();
    if (!f) throw new Error("formula is required");
    if (difficulty === undefined || difficulty === null) {
      const pool = f.match(/^\s*(\d+)(?:d10)?(?:cs>=?(\d+))?\s*$/i);
      if (pool && pool[2]) difficulty = Number(pool[2]); // "6d10cs>=7" means difficulty 7
      else if (pool) {
        throw new Error(`World of Darkness dice are never added up. Retry with a difficulty (default 6), e.g. ` +
          `formula "${pool[1]}d10", difficulty 6; the result comes back as successes, failure or botch.`);
      }
    }
    if (difficulty !== undefined && difficulty !== null) {
      if (!Number.isInteger(difficulty) || difficulty < 2 || difficulty > 10) throw new Error("difficulty must be 2-10");
      if (/^\d+$/.test(f)) f = `${f}d10`;
      f = f.replace(/(\d+d10)(cs|cf)?[<>=]*\d*/gi, "$1"); // success counting here would ignore 1s
      if (!/^\s*\d+d10\s*$/i.test(f)) throw new Error(`With a difficulty, give a plain d10 pool like "6d10" (got "${formula}")`);
      if (Number(f.match(/\d+/)[0]) > 40) throw new Error("Pool too large (max 40 dice)");
    }
    return { formula: f, difficulty };
  },

  /** A pool with a difficulty is scored, and its meaningless total left out. */
  scoreRoll(roll, { difficulty, specialty }) {
    if (difficulty === undefined || difficulty === null) return null;
    const raw = describeRoll(roll);
    const { successes, outcome } = scoreWoD(dieResults([roll], 10), difficulty, { speciality: !!specialty });
    return { formula: raw.formula, dice: raw.dice.map((d) => d.results).flat(), difficulty, successes, outcome,
      rulesApplied: describeWodRules().slice(0, 3).join(" ") };
  },

  /* ---- Character checks: roll_pool / request_roll ---- */

  checks: {
    /** Attribute + Ability lookup, with the untrained-Ability rules the system's roller doesn't apply. */
    resolve({ tool, actor: a, attribute, ability, difficulty, bonus, untrainedOk }) {
      if (a.type !== "PC" || !a.api) {
        throw new Error(`${a.name} is a legacy "${a.type}" actor; ${tool} supports PC actors only. Use roll_public with e.g. '6d10' and a difficulty instead.`);
      }
      if (!attribute && !ability) throw new Error("Give an attribute, an ability, or both");
      difficulty ??= 6;
      if (!Number.isInteger(difficulty) || difficulty < 2 || difficulty > 10) throw new Error("difficulty must be 2-10");
      if (!Number.isInteger(bonus) || Math.abs(bonus) > 10) throw new Error("bonus must be a whole number between -10 and 10");

      const s = a.system;
      let attrKey = null, attr = null;
      if (attribute) {
        const n = norm(attribute);
        attrKey = Object.keys(s.attributes ?? {}).find((k) => norm(k) === n
          || norm(loc(s.attributes[k]?.label, k)) === n) ?? null;
        attr = attrKey ? s.attributes[attrKey] : null;
        if (!attr) throw new Error(`No attribute "${attribute}". Available: ${Object.keys(s.attributes ?? {}).join(", ")}`);
      }

      // Abilities are Items on PC actors
      let abilityItem = null;
      if (ability) {
        const n = norm(ability);
        abilityItem = a.items.find((i) => i.type === "Ability" && (norm(i.name) === n || norm(i.system?.id) === n));
        if (!abilityItem) {
          const names = a.items.filter((i) => i.type === "Ability").map((i) => i.name);
          throw new Error(`${a.name} has no ability "${ability}". Available: ${names.join(", ")}`);
        }
      }
      const what = [attr && loc(attr.label, attrKey), abilityItem?.name].filter(Boolean).join(" + ");

      // Untrained Abilities (V20)
      let rule, needsRuling = false;
      if (abilityItem && !(Number(abilityItem.system?.value) > 0)) {
        const kind = String(abilityItem.system?.type ?? "").split(".").pop();
        if (kind === "talent") {
          rule = `Untrained Talent (${abilityItem.name}): rolls the Attribute alone, no penalty.`;
        } else if (kind === "skill") {
          const raised = Math.min(difficulty + 1, 10);
          rule = `Untrained Skill (${abilityItem.name}): difficulty +1 (${difficulty} → ${raised}).`;
          difficulty = raised;
        } else if (kind === "knowledge") {
          if (!untrainedOk) {
            throw new Error(`No roll was made. ${a.name} has no training in ${abilityItem.name} (a Knowledge, 0 dots), and under V20 ` +
              "an untrained Knowledge can't be rolled. Narrate that the character simply doesn't know or recognise it: no attempt, " +
              "no partial insight, and don't describe them as knowledgeable. Only if the GM says to let them try, retry with untrained_ok: true.");
          }
          rule = `Untrained Knowledge (${abilityItem.name}): rolled only because the Storyteller allowed it.`;
          needsRuling = true; // the Storyteller's call, so the GM always approves it
        }
      }
      const speciality = !!abilityItem && Number(abilityItem.system?.value) >= 4 && !!abilityItem.system?.speciality;
      return {
        what, difficulty, rule, needsRuling,
        description: `difficulty ${difficulty}${bonus ? `, ${bonus > 0 ? "+" : ""}${bonus} dice` : ""}`,
        // Everything needed to roll later, possibly on a player's client (stored on the roll card)
        data: { attrKey, abilityId: abilityItem?.id ?? null, difficulty, bonus, speciality },
      };
    },

    /** Buttons on a roll-request card. */
    buttons(actor) {
      return [
        { id: "roll", label: "Roll", icon: "fa-solid fa-dice" },
        ...(findAdvantage(actor, "willpower") ? [{ id: "wp", label: "Roll + Willpower", icon: "fa-solid fa-fire" }] : []),
      ];
    },

    /** The option behind roll_pool's use_willpower, and its permission category. */
    spendOption: { id: "wp", category: "resources", label: "spending Willpower" },

    /** Roll with the system's own roller. Returns successes, the d10 results and undo ops for anything spent. */
    async roll(a, data, option) {
      const useWillpower = option === "wp";
      const wpItem = findAdvantage(a, "willpower");
      const wpBefore = wpItem?.system.temporary;
      let message = null;
      const hookId = Hooks.on("createChatMessage", (m) => { if (!message && m.speaker?.actor === a.id) message = m; });
      let successes;
      try {
        const opts = { difficulty: data.difficulty, bonus: data.bonus ?? 0, useWillpower };
        successes = data.abilityId
          ? await a.api.rollAbility(data.abilityId, data.attrKey, opts)
          : await a.api.rollAttribute(data.attrKey, opts);
      } finally {
        Hooks.off("createChatMessage", hookId);
      }
      const undo = [];
      if (message) undo.push({ op: "delete", uuid: message.uuid });
      const wpNow = findAdvantage(a, "willpower")?.system.temporary;
      if (wpItem && wpNow !== wpBefore) undo.push({ op: "update", uuid: wpItem.uuid, data: { "system.temporary": wpBefore } });
      return { successes: Number(successes), dice: dieResults(message?.rolls, 10), undo };
    },

    /**
     * The outcome. The system's roller returns successes but reports a botch as 0, so a 0 is re-checked
     * against the dice with the table's own rules.
     */
    outcome({ successes, dice, data, option }) {
      const n = Number(successes) || 0;
      if (n > 0 || !dice?.length) return { successes: n, outcome: outcomeText(n, false) };
      const botch = scoreWoD(dice, data.difficulty, { speciality: data.speciality, willpower: option === "wp" }).botch;
      return { successes: 0, outcome: botch ? "botch" : "failure" };
    },
  },

  /* ---- deal_damage / heal ---- */

  health(a, amount, damageType) {
    const s = a.system;
    if (!s.health?.damage) return null;
    const type = String(damageType ?? "").toLowerCase();
    if (!["bashing", "lethal", "aggravated"].includes(type)) throw new Error("damage_type must be bashing, lethal or aggravated");
    const d = s.health.damage;
    // PC actors: the system's own API (V20 overflow, wound level recalculated like the sheet does)
    if (a.type === "PC" && a.api?.modifyHealth) {
      const before = { bashing: d.bashing || 0, lethal: d.lethal || 0, aggravated: d.aggravated || 0 };
      const levels = Object.values(s.health).reduce((n, v) => n + (isNum(v?.total) ? v.total : 0), 0);
      if (amount < 0 && !before[type]) {
        throw new Error(`No change possible: ${a.name} has no ${type} damage to heal.`);
      }
      return {
        summary: `${a.name} ${amount > 0 ? `takes ${amount} ${type}` : `heals ${-amount} ${type}`} damage ` +
          `(was ${before.bashing}B/${before.lethal}L/${before.aggravated}A, ${levels} health levels)`,
        async apply(undo) {
          undo.push({ op: "update", uuid: a.uuid, data: { "system.health.damage.bashing": before.bashing,
            "system.health.damage.lethal": before.lethal, "system.health.damage.aggravated": before.aggravated,
            "system.settings.isupdated": false } });
          const after = await a.api.modifyHealth(type, Math.abs(amount), { heal: amount < 0 });
          return { damage: `${after.bashing}B/${after.lethal}L/${after.aggravated}A` };
        },
      };
    }
    const maxLevels = s.traits?.health?.totalhealthlevels?.max
      || Object.values(s.health).reduce((n, v) => n + (isNum(v?.total) ? v.total : 0), 0);
    const totalOther = ["bashing", "lethal", "aggravated"].filter((t) => t !== type).reduce((n, t) => n + (d[t] || 0), 0);
    const before = d[type] || 0;
    const after = Math.max(0, Math.min(before + amount, maxLevels - totalOther));
    if (after === before) {
      throw new Error(`No change possible: ${a.name} has ${before} ${type} and ${maxLevels} health levels total`);
    }
    const verb = after > before ? `takes ${after - before} ${type}` : `heals ${before - after} ${type}`;
    return {
      summary: `${a.name} ${verb} damage (${before} → ${after})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: a.uuid, data: { [`system.health.damage.${type}`]: before } });
        await a.update({ [`system.health.damage.${type}`]: after });
        return {};
      },
    };
  },

  /* ---- resolve_attack: attack roll, damage roll, soak, apply ---- */

  attack(attacker, target, { weapon, ability, damage, damageType, difficulty }) {
    const type = String(damageType ?? "").toLowerCase();
    if (!["bashing", "lethal", "aggravated"].includes(type)) throw new Error("damage_type must be bashing, lethal or aggravated");
    if (!Number.isInteger(damage) || damage < 1 || damage > 15) {
      throw new Error("damage is the weapon's damage dice, 1-15 (punch = Strength, kick = Strength + 1, knife = Strength + 1, sword = Strength + 2, pistol = 4)");
    }
    if (target.type !== "PC" || !target.system?.attributes?.stamina) {
      throw new Error(`${target.name} is a legacy "${target.type}" actor; resolve_attack supports PC actors only.`);
    }
    const check = this.checks.resolve({ tool: "resolve_attack", actor: attacker, attribute: "dexterity",
      ability: ability || "Brawl", difficulty, bonus: 0 });
    const soak = soakPool(target, type);
    const self = this;
    return {
      summary: `${attacker.name} attacks ${target.name}${weapon ? ` with ${weapon}` : ""}: ${check.what} at difficulty ${check.difficulty}, ` +
        `${damage} ${type} damage dice, ${target.name} soaks with ${soak.dice} ${soak.dice ? `dice (${soak.what})` : `(${soak.what})`}`,
      async apply(undo) {
        const rolled = await self.checks.roll(attacker, check.data);
        undo.push(...rolled.undo);
        const hit = self.checks.outcome({ successes: rolled.successes, dice: rolled.dice, data: check.data });
        const out = { attack: `${check.what}: ${hit.outcome}`, attackDice: rolled.dice?.length ? rolled.dice : undefined, rule: check.rule };
        if (hit.successes <= 0) return nonEmpty({ ...out, result: "miss: no damage" });

        const pool = damage + hit.successes - 1;
        const dmg = await rollD10s(pool, `${attacker.name}: ${type} damage (${damage} + ${hit.successes - 1} extra)`, attacker, undo);
        const soaked = soak.dice ? await rollD10s(soak.dice, `${target.name}: soak (${soak.what})`, target, undo) : { successes: 0, dice: [] };
        const net = Math.max(0, dmg.successes - soaked.successes);
        Object.assign(out, { damageRoll: `${pool} dice: ${dmg.successes}`, soak: soak.dice ? `${soak.dice} dice: ${soaked.successes}` : soak.what });
        if (!net) return nonEmpty({ ...out, result: `no damage gets through` });
        const applied = await self.health(target, net, type).apply(undo);
        return nonEmpty({ ...out, result: `${target.name} takes ${net} ${type}`, ...applied });
      },
    };
  },

  /* ---- adjust_resource: Advantage items ---- */

  resource(a, resource, delta) {
    const item = findAdvantage(a, resource ?? "");
    if (!item) {
      const names = a.items.filter((i) => i.type === "Advantage").map((i) => i.name);
      throw new Error(`${a.name} has no resource like "${resource}". Available: ${names.join(", ") || "none"}`);
    }
    const v = item.system;
    // Willpower etc. can't exceed permanent rating; pools like Blood use max
    const cap = /blood|quintessence|gnosis|rage|glamour|pathos/i.test(item.name) ? v.max : (v.permanent || v.max);
    const before = v.temporary ?? 0;
    const after = Math.max(0, Math.min(before + delta, cap));
    if (after === before) throw new Error(`No change possible: ${item.name} is ${before}/${cap}`);
    return {
      summary: `${a.name} ${after < before ? "spends" : "regains"} ${Math.abs(after - before)} ${item.name} (${before} → ${after})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: item.uuid, data: { "system.temporary": before } });
        await item.update({ "system.temporary": after });
        return { resource: item.name, value: `${after}/${cap}` };
      },
    };
  },
};
