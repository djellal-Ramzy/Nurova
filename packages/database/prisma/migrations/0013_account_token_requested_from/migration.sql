-- Sending limits per requester, not only per account: three links per hour
-- per (account, client) and a higher ceiling per account. Counting per account
-- alone let anyone use up a person's sign-up or reset mails (review finding).
-- Nullable column on a small table: no rewrite.

ALTER TABLE "account_tokens" ADD COLUMN "requested_from" TEXT;
