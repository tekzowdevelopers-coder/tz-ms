-- DropIndex
DROP INDEX "lead_activities_lead_id_idx";

-- CreateTable
CREATE TABLE "number_sequences" (
    "scope" VARCHAR(100) NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("scope")
);

-- CreateIndex
CREATE INDEX "leads_parent_phone_idx" ON "leads"("parent_phone");

-- CreateIndex
CREATE INDEX "lead_activities_lead_id_activity_date_idx" ON "lead_activities"("lead_id", "activity_date");

-- CreateIndex
CREATE INDEX "demo_sessions_lead_id_idx" ON "demo_sessions"("lead_id");

