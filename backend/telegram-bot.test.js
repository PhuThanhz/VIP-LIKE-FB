// Bot replies, checked against a fake Telegram: nothing here reaches the network or a real database.
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.VIPLIKE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-bot-'));
process.env.DB_DRIVER = 'sqlite';
process.env.TELEGRAM_BOT_TOKEN = '';
process.env.TELEGRAM_CHAT_ID = '';

const axios = require('axios');
const sent = [];
axios.post = async (url, payload) => {
  if (url.endsWith('/sendMessage')) sent.push(payload);
  return { data: { ok: true, result: { message_id: sent.length } } };
};
axios.get = async () => { throw new Error('no network in tests'); };

const store = require('./state-store');
let settings = { telegramBotToken: 'test-token', telegramChatId: '1', notifyOnViaDead: true, notifyOnBuffDone: true };
store.read = (name) => (name === 'system_settings' ? settings : null);
store.write = (name, value) => { if (name === 'system_settings') settings = value; };
require('./db').saveTelegramNotification = async () => {};
require('./db').syncTelegramSettingsToDb = async () => {};

const tg = require('./telegram-alert');
const handlers = {
  getStatusText: async () => 'STATUS',
  getQueueText: async () => 'QUEUE',
  getViaText: async () => 'VIA',
  getPagesStats: async () => 'PAGES',
  getReportText: async () => 'REPORT',
};
const last = () => sent[sent.length - 1];
const press = (data, extra = {}) => tg.handleCallbackQuery({ id: 'q', data }, { ...handlers, ...extra });

test('every command answers', async () => {
  for (const [cmd, text] of [['/status', 'STATUS'], ['/queue', 'QUEUE'], ['/via', 'VIA'], ['/pages', 'PAGES'], ['/report', 'REPORT'], ['/queue@my_bot', 'QUEUE']]) {
    await tg.handleIncomingMessage(cmd, handlers);
    assert.equal(last().text, text, cmd);
  }
  await tg.handleIncomingMessage('/help', handlers);
  assert.match(last().text, /\/queue/);
});

test('every button on a message is understood', async () => {
  for (const [data, text] of [['status', 'STATUS'], ['queue', 'QUEUE'], ['vias', 'VIA'], ['check_pages', 'PAGES'], ['report', 'REPORT']]) {
    await press(data);
    assert.equal(last().text, text, data);
  }
});

test('stop and resume', async () => {
  await tg.handleIncomingMessage('/stop', handlers);
  assert.equal(settings.isEmergencyStopped, true);
  await press('resume');
  assert.equal(settings.isEmergencyStopped, false);
});

test('a link asks for an amount, and the button carries the link back', async () => {
  const url = 'https://www.facebook.com/shop/posts/1?a=1&b=2';
  await tg.handleIncomingMessage(url, handlers);
  assert.match(last().text, /a=1&amp;b=2/);
  let order;
  const button = last().reply_markup.inline_keyboard[0][1].callback_data;
  await press(button, { onBuffRequested: (o) => { order = o; } });
  assert.equal(order.targetUrl, url);
  assert.equal(order.targetLikes, 100);
});

test('names from Facebook cannot break the message', async () => {
  await tg.notifyViaDead({ name: 'Shop <b> & Co', uid: '1', tokenStatus: 'EXPIRED' });
  assert.match(last().text, /Shop &lt;b&gt; &amp; Co/);
  assert.match(last().text, /Hết cookie/);
});
