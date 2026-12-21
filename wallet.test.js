const test = require('node:test');
const assert = require('node:assert/strict');
const { enroll, linkExisting, restore, walletCredentials } = require('./wallet.js');

function vault(t) {
  const credential = { rawId: crypto.getRandomValues(new Uint8Array(32)) };
  let secret = crypto.getRandomValues(new Uint8Array(32));
  credential.getClientExtensionResults = () => ({ prf: { results: { first: secret } } });
  const credentials = {
    create: async ({ publicKey }) => {
      assert.equal(publicKey.authenticatorSelection.userVerification, 'required');
      assert.equal(publicKey.authenticatorSelection.residentKey, 'required');
      return credential;
    },
    get: async ({ publicKey }) => {
      assert.equal(publicKey.userVerification, 'required');
      return credential;
    },
  };
  Object.defineProperty(navigator, 'credentials', { value: credentials, configurable: true });
  t.after(() => delete navigator.credentials);
  const records = new Map();
  let active;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.startsWith('/api/signers')) return Response.json({ signers: active ? [active] : [] });
    if (opts.body) {
      assert.equal(opts.method, 'PUT');
      const { recJson, sig } = JSON.parse(opts.body);
      const record = JSON.parse(recJson);
      const key = await crypto.subtle.importKey('raw', Buffer.from(record.signerPub, 'hex'), 'Ed25519', false, ['verify']);
      const digest = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(recJson))).toString('hex');
      const message = 'hyperpass-bundle-v1 cid=' + record.credentialId + ' sha256=' + digest;
      assert.ok(await crypto.subtle.verify('Ed25519', key, Buffer.from(sig, 'hex'), Buffer.from(message)));
      records.set(url, record);
      active = { key: record.signerPub, scopes: [1], expiresAt: Math.floor(Date.now() / 1000) + 600 };
      return Response.json({ stored: record.credentialId });
    }
    return records.has(url) ? Response.json(records.get(url)) : new Response(null, { status: 404 });
  });
  return { records, setSecret: value => { secret = value; }, state: change => { active = { ...active, ...change }; } };
}

test('encrypted backup restores the same signing capability without exporting it', async t => {
  const { records } = vault(t);
  const first = await enroll(230238);
  const backup = [...records.values()][0];
  assert.deepEqual(Object.keys(backup).sort(), ['credentialId','fid','kind','prfSealed','signerPub']);
  assert.deepEqual(Object.keys(backup.prfSealed).sort(), ['data','iv']);
  const next = await restore();
  assert.equal(first.publicKey, next.publicKey);
  const message = crypto.getRandomValues(new Uint8Array(32));
  for (const signer of [first, next]) {
    assert.equal(signer.privateKey.extractable, false);
    await assert.rejects(crypto.subtle.exportKey('pkcs8', signer.privateKey));
  }
  assert.deepEqual(await crypto.subtle.sign('Ed25519', first.privateKey, message),
    await crypto.subtle.sign('Ed25519', next.privateKey, message));
});

test('wrong account, changed metadata, corrupt ciphertext and missing credential fail closed', async t => {
  const { records, setSecret } = vault(t);
  await enroll(42);
  await assert.rejects(restore(43), /another account/);
  const backup = [...records.values()][0];
  backup.fid = 43;
  await assert.rejects(restore());
  backup.fid = 42;
  backup.prfSealed.data = 'AAAA';
  await assert.rejects(restore());
  setSecret(new Uint8Array(32));
  await assert.rejects(restore(), /No backup/);
});

test('refuses revoked, expired and broader signers', async t => {
  const { state } = vault(t);
  const key = await enroll(42);
  state({ expiresAt: 1 });
  await assert.rejects(restore(), /inactive/);
  state({ expiresAt: Date.now(), scopes: [1, 11] });
  await assert.rejects(restore(), /unexpected/);
  state({ scopes: [1], key: key.publicKey });
  await assert.rejects(restore(), /inactive/);
});

test('does not upload or fall back to a password if PRF is unavailable', async t => {
  const { setSecret, records } = vault(t);
  setSecret(undefined);
  await assert.rejects(enroll(42), /PRF support/);
  assert.equal(records.size, 0);
});

test('the setup page changes its script URL whenever the wallet client changes', () => {
  const { readFileSync } = require('node:fs');
  const { createHash } = require('node:crypto');
  const hash = createHash('sha256').update(readFileSync(require.resolve('./wallet.js'))).digest('hex');
  const html = readFileSync(require.resolve('./wallet.html'), 'utf8');
  assert.ok(html.includes('src="wallet.js?v=' + hash.slice(0, 12) + '"'));
});

test('only the exact pending key can resume setup without registration', async t => {
  const { state } = vault(t);
  const key = await enroll(42);
  state({ key: 'other' });
  await assert.rejects(restore(42), /inactive/);
  await assert.rejects(restore(42, '0x' + 'a'.repeat(64)), /Choose the passkey/);
  await assert.rejects(restore(43, key.publicKey), /another account/);
  assert.equal((await restore(42, key.publicKey)).publicKey, key.publicKey);
});

test('limits the picker to the enrolled credential for the requested FID, with an explicit alternative', async t => {
  const hints = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => hints.get(key), setItem: (key, value) => hints.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  vault(t);
  const create = t.mock.method(navigator.credentials, 'create');
  const get = t.mock.method(navigator.credentials, 'get');
  await enroll(42);
  const credential = await create.mock.calls[0].result;
  assert.equal(hints.size, 1);
  assert.deepEqual(walletCredentials(42)[0].rawId, credential.rawId);
  await restore(42);
  const allowed = () => get.mock.calls.at(-1).arguments[0].publicKey.allowCredentials;
  assert.deepEqual(allowed(), [{ type: 'public-key', id: credential.rawId }]);
  await assert.rejects(restore(43), /another account/);
  assert.equal(allowed(), undefined);
  await restore(42, undefined, null);
  assert.equal(allowed(), undefined);
  hints.clear();
  await restore(42);
  assert.equal(allowed(), undefined);
  await restore(42);
  assert.deepEqual(allowed()[0].id, credential.rawId);
  const first = walletCredentials(42)[0];
  const secondId = crypto.getRandomValues(new Uint8Array(32));
  credential.rawId = secondId;
  await enroll(42, 'alice');
  const second = walletCredentials(42)[0];
  assert.match(second.name, /^@alice · Wallet FID 42 · [a-f0-9]{6}$/);
  assert.equal(create.mock.calls.at(-1).arguments[0].publicKey.user.name, second.name);
  assert.deepEqual(walletCredentials(42)[1], first);
  assert.notEqual(first.publicKey, second.publicKey);
  assert.deepEqual(walletCredentials(43), []);
  await restore(42);
  assert.equal(walletCredentials(42).length, 2);
  assert.equal(walletCredentials(42)[0].name, second.name);
});

test('distinguishes an unmatched passkey from an unavailable relay', async t => {
  vault(t);
  await assert.rejects(restore(230238), /Wallet FID 230238/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(restore(230238), /backup service/);
});

test('enrollment uses the same unlock result as sign-in even when creation returns different PRF data', async t => {
  vault(t);
  const create = navigator.credentials.create;
  t.mock.method(navigator.credentials, 'create', async options => {
    const credential = await create(options);
    return { ...credential, getClientExtensionResults: () => ({ prf: { results: { first: new Uint8Array(32) } } }) };
  });
  const get = t.mock.method(navigator.credentials, 'get');
  const signer = await enroll(230238);
  assert.equal(get.mock.calls[0].arguments[0].publicKey.allowCredentials.length, 1);
  assert.equal((await restore(230238)).publicKey, signer.publicKey);
});

test('refuses to upload a backup when the provider switches credentials during setup', async t => {
  const { records } = vault(t);
  t.mock.method(navigator.credentials, 'get', async () => ({ rawId: new Uint8Array(32) }));
  await assert.rejects(enroll(230238), /requested passkey/);
  assert.equal(records.size, 0);
});

test('links a reproducible missing credential without creating a passkey or overwriting another backup', async t => {
  const { records, state } = vault(t);
  const create = t.mock.method(navigator.credentials, 'create');
  const key = await linkExisting(42);
  assert.equal(create.mock.callCount(), 0);
  assert.equal((await restore(42)).publicKey, key.publicKey);
  await assert.rejects(linkExisting(43), /already has a backup/);
  assert.equal(records.size, 1);
  state({ key: 'other' });
  await assert.rejects(restore(42), /inactive/);
});

test('refuses to link a credential whose two assertions differ', async t => {
  const { records, setSecret } = vault(t);
  const get = navigator.credentials.get;
  let calls = 0;
  t.mock.method(navigator.credentials, 'get', async input => {
    if (++calls === 2) setSecret(new Uint8Array(32));
    return get(input);
  });
  await assert.rejects(linkExisting(42), /inconsistent/);
  assert.equal(records.size, 0);
});
