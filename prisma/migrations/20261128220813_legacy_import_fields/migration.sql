-- AlterEnum
ALTER TYPE "ImportRowStatus" ADD VALUE 'WARNING';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Unit" ADD VALUE 'M2';
ALTER TYPE "Unit" ADD VALUE 'KOVA';
ALTER TYPE "Unit" ADD VALUE 'KUTU';
ALTER TYPE "Unit" ADD VALUE 'PAKET';
ALTER TYPE "Unit" ADD VALUE 'RULO';
ALTER TYPE "Unit" ADD VALUE 'BOY';
ALTER TYPE "Unit" ADD VALUE 'MAKARA';

-- DropIndex
DROP INDEX "ImportRow_batchId_sourceRowHash_key";

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "skippedRows" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "startedById" TEXT NOT NULL,
ADD COLUMN     "warningRows" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ImportRow" DROP COLUMN "reason",
ADD COLUMN     "reasons" TEXT[],
ADD COLUMN     "sourceLabel" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Party" ADD COLUMN     "city" TEXT,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "isOrderBlocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "salespersonId" TEXT,
ADD COLUMN     "taxOffice" TEXT,
ALTER COLUMN "riskLimit" DROP NOT NULL,
ALTER COLUMN "riskLimit" DROP DEFAULT;

-- AlterTable
ALTER TABLE "PartyTransaction" ADD COLUMN     "dueDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "category" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ImportRow_batchId_sheetName_rowNumber_key" ON "ImportRow"("batchId", "sheetName", "rowNumber");

-- AddForeignKey
ALTER TABLE "Party" ADD CONSTRAINT "Party_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
