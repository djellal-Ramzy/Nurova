-- A signed-in customer's cart belongs to their account and follows them.
ALTER TABLE "carts" ADD COLUMN "customer_account_id" UUID;
CREATE INDEX "carts_customer_account_id_idx" ON "carts"("customer_account_id");
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
ALTER TABLE "carts" VALIDATE CONSTRAINT "carts_customer_account_id_fkey";
