// Offline check (no Foundry needed): lists the tools exposed by each BRIDGE_TOOLSET.
// Run from mcp-server/:  node test/toolsets.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

for (const ts of ["full", "core"]) {
  const c = new Client({ name: "toolsets", version: "1" });
  await c.connect(new StdioClientTransport({
    command: "node", args: ["src/index.js"], stderr: "ignore",
    env: { ...process.env, BRIDGE_TOOLSET: ts, BRIDGE_PORT: "7798" }, // spare port: won't clash with a running bridge
  }));
  const tools = (await c.listTools()).tools;
  console.log(`${ts}: ${tools.length} tools`);
  if (ts === "core") console.log("  " + tools.map((t) => t.name).join(", "));
  await c.close();
}
process.exit(0);
