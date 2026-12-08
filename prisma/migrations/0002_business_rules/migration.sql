-- STEMHub: business-rule constraints that Prisma schema cannot express.
-- Applied as a second migration after the generated init migration.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Single-row CHECK constraints (SRS §4) ──────────────────────────────
ALTER TABLE demo_sessions
  ADD CONSTRAINT demo_duration_positive CHECK (duration_minutes > 0);

ALTER TABLE grade_groups
  ADD CONSTRAINT grade_range_valid CHECK (minimum_grade <= maximum_grade);

ALTER TABLE course_packages
  ADD CONSTRAINT package_duration_positive CHECK (duration_months > 0),
  ADD CONSTRAINT package_sessions_positive CHECK (total_sessions > 0),
  ADD CONSTRAINT package_session_minutes_positive CHECK (session_duration_minutes > 0);

ALTER TABLE package_installment_rules
  ADD CONSTRAINT rule_number_positive CHECK (installment_number > 0),
  ADD CONSTRAINT rule_due_month_positive CHECK (due_month > 0);

ALTER TABLE course_prices
  ADD CONSTRAINT price_non_negative CHECK (fee_amount >= 0),
  ADD CONSTRAINT price_effective_range CHECK (
    effective_until IS NULL OR effective_until >= effective_from
  );

ALTER TABLE enrolments
  ADD CONSTRAINT enrolment_fee_non_negative CHECK (course_fee >= 0),
  ADD CONSTRAINT enrolment_discount_non_negative CHECK (discount_amount >= 0),
  ADD CONSTRAINT enrolment_final_non_negative CHECK (final_fee >= 0),
  ADD CONSTRAINT enrolment_discount_le_fee CHECK (discount_amount <= course_fee),
  ADD CONSTRAINT enrolment_final_fee_formula CHECK (final_fee = course_fee - discount_amount),
  ADD CONSTRAINT enrolment_dates_valid CHECK (expected_end_date >= start_date);

ALTER TABLE installments
  ADD CONSTRAINT installment_amount_positive CHECK (amount_due > 0);

ALTER TABLE payments
  ADD CONSTRAINT payment_amount_positive CHECK (amount > 0);

ALTER TABLE payment_allocations
  ADD CONSTRAINT allocation_positive CHECK (allocated_amount > 0);

ALTER TABLE batches
  ADD CONSTRAINT batch_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
  ADD CONSTRAINT batch_dates_valid CHECK (end_date IS NULL OR end_date >= start_date);

ALTER TABLE batch_students
  ADD CONSTRAINT batch_student_dates_valid CHECK (left_at IS NULL OR left_at >= joined_at);

ALTER TABLE class_sessions
  ADD CONSTRAINT session_number_positive CHECK (session_number > 0),
  ADD CONSTRAINT session_duration_positive CHECK (duration_minutes > 0),
  ADD CONSTRAINT session_times_valid CHECK (
    end_time IS NULL OR start_time IS NULL OR end_time > start_time
  );

ALTER TABLE expenses
  ADD CONSTRAINT expense_amount_positive CHECK (amount > 0);

-- ── Receipts are immutable (SRS §6) ────────────────────────────────────
CREATE OR REPLACE FUNCTION prevent_receipt_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Receipts are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER receipts_immutable
  BEFORE UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION prevent_receipt_change();

-- ── Allocation limits (SRS §6: never over-allocate) ────────────────────
-- Locks the payment and instalment rows so concurrent allocations serialize.
CREATE OR REPLACE FUNCTION check_payment_allocation() RETURNS trigger AS $$
DECLARE
  v_payment_amount  NUMERIC(12,2);
  v_payment_status  payment_status;
  v_payment_enrol   UUID;
  v_inst_amount     NUMERIC(12,2);
  v_inst_enrol      UUID;
  v_alloc_payment   NUMERIC(12,2);
  v_alloc_inst      NUMERIC(12,2);
BEGIN
  SELECT amount, status, enrolment_id
    INTO v_payment_amount, v_payment_status, v_payment_enrol
    FROM payments WHERE id = NEW.payment_id FOR UPDATE;

  SELECT amount_due, enrolment_id
    INTO v_inst_amount, v_inst_enrol
    FROM installments WHERE id = NEW.installment_id FOR UPDATE;

  IF v_payment_enrol <> v_inst_enrol THEN
    RAISE EXCEPTION 'Payment and instalment belong to different enrolments';
  END IF;

  IF v_payment_status <> 'SUCCESS' THEN
    RAISE EXCEPTION 'Only successful payments can be allocated';
  END IF;

  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_alloc_payment
    FROM payment_allocations
   WHERE payment_id = NEW.payment_id AND id <> NEW.id;

  SELECT COALESCE(SUM(pa.allocated_amount), 0) INTO v_alloc_inst
    FROM payment_allocations pa
    JOIN payments p ON p.id = pa.payment_id
   WHERE pa.installment_id = NEW.installment_id
     AND pa.id <> NEW.id
     AND p.status = 'SUCCESS';

  IF v_alloc_payment + NEW.allocated_amount > v_payment_amount THEN
    RAISE EXCEPTION 'Allocation exceeds available payment balance';
  END IF;

  IF v_alloc_inst + NEW.allocated_amount > v_inst_amount THEN
    RAISE EXCEPTION 'Allocation exceeds outstanding instalment balance';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_allocations_limits
  BEFORE INSERT OR UPDATE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION check_payment_allocation();

-- ── Instalment totals must equal final fee (SRS §6) ────────────────────
-- Deferred so a transaction can insert/replace all instalments first.
CREATE OR REPLACE FUNCTION check_installment_total() RETURNS trigger AS $$
DECLARE
  v_enrolment UUID := COALESCE(NEW.enrolment_id, OLD.enrolment_id);
  v_final     NUMERIC(12,2);
  v_total     NUMERIC(12,2);
BEGIN
  SELECT final_fee INTO v_final FROM enrolments WHERE id = v_enrolment;
  SELECT COALESCE(SUM(amount_due), 0) INTO v_total
    FROM installments WHERE enrolment_id = v_enrolment;

  -- A free (zero-fee) enrolment legitimately has no instalments.
  IF v_final IS NOT NULL AND v_total <> v_final THEN
    RAISE EXCEPTION 'Instalment total % does not equal final fee % for enrolment %',
      v_total, v_final, v_enrolment;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER installments_total_matches_fee
  AFTER INSERT OR UPDATE OR DELETE ON installments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_installment_total();

-- ── Branch consistency for batch membership & attendance (SRS §6) ──────
CREATE OR REPLACE FUNCTION check_batch_student_consistency() RETURNS trigger AS $$
DECLARE
  v_batch_branch  UUID;
  v_batch_course  UUID;
  v_enrol_branch  UUID;
  v_enrol_student UUID;
  v_enrol_course  UUID;
BEGIN
  SELECT branch_id, course_id INTO v_batch_branch, v_batch_course
    FROM batches WHERE id = NEW.batch_id;

  SELECT e.branch_id, e.student_id, cp.course_id
    INTO v_enrol_branch, v_enrol_student, v_enrol_course
    FROM enrolments e JOIN course_packages cp ON cp.id = e.package_id
   WHERE e.id = NEW.enrolment_id;

  IF v_enrol_student <> NEW.student_id THEN
    RAISE EXCEPTION 'Enrolment does not belong to this student';
  END IF;
  IF v_batch_branch <> v_enrol_branch THEN
    RAISE EXCEPTION 'Batch and enrolment are in different branches';
  END IF;
  IF v_batch_course <> v_enrol_course THEN
    RAISE EXCEPTION 'Batch course does not match the enrolled course';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER batch_students_consistency
  BEFORE INSERT OR UPDATE ON batch_students
  FOR EACH ROW EXECUTE FUNCTION check_batch_student_consistency();

CREATE OR REPLACE FUNCTION check_attendance_consistency() RETURNS trigger AS $$
DECLARE
  v_enrol_student UUID;
  v_batch         UUID;
BEGIN
  SELECT student_id INTO v_enrol_student FROM enrolments WHERE id = NEW.enrolment_id;
  IF v_enrol_student <> NEW.student_id THEN
    RAISE EXCEPTION 'Enrolment does not belong to this student';
  END IF;

  SELECT batch_id INTO v_batch FROM class_sessions WHERE id = NEW.class_session_id;
  IF NOT EXISTS (
    SELECT 1 FROM batch_students
     WHERE batch_id = v_batch AND enrolment_id = NEW.enrolment_id
  ) THEN
    RAISE EXCEPTION 'Student enrolment is not a member of this batch';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER session_attendance_consistency
  BEFORE INSERT OR UPDATE ON session_attendance
  FOR EACH ROW EXECUTE FUNCTION check_attendance_consistency();

-- ── Student progress view (SRS §4H: count completed + present only) ────
CREATE OR REPLACE VIEW enrolment_progress AS
SELECT
  e.id                                  AS enrolment_id,
  e.student_id,
  e.branch_id,
  cp.total_sessions,
  cp.session_duration_minutes,
  COALESCE(c.completed_sessions, 0)     AS completed_sessions,
  GREATEST(cp.total_sessions - COALESCE(c.completed_sessions, 0), 0) AS remaining_sessions,
  ROUND(COALESCE(c.completed_sessions, 0) * 100.0 / cp.total_sessions, 2) AS progress_percentage,
  ROUND(COALESCE(c.completed_sessions, 0) * cp.session_duration_minutes / 60.0, 2) AS learning_hours
FROM enrolments e
JOIN course_packages cp ON cp.id = e.package_id
LEFT JOIN (
  SELECT sa.enrolment_id, COUNT(*) AS completed_sessions
    FROM session_attendance sa
    JOIN class_sessions cs ON cs.id = sa.class_session_id
   WHERE cs.status = 'COMPLETED' AND sa.attendance = 'PRESENT'
   GROUP BY sa.enrolment_id
) c ON c.enrolment_id = e.id;
