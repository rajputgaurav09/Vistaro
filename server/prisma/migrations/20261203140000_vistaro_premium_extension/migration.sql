-- Non-destructive additive extension for Vistaro Premium
-- Preserves all existing tables, enums, and rows from 20261017145808_init

-- Extend OrgType enum safely
ALTER TYPE "OrgType" ADD VALUE IF NOT EXISTS 'CUSTOMER';
ALTER TYPE "OrgType" ADD VALUE IF NOT EXISTS 'ADMIN';

-- Extend User table
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "accountRole" TEXT,
  ADD COLUMN IF NOT EXISTS "phone" TEXT,
  ADD COLUMN IF NOT EXISTS "title" TEXT,
  ADD COLUMN IF NOT EXISTS "organisationId" TEXT,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'User_organisationId_fkey') THEN
    ALTER TABLE "User" ADD CONSTRAINT "User_organisationId_fkey"
      FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Extend Organisation table
ALTER TABLE "Organisation"
  ADD COLUMN IF NOT EXISTS "registrationNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "state" TEXT,
  ADD COLUMN IF NOT EXISTS "website" TEXT,
  ADD COLUMN IF NOT EXISTS "logo" TEXT,
  ADD COLUMN IF NOT EXISTS "verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Extend OrganisationMember table
ALTER TABLE "OrganisationMember"
  ADD COLUMN IF NOT EXISTS "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Extend VendorProfile table
ALTER TABLE "VendorProfile"
  ADD COLUMN IF NOT EXISTS "businessName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "tagline" TEXT,
  ADD COLUMN IF NOT EXISTS "experienceYears" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "contactPreferences" JSONB,
  ADD COLUMN IF NOT EXISTS "verifiedStatus" TEXT NOT NULL DEFAULT 'Unverified',
  ADD COLUMN IF NOT EXISTS "rating" DOUBLE PRECISION NOT NULL DEFAULT 5.0,
  ADD COLUMN IF NOT EXISTS "completedProjectsCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "certifications" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Extend Opportunity table
ALTER TABLE "Opportunity"
  ADD COLUMN IF NOT EXISTS "organisationName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "quantities" TEXT,
  ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "isBudgetDisclosed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "publishDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "eventDate" TEXT,
  ADD COLUMN IF NOT EXISTS "attachments" JSONB,
  ADD COLUMN IF NOT EXISTS "contactDetails" TEXT,
  ADD COLUMN IF NOT EXISTS "visibility" TEXT NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN IF NOT EXISTS "proposalsCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "Opportunity_visibility_idx" ON "Opportunity"("visibility");

-- Extend SavedOpportunity table
ALTER TABLE "SavedOpportunity"
  ADD COLUMN IF NOT EXISTS "notes" TEXT;

-- Extend AuditLog table
ALTER TABLE "AuditLog"
  ADD COLUMN IF NOT EXISTS "actorName" TEXT,
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

-- CreateTable VendorPortfolioItem
CREATE TABLE IF NOT EXISTS "VendorPortfolioItem" (
    "id" TEXT NOT NULL,
    "vendorProfileId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "clientName" TEXT,
    "year" TEXT,
    "description" TEXT,
    "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorPortfolioItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "VendorPortfolioItem_vendorProfileId_fkey" FOREIGN KEY ("vendorProfileId") REFERENCES "VendorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable OpportunityCategory
CREATE TABLE IF NOT EXISTS "OpportunityCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,

    CONSTRAINT "OpportunityCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "OpportunityCategory_slug_key" ON "OpportunityCategory"("slug");

-- CreateTable TenderInvitation
CREATE TABLE IF NOT EXISTS "TenderInvitation" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "vendorOrganisationId" TEXT,
    "invitedEmail" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "notes" TEXT,
    "token" TEXT,
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "TenderInvitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TenderInvitation_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TenderInvitation_vendorOrganisationId_fkey" FOREIGN KEY ("vendorOrganisationId") REFERENCES "Organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "TenderInvitation_token_key" ON "TenderInvitation"("token");
CREATE INDEX IF NOT EXISTS "TenderInvitation_opportunityId_idx" ON "TenderInvitation"("opportunityId");
CREATE INDEX IF NOT EXISTS "TenderInvitation_vendorOrganisationId_idx" ON "TenderInvitation"("vendorOrganisationId");
CREATE INDEX IF NOT EXISTS "TenderInvitation_invitedEmail_idx" ON "TenderInvitation"("invitedEmail");

-- CreateTable Proposal
CREATE TABLE IF NOT EXISTS "Proposal" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "vendorOrganisationId" TEXT NOT NULL,
    "vendorUserId" TEXT NOT NULL,
    "vendorName" TEXT NOT NULL,
    "quoteAmount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "deliveryTimeline" TEXT NOT NULL,
    "proposalSummary" TEXT NOT NULL,
    "breakdown" JSONB,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "readinessScore" DOUBLE PRECISION NOT NULL DEFAULT 90,
    "clarificationThreads" JSONB,
    "institutionNotes" TEXT,
    "decisionReason" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Proposal_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Proposal_vendorOrganisationId_fkey" FOREIGN KEY ("vendorOrganisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Proposal_vendorUserId_fkey" FOREIGN KEY ("vendorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Proposal_opportunityId_vendorOrganisationId_key" ON "Proposal"("opportunityId", "vendorOrganisationId");

-- CreateTable Evaluation
CREATE TABLE IF NOT EXISTS "Evaluation" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "reviewerUserId" TEXT NOT NULL,
    "criteriaScores" JSONB NOT NULL,
    "totalScore" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'in_review',
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Evaluation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Evaluation_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable ReadinessAssessment
CREATE TABLE IF NOT EXISTS "ReadinessAssessment" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "vendorOrganisationId" TEXT NOT NULL,
    "checklistItems" JSONB NOT NULL,
    "overallReadinessPct" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReadinessAssessment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReadinessAssessment_opportunityId_vendorOrganisationId_key" ON "ReadinessAssessment"("opportunityId", "vendorOrganisationId");

-- CreateTable VendorEnquiry
CREATE TABLE IF NOT EXISTS "VendorEnquiry" (
    "id" TEXT NOT NULL,
    "senderOrganisationId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "vendorOrganisationId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "requirements" TEXT,
    "budgetRange" TEXT,
    "neededBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "responses" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorEnquiry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "VendorEnquiry_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VendorEnquiry_vendorOrganisationId_fkey" FOREIGN KEY ("vendorOrganisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable ServiceCatalog
CREATE TABLE IF NOT EXISTS "ServiceCatalog" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT NOT NULL,
    "indicativeProcess" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "scopeBoundaries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "keyFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "icon" TEXT,
    "accentColor" TEXT,

    CONSTRAINT "ServiceCatalog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceCatalog_slug_key" ON "ServiceCatalog"("slug");

-- CreateTable ServiceRequest
CREATE TABLE IF NOT EXISTS "ServiceRequest" (
    "id" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "customerPhone" TEXT,
    "serviceType" TEXT NOT NULL,
    "serviceSlug" TEXT NOT NULL,
    "briefDetails" TEXT NOT NULL,
    "targetAudience" TEXT,
    "preferredDates" TEXT,
    "location" TEXT,
    "budgetRange" TEXT,
    "assetsLink" TEXT,
    "additionalNotes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "assignedToUserId" TEXT,
    "assignedToName" TEXT,
    "adminNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceRequest_customerUserId_fkey" FOREIGN KEY ("customerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ServiceRequest_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable ServiceQuote
CREATE TABLE IF NOT EXISTS "ServiceQuote" (
    "id" TEXT NOT NULL,
    "serviceRequestId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "deliverables" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "timeline" TEXT NOT NULL,
    "exclusions" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "validityDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "declineReason" TEXT,

    CONSTRAINT "ServiceQuote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceQuote_serviceRequestId_fkey" FOREIGN KEY ("serviceRequestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceQuote_serviceRequestId_key" ON "ServiceQuote"("serviceRequestId");

-- CreateTable ServiceMilestone
CREATE TABLE IF NOT EXISTS "ServiceMilestone" (
    "id" TEXT NOT NULL,
    "serviceRequestId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "dueDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ServiceMilestone_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceMilestone_serviceRequestId_fkey" FOREIGN KEY ("serviceRequestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable Task
CREATE TABLE IF NOT EXISTS "Task" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'todo',
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "relatedType" TEXT,
    "relatedId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Task_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable Notification
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable AIConversation
CREATE TABLE IF NOT EXISTS "AIConversation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AIConversation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AIConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable AIMessage
CREATE TABLE IF NOT EXISTS "AIMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "references" JSONB,
    "suggestedActions" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AIMessage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AIMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AIConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
