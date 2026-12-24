# Changelog

## V3.2.1

- Topics: in supergroups the bot replies in the same topic you used, and `/forward` sends Minecraft chat to the topic you ran it in. The topic is saved, running `/forward` in another topic moves it, and two-way relay only listens to that topic. Private chats and groups without topics are unchanged.
- `/walk` no longer stalls after a couple of blocks: the control state is re-asserted while walking, the bot hops if it catches on a lip, and distance is measured horizontally.
- `/walk Steve forward 10` walks one bot (names with spaces work). `/walk forward 10` still walks all your online bots.
- Idle randomizer is off by default for new bots. Anti-cheats may flag its random movement, so leave it off on servers with anti-cheat. Existing bots keep their saved setting.
- README warning is now "Use at your own risk", with the anti-cheat note next to it.

## V3.2.0

- SQLite storage: `userdata.json` is now `userdata.db`, powered by Node's built-in `node:sqlite`, no new dependencies. Your existing `userdata.json` is imported once, automatically, and left untouched as a fallback.
- Crash safety: killing the process mid-save could leave a stale SQLite journal that made the next start treat the database as corrupt and load zero bots, even with a good backup. The journal is now rolled back before validation, and stale journal files are cleared before a backup is restored.
- A broken legacy `userdata.json` stops startup with a clear error instead of being silently buried under an empty database.
- Manual Disconnect on a scheduled bot is remembered across restarts, until the schedule window ends.
- Fixes: a bot in `error` state with a retry pending is stopped when its schedule window closes; re-adding a bot cancels the old reconnect timer; the group Add a Bot prompt is tied to the user who opened it.
- `userdata.db` is gitignored, so user data cannot be committed by accident.
- Requires Node >= 22.13 (Bun >= 1.4). Older Node cannot load `node:sqlite` without a flag.
