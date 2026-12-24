'use strict';
// userdata.db (node:sqlite): save, load, backups, bot records. Legacy userdata.json is imported once.
const R = require('./registry');
const { S } = R;
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { CFG, DATA, DATA_DIR, DATA_JSON, MAX_KEYS_PER_USER, QUIET_DEFAULT_WINDOW, botIdFor, cleanDim, cleanItems, cleanPos,
  digestSubs, forwardMap, mcBots, normUsername, normalizeSettings, parseTz, quietPrefs, safeJsonParse,
  sanitizeKeyStoreRecord, userKeys, watchlists } = R;

// ---------------------------------------------------------------------------
// PERSISTENCE
// ---------------------------------------------------------------------------

// Should this bot come back by itself after a restart? `wantedOnline` is captured at shutdown, before autoReconnect is
// cleared for the clean stop (otherwise every bot would be saved as paused); `resumePending` covers the boot-time window in
// which a bot is waiting for its resume turn and a save must not record it as paused.
const wantsOnline = info => Boolean(info.resumePending) || (info.wantedOnline ?? info.autoReconnect !== false);

const serialiseBot = info => ({
  id: String(info.id),
  name: info.name,
  host: info.host,
  port: info.port,
  version: info.version,
  chatId: info.chatId,
  userId: info.userId ?? null,
  ownerUsername: info.ownerUsername || null,
  paused: !wantsOnline(info),
  userStoppedAt: info.userStoppedAt || null, // manual Disconnect on a scheduled bot holds until its window ends, restart included
  createdAt: info.createdAt || new Date().toISOString(),
  autos: [...(info.autos?.values() || [])].map(auto => ({
    action: auto.action,
    direction: auto.direction,
    blocks: auto.blocks,
    minSec: auto.minSec,
    maxSec: auto.maxSec,
  })),
  settings: normalizeSettings(info.settings),
  autoReplies: (info.autoReplies || []).map(r => ({
    trigger: r.trigger,
    response: r.response,
    cooldownSec: r.cooldownSec ?? CFG.AUTOREPLY_DEFAULT_COOLDOWN_SEC,
  })),
  deathHistory: (info.deathHistory || []).slice(0, CFG.DEATH_HISTORY_MAX),
});

const backupPath = n => `${DATA}.bak${n}`;
S.lastBackupAt = null;

const openDb = (file = DATA, readOnly = false) => {
  if (!readOnly) { try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {} }
  const db = new DatabaseSync(file, readOnly ? { readOnly: true } : {});
  db.exec('PRAGMA busy_timeout=5000;');
  if (!readOnly) {
    db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bots (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS forwards (owner TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS digests (user_id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS watch (user_id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS quiet (user_id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS api_keys (user_id TEXT PRIMARY KEY, data TEXT NOT NULL);`);
    try { fs.chmodSync(file, 0o600); } catch (_) {}
  }
  return db;
};

const readDb = (file = DATA) => {
  const db = openDb(file, true);
  try {
    const rows = t => db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all(); // table names are fixed literals at every call site
    const meta = Object.fromEntries(rows('meta').map(r => [r.key, safeJsonParse(r.value, r.value)]));
    const bots = rows('bots');
    if (!Object.keys(meta).length && !bots.length && !rows('forwards').length && !rows('api_keys').length) return null;
    const obj = t => Object.fromEntries(rows(t).map(r => [r.owner ?? r.user_id, safeJsonParse(r.data, null)]));
    return {
      meta, bots: bots.map(r => safeJsonParse(r.data, null)).filter(Boolean),
      forwards: obj('forwards'),
      digests: Object.fromEntries(rows('digests').map(r => [r.user_id, /^-?\d+$/.test(r.chat_id) ? Number(r.chat_id) : r.chat_id])),
      watch: obj('watch'), quiet: obj('quiet'),
      keySalt: meta.keySalt ?? null, apiKeys: obj('api_keys'),
    };
  } finally { db.close(); }
};

const writeDb = data => {
  const db = openDb();
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const t of ['meta','bots','forwards','digests','watch','quiet','api_keys']) db.exec(`DELETE FROM ${t}`);
      const ins = (sql, rows) => { const st = db.prepare(sql); for (const r of rows) st.run(...r); };
      const j = v => JSON.stringify(v ?? null); // never bind undefined into a NOT NULL column
      ins('INSERT INTO meta (key, value) VALUES (?,?)', [
        ['version', JSON.stringify(data.meta.version)], ['updatedAt', JSON.stringify(data.meta.updatedAt)],
        ['app', JSON.stringify(data.meta.app)], ['keySalt', JSON.stringify(data.keySalt ?? null)]]);
      ins('INSERT OR REPLACE INTO bots (id, data) VALUES (?,?)', data.bots.map(b => [String(b.id), j(b)]));
      ins('INSERT OR REPLACE INTO forwards (owner, data) VALUES (?,?)', Object.entries(data.forwards).map(([k,v]) => [String(k), j(v)]));
      ins('INSERT OR REPLACE INTO digests (user_id, chat_id) VALUES (?,?)', Object.entries(data.digests).map(([k,v]) => [String(k), String(v)]));
      ins('INSERT OR REPLACE INTO watch (user_id, data) VALUES (?,?)', Object.entries(data.watch).map(([k,v]) => [String(k), j(v)]));
      ins('INSERT OR REPLACE INTO quiet (user_id, data) VALUES (?,?)', Object.entries(data.quiet).map(([k,v]) => [String(k), j(v)]));
      ins('INSERT OR REPLACE INTO api_keys (user_id, data) VALUES (?,?)', Object.entries(data.apiKeys).map(([k,v]) => [String(k), j(v)]));
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
  } finally { db.close(); }
};


const backupInfo = () => {
  let count = 0;
  let newestAt = 0;
  for (let n = 1; n <= CFG.BACKUP_KEEP; n += 1) {
    try {
      const st = fs.statSync(backupPath(n));
      count += 1;
      newestAt = Math.max(newestAt, st.mtimeMs);
    } catch (_) {}
  }
  return { count, newestAt };
};

const sidecars = file => [`${file}-journal`, `${file}-wal`, `${file}-shm`];
const removeSidecars = file => { for (const f of sidecars(file)) { try { fs.rmSync(f, { force: true }); } catch (_) {} } };

// A process killed mid-save leaves a hot -journal next to a perfectly recoverable db. A read-only
// open cannot roll it back and reports the file as corrupt, so open read-write once first and let
// SQLite recover. Only when a journal is actually there: a plain validation must not mutate backups.
const recoverJournal = file => {
  if (!fs.existsSync(`${file}-journal`) && !fs.existsSync(`${file}-wal`)) return;
  try {
    const db = new DatabaseSync(file);
    try { db.exec('PRAGMA busy_timeout=5000;'); db.prepare('SELECT name FROM sqlite_master LIMIT 1').get(); }
    finally { db.close(); }
  } catch (_) { /* genuinely broken: validation below decides */ }
};

const isValidDataFile = file => {
  recoverJournal(file);
  try {
    const db = openDb(file, true);
    try {
      if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') return false;
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
      return ['meta','bots','forwards','digests','watch','quiet','api_keys'].every(t => tables.includes(t));
    }
    finally { db.close(); }
  } catch (_) { return false; }
};

// Keeps the last CFG.BACKUP_KEEP copies, at most one per CFG.BACKUP_INTERVAL_MS. The copy is taken from the file
// that is about to be replaced, so a bad edit is still recoverable from the copy made just before it.
const rotateBackups = () => {
  if (S.lastBackupAt === null) S.lastBackupAt = backupInfo().newestAt;
  if (Date.now() - S.lastBackupAt < CFG.BACKUP_INTERVAL_MS) return;
  if (!fs.existsSync(DATA) || !isValidDataFile(DATA)) return; // never rotate a broken file into the backups
  try {
    for (let n = CFG.BACKUP_KEEP; n >= 2; n -= 1) {
      if (fs.existsSync(backupPath(n - 1))) fs.renameSync(backupPath(n - 1), backupPath(n));
    }
    fs.copyFileSync(DATA, backupPath(1));
    try { fs.chmodSync(backupPath(1), 0o600); } catch (_) {}
    S.lastBackupAt = Date.now();
  } catch (error) {
    console.error('backup:', error.message);
  }
};

// A corrupt userdata.db must never be silently replaced by an empty one.
const restoreFromBackupIfCorrupt = () => {
  if (!fs.existsSync(DATA) || isValidDataFile(DATA)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const kept = `${DATA}.corrupt-${stamp}`;
  try { fs.copyFileSync(DATA, kept); } catch (_) {}
  for (let n = 1; n <= CFG.BACKUP_KEEP; n += 1) {
    if (fs.existsSync(backupPath(n)) && isValidDataFile(backupPath(n))) {
      removeSidecars(DATA); // a stale journal must not roll back over the restored copy
      fs.copyFileSync(backupPath(n), DATA);
      console.error(`⚠️ userdata.db was unreadable — restored from backup ${n}. The broken file was kept as ${path.basename(kept)}`);
      return;
    }
  }
  console.error(`⚠️ userdata.db is unreadable and no valid backup exists. The broken file was kept as ${path.basename(kept)}`);
  removeSidecars(DATA);
  try { fs.rmSync(DATA, { force: true }); } catch (_) {} // let legacy JSON import / a fresh db take its place
};

const persistNow = () => {
  const data = {
    meta: {
      version: CFG.DATA_VERSION,
      updatedAt: new Date().toISOString(),
      app: 'mcafk',
    },
    bots: [...mcBots.values()].map(serialiseBot),
    forwards: Object.fromEntries([...forwardMap].map(([key, dests]) => [key, [...dests].map(([chatId, entry]) => ({
      chatId,
      active: entry.active !== false,
      title: entry.title || '',
      type: entry.type || 'group',
      addedAt: entry.addedAt || null,
      bots: Array.isArray(entry.bots) ? entry.bots : null,
      lastError: entry.lastError || null,
      filter: entry.filter || 'all',
      twoWay: Boolean(entry.twoWay),
      threadId: Number.isInteger(entry.threadId) && entry.threadId > 0 ? entry.threadId : null,
    }))])),
    digests: Object.fromEntries([...digestSubs]),
    watch: Object.fromEntries([...watchlists]),
    quiet: Object.fromEntries([...quietPrefs]),
    keySalt: S.keySalt,
    apiKeys: Object.fromEntries([...userKeys]),
  };

  rotateBackups();
  try { writeDb(data); } catch (error) { console.error('saveData:', error.message); }
};

const recoverTempData = () => {}; // SQLite transactions replaced the .tmp rename dance

const saveData = () => {
  if (S.loading || S.shuttingDown) return;
  if (S.saveTimer) clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(() => {
    S.saveTimer = null;
    persistNow();
  }, CFG.SAVE_DEBOUNCE_MS);
};

const normalizeFwdEntry = (raw, chatId) => ({
  active: raw?.active !== false,
  title: String(raw?.title || '').slice(0, 100),
  type: ['private', 'group', 'supergroup', 'channel'].includes(raw?.type)
    ? raw.type
    : (Number(chatId) > 0 ? 'private' : 'group'),
  addedAt: Number.isFinite(Number(raw?.addedAt)) && raw?.addedAt != null ? Number(raw.addedAt) : Date.now(),
  bots: Array.isArray(raw?.bots) ? raw.bots.map(String).filter(id => /^\d+$/.test(id)) : null,
  lastError: raw?.lastError ? String(raw.lastError).slice(0, 120) : null,
  filter: ['all', 'chat_deaths', 'chat'].includes(raw?.filter) ? raw.filter : 'all',
  twoWay: raw?.type !== 'channel' && Boolean(raw?.twoWay),
  threadId: Number.isInteger(raw?.threadId) && raw.threadId > 0 ? raw.threadId : null,
});

const migrateForwardKey = (key, bots) => {
  const stringKey = String(key);
  if (/^-?\d+$/.test(stringKey)) return stringKey;
  if (stringKey.startsWith('username:')) return stringKey;
  const owner = bots.find(info => normUsername(info.ownerUsername) === normUsername(stringKey));
  return owner?.userId != null ? String(owner.userId) : `username:${normUsername(stringKey)}`;
};

// A manual Disconnect holds until the schedule window ends (boot.js scheduleTick). Persisted as a
// timestamp so a restart inside the same window keeps holding, but one after the window does not.
const userStoppedStillHolds = (record, settings, now = new Date()) => {
  const at = Number(record.userStoppedAt);
  const schedule = settings?.schedule;
  if (!schedule || !Number.isFinite(at) || at > now.getTime()) return false;
  const { start, end } = schedule;
  if (start === end) return true; // 24h window never ends
  const hour = now.getHours();
  const inWindow = start < end ? (hour >= start && hour < end) : (hour >= start || hour < end);
  if (!inWindow) return false;
  const windowStart = new Date(now);
  windowStart.setHours(start, 0, 0, 0);
  if (start > end && hour < end) windowStart.setDate(windowStart.getDate() - 1); // overnight window began yesterday
  return at >= windowStart.getTime();
};

const makePausedBot = (record, { resume = false } = {}) => {
  const name = String(record.name || '');
  const host = String(record.host || '');
  const port = Number(record.port);
  const version = String(record.version || CFG.DEFAULT_VERSION);
  const settings = normalizeSettings(record.settings);
  const persistedId = String(record.id || '');
  const id = /^\d+$/.test(persistedId)
    ? persistedId
    : botIdFor(name, host, port);

  return {
    id,
    name,
    host,
    port,
    version,
    chatId: record.chatId ?? null,
    userId: record.userId ?? null,
    ownerUsername: record.ownerUsername || null,
    createdAt: record.createdAt || new Date().toISOString(),
    mcBot: null,
    status: 'offline',
    connectedAt: null,
    error: resume ? 'Resuming after restart…' : 'Paused after restart — press Reconnect to resume',
    resumePending: resume,
    autoReconnect: false,
    userStopped: userStoppedStillHolds(record, settings),
    userStoppedAt: userStoppedStillHolds(record, settings) ? Number(record.userStoppedAt) : null,
    reconnectAttempts: 0,
    reconnectTimer: null,
    autos: new Map(),
    settings,
    autoReplies: Array.isArray(record.autoReplies)
      ? record.autoReplies
        .filter(r => r && typeof r.trigger === 'string' && typeof r.response === 'string')
        .slice(0, 20)
        .map(r => ({
          trigger: r.trigger,
          response: r.response,
          cooldownSec: Number.isFinite(Number(r.cooldownSec))
            ? Math.min(Math.max(Number(r.cooldownSec), 0), CFG.AUTOREPLY_MAX_COOLDOWN_SEC)
            : CFG.AUTOREPLY_DEFAULT_COOLDOWN_SEC,
          lastFiredAt: 0,
        }))
      : [],
    deathHistory: Array.isArray(record.deathHistory)
      ? record.deathHistory
        .filter(d => d && Number.isFinite(Number(d.at)))
        .slice(0, CFG.DEATH_HISTORY_MAX)
        .map(d => ({
          cause: String(d.cause || 'Unknown').slice(0, 200),
          at: Number(d.at),
          pos: cleanPos(d.pos),
          dim: cleanDim(d.dim),
          respawn: cleanPos(d.respawn),
          items: cleanItems(d.items),
          itemTotal: Number.isFinite(Number(d.itemTotal)) ? Math.max(0, Math.round(Number(d.itemTotal))) : 0,
        }))
      : [],
    sessionStats: { distance: 0, respawns: 0 },
    hourStats: { deaths: 0, drops: 0 },
    lastHealth: 20,
    nearbyPlayers: new Set(),
    tickTimer: null,
  };
};

const loadData = () => {
  try {
    recoverTempData();
  } catch (error) {
    console.error('userdata recovery:', error.message);
  }
  try {
    restoreFromBackupIfCorrupt();
  } catch (error) {
    console.error('userdata backup restore:', error.message);
  }
  const hasDb = fs.existsSync(DATA) && isValidDataFile(DATA);
  if (!hasDb && fs.existsSync(DATA_JSON)) {
    const legacy = safeJsonParse(fs.readFileSync(DATA_JSON, 'utf8'), null);
    if (!legacy || typeof legacy !== 'object') {
      // Carrying on would create an empty userdata.db and the JSON would never be imported again.
      throw new Error('userdata.json is unreadable and there is no valid userdata.db. Fix or remove userdata.json, then start again. Nothing was overwritten.');
    }
  }
  if (!hasDb && !fs.existsSync(DATA_JSON)) {
    persistNow();
    return;
  }

  S.loading = true;
  try {
    const parsed = hasDb ? readDb() : safeJsonParse(fs.readFileSync(DATA_JSON, 'utf8'), null);
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid data root');
    if (!hasDb) console.log('📦 Importing legacy userdata.json into userdata.db (the JSON file is left untouched).');

    const loadedBots = [];
    let migrated = !hasDb || parsed.meta?.version !== CFG.DATA_VERSION;
    for (const record of Array.isArray(parsed.bots) ? parsed.bots : []) {
      if (!record?.name || !record?.host || !record?.port) continue;
      // `paused: false` = it was meant to be running when the process stopped. Files from before v15 recorded every bot as
      // paused at a clean stop, so the first restart after upgrading still pauses everything.
      const info = makePausedBot(record, { resume: CFG.AUTO_RESUME && record.paused === false });
      if (mcBots.has(info.id)) {
        console.error(`loadData: duplicate bot id ${info.id}; keeping the first record`);
        migrated = true;
        continue;
      }
      mcBots.set(info.id, info);
      R.restoreAutos(info, record.autos);
      loadedBots.push(info);
    }

    for (const [key, items] of Object.entries(parsed.forwards || {})) {
      const migratedKey = migrateForwardKey(key, loadedBots);
      if (migratedKey !== String(key)) migrated = true;
      const list = Array.isArray(items) ? items : [];
      if (!forwardMap.has(migratedKey)) forwardMap.set(migratedKey, new Map());
      const dests = forwardMap.get(migratedKey);
      for (const item of list) {
        const isObject = item && typeof item === 'object';
        const rawId = isObject ? item.chatId : item;
        if (!/^-?\d+$/.test(String(rawId))) { migrated = true; continue; }
        if (!isObject) migrated = true; // v3 format: plain chat id => active forward
        if (!dests.has(String(rawId))) dests.set(String(rawId), normalizeFwdEntry(isObject ? item : {}, String(rawId)));
      }
      if (!dests.size) forwardMap.delete(migratedKey);
    }

    for (const [key, chatId] of Object.entries(parsed.digests || {})) {
      if (/^\d+$/.test(String(key)) && /^-?\d+$/.test(String(chatId))) digestSubs.set(String(key), chatId);
    }

    for (const [key, names] of Object.entries(parsed.watch || {})) {
      if (!/^\d+$/.test(String(key)) || !Array.isArray(names)) continue;
      const clean = [];
      for (const name of names) {
        const value = String(name);
        if (/^[A-Za-z0-9_.]{1,17}$/.test(value) && !clean.some(n => n.toLowerCase() === value.toLowerCase())) clean.push(value);
      }
      if (clean.length) watchlists.set(String(key), clean.slice(0, CFG.WATCH_MAX));
    }

    for (const [key, raw] of Object.entries(parsed.quiet || {})) {
      if (!/^\d+$/.test(String(key)) || !raw || typeof raw !== 'object') continue;
      const hour = value => Number.isInteger(value) && value >= 0 && value <= 23;
      const valid = hour(raw.start) && hour(raw.end) && raw.start !== raw.end;
      quietPrefs.set(String(key), {
        on: Boolean(raw.on) && valid,
        start: valid ? raw.start : QUIET_DEFAULT_WINDOW.start,
        end: valid ? raw.end : QUIET_DEFAULT_WINDOW.end,
        tz: parseTz(raw.tz)?.tz ?? null,
      });
    }

    if (typeof parsed.keySalt === 'string' && /^[A-Za-z0-9+/=]{16,64}$/.test(parsed.keySalt)) S.keySalt = parsed.keySalt;
    for (const [uid, store] of Object.entries(parsed.apiKeys || {})) {
      if (!/^\d+$/.test(uid) || !Array.isArray(store?.keys)) continue;
      const keys = store.keys.map(sanitizeKeyStoreRecord).filter(Boolean).slice(0, MAX_KEYS_PER_USER);
      if (!keys.length) continue;
      userKeys.set(uid, { active: keys.some(k => k.id === store.active) ? store.active : keys[0].id, keys });
    }

    const resuming = loadedBots.filter(info => info.resumePending).length;
    console.log(`📦 ${loadedBots.length} bot(s) loaded: ${resuming} will reconnect by themselves, ${loadedBots.length - resuming} stay paused until you press Reconnect.`);
    if (migrated) persistNow();
  } catch (error) {
    console.error('loadData:', error.message);
  } finally {
    S.loading = false;
  }
};

Object.assign(R, { wantsOnline, serialiseBot, backupPath, backupInfo, isValidDataFile, rotateBackups,
  restoreFromBackupIfCorrupt, persistNow, recoverTempData, saveData, normalizeFwdEntry, migrateForwardKey,
  makePausedBot, loadData });
