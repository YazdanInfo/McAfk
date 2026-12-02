'use strict';
// Integration test with the REAL mineflayer, minecraft-protocol and grammY (no stubs):
// a bot pointed at a dead server (connection refused) must be parked on its own
// while a second bot to a healthy local server still connects — and the manager
// process must stay alive through it all. This is the 2026-12-02 incident replayed
// with real sockets: the dead server used to take the whole process down.
// It skips itself when the dependencies are not installed (run `npm install` first).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '1.20.4';

let mineflayer = null;
let mcProtocol = null;
let skip = false;
try {
  require('grammy');
  mineflayer = require('mineflayer');
  mcProtocol = require(require.resolve('minecraft-protocol', { paths: [require.resolve('mineflayer')] }));
} catch (_) {
  skip = 'grammy / mineflayer are not installed (run `npm install`)';
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const waitFor = async (check, ms, what) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};

const servers = [];
const serverClients = new Set();

// A plain offline-mode server that accepts logins (no kick): the healthy bot's target.
const startServer = async () => {
  const port = await freePort();
  const server = mcProtocol.createServer({
    host: '127.0.0.1', port, 'online-mode': false, version: VERSION, motd: 'mcafk integration', maxPlayers: 5,
  });
  // Track the server-side clients: server.close() alone does not drop live
  // connections, and their keepalive/sockets keep the test runner alive forever.
  server.on('connection', client => {
    serverClients.add(client);
    client.on('error', () => {});
    client.on('end', () => serverClients.delete(client));
  });
  server.on('error', () => {});
  // 'login' fires before the client reaches PLAY state; play packets must wait
  // for 'playerJoin'. The play `login` packet creates the bot's entity (mineflayer's
  // inventory plugin needs it on spawn) and update_health is what makes
  // mineflayer fire 'spawn' at all.
  server.on('playerJoin', client => {
    client.on('error', () => {});
    client.write('login', {
      entityId: 1, isHardcore: false, worldNames: ['minecraft:overworld'], maxPlayers: 20,
      viewDistance: 4, simulationDistance: 4, reducedDebugInfo: false, enableRespawnScreen: true,
      doLimitedCrafting: false, worldType: 'minecraft:overworld', worldName: 'minecraft:overworld',
      hashedSeed: 0, gameMode: 0, previousGameMode: -1, isDebug: false, isFlat: false,
      death: undefined, portalCooldown: 0,
    });
    client.write('update_health', { health: 20, food: 20, foodSaturation: 5 });
  });
  servers.push(server);
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const open = await new Promise(resolve => {
      const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
      socket.once('error', () => resolve(false));
    });
    if (open) return { server, port };
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('test server did not start');
};

after(async () => {
  // Destroy the server-side sockets first: the bots' quit() only ends the
  // serializer chain, and the server keeps its end (and its keepalive timer)
  // open otherwise — the runner would hang forever after a passing test.
  for (const client of serverClients) {
    try { client.socket?.destroy(); } catch (_) {}
    try { client.end?.(); } catch (_) {}
  }
  serverClients.clear();
  for (const server of servers) {
    try { server.close(); } catch (_) {}
  }
  await new Promise(resolve => setTimeout(resolve, 200));
});

test('a refused connection parks only that bot; a healthy bot still connects', { skip, timeout: 40000 }, async t => {
  const { port: livePort } = await startServer();
  const deadPort = await freePort(); // nothing listens here: every connect is refused
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcafk-dead-'));
  Object.assign(process.env, {
    MCAFK_TEST: '1', TELEGRAM_BOT_TOKEN: '123456:test', DATA_DIR: dir, JOIN_GAP_MS: '0',
  });
  const app = require('../index.js');

  // Real grammY, but nothing may reach the network: record every outgoing call and answer it locally.
  const calls = [];
  app.bot.api.config.use(async (prev, method, payload) => {
    calls.push(method);
    return { ok: true, result: { message_id: 1 } };
  });

  const dead = app.makePausedBot({ name: 'Dead', host: '127.0.0.1', port: deadPort, version: VERSION, userId: 7, chatId: 700 });
  dead.autoReconnect = true;
  dead.status = 'connecting';
  app.mcBots.set(dead.id, dead);
  const live = app.makePausedBot({ name: 'Live', host: '127.0.0.1', port: livePort, version: VERSION, userId: 7, chatId: 700 });
  live.autoReconnect = true;
  live.status = 'connecting';
  app.mcBots.set(live.id, live);

  try {
    app.spawnBot(dead);
    app.spawnBot(live);
    await waitFor(() => dead.status === 'error' && dead.autoReconnect === false, 15000, 'the dead bot to park');
    await waitFor(() => live.status === 'online', 15000, 'the live bot to connect');
    assert.match(dead.error, /127\.0\.0\.1/);
    assert.match(dead.error, /parked until you press Reconnect/);
    assert.equal(dead.reconnectTimer, null, 'no retry timer on a parked bot');
    assert.equal(live.status, 'online');
    assert.equal(live.error, null);
    assert.ok(calls.some(method => /^send/.test(method)), 'the owner was told the dead bot parked');
    t.diagnostic('dead bot parked, live bot online, process alive');
  } finally {
    app.stopAllBots();
    for (const info of app.mcBots.values()) clearTimeout(info.reconnectTimer);
    // saveData is debounced (SAVE_DEBOUNCE_MS=500): let the pending write land
    // before the temp dir is removed, or it logs a harmless ENOENT.
    await new Promise(resolve => setTimeout(resolve, 700));
    for (const client of serverClients) {
      try { client.socket?.destroy(); } catch (_) {}
    }
    serverClients.clear();
    for (const server of servers) {
      try { server.close(); } catch (_) {}
    }
    await new Promise(resolve => setTimeout(resolve, 200));
    // Regression test for the physics-interval leak: destroying a bot used to
    // strip mineflayer's 'end' cleanup listener, leaving its 50 ms doPhysics
    // interval ticking forever on a dead bot (and the test runner hanging after
    // a pass). Only stdio (fds 0-2) may remain after teardown.
    const leaked = process._getActiveHandles()
      .filter(h => !(h.constructor.name === 'Socket' && h._handle?.fd !== undefined && h._handle.fd <= 2))
      .map(h => h.constructor.name);
    assert.deepEqual(leaked, [], `handles leaked after teardown: ${leaked.join(', ')}`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
