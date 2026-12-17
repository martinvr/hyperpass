# Rooms and Vibeshift integration

Deploy this fork on a dedicated HTTPS origin. Use this fork's SDK and set
Hyperpass.configure({ origin }) to that deployment before connecting.
Passkeys depend on the relying party domain. Do not assume an upstream
passkey will work on another host. The proof popup permits only
https://rooms.onchain.cooking and https://vibeshift.onchain.cooking.
It requires an opener and a browser-supplied origin referrer.

## Sign up or sign in

```js
// First user gesture
const identity = await Hyperpass.connect({ app: "rooms", scopes: ["cast.publish"] });
const finishLogin = await Hyperpass.prepareRoomsLogin(identity);

// Next user gesture, before the challenge expires
const { fid } = await finishLogin();
```

Use app "vibeshift" for Vibeshift. Explain the posting grant before
requesting it. This flow reuses the active posting signer and requires
separate login confirmation. The same-origin signer session endpoint
issues a single-use nonce, checks the Ed25519 proof and active registration,
and sets the application cookie. Reprepare after expiry. Disconnecting
Hyperpass does not clear an application cookie. Sign out of both sessions.
Review session lifetime and permissions separately from signer scopes.

## Authorize Private V2

Generate and retain the messaging seed in the client. Pass only the two
public keys from identityDetails in a separate user gesture.

```js
const registration = await Hyperpass.request({
  type: "rooms.identity", app: identity.app, fid: Number(identity.fid), box, signing
});
await verifyIdentity(registration, Number(identity.fid), expectedCustody);
```

Resolve expectedCustody independently. Check the returned keys against
the local device before publishing. The popup displays the exact key
authorization and requires fresh passkey unlock with PRF. A passphrase-only
account cannot authorize messaging this way. Neither request accepts
arbitrary signing text. These methods do not install UI, persist messaging
seeds, register a room, or implement in-app cast delivery.

The Node tests use disposable keys and simulated consent and unlock.
Before enabling signup, exercise popup permissions, passkey recovery,
signer expiry and revocation, and real session cookies in both apps.
