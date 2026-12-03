ALTER TABLE "PasswordResetToken"
ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'PASSWORD_RESET';

CREATE INDEX "PasswordResetToken_purpose_expiresAt_usedAt_idx"
ON "PasswordResetToken"("purpose", "expiresAt", "usedAt");
