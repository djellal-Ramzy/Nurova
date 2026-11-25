-- "My orders": an order placed by a signed-in customer records the account.
-- Nullable: guest orders stay as they are. The foreign key is added NOT VALID
-- and then validated, so existing orders are checked without a long lock.

ALTER TABLE "orders" ADD COLUMN "customer_account_id" UUID;

ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_customer_account_id_fkey";

CREATE INDEX "orders_customer_account_id_created_at_idx" ON "orders"("customer_account_id", "created_at");
