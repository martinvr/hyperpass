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
function walletCredentials(fid) {
  if (!validFid(fid)) return [];
  try {
    const saved = localStorage.getItem(domain + ":credential:" + fid);
    if (!saved) return [];
    // Older versions remembered a single raw credential ID.
    const items = saved.startsWith("[") ? JSON.parse(saved) : [{ id: saved }];
    return items.filter(item => typeof item?.id === "string" && /^[a-zA-Z0-9_-]{1,1364}$/.test(item.id))
      .map(item => ({ ...item, rawId: bytes(item.id) }));
  } catch { return []; }
}

function rememberCredential(signer, rawId, name) {
  const { fid, publicKey } = signer;
  const id = b64(rawId);
  const known = walletCredentials(fid);
  const previous = known.find(item => item.id === id);
  const entry = { id, publicKey, name: name || previous?.name || "Wallet FID " + fid };
  const others = known.filter(item => item.id !== id).map(({ id, publicKey, name }) => ({ id, publicKey, name }));
  try { localStorage.setItem(domain + ":credential:" + fid, JSON.stringify([entry, ...others])); }
  catch { /* The wallet backup works without local storage. */ }
}

function walletName(fid, username) {
  const handle = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(username || "") ? "@" + username + " · " : "";
  return handle + "Wallet FID " + fid + " · " + hex(random(3));
}

async function passkey({ name, credentialId }) {
  const evaluation = { eval: { first: await sha(utf8(domain)) } };
  let credential;
  if (name) {
    credential = await navigator.credentials.create({ publicKey: {
      challenge: random(32), rp: { name: "Rooms and Vibeshift" },
      user: { id: random(32), name, displayName: name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      extensions: { prf: evaluation },
    } });
  }
  // Derive the backup from the same assertion ceremony used on return.
  const allowed = credential?.rawId ?? credentialId;
  credential = await navigator.credentials.get({ publicKey: {
    challenge: random(32), userVerification: "required", extensions: { prf: evaluation },
    ...(allowed && { allowCredentials: [{ type: "public-key", id: allowed }] }),
  } });
  if (allowed && b64(credential.rawId) !== b64(allowed)) throw new Error("The requested passkey was not returned.");
  const secret = credential.getClientExtensionResults().prf?.results?.first;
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

async function enroll(fid, username) {
  const name = walletName(fid, username);
  return savePostingKey(fid, await passkey({ name }), name);
}

async function linkExisting(fid) {
  const selected = await passkey({});
  const response = await fetch("/api/bundle/" + selected.id, { cache: "no-store" });
  if (response.ok) throw new Error("This passkey already has a backup. Return and check the existing passkey instead.");
  if (response.status !== 404) throw new Error("Couldn’t check for an existing backup. Nothing was changed.");
  // Confirm the provider can reproduce the lookup before offering a new key for approval.
  const confirmed = await passkey({ credentialId: selected.rawId });
  if (confirmed.id !== selected.id)
    throw new Error("The provider returned inconsistent passkey data. Nothing was saved. Use your wallet instead.");
  return savePostingKey(fid, confirmed);
}

async function savePostingKey(fid, vault, name) {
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
  rememberCredential(signer, vault.rawId, name);
  return signer;
}

class MissingWalletBackup extends Error {
  constructor(fid, rawId) {
    const known = walletCredentials(fid).some(item => item.id === b64(rawId));
    const label = fid ? "Wallet FID " + fid : "Wallet FID";
    super(known
      ? "No backup matched this saved passkey. The provider may have returned different recovery data. Try the original device and provider, or return to use your wallet."
      : "No backup matched this passkey. Choose “" + label + "” or use Link an existing passkey in Rooms Settings to approve it with your wallet.");
    this.rawId = rawId;
  }
}

async function restore(expectedFid, pendingKey, credentialId = walletCredentials(expectedFid)[0]?.rawId) {
  const vault = await passkey({ credentialId });
  const response = await fetch("/api/bundle/" + vault.id, { cache: "no-store" });
  if (response.status === 404) throw new MissingWalletBackup(expectedFid, vault.rawId);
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
  rememberCredential(signer, vault.rawId);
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
      !["enroll", "link", "restore", "revoke", "resume"].includes(action) || (action !== "restore" && !validFid(fid))) return;
  const button = document.getElementById("proceed");
  const send = result => {
    opener.postMessage({ type: "wallet-passkey", id, ...result }, origin);
    setTimeout(() => window.close(), 250);
  };
  document.getElementById("origin").textContent = origin;
  document.getElementById("title").textContent = {
    resume: "Resume setup for FID " + fid,
    link: "Link a passkey to FID " + fid,
    enroll: "Create a passkey for FID " + fid, restore: "Sign in to " + app,
    revoke: "Revoke a shared key for FID " + fid,
  }[action];
  document.getElementById("detail").textContent = {
    resume: "Unlock your existing backup for " + app + ". The app will receive the posting key and check whether wallet approval is still needed.",
    link: "Select your existing passkey and confirm it again. If it has no matching backup, a separate posting key will be created. Approve it with your wallet back in " + app + ". Your other keys stay active.",
    enroll: "Create a passkey with a synced provider that supports PRF, then confirm it again to protect the posting key. You will approve it with your wallet back in " + app + ".",
    restore: "Choose “Wallet FID" + (fid ? " " + fid : "") + "” from Rooms Settings. This unlocks posting in " + app + ". Private inbox recovery needs your encrypted backup and recovery code.",
    revoke: "Choose the Wallet FID passkey to revoke. Every device using that key will lose its signing access.",
  }[action];
  button.disabled = false;
  const cancel = document.getElementById("cancel");
  cancel.onclick = () => send({ error: "Cancelled." });
  const alert = document.getElementById("status");
  const other = document.getElementById("other");
  const retry = document.getElementById("retry");
  const saved = action === "enroll" || action === "link" ? [] : walletCredentials(fid)
    .filter(item => action !== "resume" || item.publicKey === pendingKey);
  const picker = document.getElementById("credentials");
  saved.forEach(({ name, publicKey }, index) => {
    const title = name || "Wallet FID " + fid;
    picker.add(new Option(publicKey ? title + " · key …" + publicKey.slice(-6) : title, String(index)));
  });
  document.getElementById("remembered").hidden = !saved.length;
  other.hidden = !saved.length;
  button.onclick = () => proceed(saved[picker.selectedIndex]?.rawId ?? null);
  other.onclick = () => proceed(null);
  async function proceed(credentialId) {
    alert.textContent = "";
    retry.hidden = true;
    picker.disabled = other.disabled = button.disabled = true;
    try {
      const signer = action === "enroll" ? await enroll(fid, params.get("username"))
        : action === "link" ? await linkExisting(fid)
        : await restore(fid, action === "resume" ? pendingKey : undefined, credentialId);
      send({ signer });
    } catch (error) {
      if (error instanceof MissingWalletBackup) {
        cancel.textContent = "Return to " + app;
        if (!credentialId) {
          retry.hidden = false;
          retry.onclick = () => proceed(error.rawId);
        }
      }
      alert.textContent = error instanceof DOMException
        ? action === "enroll"
          ? "Passkey setup didn’t finish. Select Continue and confirm the request in your passkey app."
          : "Couldn’t unlock your passkey. Select Continue and choose the Wallet FID passkey you saved for this account."
        : error.message || "Couldn’t complete the request. Please try again.";
      picker.disabled = other.disabled = button.disabled = false;
    }
  }
}
if (typeof module !== "undefined") module.exports = { enroll, linkExisting, restore, unwrap, walletCredentials };
else start();
