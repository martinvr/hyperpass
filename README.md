# Hyperpass

A passport for Hypersnap, opened by your passkey.

Hyperpass mints a brand new Hypersnap-native FID from inside an X post.
No wallet, no seed phrase, no signup form. The wedge use case is player
identity for games in X Player Cards: mint once, get on the community
leaderboard under an identity that is provably yours. Snap Compute will
eventually hold leaderboard state; Hyperpass is the identity layer that
signs score submissions into it.

Live: https://auth.castrater.xyz/index.html

## What it does

1. **Mint** — an X Player Card opens a signer-origin popup. The popup
   creates a passkey, generates custody + signer keys locally, mines the
   22-bit hashcash, registers a native FID (4294967296+), and adds the
   signer via gasless KEY_ADD.
2. **Seal** — keys are encrypted into a bundle under a WebAuthn PRF
   derived key, plus a recovery-code sealed copy. The server stores
   ciphertext only (`bundles.json`). Plaintext keys never leave the popup,
   except a signer-only browser session (7 days, localStorage; custody
   is never persisted, custody actions need a fresh passkey).
3. **Cast** — the card itself is the composer once signed in. Post cast
   opens the popup, which signs, submits, read-back verifies, reports
   hash/text/FID to the card, and closes.
4. **Verify X** — trustless external-account verification. The signer
   signs `hypersnap-x-link-v1 fid=<fid> handle=<handle>` locally, the
   user posts it from X, anyone can verify author + signature against
   the FID's registered signers. The relay check is stateless; durable
   record is UserData TWITTER (lowercase handle) plus a cast of the
   proof post URL. No server is trusted.
5. **Recover / move** — recovery code + encrypted bundle, QR bundle
   transfer to another device, create a passkey on the new device,
   24-word seed phrase export (standard BIP39/BIP32 m/44'/60'/0'/0/0, imports to the custody address in MetaMask; pre-standard accounts are labeled legacy in the UI)
   and custody private key export for other Hypersnap clients.

## SDK: drop-in script for any app

Any static page, game, or cast wrapper can use Hyperpass identity with
one script tag. No backend, no keys in the app.

```html
<script src="https://auth.castrater.xyz/hyperpass.js"></script>
<script>
  const id = await Hyperpass.connect({ app: "my-game" });
  // { fid, custody, displayName, handle, verified }
  const proof = await Hyperpass.request(
    { type: "score.sign", app: "my-game", game: "my-game", score: 12340 });
  await Hyperpass.request(
    { type: "cast.publish", app: "my-game", text: "new high score" });
</script>
```

The popup shows the requesting app, acting FID, and exact action, and
requires explicit approval. Self-hosting is one line:
`Hyperpass.configure({ origin: "https://pass.example.com" })`.
Demo: `sdk-demo.html` on the hosted origin.

SDK v1.0 methods, all consent-gated in the popup except public reads:
`identity.read`, `profile.read` (no popup), `profile.update`
(display name, bio, pfp URL, url, location, banner; username,
twitter, and github are claim fields owned by verification flows,
not plain profile edits), `cast.publish` (optional parentFid/parentHash for
replies, quoteFid/quoteHash for quote casts), `cast.recast`,
`cast.remove`, `reaction.like`, `reaction.remove`, `link.follow`,
`link.unfollow`. `score.sign` exists in the popup but is not part of
v1.0; it waits for Snap Compute leaderboards.

## Architecture

```
X post (Player Card iframe, sandboxed, no identity from X)
  index.html        card: composer when signed in, Enter when locked
    |  window.open + postMessage (origin-checked)
    v
auth.html           signer popup: passkey, keys, signing, settings
  auth-crypto.js    secp256k1, Ed25519, Keccak, HKDF/PBKDF2, AES-GCM
  hypersnap.js      SHA-256, BLAKE3, protobuf, EIP-712, PoW, messages
  bip39.js          seed phrase wordlist
  qrcode.min.js     QR rendering (vendored)
    |  HTTPS, signed messages only
    v
relay.py            static server + API + gRPC forwarding
  proto_gen/        Hypersnap protobuf/gRPC stubs
  bundles.json      encrypted bundles, the only server state
    |
    v
Hypersnap node      grpc.castrater.xyz:3383 (SubmitMessage),
                    https://hypersnap.castrater.xyz (reads)
```

Trust model: self-custodial with a trusted web application delivery
layer. The relay cannot decrypt bundles and bundle writes must be
signer-signed (relay verifies Ed25519 over the bundle hash, rejects
signer changes and stale versions, writes atomically), but users do
depend on the integrity of the delivered JavaScript. X verification
needs no trusted middle party; the proof post plus signer keys are
sufficient forever. Auto-posting a cast from the card only happens
when the popup was opened by the card; casts arriving from a bare
link require explicit confirmation.

## Files

| File | Purpose |
|---|---|
| `index.html` | Player Card page, composer, Enter/Settings |
| `auth.html` | Signer popup, all account flows |
| `auth-crypto.js` | Dependency-free crypto, browser + Node |
| `hypersnap.js` | Message building, PoW, EIP-712, browser + Node |
| `relay.py` | Relay server, stdlib HTTP + gRPC client |
| `proto_gen/` | Generated Hypersnap protobuf stubs |
| `bip39.js`, `qrcode.min.js` | Vendored wordlist / QR renderer |
| `player.png`, `og.png` | Card posters (480x480 player, wide OG) |
| `SPEC.md` | Design spec: key custody, flows, phases |
| `test.js` | Crypto cross-checks, `node test.js` |
| `Dockerfile`, `docker-compose.yml` | Container deploy, port 4471 |
| `install.sh`, `Caddyfile.snippet` | First-time VPS install |

## Run locally

```sh
python3 relay.py            # serves http://localhost:8765
```

Passkeys require HTTPS or exactly `localhost`. Open
`http://localhost:8765/index.html`. Needs `grpcio` and `protobuf`.

## Deploy

Container on `127.0.0.1:4471` behind Caddy. `install.sh` does first
setup (backs up Caddyfile, appends one vhost block, reloads Caddy).
Later revs: extract tarball over `/opt/hypersnap-auth-card`, then
`docker compose up -d --build`. `bundles.json` is volume-mounted and
must never be overwritten by a deploy. Delete stale deploy tarballs
before downloading a fresh one; the version footer in the UI and the
first Details-log line identify the running rev.

## Relay API

- `GET /api/registration-info` — anchor, difficulty, window
- `GET /api/native-account?custody=0x...` — FID for custody address
- `GET /api/signers?fid=` — registered signers, scopes, expiry
- `GET /api/profile?fid=` — UserData profile map
- `GET /api/cast?fid=&hash=` — cast read-back
- `GET|PUT /api/bundle/<credentialId>` — encrypted bundle store
- `POST /api/submit {message: hex}` — forward signed message via gRPC
- `POST /api/x-check {fid, url}` — stateless X proof verification

## Agent notes

- UX is state-driven: one primary action per state, completed setup
  disappears, errors surface where the user is looking. Do not add
  disclosures that mix one-time setup with repeat actions.
- Copy must say this creates a **new** Hypersnap account; it does not
  connect an existing one. Existing-FID flow is not built yet.
- X iframe sandbox blocks `confirm()` and downloads: use inline
  confirmations and copy-box export. Card localStorage is partitioned
  from the popup's inside X posts.
- UserData TWITTER values must match `^[a-z0-9_]{0,15}$`: lowercase
  handles before writing.
- Session restore and QR import run at top-level init in `auth.html`,
  not inside profile refresh. Card cast handoff is `#cast=<text>`;
  popup auto-posts and closes, card clears composer on `hs-cast-done`.
- Bump `APP_VERSION` in both HTML files on every build.
- Never commit `bundles.json`, keys, or recovery codes. Bundle
  ciphertext is safe to move; recovery codes and seed phrases are not.

## Status

Working prototype, proven live Dec 2026: FIDs minted in-post, passkey
unlock, casting from the card, trustless X verification, recovery and
seed export. Next: signed score submission for game leaderboards,
existing-FID flow, signer-origin separation, code pinning + CSP.
