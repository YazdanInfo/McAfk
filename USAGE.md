# McAfk — Usage Guide

A complete reference for commands, chat forwarding, configuration, limits, and operations. For installation, see the [README](README.md).

## Table of Contents

- [Quick Reference](#quick-reference)
- [Commands](#commands)
  - [`/walk`](#walk)
  - [`/auto`](#auto)
  - [`/settings`](#settings)
  - [`/watch` — player watchlist](#watch--player-watchlist)
  - [`/autoreply`](#autoreply)
  - [`/where`, `/deaths`, `/inventory`](#where-deaths-and-inventory)
  - [`/ai` — AI answers to server chat](#ai--ai-answers-to-server-chat)
  - [`/keys` — your own API keys](#keys--your-own-api-keys)
  - [`/digest`](#digest)
  - [`/echo`](#echo)
  - [`/status`](#status)
  - [`/quiet` — quiet hours](#quiet--quiet-hours)
- [Managing Bots](#managing-bots)
- [Forwarding Minecraft Chat to Telegram](#forwarding-minecraft-chat-to-telegram)
- [Version Compatibility (Via Plugins)](#version-compatibility-via-plugins)
- [Reconnection Behavior](#reconnection-behavior)
- [Architecture](#architecture)
- [Access Control](#access-control)
- [Bot Limits](#bot-limits)
- [Server Address Rules](#server-address-rules)
- [Auto-Resume After a Restart](#auto-resume-after-a-restart)
- [Server Checks and Kick Handling](#server-checks-and-kick-handling)
- [Resource Use](#resource-use)
- [Scaling to a Bigger Machine](#scaling-to-a-bigger-machine)
- [Schedule Loop](#schedule-loop)
- [Restart Notice](#restart-notice)
- [Heartbeat Monitoring](#heartbeat-monitoring-heartbeat_url)
- [Tests](#tests)
- [Backups](#backups)

---

## Quick Reference

| Command | Purpose |
|---|---|
| `/walk` | Move one or all bots in a direction |
| `/auto` | Repeat a walk automatically on a timer |
| `/settings` | Toggle auto-eat, auto-respawn, alerts, proximity, view distance, schedule |
| `/watch` | Alert when watched players join/leave |
| `/autoreply` | Auto-respond to in-game chat keywords |
| `/where` / `/deaths` / `/inventory` | Bot status, death log, inventory |
| `/ai` | Let a bot answer server chat via an LLM |
| `/keys` | Manage your own AI provider API keys (private chat only) |
| `/digest` | Hourly status summary, toggled on/off |
| `/echo` | Send a chat message from a bot |
| `/forward` | Manage Telegram ⇄ Minecraft chat forwarding |
| `/status` | Manager health: uptime, memory, bots, forwards, heartbeat |
| `/quiet` | Set quiet hours for low-priority alerts |

---

## Commands

### `/walk`

Moves a bot a given distance in a direction.

**Usage**
```
/walk <direction> <distance>          # all your online bots
/walk <bot> <direction> <distance>    # one bot
```

**Example**
```
/walk forward 2
/walk Steve forward 2
```

**Response**
```
✅ Walk complete!
🤖 Yazdanbot — walked 2.0 blocks
```

Directions: `forward`, `back`, `left`, `right`.

### `/auto`

Repeats an action on a timer. Currently supports `walk`.

**Usage**
```
/auto <bot> walk <direction> <steps> <seconds>
```

```
/auto walk forward 2 60            # every bot you own, every 60s
/auto Steve walk forward 2 60      # only Steve
/auto Steve walk forward 2 30-90   # random delay between 30–90s
/auto list                         # show active automations
/auto stop <bot> [walk forward]    # stop one or all automations
```

- Steps: 0.1–100 blocks. Interval: 5–86400 seconds.
- Offline bots skip scheduled runs until reconnected.
- Automations persist across restarts.

### `/settings`

`/settings <bot>` opens an inline toggle menu:

| Toggle | Description | Default |
|---|---|---|
| 🍗 Auto-eat | Eats from inventory when hungry | On |
| 💀 Auto-respawn | Respawns automatically on death | On |
| ❤️ Health alerts | One message per damage episode (edited in place as damage continues), plus a death message with cause when detectable | On |
| 🎲 Idle randomizer | Occasional random look/jump/sneak to look less scripted | **Off** |
| 🛏 Auto-sleep | Finds and uses a nearby bed at night | **Off** |

> Idle randomizer is off by default because some anti-cheat systems flag random movement rather than reward it.

The same menu includes **👀 Proximity**, **🌍 View distance**, and **🕐 Schedule** — tap one, then reply with a value:

| Setting | Value format |
|---|---|
| Proximity | `20` (blocks) or `off` |
| View distance | `8` (chunks) or `off` |
| Schedule | `22-6` (hour range) or `off` |

`/settings all` (or **⚙️ Settings (All Bots)**) applies a toggle to every bot you own. A 🟡 marker means bots currently differ; tapping sets all to on, tapping again sets all to off.

### `/watch` — player watchlist

- `/watch` — open the list (🟢 online now / ⚫ not seen)
- `/watch add <names>` — e.g. `/watch add Notch Herobrine`
- `/watch remove <name>`
- ➕ / 🗑 buttons available in the UI

You're alerted when a watched player joins or leaves a server where one of your bots is present. Multiple bots on the same server trigger only one alert. Limit: 30 names.

### `/autoreply`

Automatic replies to in-game chat keywords.

```
/autoreply <bot> add hi | hello!
/autoreply <bot> add ip * | play.example.com | 60
/autoreply <bot> list
/autoreply <bot> remove hi
```

- A trigger without `*` is a case-insensitive substring match.
- `*` matches any text — e.g. `what * ip` matches "what is the ip". Matching uses plain string search (not regex), so no trigger can slow the bot down.
- Optional trailing field: per-trigger cooldown in seconds (default 10, max 3600).
- Limit: 20 rules per bot; the first matching trigger wins.

### `/where`, `/deaths`, and `/inventory`

| Command | Shows |
|---|---|
| `/where` | Coordinates, dimension, gamemode, difficulty, health/food, stats since last connect (with copy-coords button) |
| `/deaths` | Last 10 deaths — time, cause, death location and respawn location (copy buttons), with expandable inventory-at-death |
| `/inventory` | Stacked items and equipped gear |

Calling any of these without a bot name shows a bot picker. The same views are also available as buttons in each bot's menu.

### `/ai` — AI answers to server chat

Lets a bot answer in-game chat through an LLM, using **your own API key**.

```
/ai <bot>                # status: active key, mode, persona, counters
/ai <bot> on|off         # also available as a toggle in /settings
/ai <bot> mode mention|all   # mention = replies only when named (default); all = every message
/ai <bot> persona <text>     # style note, up to 300 chars; "persona reset" clears it
```

- Auto-reply rules are checked first; AI only answers messages no rule matched.
- Rate limits per bot: 1 request at a time, 8s cooldown per player, 2.5s between replies, 60 requests/hour (`AI_MAX_PER_HOUR`).
- Replies are forced to a single plain-text line and can never start with `/`, `!`, or `.` — a player cannot trick the bot into running commands.
- Messages from your own bots are ignored, preventing bot-to-bot reply loops.
- The model is instructed to admit it's a bot if sincerely asked. Confirm the target server permits bots before enabling.
- `mode all` sends every chat line to your provider and costs more — start with `mention`.

### `/keys` — your own API keys

> Private chat only.

`/keys` opens a wizard: **Add key** → choose provider → paste key → choose model. Your message is deleted immediately, the key is encrypted, a small test request confirms it works, and it's saved as your active key.

- Store up to 5 keys; switch with **🔀 Use**, re-verify with **🧪 Test**, remove with **🗑**.
- The active key is used for AI chat across all of your bots.

**Supported providers:** Anthropic (Claude), OpenAI, OpenRouter, Groq, or any OpenAI-compatible endpoint (supply the base URL, e.g. `https://example.com/v1`). Newer OpenAI models requiring `max_completion_tokens` are handled automatically.

#### Key security

- Keys are stored with **AES-256-GCM** authenticated encryption: a fresh random IV per key, the owner + key ID bound as AAD (so ciphertext can't be moved to another user), and a master key derived via scrypt. A hash alone wasn't used because it can't be reversed to call the API.
- The master secret comes from `KEY_ENCRYPTION_SECRET`. If unset, one is generated once into `.keysecret` (mode `0600`) next to `index.js`.
  > **Back up `.keysecret` together with `userdata.db`.** Without it, saved keys cannot be decrypted and must be re-added.
- Keys are decrypted only for the instant of a request — never logged, never echoed. Only the last 4 characters are ever displayed.
- Custom URLs must use `https://` and may not resolve to private, loopback, or link-local addresses (re-checked at connect time; redirects aren't followed). Set `AI_ALLOW_PRIVATE_URLS=1` to permit local endpoints (e.g. Ollama).
- **Limits of this design:** Telegram messages aren't end-to-end encrypted, so your key is visible to Telegram in transit (the bot deletes your message immediately after reading it). Encryption at rest protects a leaked `userdata.db` or backup — not someone with root access to the live server. Use a dedicated key with a spend limit.

Optional server-wide fallback key, used by anyone without their own: `ANTHROPIC_API_KEY`, or `AI_API_KEY` + `AI_BASE_URL`. `AI_MODEL` overrides the model.

### `/digest`

Toggle for an hourly summary (sending it again turns it off; the first send includes an instant preview). Also available as a button on the main menu. The subscription survives restarts.

The digest includes, per bot: status, uptime, coordinates + dimension, health/food, players online, and deaths/disconnects in the last hour — plus a list of bots needing attention.

### `/echo`

Sends a message to Minecraft chat.

**Usage:** `/echo [bot] <message>`

**Example**
```
/echo yazdanbot hi guys
```

**Response**
```
✅ Echo sent! → yazdanbot
💬 hi guys
🤖 Delivered to 1 bot(s)
⚫ 2 offline — skipped
```

If no bot is specified, the message is sent from all online bots.

---

## Managing Bots

### Private chat

Send `/start` to open the main menu:

| Button | Action |
|---|---|
| ➕ Add Bot | Prompts for connection details, then connects |
| 📋 Bots | Lists all registered bots with status |
| ℹ️ Help & Guide | Full usage guide |

**Adding a bot** — after **Add Bot**, send one of:

```
name ip port [version]
name ip:port [version]
```

**Examples**
```
Steve play.example.com 25565 1.20.4
Alex  mc.example.com 25565 1.8.9
```

**Supported versions** (anything mineflayer supports): `1.21.4`, `1.20.4`, `1.19.4`, `1.16.5`, `1.12.2`, `1.8.9`, `1.7.10`

---

## Forwarding Minecraft Chat to Telegram

1. Add your bot to a Telegram group.
2. In the group, send `/forward`.
3. Every bot you own now forwards server chat to that group.

> **Tip:** On public servers, forwarded chat can flood a group quickly. If using a supergroup, create a dedicated topic for server chat, or use a separate group entirely.

### `/forward` manager (private chat)

- **📡 Forwards** — lists every destination with 🟢 (forwarding) / 🔴 (paused). Tap one to toggle it, choose which bots it receives from, send a test message, or remove it. Destinations that kick the bot are paused automatically.
- **➕ New Forward** — wizard to pick a group/channel from your chat list (or *This chat* / an `@username` / ID), then choose the bots.

Each destination also supports:

| Feature | Description |
|---|---|
| 🎚 Filter | *Everything*, *Chat + deaths*, or *Chat only* (tap to cycle) |
| 🎮 Two-way | Messages you write in that chat are spoken in-game by a selected bot. `@BotName text` picks the bot; text starting with `/` is never relayed (use `/echo` for commands). Requires Group Privacy off for the bot in @BotFather, or admin rights. 256-character limit. |
| Batching | Lines are collected and sent as one message (max ~1 per 3.5s per destination) to respect Telegram's rate limits; `retry_after` is honored |

In a group, `/forward` adds that group instantly and links to the manager.

**Forwarded message format:**
```
[Steve @ mc.example.com:25565] Player123: hello everyone
[Steve @ mc.example.com:25565] Player123 joined the game
```

---

## Version Compatibility (Via Plugins)

Server-side Via plugins handle protocol translation automatically — you only need to specify the correct **client** version when adding a bot.

| Plugin | Use case | Example |
|---|---|---|
| ViaVersion | Connect a newer client to an older server | `version 1.20.4` on a 1.8 server |
| ViaBackwards | Connect an older client to a newer server | `version 1.8.9` on a 1.20 server |
| ViaRewind | Connect a 1.7.x client to modern servers | `version 1.7.10` |

No special configuration is required on the bot side.

---

## Reconnection Behavior

When a bot loses connection (kick, timeout, server restart), it retries with exponential backoff:

| Attempt | Wait |
|---|---|
| 1 | 5s |
| 2 | 10s |
| 3 | 20s |
| 4 | 40s |
| 5+ | 60s |

The counter resets on successful connection. Pressing **Disconnect** or **Remove** cancels any pending reconnect immediately.

After the backoff attempts are exhausted, the bot moves to a slower persistent retry (every 5 minutes), so a long server outage self-heals without manual intervention — unless a `/schedule` window says the bot should be off.

---

## Architecture

<img src="/Images/diagram.png" alt="Project Logo" width="400" />

```
index.js            loads src/ in order; under MCAFK_TEST=1 exports internals for test/
src/
├── registry.js     shared namespace modules register their names in
├── config.js       environment parsing, CFG constants, default settings
├── state.js        mcBots / chatStates / forwardMap, Telegram client, access control
├── util.js         formatting and id helpers
├── messaging.js    rich messages, quiet hours, ownership and button helpers
├── ai.js           AI chat: provider requests, encrypted key store
├── persistence.js  userdata.db, backups, bot records
├── menus.js        main menu, bot list, manage screens, help
├── background.js   auto-eat, proximity, idle randomizer, stuck and health alerts
├── lifecycle.js    mineflayer lifecycle, server ping, kicks, join queue, reconnect
├── actions.js      /echo, /walk, /auto
├── settings.js     /settings screens, where / deaths / inventory views
├── ai-keys.js      /ai panel and the /keys wizard
├── reports.js      hourly digest and /status
├── forward.js      /forward hub and the two-way relay
├── watch-quiet.js  /watch and /quiet
├── handlers.js     Telegram commands, callbacks, text
└── boot.js         heartbeat, shutdown, schedule loop, resume, command list
```

Modules are split by feature, in load order. They share one namespace (`src/registry.js`): each module registers its top-level names there, and other modules read them back — a name from an earlier module is destructured at the top of the file; a name from a later module is read as `R.name` at point of use, so call order never matters. A small set of mutable, shared variables (`S.shuttingDown`, `S.loading`, …) live on `S`.

This is a structural split, not a layered redesign — behavior is unchanged, and many modules still call directly into each other.

**Dependencies**

| Package | Purpose |
|---|---|
| [`grammy`](https://grammy.dev) v1 | Telegram Bot API client |
| [`mineflayer`](https://mineflayer.com) v4 | Minecraft bot client |

---

## Access Control

Set `ALLOWED_USER_IDS` (comma-separated Telegram user IDs — see `.env.example`). Users not on the list get one polite "private" reply and cannot press buttons; strangers in groups are ignored.

**Left empty, the manager is closed to everyone.** (Earlier versions defaulted to open, letting any stranger who found the bot add bots until the VPS ran out of memory.) While closed, anyone who messages the bot is shown their own Telegram ID, so you can copy it into `ALLOWED_USER_IDS` and restart. `/status` and the startup log report `closed`. Blocked attempts are logged as `⛔ blocked user <id>`.

`ALLOW_OPEN_ACCESS=1` restores the old open behavior intentionally (never overrides an allowlist, if one is set). Bots already saved keep running while the manager is closed — only *new* use is refused.

---

## Bot Limits

| Variable | Default | Meaning |
|---|---|---|
| `MAX_BOTS_PER_USER` | 5 | Max bots one user may own (`0` = unlimited) |
| `MAX_BOTS_TOTAL` | 20 | Max bots across the whole manager (`0` = unlimited) |

- **Add Bot** reports the limit when reached; the check re-runs when details are submitted.
- Replacing a bot you already own (same name, host, and port) does not count against the limit.
- A user who already exceeds the limit keeps their existing bots but cannot add more.
- Adding a bot whose name/host/port match **another user's** bot is refused. (Earlier versions silently overwrote that record, including its settings and auto-replies.)
- `/status` shows usage as `3/5 yours · 12/20 in total`.

The defaults assume a small VPS — measure real RSS in `/status` with your actual bots and adjust accordingly.

---

## Server Address Rules

Hosts are lower-cased and must be a plain hostname or IPv4 address.

**Private addresses are refused:** loopback, `10.x`, `172.16–31.x`, `192.168.x`, link-local (including the cloud metadata address), `localhost`, `*.local`, `*.internal`, and any hostname resolving to one of these.

This exists because a bot connects *from this machine* — without the check, any allowed user could probe your VPS and local network through connection error messages.

- Set `MC_ALLOW_PRIVATE_HOSTS=1` if your Minecraft server runs on the same VPS or LAN.
- Bots saved before v15.2 are not re-checked and continue working.
- A host that can't be resolved at check time is let through (the server may simply be down).

---

## Auto-Resume After a Restart

Bots that were running when the process stopped — clean stop, crash, `kill -9`, OOM kill, or reboot — reconnect automatically:

- One bot starts every `RESUME_SPREAD_MS` (default 300ms).
- The join queue then keeps `JOIN_GAP_MS` between logins to the same server.

**Not auto-resumed:** bots you manually **Disconnect**ed, bots that are banned or not whitelisted, and bots outside their 🕐 schedule window (scheduled bots do start inside their window, as normal).

`AUTO_RESUME=0` restores the old behavior (everything stays paused until manual Reconnect).

**Crash-loop guard:** if the manager fails to stop cleanly `RESUME_CRASH_LOOP_STARTS` times (default 3) within 10 minutes, bots are *held* — not relogged on every restart. Saved state remains "running," so the next clean start resumes them, or you can press **Reconnect** manually. One notice reports this. Set to `0` to disable the guard.

After an unclean stop, the restart notice reports how many bots are reconnecting.

> **Upgrade note:** A `userdata.db` written by v14 or earlier recorded every bot as paused at the last clean stop, so the *first* restart after upgrading to v15 still pauses everything. Resume works normally from the next run onward.

---

## Server Checks and Kick Handling

**Status ping before joining.** The server's list status (players, MOTD, ping) is checked first. If it reports *Offline* (as Aternos does while stopped), the bot doesn't join and re-checks every 3 minutes — guarded by 🚪 Lobby guard; after 5 skips it joins anyway as a safety valve. A failed ping never blocks joining. `/status` and the digest show players, MOTD, and ping per server.

**Kick reasons:**

| Reason | Behavior |
|---|---|
| Banned / not whitelisted | Stops reconnecting; tells you the fix (`/pardon`, `/whitelist add`) with a Reconnect button |
| Logged in from another location / server full | Retries quietly every 1–2 minutes with one notice |
| Anything else | Normal backoff applies |

**Join throttling.** Paper/Spigot refuse a second connection from the same IP within ~4 seconds ("Connection throttled"). Every join to a given `host:port` goes through a queue enforcing **5s** between attempts (`JOIN_GAP_MS`, `0` disables it) — so starting several bots at once, or a schedule window waking them together, is safe. Different servers don't wait on each other.

The queue is keyed by the server's **resolved IP** + port (since the throttle is per source address, and two hostnames can point at one server); if resolution doesn't complete within 2s, the hostname itself is used as the key.

If a throttle kick still occurs (e.g. another client joined from your IP), the bot waits `THROTTLE_RETRY_MS` (5s) and retries silently, without consuming a reconnect attempt. After 12 consecutive throttle kicks, normal backoff takes over so it can't loop forever. `/status` shows how many bots are waiting for a join slot.

---

## `/status`

Reports manager uptime, memory, runtime, your bots, forwards (with queued lines), server status, data file, backups, and whether access is restricted — plus your quiet hours, the join queue, and heartbeat state. Includes a refresh button.

---

## `/quiet` — quiet hours

`/quiet 23-7` (whole hours, wraps midnight) silences chatty alerts during that window — delivered via Telegram's `disable_notification` (no sound, still delivered), per user.

Set your timezone once with `/quiet tz Asia/Baku` (or `UTC+4`, `UTC-5:30`); without it, the window follows the server's clock, and the panel warns you. Toggle with `/quiet off` / `/quiet on` or the panel button (also on the main menu).

| Silenced during quiet hours | Always audible |
|---|---|
| Connected / really in · reconnecting · kicked and errors · name in use / server full · server-offline notices · watchlist · hourly digest | Bans and whitelist · deaths · stuck alerts · gave up reconnecting · damage and low health · player nearby · unclean-restart notice |

Anything not explicitly on the silenced list is audible by design, so a new alert type can never be muted by accident. Forwarded game chat is not an alert and is unaffected. The classification lives in one place (`QUIET_KINDS` in `index.js`) if you want to reassign something.

---

## Resource Use

A bot's main cost is **the world it loads**: the server sends every chunk within the client's view distance, and chunk count grows with the *square* of that radius. Mineflayer defaults to a large radius that an AFK bot never needs — McAfk requests **4 chunks** instead (`MC_VIEW_DISTANCE`, accepts 2–32, or `default` to defer to mineflayer). The server may send less than requested (capped at its own setting) but never more.

A bot with a 👀 proximity alert of *R* blocks automatically requests at least `ceil(R / 16) + 1` chunks, since the server only tracks players within the client's view distance. This is per-bot, so one wide alert doesn't enlarge the others. Changes to proximity radius take effect at the bot's next reconnect (the bot confirms this).

For servers needing more range (e.g. long `/auto walk`s): **/settings → 🌍 View distance** sets 2–32 chunks for that one bot (`off` follows `MC_VIEW_DISTANCE`), so one generous server doesn't raise the default for all bots. Takes effect at next reconnect; a proximity alert can still raise it further if needed.

**Optional idle reduction (off by default):** `MC_IDLE_VIEW_DISTANCE=2` (2–32) makes a bot that hasn't moved horizontally for `MC_IDLE_AFTER_MIN` minutes (default 30) request a smaller view distance, restoring the normal one on movement or a proximity alert. Bots with a proximity alert are skipped entirely.

> This setting is **unverified** — whether it actually frees memory depends on the server unloading unneeded chunks, and it has only been tested against stubs, not a live server. Enable it for one deployment, compare RSS in `/status` before/after, and disable it if it doesn't help. `/status` indicates when it's active.

**What this does *not* change:** physics still ticks 20×/second per bot, and packets are still parsed — CPU per bot stays roughly constant regardless. All bots share one process, so per-version Minecraft data tables load once, not once per bot.

**To measure on your own server** (per-bot memory/CPU hasn't been benchmarked against real servers): start your bots, wait 10 minutes, note the RSS in `/status`; restart with `MC_VIEW_DISTANCE=default` and compare.

Running multiple bots under one manager is cheaper than one process per bot — prefer that over running several managers.

**Heap cap (optional):** `NODE_OPTIONS=--max-old-space-size=256` bounds Node's heap on a small VPS (raise it if running many bots — if the heap legitimately needs more, the process is killed and restarted, and the restart notice reports it). In Docker, `mem_limit` in `docker-compose.yml` achieves the same externally.

---

## Scaling to a Bigger Machine

1. **Read RAM per bot in `/status`.** The 🧠 Memory row ends with `≈N MB per online bot (M online)` — total process RSS divided by bots online across the whole manager. This includes the manager's base cost, so it overstates the marginal cost per bot, especially when few bots are online. For a more accurate marginal cost, compare two readings taken 10+ minutes apart:
   ```
   (RSS at N2 − RSS at N1) / (N2 − N1)
   ```
2. **Raise caps incrementally.** `MAX_BOTS_TOTAL` / `MAX_BOTS_PER_USER` default to 20/5 for a small box. Raise the total by ~10 at a time, run for a while, check the Load row, repeat. CPU per bot hasn't been benchmarked, so there's no recommended ceiling — the Load row is your measurement.
3. **Keep `MC_VIEW_DISTANCE` at 4.** More RAM doesn't make a larger radius useful for an AFK bot. Use **/settings → 🌍 View distance** per-server instead, for the servers that actually need it.
4. **Past one CPU core: add managers, not threads.** A second manager needs its own Telegram bot token (one token = one poller) and its own `DATA_DIR`. See `deploy/mcafk@.service` (systemd template). Instances share nothing, including the join queue — two managers joining the same Minecraft server can trip its connection throttle; the throttle retry handles this quietly. Splitting one manager's bots across worker threads is possible in principle but would require a significant rewrite, and is not implemented.
5. **Set a memory guard.** `deploy/mcafk.service` sets `MemoryHigh=10G` / `MemoryMax=12G` for a 16GB host (lower if sharing the machine with a Minecraft server). Leave `NODE_OPTIONS=--max-old-space-size` unset on a big machine.

---

## Schedule Loop

With a 🕐 schedule set in `/settings`, the manager checks once a minute.

| Situation | Behavior |
|---|---|
| Inside the window, bot is off | Starts the bot |
| Bot waiting out reconnect backoff / lobby / kick / throttle timer | Left alone (previously restarted every minute, which reset the backoff — now fixed) |
| Bot manually **Disconnect**ed | Left alone until the window ends or Reconnect is pressed |
| Window closes, bot connected or retrying | Stopped, so nothing keeps reconnecting overnight |

---

## Restart Notice

`kill -9`, an OOM kill, or a power cut leave no chance to notify anyone — but the *next* start can. The manager maintains a `.running` file in the data directory, deleted on clean stop (exit code 0).

If `.running` is found at startup, each affected user receives one message: *restarted after an unclean stop*, when it was last seen alive, and how many of their bots are reconnecting automatically (see [Auto-Resume](#auto-resume-after-a-restart); the rest stay paused until **Reconnect**). This notice is audible even during quiet hours. A crash loop sends one notice per 10 minutes, not one per restart.

This complements the heartbeat: the heartbeat tells you the process died; this tells you it came back.

---

## Heartbeat Monitoring (`HEARTBEAT_URL`)

A `kill -9`, OOM kill, or power cut can't be reported by the process that just died — but it can be detected externally. Set `HEARTBEAT_URL` to a check URL from a service like [healthchecks.io](https://healthchecks.io) (or Uptime Kuma's push monitor). The manager pings it every minute while healthy; if pings stop, **the monitoring service** alerts you (healthchecks.io integrates with Telegram — use a 1-minute period with a 3–5 minute grace window).

"Healthy" means: not shutting down, and Telegram answered an API call within the last 3 minutes (long polling counts) — so a hung event loop or lost network also halts the pings. Minecraft bots being offline does **not** stop the heartbeat (that's what bot-level alerts are for).

The heartbeat URL contains the check's secret and is never logged (only the hostname is). A planned restart produces a gap well within the grace window. `/status` shows the current heartbeat state.

The same health check touches `DATA_DIR/.health` every minute, with or without `HEARTBEAT_URL` set. The Docker image's `HEALTHCHECK` reads this file and reports the container **unhealthy** if it's older than 3 minutes (visible via `docker ps`). Docker only flags the state — add an autoheal helper if you want automatic restarts on unhealthy containers.

---

## Tests

**Reproducible installs:** run `npm install` once and commit the generated `package-lock.json`. The Dockerfile and CI then use `npm ci` (falling back to `npm install` until a lockfile exists, letting versions float). The Docker image and CI target Node 22 and 24 (Node 20 reached end of life on 30 Apr 2026).

**`npm test`** (requires Node 22.13+; uses the built-in test runner with fake timers). Most tests load `index.js` against small stubs of grammY, mineflayer, and the status ping (`test/stubs/`) — no network, Telegram token, or Minecraft server required. Coverage includes:

- Join queue (including DNS-keyed queues) and throttle handling
- Schedule loop
- Quiet hours (including every alert that must stay audible)
- Heartbeat and health file (against a real local HTTP server)
- Restart notice and persistence
- Auto-resume
- Bot limits (via the real Add Bot handlers)
- Per-bot and idle view distance
- Access control defaults

**`test/integration-kick.test.js`** differs: it uses **real** mineflayer, minecraft-protocol, and grammY against a local offline-mode Minecraft server that kicks every login with Paper's throttle message — proving mineflayer delivers that kick via its `kicked` event, and that the manager waits quietly in response. Requires `npm install` first; skips itself otherwise. The kick phase exercised (login or play) is printed as a test diagnostic.

GitHub Actions (`.github/workflows/test.yml`) runs the full suite on Node 22 and 24 on every push.

---

## Backups

`userdata.db` is saved atomically; the previous file is retained as `userdata.db.bak1`…`bak3` (at most one new backup per hour). If `userdata.db` becomes unreadable at startup, the newest valid backup is restored automatically, and the broken file is preserved as `userdata.db.corrupt-<time>`.

**Manual rollback:** stop the bot, then:
```
cp userdata.db.bak1 userdata.db
```

Back up `.keysecret` alongside these files — it never changes, but is required to decrypt any stored API keys.
