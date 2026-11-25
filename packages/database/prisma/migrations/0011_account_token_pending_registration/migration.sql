-- A sign-up's data (hashed password, name, phone, language, consent choices)
-- travels with its own verification token and is applied to the account only
-- when THAT link is used. Without this, whoever registered an address last
-- would set the password the mailbox owner then verifies (account
-- pre-hijacking). Nullable column on a new, small table: no rewrite.

ALTER TABLE "account_tokens" ADD COLUMN "pending_registration" JSONB;
