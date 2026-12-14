/**
 * Last Arc: Tactics Analogue adapter (system id "last-arc-tactics-analogue").
 * A d20 system: checks are 1d20 + modifier against a target number (DC) the GM sets.
 * Rolls, damage and healing go through the system's own actor methods, so its rules
 * (untrained skills, Take 10/20, situational bonuses, Misfortune, Damage Reduction,
 * temporary HP, Break Gauge) apply exactly as they do from the sheet.
 */

import { isNum, loc, nonEmpty, stripHtml, truncate, describeRoll, dieResults, norm } from "../util.js";

const cap = (k) => k.charAt(0).toUpperCase() + k.slice(1);
const attrLabel = (k) => loc(`LASTARC.Attribute${cap(k)}`, k);
const skillLabel = (k) => loc(`LASTARC.Skill${cap(k)}`, k);
const weaponSkillLabel = (k) => loc(`LASTARC.WeaponSkill${cap(k)}`, k);
const defenceLabel = (k) => loc(`LASTARC.Defence${cap(k)}`, k);
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);

/** The difficulty ladder the AI picks a DC from (it must always give one). */
const DC_LADDER = "DC 5 very easy, 10 easy, 15 moderate, 20 hard, 25 very hard, 30 nearly impossible";

/** Item types folded into the summary (they set race/class/size/ethos). */
const PROFILE_ITEMS = ["race", "class", "advancedClass", "size", "ethos"];

function summarize(actor) {
  const s = actor.system ?? {};
  const out = {};
  const d = s.details ?? {};
  out.profile = nonEmpty({ level: d.level, race: d.race, class: d.class, ethos: d.ethos, size: d.size,
    xp: actor.type === "character" ? d.xp : undefined });

  const hp = s.resources?.hp, mp = s.resources?.mp;
  out.resources = nonEmpty({
    hp: hp && isNum(hp.value) ? `${hp.value}/${hp.max}${hp.temp ? ` (+${hp.temp} temp)` : ""}` : undefined,
    mp: mp && isNum(mp.value) && (mp.max || mp.value) ? `${mp.value}/${mp.max}` : undefined,
  });

  if (s.attributes) {
    out.attributes = Object.fromEntries(Object.entries(s.attributes)
      .filter(([, a]) => isNum(a?.mod))
      .map(([k, a]) => [attrLabel(k), `${a.total ?? a.value} (${signed(a.mod + (a.misc ?? 0))})`]));
  }
  if (s.defences) {
    out.defences = Object.fromEntries(Object.entries(s.defences)
      .filter(([, v]) => isNum(v?.total)).map(([k, v]) => [defenceLabel(k), v.total]));
  }
  out.combat = nonEmpty({
    breakThreshold: s.breakThreshold?.total,
    damageReduction: s.damageReduction?.total || undefined,
    initiativeDie: s.initiative?.die ? `${s.initiative.die}${s.initiative.misc ? signed(s.initiative.misc) : ""}` : undefined,
  });
  const bg = s.breakGauge;
  if (bg && isNum(bg.value)) {
    out.breakGauge = nonEmpty({ step: `${bg.value}/5`, state: bg.label ? loc(bg.label, bg.label) : undefined,
      penalty: bg.penalty || undefined, broken: bg.broken || undefined });
  }

  // Skills: trained ones with their totals; the rest named, so the AI knows what's untrained
  if (s.skills) {
    const trained = {}, untrained = [];
    for (const [k, v] of Object.entries(s.skills)) {
      if (!isNum(v?.total)) continue;
      if (v.trained) trained[skillLabel(k)] = signed(v.total);
      else untrained.push(`${skillLabel(k)} ${signed(v.total)}`);
    }
    out.skills = nonEmpty({ trained, untrained: untrained.length ? untrained.join(", ") : undefined });
  }
  const fields = (s.skillFieldTotals ?? []).filter((f) => f?.label);
  if (fields.length) {
    out.skillFields = Object.fromEntries(fields.map((f) =>
      [`${skillLabel(f.skill)} (${f.label})`, `${signed(f.total)}${f.trained ? "" : " untrained"}`]));
  }
  if (s.weaponSkills) {
    out.weaponSkills = Object.fromEntries(Object.entries(s.weaponSkills)
      .filter(([, v]) => isNum(v?.total))
      .map(([k, v]) => [weaponSkillLabel(k), `${signed(v.total)}${v.proficient === false ? " (not proficient)" : ""}`]));
  }
  if (s.npc) out.npc = nonEmpty({ xpReward: s.npc.xpReward, passivePerception: s.npc.passivePerception });
  const bio = d.biography;
  if (typeof bio === "string" && bio.trim()) out.biography = truncate(stripHtml(bio), 1500);
  return nonEmpty(out);
}

/** Find what a check names: a skill, Lore/Perform field, weapon skill, defence or attribute. */
function findCheck(a, attribute, ability) {
  const s = a.system;
  const want = norm(ability || attribute);
  const match = (k, label) => norm(k) === want || norm(label) === want;
  if (ability) {
    for (const f of s.skillFieldTotals ?? []) {
      const full = `${skillLabel(f.skill)} (${f.label})`;
      if (f?.label && (norm(full) === want || norm(`${f.skill}${f.label}`) === want || norm(f.label) === want)) {
        return { kind: "field", key: f.index, what: full };
      }
    }
    for (const k of Object.keys(s.skills ?? {})) if (match(k, skillLabel(k))) return { kind: "skill", key: k, what: skillLabel(k) };
    for (const k of Object.keys(s.weaponSkills ?? {})) if (match(k, weaponSkillLabel(k))) return { kind: "weaponSkill", key: k, what: weaponSkillLabel(k) };
  }
  for (const k of Object.keys(s.defences ?? {})) if (match(k, defenceLabel(k))) return { kind: "defence", key: k, what: defenceLabel(k) };
  for (const k of Object.keys(s.attributes ?? {})) if (match(k, attrLabel(k))) return { kind: "attribute", key: k, what: attrLabel(k) };
  const list = [
    ...Object.keys(s.skills ?? {}).map(skillLabel),
    ...(s.skillFieldTotals ?? []).filter((f) => f?.label).map((f) => `${skillLabel(f.skill)} (${f.label})`),
    ...Object.keys(s.weaponSkills ?? {}).map(weaponSkillLabel),
    ...Object.keys(s.defences ?? {}).map(defenceLabel),
    ...Object.keys(s.attributes ?? {}).map(attrLabel),
  ];
  throw new Error(`${a.name} has no check called "${ability || attribute}". Available: ${list.join(", ")}`);
}

/* ---------------- Rules summary (written in our own words from the system's own code) ---------------- */

const RULES = {
  checks: () => [
    "A check is 1d20 + a modifier against a target number (DC) the GM sets. Meet or beat the DC to succeed.",
    DC_LADDER + ".",
    "Kinds of check: an attribute (Str, Agi, Vit, Int, Mnd, Chr), a skill, a Lore/Perform field, or a defence. Attacks are not checks: use resolve_attack.",
    "The Break Gauge penalty applies to checks; the sheet adds it automatically.",
    "Never add the dice up yourself: request_roll (the player rolls) or roll_pool, with the check's name and a DC. The result comes back as the total and whether it beat the DC.",
  ],
  skills: () => [
    "Skills add the character's level bonus, the skill's attribute modifier and, when trained, a trained bonus.",
    "Some skills can only be used trained (or only by certain classes). The character sheet refuses those untrained checks; narrate that the character can't attempt it.",
    "Lore and Perform are split into fields (e.g. Lore (Arcane), Perform (Dance)); each field is trained on its own.",
    "Out of combat some skills allow Take 10 or Take 20; the sheet offers it to the player when it applies.",
    "Situational bonuses (gear, Aid Another +2, and similar) are offered in the roll dialog, so don't add them to the DC.",
  ],
  defences: () => [
    "Three defences: Reflex (Agi), Fortitude (Vit) and Will (Mnd). Each is 10 + level + attribute modifier + bonuses.",
    "Attacks roll against Reflex unless the attack says otherwise; Fortitude and Will resist effects that target the body or mind.",
    "Break Threshold is Fortitude plus size and other bonuses: damage that beats it shifts the Break Gauge.",
  ],
  damage: () => [
    "Damage is reduced by Damage Reduction (from armour) after resistances and weaknesses (resistance halves, weakness x1.5).",
    "Temporary HP is lost first and isn't raised by healing.",
    "A hit whose damage beats the Break Threshold raises the Break Gauge one step.",
    "For a weapon or natural attack use resolve_attack: it rolls the hit, damage, DR and Break Gauge with the system's own rules in one step. For other damage use deal_damage, and heal for healing. Give damage_type when the attack has one (slashing, piercing, bludgeoning, fire, ice, lightning, earth, wind, light, dark, unaspected).",
  ],
  breakgauge: () => [
    "The Break Gauge runs from 0 to 5. Each step adds a penalty to checks and defences: 0, -1, -2, -5, -10, and at 5 the creature is Broken.",
    "It rises when a hit's damage beats the Break Threshold.",
  ],
  resources: () => [
    "HP (hit points) and MP (mana points, spent on spells and technicks).",
    "Spend or restore MP with adjust_resource (resource 'MP'). HP changes go through deal_damage and heal.",
  ],
};

/* ---------------- The adapter ---------------- */

export default {
  id: "last-arc-tactics-analogue",
  title: "Last Arc: Tactics Analogue",

  summarize,
  coveredItemTypes: PROFILE_ITEMS,

  summaryExtras(actor) {
    if (!["character", "npc", "beast"].includes(actor.type)) return {};
    return { howToRoll: "For a check call request_roll (a player's character) or roll_pool with the skill, Lore/Perform field, weapon skill, " +
      `defence or attribute as 'ability' (or 'attribute'), and always a DC: ${DC_LADDER}. The sheet applies training and bonuses. Never add dice yourself.` };
  },

  combatStatus(actor) {
    const s = actor.system ?? {};
    const out = {};
    const hp = s.resources?.hp, mp = s.resources?.mp;
    if (hp && isNum(hp.value)) out.hp = `${hp.value}/${hp.max}${hp.temp ? ` (+${hp.temp} temp)` : ""}`;
    if (mp && isNum(mp.value) && mp.max) out.mp = `${mp.value}/${mp.max}`;
    if (isNum(s.breakGauge?.value) && s.breakGauge.value > 0) {
      out.breakGauge = `${s.breakGauge.value}/5${s.breakGauge.broken ? " (Broken)" : ""}, ${signed(s.breakGauge.penalty ?? 0)}`;
    }
    if (isNum(s.defences?.reflex?.total)) out.reflex = s.defences.reflex.total;
    return out;
  },

  personality(actor) {
    return { biography: actor.system?.details?.biography };
  },

  primer: () => [
    "Checks: 1d20 + modifier against a DC the GM sets; meet or beat it to succeed.",
    `Always give a DC: ${DC_LADDER}.`,
    "Never add dice yourself: request_roll / roll_pool for characters' checks; roll_dice / roll_public with a difficulty (the DC) for any other d20 roll.",
  ],
  rules: RULES,
  instructions: () => [
    "Last Arc checks are 1d20 + modifier against a DC. Always state the DC you're using; the tools say whether the roll beat it.",
    "The system's own Optional Rules compendium has more rules: search_compendiums for anything get_rules doesn't cover.",
  ],

  /* ---- roll_dice / roll_public: a difficulty is the DC of a d20 roll ---- */

  prepareRoll(formula, difficulty) {
    const f = String(formula ?? "").trim();
    if (!f) throw new Error("formula is required");
    if (difficulty !== undefined && difficulty !== null) {
      if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 60) throw new Error("difficulty (the DC) must be 1-60");
      if (!/^\s*1d20\b/i.test(f)) throw new Error(`A DC only applies to a d20 roll like "1d20+5" (got "${f}")`);
    }
    return { formula: f, difficulty: difficulty ?? undefined };
  },

  scoreRoll(roll, { difficulty }) {
    if (difficulty === undefined || difficulty === null) return null;
    const margin = roll.total - difficulty;
    return { ...describeRoll(roll), dc: difficulty,
      outcome: margin >= 0 ? `success by ${margin}` : `failure by ${-margin}` };
  },

  /* ---- Character checks: roll_pool / request_roll ---- */

  checks: {
    resolve({ tool, actor: a, attribute, ability, difficulty, bonus }) {
      if (!["character", "npc", "beast"].includes(a.type)) throw new Error(`${a.name} is a ${a.type}; ${tool} works for characters, NPCs and beasts`);
      if (!attribute && !ability) throw new Error("Give the check: a skill, Lore/Perform field, weapon skill or defence as 'ability', or an attribute");
      if (difficulty === undefined || difficulty === null) {
        throw new Error(`Give a DC (difficulty) for this check: ${DC_LADDER}.`);
      }
      if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 60) throw new Error("difficulty (the DC) must be 1-60");
      if (bonus) {
        throw new Error("Last Arc has no bonus dice: situational bonuses are chosen in the roll dialog. Retry without bonus (adjust the DC instead if it's the task that's easier or harder).");
      }
      const c = findCheck(a, attribute, ability);
      if (c.kind === "weaponSkill") {
        throw new Error(`No roll was made. For an attack with ${c.what} call resolve_attack (attacker, target, weapon) instead: it rolls the hit and the damage and applies them in one step.`);
      }
      const s = a.system;
      let rule;
      if (c.kind === "skill" && !s.skills[c.key]?.trained) rule = `${c.what} is untrained: the sheet decides whether it can be attempted.`;
      if (c.kind === "field" && !s.skillFieldTotals?.[c.key]?.trained) rule = `${c.what} is untrained: the sheet decides whether it can be attempted.`;
      return {
        what: c.what, difficulty, rule, needsRuling: false,
        description: `DC ${difficulty}`,
        data: { kind: c.kind, key: c.key, dc: difficulty },
      };
    },

    buttons: () => [{ id: "roll", label: "Roll", icon: "fa-solid fa-dice-d20" }],
    spendOption: null,

    /** Roll with the sheet's own method; it may show the roller its own dialogs (Take 10/20, situational bonuses). */
    async roll(a, data) {
      let message = null;
      const hookId = Hooks.on("createChatMessage", (m) => { if (!message && m.speaker?.actor === a.id && m.rolls?.length) message = m; });
      let roll;
      try {
        if (data.kind === "skill") roll = await a.rollSkill(data.key);
        else if (data.kind === "field") roll = await a.rollSkillField(data.key);
        else if (data.kind === "weaponSkill") roll = await a.rollWeaponSkill(data.key);
        else if (data.kind === "defence") roll = await a.rollDefence(data.key);
        else roll = await a.rollAttribute(data.key);
      } finally {
        Hooks.off("createChatMessage", hookId);
      }
      const undo = message ? [{ op: "delete", uuid: message.uuid }] : [];
      if (!roll) return { refused: "The sheet didn't roll it (an untrained check it doesn't allow, or the roller cancelled).", undo };
      const d20 = dieResults([roll], 20);
      return { total: roll.total, natural: d20[0], dice: d20, undo };
    },

    outcome({ total, natural, refused, data }) {
      if (refused || !isNum(total)) {
        return { outcome: "not rolled", note: `${String(refused ?? "No result.").slice(0, 300)} Narrate that the character can't attempt it.` };
      }
      const margin = total - data.dc;
      return nonEmpty({ total, dc: data.dc,
        outcome: margin >= 0 ? `success by ${margin}` : `failure by ${-margin}`,
        natural: natural === 20 || natural === 1 ? `natural ${natural}` : undefined });
    },
  },

  /* ---- deal_damage / heal: the system's own damage and healing ---- */

  health(a, amount, damageType) {
    const hp = a.system?.resources?.hp;
    if (!hp || typeof a.applyDamage !== "function") return null;
    const type = damageType ? String(damageType).toLowerCase() : null;
    const types = ["slashing", "piercing", "bludgeoning", "fire", "ice", "lightning", "earth", "wind", "light", "dark", "unaspected"];
    if (type && !types.includes(type)) throw new Error(`damage_type must be one of: ${types.join(", ")}`);
    if (amount < 0 && hp.value >= hp.max) throw new Error(`No change possible: ${a.name} is already at full HP (${hp.value}/${hp.max}).`);
    const before = { "system.resources.hp.value": hp.value, "system.resources.hp.temp": hp.temp ?? 0,
      "system.breakGauge.value": a.system.breakGauge?.value ?? 0 };
    return {
      summary: amount > 0
        ? `${a.name} takes ${amount}${type ? ` ${type}` : ""} damage before Damage Reduction (was HP ${hp.value}/${hp.max})`
        : `${a.name} heals ${-amount} HP (was ${hp.value}/${hp.max})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: a.uuid, data: before });
        if (amount > 0) {
          const r = await a.applyDamage(amount, { damageType: type });
          return nonEmpty({ damageDealt: r.damageDealt, reducedBy: r.damageReduction || undefined,
            absorbedByTemp: r.absorbedByTemp || undefined, hp: `${r.hpAfter}/${a.system.resources.hp.max}`,
            affinity: r.affinity || undefined, immune: r.immune || undefined,
            breakGaugeRose: r.gaugeShifted || undefined, lethalRisk: r.lethalRisk || undefined });
        }
        const r = await a.applyHealing(-amount);
        return { healed: r.hpHealed, hp: `${r.hpAfter}/${a.system.resources.hp.max}`,
          note: r.hpHealed ? undefined : "No healing took hold (a status such as Disease or Zombify may prevent it)." };
      },
    };
  },

  /* ---- resolve_attack: the system's own attack (hit roll, damage, DR, Break Gauge) ---- */

  /** Land speed in squares; system.speed is already reduced for Slowed, Grabbed, encumbrance and injuries. */
  speed(actor) {
    const v = actor?.system?.speed?.land;
    return isNum(v) ? v : null;
  },

  attack(attacker, target, { weapon }) {
    const weapons = attacker.items.filter((i) => ["weapon", "naturalAttack"].includes(i.type));
    if (!weapons.length) throw new Error(`${attacker.name} has no weapons or natural attacks.`);
    let item;
    if (weapon) {
      const n = norm(weapon);
      item = weapons.find((i) => norm(i.name) === n) ?? weapons.find((i) => norm(i.name).includes(n));
      if (!item) throw new Error(`${attacker.name} has no weapon "${weapon}". Available: ${weapons.map((i) => i.name).join(", ")}`);
    } else {
      const equipped = weapons.filter((i) => i.system?.equipped);
      item = equipped.length === 1 ? equipped[0] : weapons.length === 1 ? weapons[0] : null;
      if (!item) throw new Error(`Say which weapon ${attacker.name} uses. Available: ${weapons.map((i) => i.name).join(", ")}`);
    }
    if (typeof item.rollAttack !== "function") return null;
    const token = target.getActiveTokens?.()[0];
    if (!token) throw new Error(`${target.name} has no token on the current scene, so the attack can't target it.`);
    const hp = target.system?.resources?.hp;
    const before = { "system.resources.hp.value": hp?.value, "system.resources.hp.temp": hp?.temp ?? 0,
      "system.breakGauge.value": target.system.breakGauge?.value ?? 0 };
    return {
      summary: `${attacker.name} attacks ${target.name} with ${item.name} (${target.name} HP ${hp?.value}/${hp?.max}, Reflex ${target.system.defences?.reflex?.total ?? "?"})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: target.uuid, data: before });
        const previous = [...game.user.targets];
        const messages = [];
        const hookId = Hooks.on("createChatMessage", (m) => messages.push(m));
        // Read before the roll: a hit can raise the Break Gauge, whose penalty lowers Reflex.
        const reflexBefore = target.system.defences?.reflex?.total;
        let roll;
        try {
          token.setTarget(true, { releaseOthers: true, groupSelection: false });
          roll = await item.rollAttack(null, { skipDialog: true });
        } finally {
          Hooks.off("createChatMessage", hookId);
          token.setTarget(false, { releaseOthers: true, groupSelection: false });
          for (const t of previous) t.setTarget(true, { releaseOthers: false, groupSelection: false });
        }
        for (const m of messages) undo.push({ op: "delete", uuid: m.uuid });
        if (!roll) {
          return { outcome: "not made", note: "The system refused the attack (out of actions, no ammo, wrong grip, Fight Defensively, or similar); its notification says why. Nothing was rolled." };
        }
        const now = target.system;
        const hpNow = now?.resources?.hp;
        const lost = (before["system.resources.hp.value"] ?? 0) - (hpNow?.value ?? 0);
        const gauge = now?.breakGauge?.value ?? 0;
        const log = messages.map((m) => truncate(stripHtml(`${m.flavor ?? ""} ${m.content ?? ""}`).replace(/\s+/g, " ").trim(), 300)).filter(Boolean);
        return nonEmpty({
          weapon: item.name,
          attack: roll.total, natural: roll.dice?.[0]?.total,
          targetReflex: reflexBefore,
          reflexNow: target.system.defences?.reflex?.total !== reflexBefore ? target.system.defences?.reflex?.total : undefined,
          hpLost: lost, hp: hpNow ? `${hpNow.value}/${hpNow.max}` : undefined,
          breakGauge: gauge !== before["system.breakGauge.value"] ? `${before["system.breakGauge.value"]} → ${gauge}` : undefined,
          chat: log.length ? log : undefined,
          note: lost > 0 ? undefined : "No HP lost: a miss, a block, an immunity, or damage fully absorbed. The chat lines say which.",
        });
      },
    };
  },

  /* ---- adjust_resource: MP ---- */

  resource(a, resource, delta) {
    const mp = a.system?.resources?.mp;
    if (!/^(mp|mana|manapoints?)$/i.test(String(resource ?? "").replace(/\s/g, ""))) {
      throw new Error(`Last Arc resources here: MP. (HP changes go through deal_damage and heal.)`);
    }
    if (!mp || !isNum(mp.value)) throw new Error(`${a.name} has no MP`);
    const after = Math.max(0, Math.min(mp.value + delta, mp.max ?? Infinity));
    if (after === mp.value) throw new Error(`No change possible: MP is ${mp.value}/${mp.max}`);
    const before = mp.value;
    return {
      summary: `${a.name} ${after < before ? "spends" : "recovers"} ${Math.abs(after - before)} MP (${before} → ${after})`,
      async apply(undo) {
        undo.push({ op: "update", uuid: a.uuid, data: { "system.resources.mp.value": before } });
        if (after < before && typeof a.applyMpLoss === "function") await a.applyMpLoss(before - after);
        else if (after > before && typeof a.applyMpRecovery === "function") await a.applyMpRecovery(after - before);
        else await a.update({ "system.resources.mp.value": after });
        const now = a.system.resources.mp;
        return { resource: "MP", value: `${now?.value ?? after}/${now?.max ?? mp.max}` };
      },
    };
  },
};
