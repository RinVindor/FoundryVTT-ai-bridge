import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "l2", version: "1" });
await c.connect(new StdioClientTransport({ command: "node", args: ["src/index.js"] }));
const call = async (n, a = {}) => (await c.callTool({ name: n, arguments: a })).content[0].text;
const cut = s => s.length > 2000 ? s.slice(0, 2000) + "\n…" : s;
for (let i = 0; i < 60; i++) { if (!(await call("get_world_info")).startsWith("Error: Foundry")) break; await new Promise(r => setTimeout(r, 3000)); }
console.log("tools:", (await c.listTools()).tools.length);
console.log("== get_combat_state\n" + cut(await call("get_combat_state")));
console.log("== roll_dice 6d10cs>=6\n" + await call("roll_dice", { formula: "6d10cs>=6", label: "Dex+Melee" }));
console.log("== roll_dice bad\n" + await call("roll_dice", { formula: "banana" }));
console.log("== get_recent_chat\n" + cut(await call("get_recent_chat", { limit: 5 })));
const s = await call("search_compendiums", { query: "Celerity" });
console.log("== search_compendiums Celerity\n" + cut(s));
const u = (() => { try { return JSON.parse(s).results[0]?.uuid; } catch {} })();
if (u) console.log("== read_compendium_entry\n" + cut(await call("read_compendium_entry", { uuid: u })));
console.log("== get_item (Merit)\n" + cut(await call("get_item", { actor: "The Man", item: "Common Sense" })));
await c.close(); process.exit(0);
