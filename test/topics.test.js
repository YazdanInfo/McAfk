'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers');

const runThrough = async (t, ctx, fn) => {
  await t.app.bot.middlewares[0](ctx, fn);
};
const topicCtx = (threadId, chatId = -1001) => ({
  from: { id: 7, username: 'y' },
  chat: { id: chatId, type: 'supergroup', title: 'G' },
  message: { text: '/forward', message_id: 5, message_thread_id: threadId },
});

test('replies in a topic carry message_thread_id, private and other chats do not', async () => {
  const t = loadApp({ ALLOWED_USER_IDS: '7' });
  await runThrough(t, topicCtx(42), async () => {
    await t.app.bot.api.sendMessage(-1001, 'hi');
    await t.app.rSend(-1001, '<p>rich</p>', 'rich');
    await t.app.bot.api.sendMessage(7, 'elsewhere');
    await t.app.bot.api.editMessageText(-1001, 9, 'edit');
  });
  assert.equal(t.sent[0].opts.message_thread_id, 42);
  assert.equal(t.sent[1].opts.message_thread_id, 42);
  assert.equal(t.sent[2].opts.message_thread_id, undefined);
  assert.equal(t.app.bot.edits[0].message_thread_id, undefined, 'edits stay in place');
  await runThrough(t, { from: { id: 7 }, chat: { id: 7, type: 'private' }, message: { text: 'x', message_thread_id: 3 } },
    async () => { await t.app.bot.api.sendMessage(7, 'priv'); });
  assert.equal(t.sent[3].opts.message_thread_id, undefined);
  t.cleanup();
});

test('callback in a topic replies in that topic', async () => {
  const t = loadApp({ ALLOWED_USER_IDS: '7' });
  const ctx = {
    from: { id: 7 }, chat: { id: -1001, type: 'supergroup' },
    callbackQuery: { data: 'x', message: { message_id: 9, message_thread_id: 77 } },
  };
  await runThrough(t, ctx, async () => { await t.app.bot.api.sendMessage(-1001, 'cb'); });
  assert.equal(t.sent[0].opts.message_thread_id, 77);
  t.cleanup();
});

test('/forward in a topic stores thread, re-run in another topic moves it, persisted', async () => {
  const t = loadApp({ ALLOWED_USER_IDS: '7' });
  await t.app.quickAddGroupForward(topicCtx(42));
  let entry = t.app.forwardMap.get('7').get('-1001');
  assert.equal(entry.threadId, 42);
  await t.app.quickAddGroupForward(topicCtx(99));
  entry = t.app.forwardMap.get('7').get('-1001');
  assert.equal(entry.threadId, 99);
  t.app.persistNow();
  const second = loadApp({ ALLOWED_USER_IDS: '7' }, t.dir);
  second.app.loadData();
  assert.equal(second.app.forwardMap.get('7').get('-1001').threadId, 99);
  second.cleanup();
  t.cleanup();
});

test('forwarded chat is sent to the stored topic', async () => {
  const t = loadApp({ ALLOWED_USER_IDS: '7' });
  await t.app.quickAddGroupForward(topicCtx(42));
  const entry = t.app.forwardMap.get('7').get('-1001');
  t.sent.length = 0;
  t.app.sendForward('-1001', entry, '[Bot]', 'hello');
  await t.app.flushForwardsNow();
  assert.equal(t.sent[0].opts.message_thread_id, 42);
  t.cleanup();
});

test('two-way relay only from the forward topic', async () => {
  const t = loadApp({ ALLOWED_USER_IDS: '7' });
  const info = t.addBot('Steve');
  info.userId = 7; info.chatId = -1001; info.status = 'online';
  const said = [];
  info.mcBot = { chat: m => said.push(m) };
  await t.app.quickAddGroupForward(topicCtx(42));
  const entry = t.app.forwardMap.get('7').get('-1001');
  entry.twoWay = true;
  const mk = threadId => ({
    from: { id: 7, username: 'y' }, chat: { id: -1001, type: 'supergroup' },
    message: { text: 'hi game', message_id: 6, message_thread_id: threadId },
    reply: async () => {},
  });
  await t.app.relayTwoWay(mk(13), 'hi game');
  assert.deepEqual(said, []);
  await t.app.relayTwoWay(mk(42), 'hi game');
  assert.deepEqual(said, ['hi game']);
  t.cleanup();
});

test('old entries without threadId normalize to null', () => {
  const t = loadApp();
  assert.equal(t.app.normalizeFwdEntry({ active: true }, '-1001').threadId, null);
  assert.equal(t.app.normalizeFwdEntry({ threadId: 'x' }, '-1001').threadId, null);
  t.cleanup();
});
