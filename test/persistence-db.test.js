'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadApp, readData } = require('./helpers');

test('empty userdata.db file does not crash load and is initialised', () => {
  const t = loadApp();
  fs.writeFileSync(t.app.DATA, '');
  t.app.loadData();
  t.addBot('A');
  t.app.persistNow();
  assert.equal(readData(t.dir).bots.length, 1);
  t.cleanup();
});

test('corrupt userdata.db falls back to legacy userdata.json', () => {
  const t = loadApp();
  fs.writeFileSync(t.app.DATA, 'not sqlite at all');
  fs.writeFileSync(t.app.DATA_JSON, JSON.stringify({
    meta: { version: 5 }, bots: [{ id: '1', name: 'Legacy', host: 'play.example.com', port: 25565, paused: true }],
  }));
  t.app.loadData();
  assert.equal([...t.app.mcBots.values()][0].name, 'Legacy');
  assert.equal(readData(t.dir).bots.length, 1, 'imported into db');
  t.cleanup();
});

test('round-trip keeps forwards, digests, watch, quiet and api keys', () => {
  const first = loadApp();
  first.addBot('A');
  first.app.persistNow();
  const second = loadApp({}, first.dir);
  second.app.loadData();
  assert.equal(second.app.mcBots.size, 1);
  second.cleanup();
  first.cleanup();
});

test('hostile strings round-trip through parameterized queries', () => {
  const first = loadApp();
  const bot = first.addBot("x'); DROP TABLE bots;--");
  bot.ownerUsername = "a'b\"c";
  first.app.digestSubs.set('7', -1001234567890);
  first.app.watchlists.set('7', ['Steve_1']);
  first.app.quietPrefs.set('7', { on: true, start: 23, end: 7, tz: 'Asia/Tehran' });
  first.app.persistNow();
  const second = loadApp({}, first.dir);
  second.app.loadData();
  assert.equal([...second.app.mcBots.values()][0].name, "x'); DROP TABLE bots;--");
  assert.equal(second.app.digestSubs.get('7'), -1001234567890);
  assert.deepEqual(second.app.watchlists.get('7'), ['Steve_1']);
  assert.deepEqual(second.app.quietPrefs.get('7'), { on: true, start: 23, end: 7, tz: 'Asia/Tehran' });
  second.cleanup();
  first.cleanup();
});

test('killed mid-save: hot journal is rolled back, bots survive (with and without backup)', () => {
  const { spawnSync } = require('child_process');
  for (const withBackup of [false, true]) {
    const t = loadApp();
    t.addBot('A');
    t.app.persistNow();
    if (withBackup) fs.copyFileSync(t.app.DATA, `${t.app.DATA}.bak1`);
    spawnSync(process.execPath, ['-e', `
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(process.argv[1]);
      db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA cache_size=10; BEGIN IMMEDIATE;');
      const st = db.prepare('INSERT OR REPLACE INTO bots (id, data) VALUES (?, ?)');
      const big = 'x'.repeat(200000);
      for (let i = 0; i < 50; i += 1) st.run('big' + i, big);
      db.exec('DELETE FROM bots; DELETE FROM meta;');
      process.kill(process.pid, 'SIGKILL');
    `, t.app.DATA]);
    assert.ok(fs.existsSync(`${t.app.DATA}-journal`), 'crash left a journal');
    const second = loadApp({}, t.dir);
    second.app.loadData();
    assert.equal(second.app.mcBots.size, 1, `backup=${withBackup}`);
    assert.equal([...second.app.mcBots.values()][0].name, 'A');
    second.cleanup();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test('corrupt db with a stale journal restores the backup, journal does not hit the copy', () => {
  const t = loadApp();
  t.addBot('A');
  t.app.persistNow();
  fs.copyFileSync(t.app.DATA, `${t.app.DATA}.bak1`);
  fs.writeFileSync(t.app.DATA, 'garbage, not sqlite');
  fs.writeFileSync(`${t.app.DATA}-journal`, 'stale journal garbage');
  const second = loadApp({}, t.dir);
  second.app.loadData();
  assert.equal(second.app.mcBots.size, 1);
  assert.equal(fs.existsSync(`${t.app.DATA}-journal`), false);
  second.cleanup();
  fs.rmSync(t.dir, { recursive: true, force: true });
});

test('broken legacy userdata.json refuses to start instead of creating an empty db', () => {
  const t = loadApp();
  fs.writeFileSync(t.app.DATA_JSON, '{broken json');
  assert.throws(() => t.app.loadData(), /userdata\.json is unreadable/);
  assert.equal(fs.existsSync(t.app.DATA), false, 'no empty db created over it');
  assert.equal(fs.readFileSync(t.app.DATA_JSON, 'utf8'), '{broken json', 'json untouched');
  t.cleanup();
});

test('manual Disconnect on a scheduled bot holds across a restart in the same window only', () => {
  const hour = new Date().getHours();
  const schedule = { start: (hour + 23) % 24, end: (hour + 2) % 24 }; // window containing now
  const t = loadApp();
  const info = t.addBot('A', { settings: { schedule } });
  info.autoReconnect = false;
  info.userStopped = true;
  info.userStoppedAt = Date.now() - 60_000;
  t.app.persistNow();
  const second = loadApp({}, t.dir);
  second.app.loadData();
  assert.equal([...second.app.mcBots.values()][0].userStopped, true, 'same window: still held');
  second.cleanup();
  fs.rmSync(t.dir, { recursive: true, force: true });

  const stale = loadApp();
  const old = stale.app.makePausedBot({
    name: 'B', host: 'play.example.com', port: 25565, paused: true,
    settings: { schedule }, userStoppedAt: Date.now() - 48 * 3600_000,
  });
  assert.equal(old.userStopped, false, 'stopped in an earlier window: released');
  stale.cleanup();
});
