'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { loadApp } = require('./helpers');

const stubClient = () => {
  const client = new EventEmitter();
  client.entity = { position: { x: 0, y: 64, z: 0, clone() { return { ...this }; } } };
  client.controls = [];
  client.setControlState = (name, value) => client.controls.push([name, value]);
  return client;
};
const wait = ms => new Promise(r => setTimeout(r, ms));

test('walk re-asserts the control and finishes on horizontal distance', async () => {
  const t = loadApp();
  const info = t.addBot('A');
  info.mcBot = stubClient();
  const walking = t.app.walkBot(info, 'forward', 3);
  await wait(600);
  info.mcBot.entity.position.x = 3;
  info.mcBot.entity.position.y = 40; // falling must not matter either way
  info.mcBot.emit('move');
  const result = await walking;
  assert.equal(result.distance, '3.0');
  assert.equal(result.timeout, undefined);
  const forwards = info.mcBot.controls.filter(([n, v]) => n === 'forward' && v);
  assert.ok(forwards.length >= 3, `control re-asserted, got ${forwards.length}`);
  assert.deepEqual(info.mcBot.controls.at(-2), ['forward', false]);
  t.cleanup();
});

test('walk pulses jump when stuck and times out with the distance made', async () => {
  const t = loadApp();
  const info = t.addBot('A');
  info.mcBot = stubClient();
  const walking = t.app.walkBot(info, 'forward', 0.2); // 1s timeout
  info.mcBot.entity.position.x = 0.1;
  const result = await walking;
  assert.equal(result.timeout, true);
  assert.equal(result.distance, '0.1');
  t.cleanup();
});

test('walk jumps to clear a lip after a second without progress', async () => {
  const t = loadApp();
  const info = t.addBot('A');
  info.mcBot = stubClient();
  const walking = t.app.walkBot(info, 'forward', 2);
  await wait(1400);
  assert.ok(info.mcBot.controls.some(([n, v]) => n === 'jump' && v), 'jump pulsed');
  info.mcBot.entity.position.z = 2;
  info.mcBot.emit('move');
  const result = await walking;
  assert.equal(result.distance, '2.0');
  t.cleanup();
});

test('parseWalk picks one bot, names with spaces included', () => {
  const t = loadApp();
  const steve = t.addBot('Steve');
  const big = t.addBot('Big Steve');
  const owned = [steve, big];
  assert.deepEqual(t.app.parseWalk(owned, 'forward 10'), { target: null, direction: 'forward', blocks: 10 });
  assert.equal(t.app.parseWalk(owned, 'Steve forward 10').target, steve);
  const parsed = t.app.parseWalk(owned, 'big steve left 3');
  assert.equal(parsed.target, big);
  assert.equal(parsed.direction, 'left');
  assert.equal(parsed.blocks, 3);
  assert.equal(t.app.parseWalk(owned, 'Steve').target, null); // no direction: usage reply
  t.cleanup();
});
