const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const A = require("./auth-crypto.js");
const proof = require("./rooms.js");

const fid = 4294967297;
const custodyPriv = A.rand(32);
const custody = A.custodyAddress(custodyPriv);
const session = () => ({ custodyPriv, custody, fid: String(fid) });
const env = { A, session, origin: "https://rooms.onchain.cooking", approve: () => true, unlock: async () => true };
const identity = { type: "rooms.identity", fid, box: A.b64(A.rand(32)), signing: A.b64(A.rand(32)) };

test("login signs only the origin-bound session challenge", async () => {
  const seed = A.rand(32);
  const { pub } = await A.signerKeys(seed);
  const publicKey = "0x" + A.hex(pub);
  const nonce = A.hex(A.rand(24));
  const req = { type: "vibeshift.session", fid, publicKey, nonce, app: "rooms" };
  const host = { ...env, session, signer: async () => ({ seed, pub }) };
  const result = await proof(req, { ...host, loginCustody: custodyPriv });
  assert.match(result.custodySignature, /^0x[0-9a-f]{130}$/);
  await assert.rejects(proof(req, { ...host, loginCustody: A.rand(32) }), /different account/);
  const key = crypto.createPublicKey({ format: "der", type: "spki",
    key: Buffer.from("302a300506032b6570032100" + A.hex(pub), "hex") });
  const message = ["Vibeshift device session v1", host.origin, fid, publicKey, nonce].join("\n");
  assert.ok(crypto.verify(null, Buffer.from(message), key, Buffer.from(result.signature, "hex")));
  await assert.rejects(proof({ ...req, nonce: nonce + "\nextra" }, host));
  await assert.rejects(proof(req, { ...host, signer: async () => null }));
  await assert.rejects(proof(req, { ...host, approve: () => false }));
});

test("messaging requires explicit consent and a fresh matching passkey unlock", async () => {
  const result = await proof(identity, env);
  assert.match(result.signature, /^0x[0-9a-f]{130}$/);
  assert.equal(result.custody, custody);
  await assert.rejects(proof(identity, { ...env, origin: "https://rooms.onchain.cooking.example.org" }));
  await assert.rejects(proof(identity, { ...env, approve: () => false }));
  await assert.rejects(proof(identity, { ...env, unlock: async () => false }));
  await assert.rejects(proof({ ...identity, box: "invalid" }, env));
  let current = session();
  await assert.rejects(proof(identity, { ...env, session: () => current,
    unlock: async () => { current = { ...current, fid: fid + 1 }; return true; } }));
});
