-- CreateEnum
CREATE TYPE "ImportSource" AS ENUM ('MANUAL', 'SERP', 'META_ADS', 'BUR', 'COMMONCRAWL', 'EXA');

-- CreateEnum
CREATE TYPE "ImportIgnoreReason" AS ENUM ('NOT_COURSE', 'ROBOTS', 'TDM', 'OPTED_OUT', 'FETCH_ERROR');

-- AlterEnum
ALTER TYPE "ImportCandidateStatus" ADD VALUE 'IGNORED';

-- AlterTable
ALTER TABLE "ImportCandidate" ADD COLUMN     "ignoreReason" "ImportIgnoreReason",
ADD COLUMN     "source" "ImportSource" NOT NULL DEFAULT 'MANUAL';

-- CreateIndex
CREATE INDEX "ImportCandidate_source_status_idx" ON "ImportCandidate"("source", "status");
