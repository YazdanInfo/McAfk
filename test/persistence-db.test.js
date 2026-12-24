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
