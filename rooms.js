// Fixed protocols only. Never accept caller-supplied signing text or origins.
async function roomsProof(req, env) {
  const { origin, A, session, approve } = env;
  if (!["https://rooms.onchain.cooking", "https://vibeshift.onchain.cooking"].includes(origin))
    throw new Error("Unsupported application origin");
  const { fid } = req;
  const account = session();
  if (!Number.isSafeInteger(fid) || fid <= 0 || fid !== Number(account.fid))
    throw new Error("Account mismatch");

  if (req.type === "vibeshift.session") {
    const { publicKey, nonce, app } = req;
    if (typeof nonce !== "string" || !/^[0-9a-f]{48}$/.test(nonce) ||
        typeof app !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/.test(app))
      throw new Error("Invalid login challenge");
    const signer = await env.signer(app);
    if (!signer || publicKey !== "0x" + A.hex(signer.pub) || Number(session().fid) !== fid || account.custody !== session().custody)
      throw new Error("Reconnect with cast.publish permission");
    if (!approve("Sign in to " + origin + " as FID " + fid + "?"))
      throw new Error("Login cancelled");
    const message = ["Vibeshift device session v1", origin, fid, publicKey, nonce].join("\n");
    const proof = { fid, publicKey, nonce, signature: A.hex(await A.signerSign(signer.seed, A.enc.encode(message))) };
    if (env.loginCustody) {
      if (A.custodyAddress(env.loginCustody) !== account.custody.toLowerCase())
        throw new Error("Unlocked a different account");
      proof.custodySignature = signStatement(A, env.loginCustody, message);
    }
    return proof;
  }

  const { box, signing } = req;
  const valid = k => typeof k === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(k);
  if (req.type !== "rooms.identity" || !valid(box) || !valid(signing) || box === signing)
    throw new Error("Invalid messaging keys");
  const custody = account.custody.toLowerCase();
  const statement = ["Vibeshift private messaging v2", "Authorize these messaging keys only.",
    "Farcaster FID: " + fid, "Custody: " + custody, "Encryption: " + box, "Signing: " + signing].join("\n");
  if (!approve(origin + " can use these keys to receive private messages on your behalf.\n\n" + statement))
    throw new Error("Authorization cancelled");
  if (!await env.unlock()) throw new Error("Passkey required");
  const current = session();
  if (Number(current.fid) !== fid || !current.custodyPriv || A.custodyAddress(current.custodyPriv) !== custody)
    throw new Error("Unlocked a different account");
  return { fid, custody, box, signing, signature: signStatement(A, current.custodyPriv, statement) };
}

function signStatement(A, privateKey, statement) {
  const prefix = "\x19Ethereum Signed Message:\n" + A.enc.encode(statement).length;
  const digest = A.keccak256(A.enc.encode(prefix + statement));
  return "0x" + A.hex(A.custodySign(privateKey, digest));
}

if (typeof module !== "undefined") module.exports = roomsProof;
