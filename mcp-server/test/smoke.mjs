// Smoke test: calls the bridge tools directly (no LLM) and checks the results.
// Usage (from mcp-server/):  node test/smoke.mjs "<attacker>" "<target>" [weapon]
// Foundry must be open as GM. Quit Bionic's MCP server first: both use port 7777.
// Tip: set the bridge's approval modes to Auto for the test world, or approve each prompt.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [attacker, target, weapon] = process.argv.slice(2);
if (!target) { console.error('Usage: node test/smoke.mjs "<attacker>" "<target>" [weapon]'); process.exit(2); }

const c = new Client({ name: "smoke", version: "1" });
await c.connect(new StdioClientTransport({ command: "node", args: ["src/index.js"] }));
const call = async (n, a = {}) => {
  const r = await c.callTool({ name: n, arguments: a }, undefined, { timeout: 180000 });
  return r.content.map(x => x.text).join("\n");
};

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(detail).slice(0, 400).replace(/\n/g, "\n      ")}`}`);
};
const isErr = t => /^(Error|MCP error)|refused|denied|timed out|not found/i.test(t);

process.stdout.write("Waiting for Foundry");
for (let i = 0; ; i++) {
  if (!(await call("get_world_info")).startsWith("Error: Foundry")) break;
  if (i > 40) { console.log("\nFoundry never connected. Is the GM tab open?"); process.exit(1); }
  process.stdout.write("."); await new Promise(r => setTimeout(r, 3000));
}
console.log(" connected\n");

const tag = `smoke ${new Date().toISOString().slice(11, 19)}`;

// Narration
let r = await call("post_chat", { text: `[${tag}] The lanterns gutter as the wind rises.` });
check("post_chat", !isErr(r), r);

// Session log
r = await call("log_event", { text: `[${tag}] The party struck a deal with the ferryman.` });
check("log_event", !isErr(r), r);
r = await call("log_event", { text: "x".repeat(501) });
check("log_event refuses >500 chars", isErr(r) || /500/.test(r), r);
r = await call("get_recap", {});
check("get_recap contains the story beat", r.includes(tag) && r.includes("ferryman"), r);

// Damage / heal / undo
const before = await call("get_actor_summary", { id: target });
check("read target", !isErr(before), before);
r = await call("deal_damage", { actor: target, amount: 1 });
check("deal_damage 1", !isErr(r), r);
r = await call("heal", { actor: target, amount: 1 });
check("heal 1", !isErr(r), r);
r = await call("deal_damage", { actor: target, amount: 999 });
check("deal_damage 999 refused", isErr(r) || /50/.test(r), r);

// Attack, then undo it
if (attacker) {
  const pre = await call("get_actor_summary", { id: target });
  r = await call("resolve_attack", { attacker, target, ...(weapon ? { weapon } : {}) });
  check("resolve_attack", !isErr(r), r);
  console.log("      " + r.slice(0, 300).replace(/\n/g, "\n      "));
  r = await call("undo_last_action", {});
  check("undo attack", !isErr(r), r);
  const post = await call("get_actor_summary", { id: target });
  check("target back to pre-attack state", post === pre, `before:\n${pre}\nafter:\n${post}`);
  r = await call("roll_public", { speaker: attacker, label: "Sword attack", formula: "1d20" });
  check("roll labelled as attack is refused", /resolve_attack/.test(r), r);
}

// Battlefield: read the map from the attacker, step away from the target, undo
if (attacker) {
  r = await call("get_battlefield", { focus: attacker });
  let map; try { map = JSON.parse(r); } catch { map = null; }
  check("get_battlefield", map?.tokens?.length > 0, r);
  const tgt = map?.tokens?.find((t) => t.name === target || t.actor === target);
  check("battlefield measures attacker → target", tgt?.squaresAway >= 1, tgt ?? r);
  if (tgt) console.log(`      ${target}: ${tgt.squaresAway} squares, cover ${tgt.cover}`);
  r = await call("move_token", { token: attacker, away_from: target, squares: 1 });
  check("move_token 1 square away", /"squaresMoved": ?1\b/.test(r) || /"moved": ?false/.test(r), r);
  if (/"squaresMoved"/.test(r)) {
    r = await call("undo_last_action", {});
    check("undo move", !isErr(r), r);
    const back = JSON.parse(await call("get_battlefield", { focus: attacker })).tokens.find((t) => t.name === target || t.actor === target);
    check("attacker back on its square", back?.squaresAway === tgt?.squaresAway, back);
  }
  r = await call("move_token", { token: attacker, toward: "Nobody At All" });
  check("move_token unknown token refused", isErr(r) || /No token called/.test(r), r);
}

const after = await call("get_actor_summary", { id: target });
check("target unchanged overall", after === before, `before:\n${before}\nafter:\n${after}`);

r = await call("get_recap", {});
check("recap logged the rolls/changes", /deal|damage|heal|Undone/i.test(r), r);

console.log(`\n${pass} passed, ${fail} failed`);
await c.close(); process.exit(fail ? 1 : 0);
