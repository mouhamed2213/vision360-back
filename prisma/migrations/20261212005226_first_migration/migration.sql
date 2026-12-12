/*
  Warnings:

  - You are about to drop the column `search` on the `Product` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "product_search_idx";

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "search";
