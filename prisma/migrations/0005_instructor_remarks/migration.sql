-- CreateTable
CREATE TABLE "instructor_remarks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "instructor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "category" VARCHAR(20) NOT NULL DEFAULT 'GENERAL',
    "remark" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructor_remarks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "instructor_remarks_instructor_id_created_at_idx" ON "instructor_remarks"("instructor_id", "created_at");

-- AddForeignKey
ALTER TABLE "instructor_remarks" ADD CONSTRAINT "instructor_remarks_instructor_id_fkey" FOREIGN KEY ("instructor_id") REFERENCES "instructors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_remarks" ADD CONSTRAINT "instructor_remarks_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_remarks" ADD CONSTRAINT "instructor_remarks_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Business rules
ALTER TABLE "instructor_remarks" ADD CONSTRAINT "instructor_remarks_category_check"
  CHECK ("category" IN ('GENERAL', 'APPRECIATION', 'IMPROVEMENT', 'CONCERN'));
ALTER TABLE "instructor_remarks" ADD CONSTRAINT "instructor_remarks_remark_check"
  CHECK (char_length(btrim("remark")) BETWEEN 1 AND 2000);
