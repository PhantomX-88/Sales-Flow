import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  addDays,
  addMonths,
  buildInstallmentSchedule,
  dueDateForTerms,
  installmentStates,
  paymentTermsLabel,
} = require("../lib/invoice-terms.ts");

test("payment terms map to a due date from the issue date", () => {
  assert.equal(dueDateForTerms("due_on_receipt", "2026-12-11"), "2026-12-11");
  assert.equal(dueDateForTerms("net_15", "2026-12-11"), "2026-12-26");
  assert.equal(dueDateForTerms("net_30", "2026-12-11"), "2027-01-10");
  assert.equal(dueDateForTerms("net_60", "2026-12-11"), "2027-02-09");
  assert.equal(paymentTermsLabel("net_30"), "Net 30");
});

test("month steps clamp to the end of a short month", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("installments split the balance exactly and stay monthly", () => {
  const plan = buildInstallmentSchedule(1000, 3, "2026-12-15");
  assert.deepEqual(
    plan.map((row) => row.amount),
    [333.33, 333.33, 333.34],
  );
  assert.deepEqual(
    plan.map((row) => row.dueDate),
    ["2026-12-15", "2027-01-15", "2027-02-15"],
  );
  const total = plan.reduce((sum, row) => sum + row.amount, 0);
  assert.equal(Number(total.toFixed(2)), 1000);
});

test("installment plans never make a zero-value row", () => {
  const plan = buildInstallmentSchedule(0.05, 10, "2026-12-15");
  assert.equal(plan.length, 5);
  assert.ok(plan.every((row) => row.amount > 0));
  assert.equal(Number(plan.reduce((sum, row) => sum + row.amount, 0).toFixed(2)), 0.05);
  assert.deepEqual(buildInstallmentSchedule(0, 3, "2026-12-15"), []);
  assert.equal(buildInstallmentSchedule(100, 99, "2026-12-15").length, 24);
});

test("installment states follow recorded payments and today's date", () => {
  const plan = buildInstallmentSchedule(900, 3, "2026-11-01");
  const states = installmentStates(plan, 300, "2026-12-11");
  assert.deepEqual(states, ["paid", "overdue", "upcoming"]);
  assert.deepEqual(installmentStates(plan, 0, "2026-12-11"), ["overdue", "overdue", "upcoming"]);
  assert.deepEqual(installmentStates(plan, 0, "2026-11-01"), ["due", "upcoming", "upcoming"]);
  assert.deepEqual(installmentStates(plan, 900, "2026-12-11"), ["paid", "paid", "paid"]);
});
