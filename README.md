---

<img src="/Images/mcafk.png" alt="Project Logo" width="400" />

---

![GitHub stars](https://img.shields.io/github/stars/yazdaninfo/mcafk?style=social)
![GitHub forks](https://img.shields.io/github/forks/yazdaninfo/mcafk?style=social)
![GitHub issues](https://img.shields.io/github/issues/yazdaninfo/mcafk?style=social)
![GitHub release](https://img.shields.io/github/v/release/yazdaninfo/mcafk?style=for-the-badge)
![Node JS](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=node.js&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?style=for-the-badge&logo=bun&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white)
![MIT License](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)
---
# McAfk - AFK Minecraft Player Bot for Telegram

A Node.js Telegram bot that connects offline (cracked-auth) player bots to Minecraft servers and forwards in-game chat to Telegram groups. Manage multiple bots from your phone through a fully inline-keyboard UI - no slash commands required.

---

## Jump to ...

- [Telegram Interface](#telegram-interface)
- [Features](#features)
- [Requirements](#requirements)
- [Setup](#setup)
- [Running 24/7](#running-247)
- [Tests](#tests)
- [Warning](#warning)
- [License](#license)

Full usage guide - commands, forwarding, limits, scaling: [USAGE.md](USAGE.md)

---

## Telegram Interface

**Main Menu** - send `/start` to see the menu:

![Main Menu](/Images/telegram-menu.png)

**Adding a Bot** - press **Add Bot** and enter the connection details:

![Add Bot Flow](/Images/add-bot-demo.png)

**Chat Forwarding** - Minecraft chat appears in your Telegram group:

![Chat Forwarding](/Images/chat-forward.png)

**`/walk` command** - make the bot move:

![Walking](/Images/walk.gif)

---

## Features

- **Fake player connections** to any cracked (offline-auth) Minecraft server
- **Multi-bot management** - add, disconnect, reconnect, and remove bots at any time
- **ViaVersion / ViaBackwards / ViaRewind support** - connect with any client version to any server version
- **Auto-reconnect** with exponential backoff (5s → 10s → 20s → 40s → 60s)
- **Chat forwarding** - pipe Minecraft server chat to Telegram groups in real time
- **Inline keyboard UI** - everything is controlled through Telegram buttons, no slash commands needed in private chat
- **Detailed status** - uptime, server address, version, and last error per bot
- **In-game messaging** - send messages to Minecraft chat with `/echo`
- **Bot movement** - move bots in all four directions with `/walk`, repeat it on a timer with `/auto`
- **Per-bot settings** - auto-eat, auto-respawn, health and death alerts, idle randomizer, auto-sleep, proximity alert, schedule window, view distance, lobby guard, stuck alert
- **Alerts and history** - damage/death alerts with cause and coordinates, `/where`, `/deaths`, `/inventory`, hourly digest, player watchlist, `/quiet` hours
- **Forward manager** - per-destination filters, chosen bots, batching, optional two-way relay (see `/forward`)
- **Optional AI chat** - a bot can answer in-game chat with the owner's own, encrypted API key
- **Unattended operation** - auto-resume after a restart, crash-loop guard, join queue per server, bot limits, closed-by-default access, backups of `userdata.db`, heartbeat, `/status` with CPU/memory/load
- **Deployment files** - systemd units, Dockerfile, docker-compose, GitHub Actions, and a test suite (`npm test`)

---

## Requirements

| Requirement | Version |
|---|---|
| Node.js | ≥ 22.13 |
| Bun (if used) | ≥ 1.4 |
| npm | ≥ 9 |

---

## Setup

### 1. Download the files

Clone the repo, or go to the [releases page](https://github.com/yazdaninfo/mcafk/releases) and download the source as a zip.

```shell
git clone https://github.com/yazdaninfo/mcafk
```

### 2. Install dependencies

```bash
npm install
```

Or install manually:

```shell
npm install grammy mineflayer minecraft-protocol dotenv
```

### 3. Create a Telegram bot

1. Open [@BotFather](https://t.me/BotFather) on Telegram
2. Send `/newbot` and follow the prompts
3. Copy the **bot token** you receive

### 4. Set the environment variable

 ```bash
cp .env.example .env
```
and set the values 

Also set `ALLOWED_USER_IDS` (your numeric Telegram ID). **With it empty the manager is closed to everyone** (see [Access control](USAGE.md#access-control)). Not sure of your ID? Start the bot, message it once: it replies with your ID.

### 5. Run

```bash
npm start
# or
node index.js
```

You should see:

```
🚀 Minecraft Bot Manager starting…
✅  Running as @YourBotName
```

---

## Running 24/7

- **systemd:** `deploy/mcafk.service` (install steps are in the file). The process exits `0` on a clean stop and `1` on a crash, so `Restart=on-failure` restarts only crashes.
- **Several managers on one machine:** `deploy/mcafk@.service` (see [on a bigger machine](USAGE.md#on-a-bigger-machine)).
- **Docker:** `docker compose up -d --build` (see `docker-compose.yml`; data lives in the `/data` volume via `DATA_DIR`).
- Plain Node: `node --env-file=.env index.js` (Node 22.13+), or export the variables yourself.

---

## Tests

`npm test` (Node 22.13+). What is covered, the integration test and CI are in [USAGE.md](USAGE.md#tests).

---

## Warning

**Use at your own risk.**

- Anti-cheats may flag the idle randomizer's random movement. It is off by default; leave it off on servers with anti-cheat.
- Do not use this on servers you don't own or have permission to test on.
- Using this may violate a server's Terms of Service and risk a ban. Check the relevant TOS before using.

---

## License

MIT - see [LICENSE](LICENSE).
