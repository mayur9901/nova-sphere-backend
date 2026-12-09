/*
  Warnings:

  - You are about to drop the column `readAt` on the `message_reads` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "message_reads" DROP COLUMN "readAt",
ADD COLUMN     "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "message_reads_user_id_read_at_idx" ON "message_reads"("user_id", "read_at");
