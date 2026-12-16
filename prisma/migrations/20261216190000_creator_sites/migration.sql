-- CreateTable
CREATE TABLE "CreatorSite" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "name" TEXT,
    "salesEngine" TEXT,
    "hasAffiliateProgram" BOOLEAN NOT NULL DEFAULT false,
    "affiliateProgramUrl" TEXT,
    "contactEmail" TEXT,
    "art14NoticeSentAt" TIMESTAMP(3),
    "optedOutAt" TIMESTAMP(3),
    "optOutNote" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorSite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CreatorSite_domain_key" ON "CreatorSite"("domain");

-- CreateIndex
CREATE INDEX "CreatorSite_optedOutAt_idx" ON "CreatorSite"("optedOutAt");
