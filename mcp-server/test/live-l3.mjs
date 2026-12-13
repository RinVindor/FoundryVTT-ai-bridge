import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "l3", version: "1" });
await c.connect(new StdioClientTransport({ command: "node", args: ["src/index.js"] }));
const call = async (n, a = {}) => {
  const r = await c.callTool({ name: n, arguments: a }, undefined, { timeout: 180000 });
  return r.content[0].text;
};
const step = async (title, n, a) => { console.log(`\n== ${title}\n` + (await call(n, a))); };
for (let i = 0; i < 60; i++) { if (!(await call("get_world_info")).startsWith("Error: Foundry")) break; await new Promise(r => setTimeout(r, 3000)); }
console.log("tools:", (await c.listTools()).tools.length);

await step("permissions", "get_permissions");
await step("post_chat (auto)", "post_chat", { text: "The rain hammers the alley. Somewhere a dog stops barking.", speaker: "" });
await step("write_journal create (auto)", "write_journal", { title: "Session Log (test)", text: "Round 1: The Man and Jimbob square off in the alley." });
await step("write_journal append (auto)", "write_journal", { title: "Session Log (test)", text: "Jimbob takes a hit.", append: true });
await step("change_health Jimbob +2 lethal  [APPROVE]", "change_health", { actor: "Jimbob", amount: 2, damage_type: "lethal" });
await step("adjust_resource The Man Blood -1  [DENY]", "adjust_resource", { actor: "The Man", resource: "Blood", delta: -1 });
await step("set_condition bogus (expect list)", "set_condition", { actor: "Jimbob", condition: "zzz-not-real" });
await step("change_health out of range (expect refusal)", "change_health", { actor: "Jimbob", amount: 999, damage_type: "lethal" });
await step("advance_combat next_turn  [APPROVE]", "advance_combat", { action: "next_turn" });
await step("undo_last_action (combat)  [APPROVE]", "undo_last_action", {});
const log = JSON.parse(await call("get_ai_action_log", { limit: 10 }));
const dmg = log.find(e => e.summary.startsWith("Jimbob takes") && !e.undone);
if (dmg) await step("undo the damage by id  [APPROVE]", "undo_last_action", { action_id: dmg.id });
await step("action log", "get_ai_action_log", { limit: 10 });
await step("Jimbob after", "get_combat_state");
console.log("\nALL DONE");
await c.close(); process.exit(0);
