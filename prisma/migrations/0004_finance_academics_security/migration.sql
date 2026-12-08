-- AlterTable
ALTER TABLE "users" ADD COLUMN     "failed_login_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_login_at" TIMESTAMPTZ(6),
ADD COLUMN     "locked_until" TIMESTAMPTZ(6),
ADD COLUMN     "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "enrolments" ADD COLUMN     "discount_reason" VARCHAR(300),
ADD COLUMN     "notes" TEXT;

-- AlterTable
ALTER TABLE "installments" ADD COLUMN     "waived_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "waiver_reason" VARCHAR(300);

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "dedupe_key" VARCHAR(200),
ADD COLUMN     "link" VARCHAR(300);

-- CreateTable
CREATE TABLE "payment_refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "method" VARCHAR(30),
    "refunded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refunded_by" UUID,

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_refunds_payment_id_idx" ON "payment_refunds"("payment_id");

-- CreateIndex
CREATE INDEX "payment_refunds_refunded_at_idx" ON "payment_refunds"("refunded_at");

-- CreateIndex
CREATE INDEX "class_sessions_branch_id_session_date_idx" ON "class_sessions"("branch_id", "session_date");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "audit_logs_branch_id_created_at_idx" ON "audit_logs"("branch_id", "created_at");

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_refunded_by_fkey" FOREIGN KEY ("refunded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;




-- ── Business rules for refunds and waivers ─────────────────────────────
ALTER TABLE installments
  ADD CONSTRAINT installment_waiver_range CHECK (waived_amount >= 0 AND waived_amount <= amount_due);
ALTER TABLE payment_refunds
  ADD CONSTRAINT refund_amount_positive CHECK (amount > 0);

-- Allocation limits now account for refunds (payment side) and waivers (instalment side).
CREATE OR REPLACE FUNCTION check_payment_allocation() RETURNS trigger AS $$
DECLARE
  v_payment_amount  NUMERIC(12,2);
  v_payment_status  payment_status;
  v_payment_enrol   UUID;
  v_refunded        NUMERIC(12,2);
  v_inst_amount     NUMERIC(12,2);
  v_inst_waived     NUMERIC(12,2);
  v_inst_enrol      UUID;
  v_alloc_payment   NUMERIC(12,2);
  v_alloc_inst      NUMERIC(12,2);
BEGIN
  SELECT amount, status, enrolment_id INTO v_payment_amount, v_payment_status, v_payment_enrol
    FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT amount_due, waived_amount, enrolment_id INTO v_inst_amount, v_inst_waived, v_inst_enrol
    FROM installments WHERE id = NEW.installment_id FOR UPDATE;

  IF v_payment_enrol <> v_inst_enrol THEN
    RAISE EXCEPTION 'Payment and instalment belong to different enrolments';
  END IF;
  -- New allocations need a successful payment; reducing an existing one (refund) is always allowed.
  IF v_payment_status <> 'SUCCESS' AND (TG_OP = 'INSERT' OR NEW.allocated_amount > OLD.allocated_amount) THEN
    RAISE EXCEPTION 'Only successful payments can be allocated';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_refunded FROM payment_refunds WHERE payment_id = NEW.payment_id;
  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_alloc_payment
    FROM payment_allocations WHERE payment_id = NEW.payment_id AND id <> NEW.id;
  SELECT COALESCE(SUM(pa.allocated_amount), 0) INTO v_alloc_inst
    FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
   WHERE pa.installment_id = NEW.installment_id AND pa.id <> NEW.id AND p.status IN ('SUCCESS', 'REFUNDED');

  IF v_alloc_payment + NEW.allocated_amount > v_payment_amount - v_refunded THEN
    RAISE EXCEPTION 'Allocation exceeds available payment balance';
  END IF;
  IF v_alloc_inst + NEW.allocated_amount + v_inst_waived > v_inst_amount THEN
    RAISE EXCEPTION 'Allocation exceeds outstanding instalment balance';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- A waiver can only cover what is still unpaid.
CREATE OR REPLACE FUNCTION check_installment_waiver() RETURNS trigger AS $$
DECLARE v_alloc NUMERIC(12,2);
BEGIN
  IF NEW.waived_amount = OLD.waived_amount AND NEW.amount_due = OLD.amount_due THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(pa.allocated_amount), 0) INTO v_alloc
    FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
   WHERE pa.installment_id = NEW.id AND p.status IN ('SUCCESS', 'REFUNDED');
  IF v_alloc + NEW.waived_amount > NEW.amount_due THEN
    RAISE EXCEPTION 'Waiver or new amount is less than what has already been paid';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER installments_waiver_limit
  BEFORE UPDATE ON installments
  FOR EACH ROW EXECUTE FUNCTION check_installment_waiver();

-- Refunds never exceed what remains of the payment, and allocations must already be reduced.
CREATE OR REPLACE FUNCTION check_payment_refund() RETURNS trigger AS $$
DECLARE
  v_amount   NUMERIC(12,2);
  v_refunded NUMERIC(12,2);
  v_alloc    NUMERIC(12,2);
BEGIN
  SELECT amount INTO v_amount FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT COALESCE(SUM(amount), 0) INTO v_refunded FROM payment_refunds WHERE payment_id = NEW.payment_id;
  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_alloc FROM payment_allocations WHERE payment_id = NEW.payment_id;
  IF v_refunded + NEW.amount > v_amount THEN
    RAISE EXCEPTION 'Refund exceeds the amount paid';
  END IF;
  IF v_alloc > v_amount - v_refunded - NEW.amount THEN
    RAISE EXCEPTION 'Release the instalment allocations before refunding';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_refunds_limit
  BEFORE INSERT ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION check_payment_refund();

CREATE OR REPLACE FUNCTION prevent_refund_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'Refund records are immutable'; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER payment_refunds_immutable
  BEFORE UPDATE OR DELETE ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION prevent_refund_change();

-- Payments are never deleted, and their amount/enrolment never change.
CREATE OR REPLACE FUNCTION protect_payment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Payments cannot be deleted; record a refund instead'; END IF;
  IF NEW.amount <> OLD.amount OR NEW.enrolment_id <> OLD.enrolment_id THEN
    RAISE EXCEPTION 'Payment amount and enrolment cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER payments_protected
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION protect_payment();

-- ── Per-enrolment finance summary ──────────────────────────────────────
CREATE OR REPLACE VIEW enrolment_finance AS
SELECT
  e.id AS enrolment_id,
  e.branch_id,
  e.student_id,
  e.final_fee,
  COALESCE(a.paid, 0)     AS paid,
  COALESCE(w.waived, 0)   AS waived,
  GREATEST(e.final_fee - COALESCE(a.paid, 0) - COALESCE(w.waived, 0), 0) AS outstanding,
  COALESCE(o.overdue, 0)  AS overdue
FROM enrolments e
LEFT JOIN (
  SELECT i.enrolment_id, SUM(pa.allocated_amount) AS paid
    FROM payment_allocations pa
    JOIN installments i ON i.id = pa.installment_id
    JOIN payments p ON p.id = pa.payment_id AND p.status IN ('SUCCESS', 'REFUNDED')
   GROUP BY i.enrolment_id
) a ON a.enrolment_id = e.id
LEFT JOIN (SELECT enrolment_id, SUM(waived_amount) AS waived FROM installments GROUP BY enrolment_id) w ON w.enrolment_id = e.id
LEFT JOIN (
  SELECT i.enrolment_id,
         SUM(GREATEST(i.amount_due - i.waived_amount - COALESCE(x.paid, 0), 0)) AS overdue
    FROM installments i
    LEFT JOIN (
      SELECT pa.installment_id, SUM(pa.allocated_amount) AS paid
        FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id AND p.status IN ('SUCCESS', 'REFUNDED')
       GROUP BY pa.installment_id
    ) x ON x.installment_id = i.id
   WHERE i.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
   GROUP BY i.enrolment_id
) o ON o.enrolment_id = e.id;
