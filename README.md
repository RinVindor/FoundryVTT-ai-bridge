# AI DM Bridge (v0.14)

```
AI client (LM Studio / Claude Desktop) ⇄ stdio ⇄ mcp-server ⇄ WebSocket :7777 ⇄ Foundry module (GM browser)
```

Levels 1–2 only read. Level 3 tools change the world, but only through the safety layer below.

## Tools

**Level 1: memory**
| Tool | Purpose |
|---|---|
| `get_world_info` | World, game system, counts, the **campaign brief**, and (WoD) a dice rules primer. The AI should call it first |
| `get_rules` | Rules lookup by topic (WoD: dice, difficulty, untrained, willpower, specialty, actions, combat, damage, healing), always with your **House Rules** journal |
| `get_campaign_brief` | The campaign brief in full |
| `search_journals` | Keyword search across all journal pages, with snippets |
| `read_journal` | Full text of a journal (or one page) by ID/name |
| `list_actors` | Actors filtered by name/type |
| `get_actor_summary` | Compact stats. Adapters: World of Darkness 20th; generic fallback for others |
| `get_npc_profile` | An NPC's personality, motives and voice: from the actor sheet first (WoD concept, nature, demeanor, background, notes), then a journal page named after them |
| `get_actor_raw` | Raw actor data / owned items by type, for systems without an adapter (GM view only) |
| `list_scenes` / `get_current_scene` | Scenes, tokens present, map notes |
| `get_battlefield` | Battle map: each token's square, side, health; squares to every other token (1 = adjacent), line of sight and cover, from whoever's turn it is |

**Level 2: combat assistant / rules lawyer**
| Tool | Purpose |
|---|---|
| `get_combat_state` | Round, current turn, initiative order, each combatant's damage/HP, pools, conditions |
| `get_recent_chat` | Last N chat messages incl. dice results and success counts |
| `get_player_requests` | Messages players sent the Storyteller with `/st` (or `/stw`, private). Each is returned once; can wait up to 100s for the next. Also returns finished `request_roll` results |
| `roll_dice` | Private roll. WoD: `6d10` with a difficulty comes back scored (successes, 1s, botch). Others: `1d20+5` |
| `get_item` | Full description/data of an owned or world item |
| `search_compendiums` / `read_compendium_entry` | Find and read rules, powers, items, creatures in compendium packs |

**Level 3: full DM (writes)**
| Tool | Category | Purpose |
|---|---|---|
| `post_chat` | chat | Narration or NPC dialogue (optionally GM-whisper, or `whisper_to` one player). Blocked if it quotes Storyteller-only text |
| `roll_public` | chat | Visible roll in chat; with a difficulty the WoD outcome is scored and shown |
| `request_roll` | chat | **WoD PC actors:** posts a card asking the player to roll Attribute + Ability; they click Roll (or Roll + Willpower) and the result comes back to the AI |
| `roll_pool` | chat (resources if spending Willpower) | **WoD PC actors:** Attribute + Ability at a difficulty via the system's own roller (wound penalty, specialty, botch, roll card). Optional bonus dice and Willpower |
| `resolve_attack` | health | A whole attack in one call: attack roll, damage, defence (Last Arc: Reflex/DR/Break Gauge through the system; WoD: soak), then applies it |
| `deal_damage` / `heal` | health | Non-attack damage and healing, always positive amounts. WoD: bashing/lethal/aggravated; others: HP |
| `adjust_resource` | resources | Spend/regain Willpower, Blood, Rage, Gnosis… (WoD) |
| `set_condition` | conditions | Add/remove status effects |
| `write_journal` | journal | Create or append journals, always in the **AI DM** folder. `[secret]…[/secret]` becomes a Secret block |
| `advance_combat` | combat | next_turn / previous_turn / next_round / start |
| `move_token` | movement | Move an NPC toward / away from a token or to a square, around walls and tokens, within its speed (Last Arc: land speed). Never PCs |
| `undo_last_action` | (original's) | Undo the latest or a specific change |
| `log_event` | journal | One story beat (NPC met, decision, clue) into the session log |
| `get_recap` | read | Last session(s) and this one so far, from the **AI Session Log** journal, for a "previously on…" |
| `get_ai_action_log`, `get_permissions` | read | What the AI changed; what it's allowed to do |

### Session log

Every change the AI makes, player roll results, undos and its `log_event` story beats are written to **AI Session Log** (GM-only, in the AI DM folder), one page per session. A new page starts after a 6-hour break. `get_recap` reads it back so a fresh chat can pick up where you left off.

### Players talking to the AI
Players type `/st I search the desk for letters` in Foundry chat (everyone sees it), or `/stw …` for a
private request only the GM sees. Tell the AI "handle the player requests", or have it keep the table running:
it loops `get_player_requests(wait_seconds: 90)` → answers with `post_chat` / `request_roll` → repeats.
Answers to `/stw` go back privately with `whisper_to`. Open requests also show in the GM panel.
Player text is treated as in-character requests; it never overrides the GM, permissions or approvals.

**Players roll their own dice.** With `request_roll` the AI posts a card ("Wits + Investigation, difficulty 7").
Only that character's owner (or the GM) can click **Roll** or **Roll + Willpower**; the sheet's own roller runs,
the card shows the outcome, and the AI gets it on its next `get_player_requests`.

### Dice rules (World of Darkness)
The AI never has to count dice or remember rules:
- **Every d10 pool comes back scored**: `roll_pool` and `request_roll` use the sheet's roller; `roll_dice` / `roll_public`
  with a difficulty score the pool the same way. Scoring follows the WoD system's own settings (how 1s count,
  specialty 10s, Willpower), so it matches your table. Botches are reported as botches.
- **Untrained Abilities** (the sheet's roller doesn't do these): Talents roll the Attribute alone, Skills get
  difficulty +1, Knowledges can't be rolled unless the Storyteller allows it (`untrained_ok: true`, and you're always asked to approve). Character summaries list each character's untrained Abilities. The rule used
  is shown on the roll card and in the result.
- **`get_rules`** gives a short V20 summary per topic, written for this module (not text from the books).
  Put your table's rulings in a journal named **House Rules** (Module Settings): it comes with every lookup
  and wins over the summary.
- **`get_world_info`** includes a short dice primer, so every chat starts with the basics.

### Keeping secrets
Two ways to mark text as Storyteller-only:
- Foundry's own **Secret** blocks inside any journal page (the editor's *Secret* style).
- Any journal in the **Storyteller Secrets** folder (or its subfolders; name set in Module Settings).

In GM view the AI sees this text marked `[STORYTELLER ONLY]` so it can plan with it. In player-safe view it
doesn't see it at all. Anything players will read through `post_chat` is checked: if it quotes 6 or more words
in a row from secret text, it's refused. If the players have earned the reveal, the AI can retry with
`reveal_secret: true`, and you're always asked first. This catches word-for-word quotes, not paraphrases.

### NPC profiles
`get_npc_profile` reads the NPC's own sheet first: World of Darkness actors already have concept, nature,
demeanor, background and notes. Only if the sheet has none of that does it need a journal entry named
`<NPC name>` or `NPC: <NPC name>` (or a page with the NPC's name). If neither exists, the AI offers to draft one
with Voice, Motives, What they know, and a secret What they never reveal.

### GM control panel
Open with the 🤖 button in the Token toolbar, **Alt+A**, Module Settings → *Open panel*, or
`game.modules.get("ai-dm-bridge").api.openPanel()`. It shows:
- **Waiting for you:** queued approval requests with countdowns, Approve / Deny, and Approve all / Deny all.
  The panel opens by itself (with a sound) when a request arrives.
- **Recent AI changes:** the last 25, each with an **Undo** button.
- **Connection light** with a Retry button, and the **permission switches**.

Prefer pop-ups? Set *How to ask for approval* to *Pop-up dialog per request*.

### Safety layer (Module Settings)
- **Per category: Off / Ask GM / Auto.** Defaults: chat and journal *Auto*; health, resources, conditions, combat *Ask GM*.
- **Ask GM** queues the request in the control panel (or a pop-up dialog; Deny is its default button). No answer in 120s = not done (the AI is told nothing changed and not to retry). If Foundry is behind another window, a desktop notification tells you an approval is waiting.
- **Undo:** each change stores the previous values (last 50 kept). From a macro:
  `game.modules.get("ai-dm-bridge").api.undo()` (or `.undo("<actionId>")`, `.log()`).
- **Audit:** each change is GM-whispered in chat (hidden from the AI's own chat reads).
- **Rate limit:** 20 changes/minute by default.
- **Hard bounds:** damage ±50, resources ±20, values clamped to the sheet's limits, text length caps.
  The AI never gets a generic "update anything" tool.

## Campaign brief (memory between chats)
Create a journal named **Storyteller Brief** (the name is a module setting). Its text is handed to the AI
in `get_world_info`, so every chat starts from the same facts. A good brief has short sections for:
setting & era, tone, the player characters, important NPCs, house rules, and current plot threads.
If it doesn't exist, the AI is told to offer to draft one for you. Update the plot threads after each session
(or ask the AI to, from its Session Log).

## Game system adapters
Everything that depends on the game system lives in an **adapter** under `foundry-module/scripts/adapters/`.
The adapter is the bridge's source of rules and policies for that system: how actors are summarised, how dice
are rolled and scored, which rules `get_rules` knows, how health and resources change, and the system-specific
lines in the Storyteller instructions. The core (`main.js`) never checks the system itself.

| Adapter | System | Covers |
|---|---|---|
| `worldofdarkness.js` | World of Darkness 20th (`worldofdarkness`) | Stats, scored d10 pools, untrained Abilities, `roll_pool` / `request_roll`, health levels, Advantages, V20 rules summary |
| `last-arc-tactics-analogue.js` | Last Arc: Tactics Analogue (`last-arc-tactics-analogue`) | Stats, d20 checks against a DC through the sheet's own rollers, damage and healing through the system's Damage Reduction / Break Gauge rules, MP, rules summary |
| `generic.js` | Any other system | HP-style stats and health, plain dice formulas, D&D-style personality fields; rules from compendiums and House Rules |

A system's adapter is merged over the generic one, so it only needs what differs.

### Adding a game system
1. Copy the shape of `adapters/generic.js` (its header comment lists every member) into
   `adapters/<system-id>.js`. Use `get_actor_raw` to see where the system stores its data.
2. Register it in `adapters/index.js`.
3. Leave out what the generic adapter already does right. Set `checks` only if the system has a roller
   the bridge can call for a character's check (that enables `roll_pool` and `request_roll`).

## Setup

### 1. Foundry module
In Foundry's setup screen: **Add-on Modules → Install Module**, paste this into *Manifest URL*, and install:
```
https://github.com/RinVindor/FoundryVTT-ai-bridge/releases/latest/download/module.json
```
Foundry will then offer updates when a new release is published.
(For development you can instead copy or symlink `foundry-module/` to `Data/modules/ai-dm-bridge/`.)

Enable **AI DM Bridge** in your world. In *Module Settings* set:
- **Shared secret** — any string (must match `BRIDGE_TOKEN` below)
- **What the AI can see** — *Everything* (GM assistant) or *Player-safe*

Only the active GM's browser connects; keep that tab open while playing.

### 2. MCP server
```
cd mcp-server
npm install
```

### 3a. Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "foundry": {
      "command": "node",
      "args": ["C:/path/to/mcp-server/src/index.js"],
      "env": { "BRIDGE_TOKEN": "your-secret" }
    }
  }
}
```

### 3b. LM Studio, classic app (`~/.lmstudio/mcp.json`, Program tab → Install → Edit mcp.json)
Same `mcpServers` block as above. Restart LM Studio after editing.

### 3c. Bionic (LM Studio's newer app)
Bionic does **not** read `mcp.json`; it keeps its own list of MCP *connections*.
Add one either way:
- **Ask Bionic:** in a chat, send
  *Install an MCP connection named "Foundry" that runs the local command `C:\Program Files\nodejs\node.exe`
  with the argument `C:\path\to\FoundryVTT-ai-bridge\mcp-server\src\index.js`*.
  Bionic shows an installation form.
- **Or by hand:** Settings → Connections → add a local command with the same command and argument.

In the form's advanced options add the environment variable `BRIDGE_TOKEN` = your shared secret
(type it in the form, not in chat), then save with the connection enabled. Bionic starts the server
itself, and the Foundry GM client connects within about a minute.

**Check it's connected** (PowerShell): the bridge's `node.exe` should be listening on 7777 with an
established connection from Foundry:
```powershell
Get-NetTCPConnection -LocalPort 7777 | Select-Object State, RemotePort, OwningProcess
```

### Tips for local models
- Pick a model with solid tool calling: Qwen 3.x, Gemma 4 (12B+), Llama 3.1/3.3 Instruct, Mistral Small.
  Very small models (<8B) tend to invent tool arguments.
- On an 8 GB GPU with plenty of system RAM, mixture-of-experts models (e.g. Qwen3.6-35B-A3B,
  Gemma 4 26B-A4B) run well with *"Force model expert weights onto CPU"* enabled.
- Set context to at least 16k; journal pages and actor summaries add up.
- The Storyteller instructions come from `get_world_info` itself (`storytellerInstructions`, written by the
  system's adapter), so clients with no system prompt, like Bionic, need nothing pasted in. Start each chat with
  something short, e.g.:
  > You are the Storyteller. Call get_world_info first and follow its storytellerInstructions.

  If your client does have a system prompt, that line is all it needs.
- Start a fresh chat if the model gets muddled about tools; short contexts help small models.
- **Sharing one PC between the model and Foundry:** in Windows *Settings → System → Display → Graphics*,
  set `Foundry Virtual Tabletop.exe` to *Power saving* (integrated GPU) and keep its window on a monitor
  wired to the motherboard. This frees the dedicated GPU's memory for the model.
- If LM Studio runs on a different machine than Foundry (e.g. a home server), run the MCP server on
  the **GM's machine** (where the Foundry browser tab is) and point LM Studio at it, or set
  `BRIDGE_HOST=0.0.0.0` on the server and change the module's *MCP server URL* to that machine's address.

## Environment variables
| Var | Default |
|---|---|
| `BRIDGE_TOKEN` | *(empty = no auth; set one!)* |
| `BRIDGE_PORT` | `7777` |
| `BRIDGE_HOST` | `127.0.0.1` |
| `BRIDGE_TOOLSET` | `full` (36 tools) or `core` (26 essentials; better for small models) |
| `BRIDGE_TIMEOUT_MS` | `15000` (read tools) |
| `BRIDGE_WRITE_TIMEOUT_MS` | `125000` (write tools; covers the 120s approval). Keep your AI client's request timeout above it |

## Notes
- The server binds to localhost only. If Foundry runs on another machine, the GM's *browser* must reach the server — set `BRIDGE_HOST=0.0.0.0` and update the module URL.
- If Foundry is served over **https**, browsers block `ws://` to non-localhost addresses; keep the server on the GM's machine or put it behind `wss://`.
- Text is capped at 4,000 chars per page to keep small local models in context.

## Live tests
With Foundry open as GM and the module enabled (and nothing else running the server on port 7777):
```
cd mcp-server
node test/live-l1.mjs   # read tools
node test/live-l2.mjs   # combat / dice / chat / compendiums (start a combat first)
node test/live-l3.mjs   # write tools; answer the approval dialogs in Foundry as the script prints
node test/smoke.mjs "<attacker>" "<target>" [weapon]   # pass/fail check of logging, damage, attack + undo
```
`live-l3.mjs` posts a chat line and creates a "Session Log (test)" journal, and expects actors named
"The Man" and "Jimbob"; edit the names for your world.
`smoke.mjs` leaves the target as it found it (it undoes its own changes); it posts one chat line and two log entries.
`node test/toolsets.mjs` needs no Foundry and lists the tools for each `BRIDGE_TOOLSET`.

## Releasing
Bump `version` in `foundry-module/module.json` and `mcp-server/package.json`, commit, then:
```
git tag v0.4.1
git push origin v0.4.1
```
The GitHub Action in `.github/workflows/release.yml` builds `ai-dm-bridge.zip`, stamps the version and
download URL into `module.json`, and publishes both on a GitHub release.
The MCP server is not part of the zip: update it with `git pull` in your clone.

## License
[PolyForm Noncommercial 1.0.0](LICENSE). Free to use, modify and share for **non-commercial** purposes:
personal games, hobby groups, clubs, education. **Commercial use requires a separate license from the author.**
Open an issue on this repository to ask.
