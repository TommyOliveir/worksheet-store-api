-- Schema changes from "Add checkout success" (72e9e23) that never got a
-- migration: the production database already has them, a database built only
-- from migrations did not. IF NOT EXISTS makes this a no-op where they exist.

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentIntentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Order_paymentIntentId_key" ON "Order"("paymentIntentId");
