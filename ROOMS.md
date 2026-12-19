# Rooms and Vibeshift integration

Deploy this fork on a dedicated HTTPS origin. Use this fork's SDK and set
Hyperpass.configure({ origin }) to that deployment before connecting.
Passkeys depend on the relying party domain. Do not assume an upstream
passkey will work on another host. The proof popup permits only
https://rooms.onchain.cooking and https://vibeshift.onchain.cooking.
It requires an opener and a browser-supplied origin referrer.

## Sign up or sign in

Update the subscriber's signer lookup first, then the vault, then the session
endpoint and client SDK together. A self-requested native posting key is
reported separately from an app grant. The vault signs the single-use
session message with both the scoped key and the unlocked custody account.
The server verifies the live registration, exact origin, nonce and both
signatures. Self-requested keys do not become general Vibeshift writers.

Keep the
existing vault hostname so existing credentials remain usable. Set
`NEXT_PUBLIC_HYPERPASS_ORIGIN` to the vault origin in each client build.

```js
// From a button click, use "vibeshift" for the Vibeshift app.
const app = "rooms";
const existing = Hyperpass.session();
const resume = existing?.app === app && existing.appSigner?.exp > Date.now();
const { fid } = await Hyperpass.signIn({ app, resume, profile: false });
```

The account window shows the FID before requesting a passkey. Use another
account opens the saved account list. A client may open that list directly
with `selectAccount: true` on a non-resume login. Cancel ends the pending
request. Sign out of Hyperpass clears the vault session and the requesting
client's remembered selection. It preserves saved passkeys and encrypted
backups. It does not revoke app grants or end other sites' sessions.

With no saved grant, one account window collects consent and obtains the
app's single-use session challenge via its opener. The SDK binds messages
to that window and to the configured origin. The application posts the
signed proof to its own session endpoint, which checks the signature and
signer registration. Profile access is optional and requested only when
the user enters a display name.

Registration creates the FID before the app has a session. Keep both tabs
open during approval. The account tab waits for the scoped key to appear
before requesting a challenge. The app acknowledges the result after its
session endpoint confirms the expected FID. Only then does the account
tab show success and try to close. If it stays open, use Return to Rooms
or Return to Vibeshift. If sign-in fails, use the same passkey and FID.
Never create a second account to retry sign-in.

With an existing grant, an embedded vault requests a passkey with user
verification and the PRF extension. Permit `publickey-credentials-get` for
the signer frame. If the browser blocks it, credentials are missing or
the user cancels, offer a separate button that calls signIn with
`resume: false`. Never reopen a window automatically after cancellation.
Each app needs its own permission grant. Disconnecting the vault SDK does
not clear the application session cookie.

## Authorize Private V2

Generate and retain the messaging seed in the client. Pass only the two
public keys from identityDetails in a separate user gesture.

```js
const registration = await Hyperpass.request({
  type: "rooms.identity", app, fid, box, signing
});
await verifyIdentity(registration, fid, expectedCustody);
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

## Wallet passkeys for existing accounts (beta)

Sign in with your wallet and open **Wallet passkey · Set up or revoke** in Rooms settings or the Vibeshift account dialog. Create a passkey, then check the FID and posting key before approving it once in the custody wallet. Your current device signer stays separate. On another trusted browser choose **Use wallet passkey** and select the matching Wallet FID credential. Your provider must sync the same [WebAuthn PRF](https://www.w3.org/TR/webauthn-3/#prf-extension) secret. Keep wallet access in case sync or backup retrieval fails.

The wallet never shares its private key. The signing site generates a separate Ed25519 key for CAST_ADD only. It derives a backup identifier and AES-GCM wrapping key from the passkey PRF using separate HKDF contexts. The relay sees the FID, public key and encrypted backup. A database copy alone cannot decrypt it. The operator can delete or withhold it. These guarantees apply only to wallet passkey backups. Private chat history and native account recovery are separate.

A compromised signing site could steal the posting key during setup or unlock. The app receives a non-exportable signing key and may persist it. Malicious app code or someone using that browser could sign in, access account data and post without another passkey prompt. Activity can extend the 30-day inactivity window.

Revoke the shared key from the same settings before deleting the passkey. Deleting a passkey alone leaves existing copies usable. Revocation affects all devices sharing the key and does not immediately end app sessions. If the passkey is lost, use a remaining copy to revoke the signer if available. Keep the custody wallet as your fallback.

Deploy the gateway with posting-only registration support and serve wallet.html and wallet.js on the isolated pass origin before enabling the updated clients. Both clients must use the same pass origin. The popup accepts only the configured Rooms and Vibeshift origins.
