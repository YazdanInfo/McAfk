'use strict';
// A dead Minecraft server must not kill the manager. On 2026-12-02 an ETIMEDOUT
// from a dead server escaped as an uncaught exception and shut the whole process
// down: destroyBot() stripped the bot's 'error' listeners (quit + removeAllListeners)
// while the socket was still connecting, so the late socket error had no listener
// and Node re-threw it. These tests pin the fix: the sink stays behind, a
// connection failure parks only that bot, and the process-level net catches any
// network error that still escapes.
const { test, describe, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers');

const NOW = Date.UTC(2026, 9, 3, 12, 0, 0);

const timeoutError = () => {
  const e = new Error('connect ETIMEDOUT 185.107.193.163:26');
  e.code = 'ETIMEDOUT'; e.errno = -110; e.syscall = 'connect';
  return e;
};
// What net.connect emits when a host resolves to several addresses and all of them time out.
const aggregateTimeout = () => {
  const inner = [192, 193, 194].map(n => {
    const e = new Error(`connect ETIMEDOUT 185.107.${n}.163:26`);
    e.code = 'ETIMEDOUT'; e.errno = -110; e.syscall = 'connect';
    return e;
  });
  const e = new AggregateError(inner, 'connect ETIMEDOUT');
  e.code = 'ETIMEDOUT';
  return e;
};

describe('dead-server hardening', () => {
  let t;
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: NOW });
    t = loadApp({ JOIN_GAP_MS: '0' });
  });
  afterEach(() => { t.cleanup(); mock.timers.reset(); t = null; });

  // spawnBot() is async (preflight ping, then the join queue): wait until the fake bot exists.
  const spawn = async info => {
    t.app.spawnBot(info);
    await t.flush();
    return t.created[t.created.length - 1];
  };

  test('a late socket error after destroyBot does not throw (the 2026-12-02 leak)', async () => {
    const info = t.addBot('Dead', { host: 'dead.example.com', port: 26 });
    const mc = await spawn(info);
    assert.equal(mc.listenerCount('error'), 1, 'lifecycle error handler attached');

    // A second spawn destroys the first bot exactly like a Reconnect / retry does.
    t.app.spawnBot(info);
    await t.flush();
    const replacement = t.created[t.created.length - 1];
    assert.notEqual(replacement, mc, 'a new bot was created');
    assert.ok(mc.listenerCount('error') >= 1, 'destroyBot leaves an error sink behind');

    // The incident's late error, through the same path the socket takes
    // (socket -> _client -> bot.emit('error')): must not throw now.
    assert.doesNotThrow(() => mc._client.emit('error', aggregateTimeout()));
    assert.doesNotThrow(() => mc.emit('error', timeoutError()));
    // The replacement bot is untouched by the dead one's late error.
    assert.equal(info.status, 'connecting');
    assert.equal(info.mcBot, replacement);
  });

  test('a connection failure while connecting parks only that bot', async () => {
    const dead = t.addBot('Dead', { host: 'dead.example.com', port: 26 });
    const live = t.addBot('Live', { host: 'play.example.com', port: 25565 });
    const deadMc = await spawn(dead);
    const liveMc = await spawn(live);
    liveMc.spawn();
    assert.equal(live.status, 'online');

    deadMc.emit('error', aggregateTimeout());
    await t.flush();

    assert.equal(dead.status, 'error');
    assert.match(dead.error, /dead\.example\.com:26/);
    assert.match(dead.error, /parked until you press Reconnect/);
    assert.equal(dead.autoReconnect, false, 'parked: no more retries against a dead server');
    assert.equal(dead.reconnectTimer, null);
    assert.equal(dead.reconnectAttempts, 0, 'parking is not a retry');

    const note = t.sent.find(s => /server unreachable/i.test(s.text));
    assert.ok(note, 'owner notified');
    assert.ok(JSON.stringify(note.opts).includes(`reconnect:${dead.id}`), 'notification has a Reconnect button');

    assert.equal(live.status, 'online', 'the other bot is untouched');
    assert.equal(live.error, null);
  });

  test('a refused connection parks the bot too', async () => {
    const info = t.addBot('Dead', { host: 'dead.example.com', port: 26 });
    const mc = await spawn(info);
    const err = new Error('connect ECONNREFUSED 127.0.0.1:26');
    err.code = 'ECONNREFUSED';
    mc.emit('error', err);
    await t.flush();
    assert.equal(info.status, 'error');
    assert.match(info.error, /Connection refused/);
    assert.equal(info.autoReconnect, false);
  });

  test('a non-network error while connecting still retries (no behaviour change)', async () => {
    const info = t.addBot('Old', { host: 'play.example.com', port: 25565 });
    const mc = await spawn(info);
    mc.emit('error', new Error('Unsupported protocol version — choose a compatible client version'));
    await t.flush();
    assert.equal(info.autoReconnect, true);
    assert.equal(info.reconnectAttempts, 1);
    assert.ok(info.reconnectTimer, 'a retry is scheduled');
  });

  test('an error on an online bot still retries (only never-connected bots park)', async () => {
    const info = t.addBot('Live', { host: 'play.example.com', port: 25565 });
    const mc = await spawn(info);
    mc.spawn();
    assert.equal(info.status, 'online');
    const err = new Error('read ECONNRESET');
    err.code = 'ECONNRESET';
    mc.emit('error', err);
    await t.flush();
    assert.equal(info.autoReconnect, true, 'a mid-session drop is transient, not a dead server');
    assert.equal(info.reconnectAttempts, 1);
    assert.ok(info.reconnectTimer);
  });

  test('a parked bot comes back with Reconnect', async () => {
    const info = t.addBot('Dead', { host: 'dead.example.com', port: 26 });
    const mc = await spawn(info);
    mc.emit('error', timeoutError());
    await t.flush();
    assert.equal(info.autoReconnect, false);
    // The reconnect action (handlers.js) re-enables it and spawns again.
    info.autoReconnect = true;
    info.reconnectAttempts = 0;
    const replacement = await spawn(info);
    assert.equal(info.status, 'connecting');
    assert.equal(info.mcBot, replacement);
  });

  describe('isConnectionFailure', () => {
    test('network codes are connection failures', () => {
      for (const code of ['ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET']) {
        const err = new Error(code);
        err.code = code;
        assert.equal(t.app.isConnectionFailure(err), true, code);
      }
    });
    test('an AggregateError of network errors is a connection failure', () => {
      assert.equal(t.app.isConnectionFailure(aggregateTimeout()), true);
    });
    test('anything else is not', () => {
      assert.equal(t.app.isConnectionFailure(new Error('boom')), false);
      assert.equal(t.app.isConnectionFailure(new Error('Unsupported protocol version')), false);
      const stream = new Error('stream destroyed');
      stream.code = 'ERR_STREAM_DESTROYED';
      assert.equal(t.app.isConnectionFailure(stream), false);
      assert.equal(t.app.isConnectionFailure(null), false);
      assert.equal(t.app.isConnectionFailure(undefined), false);
    });
  });

  describe('nonFatalUncaught (process-level net)', () => {
    test('network errors survive', () => {
      assert.equal(t.app.nonFatalUncaught(timeoutError()), true);
      assert.equal(t.app.nonFatalUncaught(aggregateTimeout()), true);
    });
    test('stream-teardown noise still survives (as before)', () => {
      assert.equal(t.app.nonFatalUncaught(new Error('destroy is not a function')), true);
      const stream = new Error('stream destroyed');
      stream.code = 'ERR_STREAM_DESTROYED';
      assert.equal(t.app.nonFatalUncaught(stream), true);
    });
    test('anything else still shuts down', () => {
      assert.equal(t.app.nonFatalUncaught(new Error('boom')), false);
      assert.equal(t.app.nonFatalUncaught(new TypeError('cannot read property of undefined')), false);
    });

    // process.emit('uncaughtException') cannot be tested in-process: the test
    // runner intercepts the emission itself. Prove the wiring in a child process
    // instead: a network error must exit 0 (survived), anything else must exit 1.
    test('the installed handler survives a network uncaughtException (child process)', async () => {
      const { execFile } = require('node:child_process');
      const helpersPath = require.resolve('./helpers');
      const runChild = code => new Promise(resolve => {
        execFile(process.execPath, ['-e', code], (error, stdout, stderr) =>
          resolve({ code: error ? error.code : 0, stdout, stderr }));
      });
      const child = (errorCode, message) => `
        const { loadApp } = require(${JSON.stringify(helpersPath)});
        const t = loadApp({ JOIN_GAP_MS: '0' });
        t.app.installProcessHandlers();
        const e = new Error(${JSON.stringify(message)});
        ${errorCode ? `e.code = ${JSON.stringify(errorCode)};` : ''}
        process.emit('uncaughtException', e);
        console.log('survived');
      `;
      const network = await runChild(child('ETIMEDOUT', 'connect ETIMEDOUT 185.107.193.163:26'));
      assert.equal(network.code, 0, `network error must not kill the process (stderr: ${network.stderr})`);
      assert.match(network.stdout, /survived/);
      assert.match(network.stderr, /Non-fatal/);

      const other = await runChild(child(null, 'boom'));
      assert.equal(other.code, 1, `a non-network error must still shut down (stdout: ${other.stdout})`);
    });
  });
});
