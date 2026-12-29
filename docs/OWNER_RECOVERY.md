# Owner Password Recovery & Account Continuity

Applies to PetZone ERP 1.0.0+ (branch `ai/petzone-complete-stabilization`). No recovery method issues a session token automatically: after any reset you must sign in again.

## 0. Prepare before you need recovery (owner checklist)

1. **Set SMTP** in `apps/server/.env` so emailed reset links actually deliver:

   ```ini
   SMTP_HOST=smtp.example.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=your-smtp-user
   SMTP_PASS=your-smtp-app-password
   SMTP_FROM=PetZone ERP <no-reply@yourdomain.com>
   PUBLIC_APP_URL=https://your-public-app-url
   RESET_TOKEN_TTL_MINUTES=15
   ```

   Without SMTP, `POST /api/auth/forgot-password` still returns the same generic response, but no mail is sent. In non-production (`NODE_ENV !== 'production'`) a `[PetZone local recovery preview]` line containing the link is printed to the **server console only**, for local testing. Never use that preview on a production server.

2. **Save the 8 setup recovery codes offline.** They are shown once during `POST /api/setup` (and when regenerated) and stored only as HMAC-SHA256 hashes keyed by `JWT_SECRET`. Store them in a password manager or a sealed printed envelope kept off the server.

3. **Enroll a second `ORG_OWNER`** in **Settings → Users** (owner reauthentication required). The last remaining owner cannot be demoted or deactivated. A second owner provides continuity if the primary owner's email or authenticator is lost.

4. **Enable TOTP MFA** on owner accounts via `POST /api/auth/mfa/enroll` + `/confirm` (or the owner Security settings). MFA secrets are encrypted at rest with AES-256-GCM derived from `JWT_SECRET`. Confirmation invalidates all existing sessions and issues 8 fresh recovery codes.

> **Protect `apps/server/.env` and the SQLite database file together.** `JWT_SECRET` is used for JWT signing, recovery token hashing and MFA secret encryption. If it is lost or rotated, emailed reset links and MFA enrollments stop working; use the local server-side CLI below to recover, and re-enroll MFA.

## 1. Forgot password (email reset link)

1. `POST /api/auth/forgot-password` with `{ "email": "..." }`.
   - Always responds with the same generic message whether the email exists or not.
   - Rate limited: 5 requests per account and 20 per IP per 15 minutes.
   - Only `ORG_OWNER` and `SUPER_ADMIN` accounts can use emailed reset links.
2. The owner receives a single-use link (default 15 minutes, `RESET_TOKEN_TTL_MINUTES`) containing a random high-entropy token. Only its hash is stored in `PasswordResetToken`.
3. `GET /api/auth/reset-password/validate?token=...` checks expiry/usage without revealing whether the token exists.
4. `POST /api/auth/reset-password` with `{ "token", "password", "confirmPassword" }`.
   - Single-use; replay fails.
   - Increments `User.tokenVersion` (invalidates every existing JWT), deletes outstanding reset tokens and increments `SessionVersion` notifications.
   - Notifies the owner by email after a successful reset.
   - **No token is returned**; sign in again with the new password.

## 2. Offline recovery code (no email required)

1. `POST /api/auth/recovery-code` with `{ "email", "recoveryCode", "password", "confirmPassword" }`.
2. Rate limited: 10 attempts per account and 20 per IP per 15 minutes.
3. Codes are HMAC-hashed, single-use, and only valid for `ORG_OWNER` accounts. A used code is marked `usedAt`; reuse fails.
4. On success: password updated, `tokenVersion` incremented (all sessions invalidated), outstanding reset tokens removed, owner notified by email. Sign in again.
5. If codes are exhausted or compromised, regenerate from **Settings → Security → Regenerate recovery codes** (`POST /api/auth/recovery-codes/regenerate`, requires current password, increments `tokenVersion`) or with the server CLI.

## 3. TOTP MFA

- `POST /api/auth/login` with valid credentials returns `{ mfaRequired: true, mfaToken }` and **no access JWT** when MFA is enabled.
- `mfaToken` is accepted **only** by `POST /api/auth/mfa/verify` (8 attempts / 15 min per user); it never passes normal API guards.
- `POST /api/auth/mfa/verify` with `{ mfaToken, code }` returns the normal JWT.
- Loss of authenticator: use an unused recovery code (`POST /api/auth/recovery-code`) — or if no code exists, the server-side CLI option 3 to disable MFA after local verification.

## 4. Server-side emergency recovery (local administrator only)

Run **on the machine hosting the API**, where you have physical/local access to `apps/server/prisma/petzone.db` and `apps/server/.env`:

```powershell
cd C:\Users\Admin\petzone
npm run owner:recover -w @petzone/server
```

The interactive tool requires typing `RECOVER` and offers:

1. Reset an owner's password (invalidates all sessions and reset links)
2. Generate 8 new offline recovery codes (shown once; requires owner password or `RESET-CODES` confirmation)
3. Disable MFA for an owner (requires `DISABLE-MFA` confirmation)
4. Reactivate / unlock an owner account (requires `REACTIVATE-OWNER` confirmation)

Every action is written to `AuditLog` with actor `CLI` and timestamp. The CLI never prints passwords, password hashes, or existing recovery codes.

**Identity verification policy:** this CLI is intentionally local-only — it has no HTTP endpoint. Only a person with authorized physical/administrative access to the server host may use it. Record the operator name, date, reason and affected owner in your incident log. If email and offline codes are both unavailable, prefer resetting via a second `ORG_OWNER` before using the CLI.

## 5. Security properties verified by automated tests

`npm test` runs `src/recovery.rbac.spec.ts` against a fresh isolated SQLite database (never the live DB) and verifies:

- Setup lock singleton, hashed one-time recovery codes, re-setup blocked (403)
- Generic forgot-password responses, hashed single-use email reset tokens, replay rejected, sessions invalidated
- Single-use offline recovery code resets password, no auto-login token, sessions invalidated
- TOTP enrollment/confirm/verify/disable, `mfaToken` rejected by API guards
- Branch manager cannot escalate to `ORG_OWNER`/`SUPER_ADMIN`, cannot send mismatched branch headers or access another branch's reminders; last owner cannot be demoted
