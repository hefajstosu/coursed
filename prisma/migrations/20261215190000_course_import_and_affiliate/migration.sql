-- CreateEnum
CREATE TYPE "CourseSource" AS ENUM ('MANUAL', 'USER_REQUEST', 'IMPORT');

-- CreateEnum
CREATE TYPE "ImportCandidateStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE');

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "affiliateProgram" TEXT,
ADD COLUMN     "affiliateUrl" TEXT,
ADD COLUMN     "canonicalUrl" TEXT,
ADD COLUMN     "source" "CourseSource" NOT NULL DEFAULT 'MANUAL';

-- CreateTable
CREATE TABLE "ImportCandidate" (
    "id" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "status" "ImportCandidateStatus" NOT NULL DEFAULT 'PENDING',
    "extracted" JSONB NOT NULL,
    "confidence" DOUBLE PRECISION,
    "extractorVersion" TEXT NOT NULL,
    "rejectReason" TEXT,
    "courseId" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundClick" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "isAffiliate" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboundClick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ImportCandidate_canonicalUrl_key" ON "ImportCandidate"("canonicalUrl");

-- CreateIndex
CREATE INDEX "ImportCandidate_status_createdAt_idx" ON "ImportCandidate"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ImportCandidate_domain_idx" ON "ImportCandidate"("domain");

-- CreateIndex
CREATE INDEX "OutboundClick_courseId_createdAt_idx" ON "OutboundClick"("courseId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Course_canonicalUrl_key" ON "Course"("canonicalUrl");

-- AddForeignKey
ALTER TABLE "ImportCandidate" ADD CONSTRAINT "ImportCandidate_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportCandidate" ADD CONSTRAINT "ImportCandidate_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundClick" ADD CONSTRAINT "OutboundClick_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
