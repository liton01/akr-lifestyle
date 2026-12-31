-- AlterTable
ALTER TABLE "SupportChat" ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "guestTokenHash" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "SupportChat_guestTokenHash_key" ON "SupportChat"("guestTokenHash");

