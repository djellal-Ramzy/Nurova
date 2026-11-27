# Integration credentials

Credentials for external providers (shipping carriers now; SMS or WhatsApp
providers later) are stored in `integration_credentials`, encrypted. Design:
`docs/superpowers/specs/2026-11-27-phase-4-orders-design.md` §8 and §18.

## How it works

- `SecretBox` (`apps/api/src/modules/integrations/secret-box.ts`) seals a
  credential's fields with **AES-256-GCM** (authenticated encryption), a
  random 96-bit IV per value, and the row's id + provider code as associated
  data: a ciphertext copied onto another row does not open.
- `IntegrationCredentialService` is the only reader and writer of the table:
  `save`, `rotate` (new values), `destroy` (erases the ciphertext, keeps the
  row for history), `masked` (each field reduced to its last 4 characters at
  most, for display) and `reveal` (decrypted values for one provider call;
  never returned to a client or logged).
- `redact()` makes request/response bodies safe to log: credentials, names,
  phones, addresses and e-mails are replaced, and Algerian phone numbers are
  masked inside text.

## Configuration

| Variable | Value |
| --- | --- |
| `INTEGRATIONS_ENCRYPTION_KEYS` | JSON object of versioned keys, each the base64 of 32 random bytes: `{"1":"…"}` |
| `INTEGRATIONS_ENCRYPTION_ACTIVE_KEY` | the version used for new encryptions, e.g. `1` |

Both are **required in production** (the API refuses to start without them)
and optional elsewhere (credential storage then answers with an error). A
malformed value stops the API at boot in every environment; the error never
prints the key.

Generate a key:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Keep the keys outside the database and the repository (secret manager or the
host's environment). Losing every key makes the stored credentials
unreadable: the owner would have to enter them again.

## Rotating the key

1. Add a new version next to the old one and make it active:
   `INTEGRATIONS_ENCRYPTION_KEYS={"1":"<old>","2":"<new>"}`,
   `INTEGRATIONS_ENCRYPTION_ACTIVE_KEY=2`, then restart the API (new
   credentials use key 2; old ones still open with key 1).
2. Re-encrypt what is stored:

   ```bash
   pnpm --filter @nuvora/api build
   pnpm --filter @nuvora/api credentials:reencrypt
   ```

   It reports how many credentials moved; a second run must report 0
   re-encrypted.
3. Remove the old version from `INTEGRATIONS_ENCRYPTION_KEYS` and restart.
