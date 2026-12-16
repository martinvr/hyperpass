# Hyperpass design

## Mission
World class bare bones account creation, authentication, authorization,
social verification for Hypersnap. One script tag for app devs. User owns
keys. No app ever sees custody. No popup ever does two jobs.

## Three panels, one job each
1. Connect panel. Authentication + authorization only.
   States: signed out, confirm passkey, create account, recover.
   Approves app + scopes, issues or reuses app signer, closes.
   Never shows settings, cast, profile editing.
2. Account panel. Settings only, opened from connected state.
   Sections dev can toggle in v1040: account (verified X handle,
   re-verify), security (passkey, recovery, passphrase, seed export),
   move (QR pairing, encrypted bundle). Close affordance always.
   Back means close. Never asks connect, never casts.
   Target, not yet built: profile, devices, permissions sections
   under those names. Do not document them as available until they
   exist in auth.html.
3. Verify panel. Social verification only, one platform at a time.
   Shows current verified handle and re-verify. Proof link display
   and revoke are target, not yet built. X first, GitHub next.
   Claim field is registry, signed post is proof.

## Lifecycle states
- No account: Create account primary, Continue with passkey secondary,
  Other ways in collapsed (recovery code, passphrase, bundle import).
- Has account, signed out: Continue with passkey primary, auto-fire in
  SDK connect, create/recover only after cancel.
- Connected: app bar shows Disconnect + Settings. Nothing else.
- Custody action: fresh passkey step-up, then continue original action.

## API
Relay is dumb: ciphertext bundles, signed message forwarding, public reads.
- GET /api/profile?fid=  GET /api/signers?fid=  GET /api/casts?parentUrl=
- GET|PUT /api/bundle/<credentialId> signer-signed writes
- POST /api/submit signed Hypersnap message
- POST /api/x-verify stateless proof check
- Pairing mailbox ephemeral ECDH, 5 min, single read

## SDK
- Hyperpass.bar({el, app, scopes, sections}) standard Connect /
  Disconnect + Settings flow. Settings only when connected.
- Hyperpass.connect({app, scopes}) identity + delegated app signer,
  reused per app+scopes until expiry, KEY_ADD only first grant.
- Hyperpass.account({sections}) account panel, host themed.
- Hyperpass.request({type, app, ...}) cast, react, follow, profile.
- Hyperpass.comments({el, app, parentUrl}) gated on connect.
- Hyperpass.session() / onChange / disconnect() headless state.
- Theme via CSS variables, host owns presentation, SDK owns consent.

## Rules
- Auth panel authenticates and authorizes, never acts (Kevin, Dec 16).
  No permissioned action affordances in connect/account panels.
  Remaining action surfaces to resolve against this rule: SDK
  request() approves then acts in the popup (cast, react, follow,
  remove, profile), and the card composer posts via #cast=.
  Target: request() authorizes, the app signer acts in the app.
- Consent copy promises "Revoke anytime in Settings" (v1105+), but
  no revoke UI or KEY_REMOVE builder exists yet. Permissions section
  is owed, not optional: list signers with scopes and expiry, revoke
  custody-signed from any device. FID 4294967451 already had 28 live
  signers on Dec 16 from browser/device testing, all expiring
  Jan 15, 2027. Signer sprawl is the same problem as passkey sprawl.
- One thing at a time, completed setup disappears.
- Errors where user is looking, never only log.
- Copy names the action, no defensive explanations.
- Version stamp subtle, findable, synced everywhere.
- Demo page uses only public SDK surface, same as any app.
- Security: custody passkey sealed, app signers scoped expiring revocable,
  relay never plaintext, recovery seed standard BIP39 exit.
