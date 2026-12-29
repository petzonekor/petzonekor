-- Rollback for 20261229_owner_recovery_and_dedupe.
-- Only run after taking a full verified backup; drops only objects created by the forward migration
-- and never removes existing business rows or original constraints.

BEGIN;

DROP INDEX IF EXISTS "Reminder_dedupeKey_key";
ALTER TABLE "Reminder" DROP COLUMN IF EXISTS "dedupeKey";

DROP TABLE IF EXISTS "MfaEnrollment";
DROP TABLE IF EXISTS "RecoveryCode";
DROP INDEX IF EXISTS "PasswordResetToken_userId_createdAt_idx";
DROP TABLE IF EXISTS "PasswordResetToken";
DROP TABLE IF EXISTS "SetupLock";

ALTER TABLE "User"
  DROP COLUMN IF EXISTS "mfaEnabled",
  DROP COLUMN IF EXISTS "tokenVersion";

COMMIT;
