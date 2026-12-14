/**
 * Battlefield: what the AI can see of the map (tokens on squares, distances, line of sight, cover)
 * and how it moves a token (a path around walls and other tokens, within the actor's speed).
 *
 * Squares are given as { col, row } on the scene's grid. "squares" between two tokens counts grid
 * steps from the nearest occupied square of one to the nearest of the other, so 1 means adjacent.
 * Only grids are supported (square or hex), not gridless scenes.
 */

import { nonEmpty } from "./util.js";

const DISPOSITION = { 1: "friendly", 0: "neutral", [-1]: "hostile", [-2]: "secret" };
const MAX_SEARCH = 4000; // squares explored by one move, a guard for huge maps

/** The scene the GM is looking at, with a grid. */
export function battlefieldScene() {
  const scene = canvas?.scene;
  if (!scene) throw new Error("No scene is open on the GM's canvas.");
  if (canvas.grid.isGridless) throw new Error(`The scene "${scene.name}" has no grid, so squares and distances can't be worked out.`);
  return scene;
}

const cellKey = (c) => `${c.i},${c.j}`;
const asSquare = (c) => ({ col: c.j, row: c.i });

/** Grid cells a token covers (its footprint), top-left first. */
function footprint(doc, at = { x: doc.x, y: doc.y }) {
  const g = canvas.grid;
  const start = g.getOffset({ x: at.x + 1, y: at.y + 1 });
  const cells = [];
  const w = Math.max(1, Math.round(doc.width)), h = Math.max(1, Math.round(doc.height));
  for (let di = 0; di < h; di++) for (let dj = 0; dj < w; dj++) cells.push({ i: start.i + di, j: start.j + dj });
  return cells;
}

/** Grid steps between two cells. */
function cellSteps(a, b) {
  const g = canvas.grid;
  if (g.isSquare) return Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j));
  return g.measurePath([g.getCenterPoint(a), g.getCenterPoint(b)]).spaces;
}

/** Fewest grid steps between any square of footprint A and any square of footprint B. */
function footSteps(fa, fb) {
  let best = Infinity;
  for (const a of fa) for (const b of fb) best = Math.min(best, cellSteps(a, b));
  return best;
}

const centerOf = (doc) => {
  const g = canvas.grid;
  return { x: doc.x + (doc.width * g.sizeX) / 2, y: doc.y + (doc.height * g.sizeY) / 2 };
};

const blocksSight = (a, b) => CONFIG.Canvas.polygonBackends.sight.testCollision(a, b, { type: "sight", mode: "any" });
const blocksMove = (a, b) => CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any" });

/** Cover of target from viewer: center plus four inset corners of the target, tested for walls. */
function coverBetween(viewer, target) {
  const from = centerOf(viewer);
  const g = canvas.grid;
  const w = target.width * g.sizeX, h = target.height * g.sizeY, inset = 0.2;
  const pts = [centerOf(target),
    { x: target.x + w * inset, y: target.y + h * inset }, { x: target.x + w * (1 - inset), y: target.y + h * inset },
    { x: target.x + w * inset, y: target.y + h * (1 - inset) }, { x: target.x + w * (1 - inset), y: target.y + h * (1 - inset) }];
  const blocked = pts.filter((p) => blocksSight(from, p)).length;
  if (blocked === 0) return { lineOfSight: true, cover: "none" };
  if (blocked === pts.length) return { lineOfSight: false, cover: "total" };
  return { lineOfSight: true, cover: "partial" };
}

/** Foes: friendly vs hostile. Neutral and secret tokens are nobody's foe. */
export function areFoes(a, b) {
  return (a.disposition === 1 && b.disposition === -1) || (a.disposition === -1 && b.disposition === 1);
}

/**
 * Tokens on the scene with unique labels: a name shared by several tokens gets " 2", " 3"... in
 * map order (top to bottom, left to right), so "Bandit" and "Bandit 2".
 */
export function labelledTokens(scene, { playerSafe = false } = {}) {
  const docs = scene.tokens.filter((t) => !(playerSafe && t.hidden))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const seen = {};
  return docs.map((doc) => {
    const n = (seen[doc.name] = (seen[doc.name] ?? 0) + 1);
    return { doc, label: n === 1 ? doc.name : `${doc.name} ${n}`, cells: footprint(doc) };
  });
}

/** Find a token by its label (or its actor's name when only one token has it). */
export function findToken(list, name) {
  const want = String(name ?? "").trim().toLowerCase();
  const exact = list.find((t) => t.label.toLowerCase() === want);
  if (exact) return exact;
  const byActor = list.filter((t) => t.doc.actor?.name?.toLowerCase() === want || t.doc.name.toLowerCase() === want);
  if (byActor.length === 1) return byActor[0];
  const names = list.map((t) => t.label).join(", ");
  if (byActor.length > 1) throw new Error(`Several tokens are called ${name}: ${byActor.map((t) => t.label).join(", ")}. Use one of those names.`);
  throw new Error(`No token called ${name} on this scene. Tokens: ${names || "none"}.`);
}

/**
 * The map as the AI sees it. Distances and cover are measured from `focus` (a token label), or
 * from the token whose turn it is in combat.
 */
export function readBattlefield({ focus, playerSafe, statusOf, speedOf }) {
  const scene = battlefieldScene();
  const g = canvas.grid;
  const list = labelledTokens(scene, { playerSafe });
  const combat = game.combat?.scene?.id === scene.id ? game.combat : null;
  const turnToken = combat?.combatant?.tokenId ? list.find((t) => t.doc.id === combat.combatant.tokenId) : null;
  const from = focus ? findToken(list, focus) : turnToken;

  const tokens = list.map((t) => {
    const entry = nonEmpty({
      name: t.label,
      actor: t.doc.actor?.name !== t.label ? t.doc.actor?.name : undefined,
      side: DISPOSITION[t.doc.disposition] ?? "neutral",
      square: asSquare(t.cells[0]),
      size: t.cells.length > 1 ? `${Math.round(t.doc.width)}x${Math.round(t.doc.height)}` : undefined,
      elevation: t.doc.elevation || undefined,
      hidden: t.doc.hidden || undefined,
      playerOwned: t.doc.actor?.hasPlayerOwner || undefined,
      turn: t === turnToken || undefined,
      defeated: combat?.combatants.find((c) => c.tokenId === t.doc.id)?.isDefeated || undefined,
      ...(playerSafe && !t.doc.actor?.hasPlayerOwner ? {} : statusOf(t.doc.actor)),
    });
    if (from && t !== from) {
      const steps = footSteps(from.cells, t.cells);
      Object.assign(entry, {
        squaresAway: steps,
        adjacent: steps === 1 || undefined,
        foe: areFoes(from.doc, t.doc) || undefined,
        ...coverBetween(from.doc, t.doc),
      });
    }
    return entry;
  });

  let you;
  if (from) {
    const foes = tokens.filter((t) => t.foe && !t.defeated).sort((a, b) => a.squaresAway - b.squaresAway);
    you = nonEmpty({
      name: from.label,
      speed: speedOf(from.doc.actor) ?? undefined,
      adjacentFoes: foes.filter((f) => f.adjacent).map((f) => f.name),
      nearestFoe: foes[0] ? `${foes[0].name}, ${foes[0].squaresAway} squares` : undefined,
      noFoes: foes.length ? undefined
        : `No token here is a foe of ${from.label}: foes are Friendly vs Hostile tokens, and the others are on the same side or Neutral. `
          + "If they are fighting anyway, attack or move toward the token the GM names, and suggest the GM set one side Hostile and the other Friendly.",
    });
  }

  return nonEmpty({
    scene: scene.name,
    notActive: scene.active ? undefined : "This is the scene the GM is viewing, not the one the players are on.",
    grid: `${g.isSquare ? "square" : "hex"}, 1 square = ${g.distance} ${g.units || "units"}`,
    size: { cols: Math.ceil(scene.dimensions.sceneWidth / g.sizeX), rows: Math.ceil(scene.dimensions.sceneHeight / g.sizeY) },
    combat: combat ? { round: combat.round, turn: turnToken?.label ?? combat.combatant?.name } : undefined,
    measuredFrom: you,
    tokens,
    mapNotes: scene.notes.map((n) => n.entry?.name ?? n.text).filter(Boolean),
    howToRead: "square is {col,row} of the token's top-left square. squaresAway counts grid steps, 1 = adjacent. "
      + "cover is from the measuredFrom token: none, partial (walls hide part), total (no line of sight).",
  });
}

/**
 * Plan a move: breadth-first search over the grid from the token's square, up to `budget` steps,
 * never through walls, never through foes' squares, never ending on an occupied square.
 * Goal: `to` (a square), `toward` (stop adjacent to that token) or `awayFrom` (as far as possible).
 */
export function planMove({ list, mover, budget, to, toward, awayFrom }) {
  const g = canvas.grid;
  const rect = canvas.dimensions.sceneRect;
  const occupied = new Map(); // cellKey -> token entry
  for (const t of list) if (t !== mover) for (const c of t.cells) occupied.set(cellKey(c), t);

  const start = mover.cells[0];
  const fits = (c) => {
    const p = g.getTopLeftPoint(c);
    return p.x >= rect.x && p.y >= rect.y && p.x < rect.x + rect.width && p.y < rect.y + rect.height;
  };
  const footAt = (c) => footprint(mover.doc, g.getTopLeftPoint(c));
  const free = (c) => footAt(c).every((f) => !occupied.has(cellKey(f)));
  const passable = (c) => footAt(c).every((f) => { const o = occupied.get(cellKey(f)); return !o || !areFoes(mover.doc, o.doc); });

  const seen = new Map([[cellKey(start), { cell: start, steps: 0, prev: null }]]);
  const queue = [start];
  while (queue.length && seen.size < MAX_SEARCH) {
    const cur = queue.shift();
    const node = seen.get(cellKey(cur));
    if (node.steps >= budget) continue;
    for (const next of g.getAdjacentOffsets(cur)) {
      const k = cellKey(next);
      if (seen.has(k) || !fits(next) || !passable(next)) continue;
      if (blocksMove(g.getCenterPoint(cur), g.getCenterPoint(next))) continue;
      seen.set(k, { cell: next, steps: node.steps + 1, prev: cur });
      queue.push(next);
    }
  }

  const options = [...seen.values()].filter((n) => n.steps === 0 || free(n.cell));
  let score; // lower is better
  if (to) {
    const goal = { i: to.row, j: to.col };
    score = (n) => cellSteps(n.cell, goal);
  } else if (toward) {
    score = (n) => Math.abs(footSteps(footAt(n.cell), toward.cells) - 1);
  } else if (awayFrom) {
    score = (n) => -footSteps(footAt(n.cell), awayFrom.cells);
  } else throw new Error("Say where to move: to (a square), toward or away_from (a token).");
  options.sort((a, b) => score(a) - score(b) || a.steps - b.steps);
  const best = options[0];
  return { cell: best.cell, steps: best.steps, reached: score(best) === 0 || undefined, point: g.getTopLeftPoint(best.cell) };
}

/** "Token" or "Token (Actor)" when the token is named differently from its actor. */
export const describeToken = (t) => t.doc.actor && t.doc.actor.name !== t.label ? `${t.label} (${t.doc.actor.name})` : t.label;

/**
 * Wait until a token document stands at (x, y). Foundry v13+ animates a move and the document only
 * reports the new position when the move finishes, so reading it straight away shows the old square.
 */
export async function waitForPosition(doc, x, y, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while ((doc.x !== x || doc.y !== y) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
}

export { asSquare, footSteps, footprint };
