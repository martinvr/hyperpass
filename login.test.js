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
  const popup = { close() { this.closed = true; }, postMessage(data, target) {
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
  assert.equal(flow.request.node, 'https://ncvpsapi.onchain.cooking');
  assert.equal(flow.request.offerProfile, true);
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

function keySubmission(errors, changeAccount = false) {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const source = html.slice(html.indexOf('function isKeyRateLimit'), html.indexOf('async function handleSdkReq()'));
  let now = 100000;
  const submissions = [];
  const context = {
    session: { fid, custodyPriv: 'test' }, sdkReq: { login: true }, SDK_IFRAME: false,
    Date: { now: () => now }, loginStatus() {},
    sleep(ms) { now += ms; if (changeAccount) context.session = null; },
    H: { buildKeyAdd: key => ({ message: key }) },
    submit(key) {
      submissions.push(key);
      if (errors.length) throw new Error(errors.shift());
    },
  };
  return { submissions, done: vm.runInNewContext(source + '\nsubmitPostingKey({scopes:[1]})', context) };
}

test('device key cooldown preserves approval and refreshes the posting key nonce', async () => {
  const { done, submissions } = keySubmission(['submit rejected: rate limit exceeded for FID ' + fid]);
  await done;
  assert.deepEqual(submissions.map(key => key.nonce), [100, 161]);
  assert.equal(submissions[1].fid, BigInt(fid));
  assert.equal(submissions[1].scopes, submissions[0].scopes);
});

test('stops after one retry and never retries other rejections', async () => {
  for (const errors of [['rate_limit', 'rate limited'], ['invalid key']]) {
    const expected = errors.length;
    const { done, submissions } = keySubmission(errors);
    await assert.rejects(done);
    assert.equal(submissions.length, expected);
  }
});

test('signing out during cooldown cancels the retry', async () => {
  const { done, submissions } = keySubmission(['rate limited'], true);
  await assert.rejects(done, /Account changed/);
  assert.equal(submissions.length, 1);
});

test('profile refresh during a scoped post cannot auto-post through the device key', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const fragment = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
  const queue = fragment('let pendingCast =', 'window.addEventListener("hashchange"');
  const publish = fragment('  if (sdkReq.type === "cast.publish" || sdkReq.type === "cast.prepare") {', '  if (sdkReq.type === "score.sign")');
  const text = 'hello 🌍';
  let reply;
  const sends = [];
  const ctx = {
    session: { fid }, sdkReq: { app: 'rooms', type: 'cast.publish', text },
    A: { enc: new TextEncoder() }, sdkGranted: () => true,
    vaultSigner: async () => ({ seed: 'app' }),
    H: { buildCast: async key => ({ message: key.signerSeed }) },
    submit: async message => {
      ctx.applyPendingCast();
      sends.push(message);
      return { hash: 'ab'.repeat(20) };
    },
    sdkReply: value => { reply = value; },
    $: () => ({ click: () => sends.push('device') }), showPanel() {}, log() {},
    setTimeout: fn => fn(),
  };
  await vm.runInNewContext(queue + '\n(async (app) => {' + publish + '})("rooms")', ctx);
  assert.deepEqual(sends, ['app']);
  assert.equal(reply.text, text);
  assert.equal(reply.hash, 'ab'.repeat(20));
});

test('a timed-out cast does not launch a second write in a popup', async () => {
  let expire, popups = 0;
  const window = { addEventListener() {}, open() { popups++; throw Error('replayed'); } };
  vm.runInNewContext(fs.readFileSync(require.resolve('./hyperpass.js'), 'utf8'), {
    window, btoa, location: { origin: 'https://rooms.onchain.cooking' },
    document: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout: fn => { expire = fn; }, clearTimeout() {},
    localStorage: { getItem: () => null },
  });
  window.Hyperpass.configure({ origin });
  const result = window.Hyperpass.request({ app: 'rooms', type: 'cast.publish', text: 'hello' });
  expire();
  await assert.rejects(result, /Check the room/);
  assert.equal(popups, 0);
});

test('room casts encode large mention FIDs and UTF-8 byte positions', async () => {
  const H = require('./hypersnap.js');
  const signerSeed = new Uint8Array(32).fill(5);
  const signerPub = (await require('./auth-crypto.js').signerKeys(signerSeed)).pub;
  const input = { signerSeed, signerPub, fid, text: '👋 ', parentFid: 123,
    parentHash: 'ab'.repeat(20), mentions: [{ fid, position: 5 }] };
  const { message } = await H.buildCast(input);
  const hex = Buffer.from(message).toString('hex');
  assert.ok(hex.includes('12058180808010'));
  assert.ok(hex.includes('2a0105'));
  for (const position of [-1, 2, 6])
    await assert.rejects(H.buildCast({ ...input, mentions: [{ fid, position }] }), /Invalid cast mention/);
});

test('profile approval cannot switch to another FID', async () => {
  const flow = loginWindow({ expectedFid: fid, profile: true });
  assert.equal(flow.request.fid, fid);
  assert.deepEqual(flow.request.scopes, ['cast.publish', 'cast.remove', 'reaction.like', 'reaction.remove', 'profile.update']);
  flow.send({ type: 'rooms-challenge', identity: { ...identity, fid: fid + 1 } });
  await assert.rejects(flow.login, /Account changed/);
  assert.equal(flow.posts.length, 0);
});

test('independent signing returns a cast without submitting it and requires the same account and origin', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const start = html.indexOf('  if (sdkReq.type === "rooms.signCast")');
  const handler = html.slice(start, html.indexOf('  if (sdkReq.type === "cast.publish" ||', start));
  const A = require('./auth-crypto.js');
  const H = require('./hypersnap.js');
  const seed = A.rand(32);
  const { pub } = await A.signerKeys(seed);
  const publicKey = '0x' + A.hex(pub);
  const sign = (override = {}, brand = 'Rooms') => vm.runInNewContext('(async () => {' + handler + '})()', {
    sdkReq: { type: 'rooms.signCast', fid, publicKey, text: 'rooms:directory:1:sealed', ...override },
    A, H, session: { fid }, app: 'rooms', loginBrand: () => brand,
    callerOrigin: () => 'https://rooms.onchain.cooking',
    vaultSigner: async (_, scope, key) => scope === 'cast.publish' && key === publicKey ? { pub, seed } : null,
    sdkReply(result, error) { if (error) throw Error(error); return result; },
  });
  const result = await sign();
  assert.equal(result.fid, fid);
  assert.ok(result.signedCast instanceof Uint8Array);
  await assert.rejects(sign({ fid: fid + 1 }), /Invalid Rooms cast/);
  await assert.rejects(sign({}, 'Vibeshift'), /Invalid Rooms cast/);
  await assert.rejects(sign({ text: 'ordinary cast' }), /Invalid Rooms cast/);
  await assert.rejects(sign({ text: 'vs-room:v1:' + 'a'.repeat(9908) }), /Invalid Rooms cast/);
  await assert.rejects(sign({ publicKey: '0x' + '00'.repeat(32) }), /consent-required/);
});

test('reuses live combined grants and rejects revoked or mismatched keys', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const source = html.slice(html.indexOf('async function vaultSigner'), html.indexOf('async function sdkApprove'));
  const keys = ['posting', 'combined', 'revoked'];
  const context = {
    session: { fid, custody: 'owner' }, callerOrigin: () => 'rooms', sdkGranted: () => true,
    localStorage: {
      length: keys.length, key: i => 'hp-app-signer:owner:rooms:rooms:' + keys[i],
      getItem: key => JSON.stringify({ pub: key.split(':').pop(), seed: 'seed', exp: Date.now() + 60000,
        scopes: key.endsWith('posting') ? ['cast.publish'] : ['cast.publish', 'profile.update'] }),
    },
    relay: async () => ({ signers: [{ key: 'posting' }, { key: 'combined' }] }), A: { unhex: x => x },
  };
  vm.runInNewContext(source, context);
  assert.equal((await context.liveAppSigner('rooms', ['cast.publish'], { preferProfile: true })).pub, 'combined');
  assert.equal((await context.vaultSigner('rooms', 'profile.update')).pub, 'combined');
  assert.equal(await context.vaultSigner('rooms', 'profile.update', '0xrevoked'), null);
  assert.equal(await context.vaultSigner('rooms', 'profile.update', '0xposting'), null);
  context.sdkGranted = () => false;
  assert.equal(await context.vaultSigner('rooms', 'profile.update'), null);
});

test('fresh Rooms login registers only the approved app key and reuses it on return', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const fragment = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
  const storage = new Map();
  const added = [];
  const ctx = {
    sdkReq: { app: 'rooms', type: 'identity.read', login: true, offerProfile: true, scopes: ['cast.publish'] },
    window: { opener: {} }, SDK_IFRAME: false, AbortSignal,
    A: { dec: new TextDecoder(), hex: x => x, unhex: x => x, rand: () => 'app-seed', signerKeys: () => ({ pub }) },
    document: { referrer: 'https://rooms.onchain.cooking/' }, URL,
    localStorage: {
      get length() { return storage.size; }, key: i => [...storage.keys()][i],
      getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
    },
    ensureDeviceSigner: () => { throw new Error('unexpected device key'); },
    sdkGrantKey: (_, scope) => scope, sdkGranted: (_, scope) => !!JSON.parse(storage.get('hp-grants') || '{}')[scope],
    askScopeConsent: (_, scopes) => ({ scopes, days: 90 }), loginStatus() {}, log() {},
    nodeProfile: async () => ({}), submitPostingKey: key => added.push(key),
    relay: async () => ({ signers: added.map(key => ({ key: key.signerPub })) }),
    sdkReply: (result, error) => { assert.ifError(error); return result; },
  };
  vm.runInNewContext([
    fragment('function loginBrand()', 'function loginProof('),
    fragment('function callerOrigin()', 'async function sdkApprove('),
    fragment('function usesScopedSession()', 'function setSession('),
    fragment('async function sessionFromBundle(', '$("create").onclick'),
    fragment('async function handleSdkReqInner()', '  if (sdkReq.type === "rooms.signCast") {\n    const origin') + '}',
  ].join('\n'), ctx);
  const bytes = Buffer.from(JSON.stringify({ custodyPriv: 'secret' }));
  ctx.session = await ctx.sessionFromBundle(bytes, { fid, custody: 'owner' });
  assert.equal(ctx.session.signerSeed, null);
  const record = ctx.sessionRecord(ctx.session);
  assert.deepEqual(Object.keys(record).sort(), ['appOnly', 'custody', 'exp', 'fid']);
  for (let visit = 0; visit < 2; visit++) {
    const result = await ctx.handleSdkReqInner();
    assert.equal(result.appSigner.pub, pub);
    assert.deepEqual(added.map(key => Array.from(key.scopes)), [[1, 11]]);
    assert.equal(added[0].ttl, 90 * 86400);
  }
  ctx.sdkReq = null;
  ctx.ensureDeviceSigner = () => 'standalone';
  assert.equal(await ctx.sessionFromBundle(bytes, { fid, custody: 'owner' }), 'standalone');
});

test('profile and posting access defaults to 30 days and offers 90 days', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const source = html.slice(html.indexOf('function askScopeConsent('), html.indexOf('async function handleSdkReq()'));
  const controls = {};
  const buttons = [];
  function element(tag) {
    const el = { style: {}, children: [], appendChild(child) { this.children.push(child); }, scrollIntoView() {} };
    if (tag === 'button') buttons.push(el);
    return el;
  }
  const ctx = {
    session: { fid }, sdkReq: { login: true }, loginBrand: () => 'Rooms', showStep() {},
    document: { createElement: element }, $: id => controls[id] ??= element(),
  };
  vm.runInNewContext(source, ctx);
  for (const days of [30, 90]) {
    buttons.length = 0;
    const consent = ctx.askScopeConsent('rooms', ['cast.publish'], {});
    assert.deepEqual(buttons.map(b => b.textContent), ['1 day', '7 days', '30 days', '90 days']);
    if (days === 90) buttons[3].onclick();
    controls.confirmYes.onclick();
    assert.equal((await consent).days, days);
  }
});

test('Vibeshift requests delete, reactions, follows and profile actions together', async () => {
  const flow = loginWindow({ app: 'vibeshift' });
  assert.deepEqual(flow.request.scopes, ['cast.publish', 'cast.remove', 'reaction.like', 'reaction.remove',
    'profile.update', 'cast.recast', 'link.follow', 'link.unfollow']);
  flow.close();
  await assert.rejects(flow.login, /cancelled/);
});

test('preparing a queued room message signs once and leaves submission to the outbox', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const source = html.slice(html.indexOf('  if (sdkReq.type === "cast.publish" ||'), html.indexOf('  if (sdkReq.type === "score.sign")'));
  const message = new Uint8Array([1, 2]);
  const result = await vm.runInNewContext('(async () => {' + source + '})()', {
    sdkReq: { app: 'rooms', type: 'cast.prepare', text: 'hello', fid }, session: { fid },
    app: 'rooms', A: { enc: new TextEncoder() }, H: { buildCast: () => ({ message }) },
    sdkGranted: () => true, vaultSigner: async () => ({ seed: 'app' }), callerOrigin: () => origin,
    sdkReply: value => value, submit: () => assert.fail('submitted before checkpoint'),
  });
  assert.equal(result.signedCast, message);
  assert.equal(result.fid, fid);
});

async function accountUnlockFixture() {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const fragment = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
  const A = require('./auth-crypto.js');
  const salt = A.rand(16), output = A.rand(32), rawId = A.rand(32), code = A.recoveryCode();
  const plain = A.enc.encode('synthetic account');
  const rec = { credentialId: A.b64(rawId), salt: A.b64(salt), custody: 'owner', fid,
    prfSealed: await A.seal(await A.aesKeyFromSecret(output, salt, 'hs-auth-bundle-v1'), plain, 'custody:owner'),
    recoverySealed: await A.seal(await A.aesKeyFromRecovery(code, salt), plain, 'custody:owner') };
  const requests = [], reads = [], controls = {};
  const $ = id => controls[id] ??= { style: {}, value: '' };
  const state = { rawId, requests, reads, $, code, rec, output };
  const context = {
    A, $, location: new URL(origin), sdkReq: null, PRF_SALT: A.enc.encode('hypersnap-auth-prf-v1'),
    navigator: { credentials: { get: async ({ publicKey }) => {
      requests.push(publicKey);
      return { rawId: state.rawId, getClientExtensionResults: () => ({ prf: { results: { first: state.result } } }) };
    } } },
    originGuard: () => true, load: () => state.local, save: value => { state.local = value; },
    relay: async path => {
      reads.push(path);
      if (state.failure) throw state.failure;
      return rec;
    },
    resolveFid: value => value, sessionFromBundle: bytes => A.dec.decode(bytes),
    setSession: value => { state.session = value; },
    log() {}, showStep() {}, showPanel() {}, uploadBundle() {},
  };
  vm.runInNewContext([
    fragment('let choosingDifferentAccount', 'function readSdkReq('),
    fragment('async function prfOutput(', 'async function bundleFromKeys('),
    fragment('async function accountBundle(', 'function renderAccountSwitch('),
    fragment('async function recoverAccount(', 'async function relay('),
  ].join('\n'), context);
  return state;
}

test('retries missing PRF only on request with the same credential, host, verification and salt', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].allowCredentials, undefined);
  assert.equal(s.requests[0].hints, undefined);
  assert.equal(s.reads.length, 0);
  assert.equal(s.$('retryPrf').style.display, 'block');
  s.result = s.output;
  await s.$('retryPrf').onclick();
  const [first, retry] = s.requests;
  assert.equal(retry.rpId, 'pass.onchain.cooking');
  assert.equal(retry.userVerification, 'required');
  assert.notDeepEqual(first.challenge, retry.challenge);
  assert.equal(retry.allowCredentials.length, 1);
  assert.deepEqual(retry.allowCredentials[0].id, s.rawId);
  assert.deepEqual(retry.extensions.prf.eval.first, first.extensions.prf.eval.first);
  assert.deepEqual(retry.extensions.prf.evalByCredential[s.rec.credentialId].first, first.extensions.prf.eval.first);
  assert.equal(s.session, 'synthetic account');
});

test('missing PRF twice stops without a session or automatic retry', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  await s.$('retryPrf').onclick();
  assert.equal(s.requests.length, 2);
  assert.equal(s.$('otherWays').open, true);
  assert.equal(s.$('retryPrf').style.display, 'none');
  assert.equal(s.session, undefined);
  assert.equal(s.local, undefined);
});

test('rejects a different passkey during the targeted retry', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  s.rawId = new Uint8Array(32);
  s.result = s.output;
  await s.$('retryPrf').onclick();
  assert.equal(s.reads.length, 0);
  assert.equal(s.session, undefined);
});

test('a fresh browser can recover the selected account only after successful decryption', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  s.$('code').value = 'wrong';
  await s.$('recover').onclick();
  assert.equal(s.session, undefined);
  assert.equal(s.local, undefined);
  assert.deepEqual(s.reads, ['/api/bundle/' + s.rec.credentialId]);
  s.$('code').value = s.code;
  await s.$('recover').onclick();
  assert.equal(s.session, 'synthetic account');
  assert.equal(s.local, s.rec);
  assert.equal(s.$('code').value, '');
});

test('identifies a locked account without saving a bundle or granting access', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  await s.$('retryPrf').onclick();
  assert.equal(s.$('accountLookup').style.display, 'block');
  s.rec.fid = String(fid);
  await s.$('checkAccount').onclick();
  assert.match(s.$('accountResult').textContent, new RegExp('FID ' + fid));
  assert.equal(s.session, undefined);
  assert.equal(s.local, undefined);
  s.local = { credentialId: 'other' };
  await s.$('choosePasskey').onclick();
  assert.equal(s.requests.at(-1).allowCredentials, undefined);
  assert.equal(s.$('accountResult').textContent, '');
});

test('distinguishes a missing account backup from a failed lookup', async () => {
  const s = await accountUnlockFixture();
  await s.$('unlock').onclick();
  s.failure = { status: 404 };
  await s.$('checkAccount').onclick();
  assert.match(s.$('accountResult').textContent, /No Hyperpass account backup/);
  s.failure = { status: 502 };
  await s.$('checkAccount').onclick();
  assert.match(s.$('accountResult').textContent, /Couldn’t check/);
  assert.equal(s.session, undefined);
});

test('standalone unlock leaves the slot free and the first write registers only once', async () => {
  const html = fs.readFileSync(__dirname + '/auth.html', 'utf8');
  const fragment = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
  const records = new Map(), submitted = [], statuses = [];
  let now = 100000;
  const ctx = {
    window: {}, pendingCast: null, sdkReq: null, SDK_IFRAME: false,
    A: require('./auth-crypto.js'), navigator: { userAgent: 'test' },
    localStorage: { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) },
    H: { buildKeyAdd: key => ({ message: key }) },
    relay: async () => ({ signers: submitted.map(key => ({ key: ctx.A.hex(key.signerPub) })) }),
    submit: async key => submitted.push(key), $: () => ({}), log() {},
    loginStatus: text => statuses.push(text), sleep(ms) { now += ms; },
    Date: class extends Date { static now() { return now; } },
  };
  vm.runInNewContext([
    fragment('function isKeyRateLimit(', 'async function handleSdkReq()'),
    fragment('function sessionRecord(', 'function setSession('),
    fragment('const DEVICE_SCOPES =', 'async function hmacSha512('),
  ].join('\n'), ctx);
  ctx.session = await ctx.ensureDeviceSigner({ fid, custody: 'owner', custodyPriv: 'test' });
  assert.equal(submitted.length, 0);
  assert.equal(ctx.sessionRecord(ctx.session).signerSeed, undefined);
  await Promise.all([ctx.requireDeviceWriter(), ctx.requireDeviceWriter()]);
  assert.equal(submitted.length, 1);
  assert.equal(ctx.keyWaitMs(fid + 1), 0);
  now += 25000;
  ctx.sdkReq = { login: true };
  await ctx.submitPostingKey({ scopes: [1], signerPub: ctx.A.rand(32) });
  assert.equal(statuses.length, 36);
  assert.match(statuses[0], /36s/);
  assert.equal(submitted.length, 2);
  assert.equal(submitted[1].nonce, 161);
  assert.deepEqual(submitted[1].scopes, [1]);
});
