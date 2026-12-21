// Separate from native-account custody bundles. Never import an Ethereum secret.
"use strict";
const domain = "rooms-wallet-writer-v1";
const utf8 = text => new TextEncoder().encode(text);
const random = length => crypto.getRandomValues(new Uint8Array(length));
const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, "0")).join("");
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const bytes = text => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
const sha = value => crypto.subtle.digest("SHA-256", value);
const validFid = fid => Number.isSafeInteger(fid) && fid > 0;
const label = (id, fid, pub) => utf8([domain, id, fid, pub, "cast.publish"].join("\n"));

// This local hint only narrows the browser picker. It never authenticates the account.
function walletCredential(fid) {
  if (!validFid(fid)) return;
  try {
    const saved = localStorage.getItem(domain + ":credential:" + fid);
    if (saved && /^[a-zA-Z0-9_-]{1,1364}$/.test(saved)) return bytes(saved);
  } catch { /* Storage can be disabled. Keep the system picker available. */ }
}

function rememberCredential(fid, rawId) {
  try { localStorage.setItem(domain + ":credential:" + fid, b64(rawId)); }
  catch { /* The wallet backup works without local storage. */ }
}

async function passkey({ createFor, credentialId }) {
  const evaluation = { eval: { first: await sha(utf8(domain)) } };
  let credential;
  if (createFor) {
    credential = await navigator.credentials.create({ publicKey: {
      challenge: random(32), rp: { name: "Rooms and Vibeshift" },
      user: { id: random(32), name: "Wallet FID " + createFor, displayName: "Wallet FID " + createFor },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      extensions: { prf: evaluation },
    } });
  }
  let secret = credential?.getClientExtensionResults().prf?.results?.first;
  if (!secret) {
    const allowed = credential?.rawId ?? credentialId;
    credential = await navigator.credentials.get({ publicKey: {
      challenge: random(32), userVerification: "required", extensions: { prf: evaluation },
      ...(allowed && { allowCredentials: [{ type: "public-key", id: allowed }] }),
    } });
    secret = credential.getClientExtensionResults().prf?.results?.first;
  }
  if (!secret) throw new Error("This passkey cannot protect a backup. Use a provider with PRF support.");
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey", "deriveBits"]);
  const params = { name: "HKDF", hash: "SHA-256", salt: credential.rawId };
  const id = "wallet-" + hex(await crypto.subtle.deriveBits({ ...params, info: utf8(domain + ":lookup") }, base, 256));
  const key = await crypto.subtle.deriveKey({ ...params, info: utf8(domain + ":backup") }, base,
    { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  return { id, key, rawId: credential.rawId };
}

async function unwrap({ id, key }, record) {
  const { fid, signerPub, prfSealed } = record;
  if (record.kind !== domain || record.credentialId !== id || !validFid(fid) || !/^[a-f0-9]{64}$/.test(signerPub))
    throw new Error("Invalid wallet passkey backup.");
  const privateKey = await crypto.subtle.unwrapKey("pkcs8", bytes(prfSealed.data), key,
    { name: "AES-GCM", iv: bytes(prfSealed.iv), additionalData: label(id, fid, signerPub) },
    "Ed25519", false, ["sign"]);
  return { fid, publicKey: "0x" + signerPub, privateKey };
}

async function enroll(fid) {
  const vault = await passkey({ createFor: fid });
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const signerPub = hex(await crypto.subtle.exportKey("raw", pair.publicKey));
  const iv = random(12);
  const wrapped = await crypto.subtle.wrapKey("pkcs8", pair.privateKey, vault.key, {
    name: "AES-GCM", iv, additionalData: label(vault.id, fid, signerPub),
  });
  const record = { kind: domain, fid, credentialId: vault.id, signerPub,
    prfSealed: { iv: b64(iv), data: b64(wrapped) } };
  const signer = await unwrap(vault, record);
  const recJson = JSON.stringify(record);
  const digest = hex(await sha(utf8(recJson)));
  const statement = "hyperpass-bundle-v1 cid=" + vault.id + " sha256=" + digest;
  const sig = hex(await crypto.subtle.sign("Ed25519", signer.privateKey, utf8(statement)));
  const response = await fetch("/api/bundle/" + vault.id, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ recJson, sig }),
  });
  if (!response.ok || (await response.json()).stored !== vault.id) throw new Error("Backup failed. No signer was approved.");
  rememberCredential(fid, vault.rawId);
  return signer;
}

async function restore(expectedFid, pendingKey, credentialId = walletCredential(expectedFid)) {
  const vault = await passkey({ credentialId });
  const response = await fetch("/api/bundle/" + vault.id, { cache: "no-store" });
  if (response.status === 404) {
    const name = expectedFid ? "Wallet FID " + expectedFid : "Wallet FID";
    throw new Error("No backup matched this passkey. Choose “" + name + "” in the passkey provider you used in Rooms Settings. To restore private chats, return to Rooms and choose Restore an inbox.");
  }
  if (!response.ok) throw new Error("Couldn’t reach the wallet backup service. Try again later.");
  const record = await response.json();
  if (expectedFid && record.fid !== expectedFid) throw new Error("The passkey belongs to another account.");
  const signer = await unwrap(vault, record);
  if (pendingKey && signer.publicKey !== pendingKey)
    throw new Error("Choose the passkey you created for this setup.");
  const live = await fetch("/api/signers?fid=" + signer.fid, { cache: "no-store" });
  if (!live.ok) throw new Error("Could not verify the signer. Try again later.");
  const match = (await live.json()).signers.find(s => s.key === record.signerPub);
  // Only an explicit setup retry can unlock an unregistered key. Login still requires registration.
  if (!match && pendingKey && validFid(expectedFid)) return signer;
  if (!match || match.scopes?.length !== 1 || match.scopes[0] !== 1 ||
      (match.expiresAt && match.expiresAt * 1000 <= Date.now()))
    throw new Error("This posting key is inactive or has unexpected permissions. Use your wallet.");
  rememberCredential(signer.fid, vault.rawId);
  return signer;
}

function start() {
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
  const origin = new URL(document.referrer).origin;
  const id = params.get("id"), action = params.get("action"), fid = Number(params.get("fid"));
  const pendingKey = params.get("pendingKey");
  if (action === "resume" && !/^0x[0-9a-f]{64}$/.test(pendingKey)) return;
  const app = new Map([["https://rooms.onchain.cooking", "Rooms"], ["https://vibeshift.onchain.cooking", "Vibeshift"]]).get(origin);
  if (!app || !opener || top !== window || !/^[a-f0-9]{48}$/.test(id) ||
      !["enroll", "restore", "revoke", "resume"].includes(action) || (action !== "restore" && !validFid(fid))) return;
  const button = document.getElementById("proceed");
  const send = result => {
    opener.postMessage({ type: "wallet-passkey", id, ...result }, origin);
    setTimeout(() => window.close(), 250);
  };
  document.getElementById("origin").textContent = origin;
  document.getElementById("title").textContent = {
    resume: "Resume setup for FID " + fid,
    enroll: "Create a passkey for FID " + fid, restore: "Sign in to " + app,
    revoke: "Revoke a shared key for FID " + fid,
  }[action];
  document.getElementById("detail").textContent = {
    resume: "Unlock your existing backup for " + app + ". The app will receive the posting key and check whether wallet approval is still needed.",
    enroll: "Choose a synced passkey provider with PRF support. This creates a separate encrypted posting key. You will approve it with your wallet back in " + app + ".",
    restore: "Choose “Wallet FID" + (fid ? " " + fid : "") + "” from Rooms Settings. This unlocks posting in " + app + ". Private inbox recovery needs your encrypted backup and recovery code.",
    revoke: "Choose the Wallet FID passkey to revoke. Every device using that key will lose its signing access.",
  }[action];
  button.disabled = false;
  document.getElementById("cancel").onclick = () => send({ error: "Cancelled." });
  const alert = document.getElementById("status");
  const other = document.getElementById("other");
  const saved = action === "enroll" ? undefined : walletCredential(fid);
  other.hidden = !saved;
  button.onclick = () => proceed(saved);
  other.onclick = () => proceed(null);
  async function proceed(credentialId) {
    alert.textContent = "";
    other.disabled = button.disabled = true;
    try {
      const signer = action === "enroll" ? await enroll(fid) : await restore(fid, action === "resume" ? pendingKey : undefined, credentialId);
      send({ signer });
    } catch (error) {
      alert.textContent = error instanceof DOMException
        ? action === "enroll"
          ? "Passkey setup didn’t finish. Select Continue and confirm the request in your passkey app."
          : "Couldn’t unlock your passkey. Select Continue and choose the Wallet FID passkey you saved for this account."
        : error.message || "Couldn’t complete the request. Please try again.";
      other.disabled = button.disabled = false;
    }
  }
}
if (typeof module !== "undefined") module.exports = { enroll, restore, unwrap };
else start();
