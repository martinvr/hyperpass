const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const origin = 'https://pass.onchain.cooking';
const fid = 4294967297;
const pub = 'ab'.repeat(32);
const nonce = 'cd'.repeat(24);
const identity = { app: 'rooms', fid, appSigner: { pub, scopes: ['cast.publish'] } };

function loginWindow(options = {}) {
  let receive, id, answer, watch, request;
  let saved = options.selectAccount ? JSON.stringify({ origin, identity }) : undefined;
  const posts = [];
  const popup = { postMessage(data, target) {
    assert.equal(target, origin);
    answer = data;
  } };
  const window = {
    addEventListener(event, callback) { if (event === 'message') receive = callback; },
    dispatchEvent() {},
    open(url) {
      assert.equal(new URL(url).origin, origin);
      request = JSON.parse(Buffer.from(url.split('#sdk=')[1], 'base64url'));
      id = request.id;
      return popup;
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('./hyperpass.js'), 'utf8'), {
    window, btoa, CustomEvent, AbortSignal, document: {}, location: { origin: 'https://rooms.onchain.cooking' },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setInterval: fn => { watch = fn; return 1; }, clearInterval() {},
    localStorage: { getItem: () => saved, setItem: (_, value) => saved = value, removeItem: () => saved = undefined },
    async fetch(path, { body }) {
      assert.equal(path, '/api/vibeshift/signer/session');
      posts.push(JSON.parse(body));
      return { ok: true, json: async () => posts.length === 1 ? { nonce } : { fid } };
    },
  });
  const sdk = window.Hyperpass;
  sdk.configure({ origin });
  const login = sdk.signIn({ app: 'rooms', ...options });
  return { login, posts, sdk, request, answer: () => answer, close() { popup.closed = true; watch(); },
    send(data, source = popup, from = origin) { receive({ source, origin: from, data: { id, ...data } }); } };
}

test('only the original account window can complete the single-window handshake', async () => {
  const flow = loginWindow();
  const start = { type: 'rooms-challenge', identity };
  flow.send(start, {});
  flow.send(start, undefined, 'https://unrelated.example');
  assert.equal(flow.posts.length, 0);
  flow.send(start);
  flow.send(start);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(flow.posts.length, 1);
  assert.equal(flow.answer().nonce, nonce);
  const proof = { fid, publicKey: '0x' + pub, nonce, signature: '11'.repeat(64), custodySignature: '0x' + '22'.repeat(65) };
  flow.send({ type: 'hyperpass-result', result: { identity, proof } });
  assert.equal((await flow.login).fid, fid);
  assert.deepEqual(flow.posts[1], proof);
  assert.equal(flow.sdk.session().fid, fid);
  assert.equal(flow.answer().type, 'rooms-login-complete');
  assert.equal(flow.answer().ok, true);
});

test('rejects a switched account before creating a session', async () => {
  const flow = loginWindow();
  flow.send({ type: 'rooms-challenge', identity });
  await new Promise(resolve => setImmediate(resolve));
  const proof = { fid: fid + 1, publicKey: '0x' + pub, nonce };
  flow.send({ type: 'hyperpass-result', result: { identity, proof } });
  await assert.rejects(flow.login, /confirmation failed/);
  assert.equal(flow.posts.length, 1);
  assert.equal(flow.sdk.session(), null);
  assert.equal(flow.answer().type, 'rooms-login-complete');
  assert.equal(flow.answer().ok, false);
});

test('a failed account approval releases the waiting app without a session', async () => {
  const flow = loginWindow();
  flow.send({ type: 'hyperpass-result', error: 'Sign-in incomplete' });
  await assert.rejects(flow.login, /Sign-in incomplete/);
  assert.equal(flow.posts.length, 0);
  assert.equal(flow.sdk.session(), null);
});

test('closing the account tab releases the waiting app', async () => {
  const flow = loginWindow();
  flow.close();
  await assert.rejects(flow.login, /cancelled/);
  assert.equal(flow.sdk.session(), null);
});

test('switching asks for the account chooser and cancelling preserves the current selection', async () => {
  const flow = loginWindow({ selectAccount: true });
  assert.equal(flow.request.prompt, 'select_account');
  flow.send({ type: 'hyperpass-result', error: 'cancelled' });
  await assert.rejects(flow.login, /cancelled/);
  assert.equal(flow.sdk.session().fid, fid);
  assert.equal(flow.posts.length, 0);
});

test('explicit sign-out from the account window clears the remembered app selection', async () => {
  const flow = loginWindow({ selectAccount: true });
  flow.send({ type: 'hyperpass-result', error: 'signed out' });
  await assert.rejects(flow.login, /signed out/);
  assert.equal(flow.sdk.session(), null);
  assert.equal(flow.posts.length, 0);
});
