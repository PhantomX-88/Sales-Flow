import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  balanceOf,
  buildPaymentReminder,
  churnReasonCounts,
  daysLate,
  invoiceCsvRows,
  invoiceDisplayStatus,
  isInvoiceOverdue,
  matchesInvoiceFilter,
  paymentCsvRows,
  reminderMailtoLink,
  summarizeWinLoss,
} = require("../lib/finance.ts");
const { buildCadenceSchedule } = require("../lib/invoice-terms.ts");
const { parsePublicPaymentPortal } = require("../lib/portal.ts");

const invoice = (overrides = {}) => ({
  totalAmount: 1000,
  amountPaid: 0,
  dueDate: "2026-12-01",
  status: "sent",
  ...overrides,
});

test("balance never goes below zero", () => {
  assert.equal(balanceOf({ totalAmount: 1000, amountPaid: 400 }), 600);
  assert.equal(balanceOf({ totalAmount: 1000, amountPaid: 1200 }), 0);
  assert.equal(balanceOf({ totalAmount: Number.NaN, amountPaid: 10 }), 0);
});

test("installment schedules apply cadence and carry rounding into the last installment", () => {
  const rows = buildCadenceSchedule(100.01, 3, "2026-01-31", "monthly");

  assert.deepEqual(rows.map((row) => row.dueDate), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  assert.deepEqual(rows.map((row) => row.amount), [33.33, 33.33, 33.35]);
  assert.equal(Math.round(rows.reduce((total, row) => total + row.amount, 0) * 100), 10001);
});

test("weekly, biweekly, and quarterly schedules use the expected interval", () => {
  assert.deepEqual(
    buildCadenceSchedule(30, 3, "2026-01-01", "weekly").map((row) => row.dueDate),
    ["2026-01-01", "2026-01-08", "2026-01-15"],
  );
  assert.deepEqual(
    buildCadenceSchedule(30, 3, "2026-01-01", "biweekly").map((row) => row.dueDate),
    ["2026-01-01", "2026-01-15", "2026-01-29"],
  );
  assert.deepEqual(
    buildCadenceSchedule(30, 3, "2026-01-31", "quarterly").map((row) => row.dueDate),
    ["2026-01-31", "2026-04-30", "2026-07-31"],
  );
});

test("custom installment milestones retain explicit amounts and labels", () => {
  const rows = buildCadenceSchedule(100, 3, "2026-01-01", "custom", [
    { amount: 40, dueDate: "2026-01-01", label: "Deposit (40%)" },
    { amount: 35, dueDate: "2026-02-01", label: "Milestone 2" },
    { amount: 25, dueDate: "2026-03-01", label: "Final" },
  ]);

  assert.deepEqual(rows.map(({ label, amount }) => ({ label, amount })), [
    { label: "Deposit (40%)", amount: 40 },
    { label: "Milestone 2", amount: 35 },
    { label: "Final", amount: 25 },
  ]);
  assert.throws(
    () => buildCadenceSchedule(100, 3, "2026-01-01", "custom", [
      { amount: 40, dueDate: "2026-01-01" },
      { amount: 35, dueDate: "2026-02-01" },
      { amount: 24, dueDate: "2026-03-01" },
    ]),
    /must equal the invoice balance/,
  );
});

test("the public portal parser accepts only its sanitized payment shape", () => {
  const portal = {
    organization: {
      name: "Northwind",
      currency: "USD",
      payment_instructions: { bank_name: "Example Bank", account_number: "123456" },
      white_label_portal: false,
    },
    invoice: {
      id: "invoice-1",
      invoice_number: "INV-1",
      description: "Consulting",
      total_amount: 100,
      amount_paid: 25,
      balance: 75,
      due_date: "2026-12-20",
      status: "part_paid",
      notes: "must not be returned",
    },
    opportunity: { company: "Northwind", notes: "must not be returned" },
    installments: [{
      id: "installment-1",
      installment_number: 1,
      label: "Deposit",
      amount_due: 100,
      amount_paid: 25,
      balance: 75,
      due_date: "2026-12-20",
      status: "partial",
      paid_at: null,
      client_marked_paid_at: null,
    }],
    internal_notes: "must not be returned",
  };
  const parsed = parsePublicPaymentPortal(portal);

  assert.equal(parsed.invoice.invoiceNumber, "INV-1");
  assert.equal(parsed.installments[0].status, "partial");
  assert.equal("notes" in parsed.invoice, false);
  assert.equal("internal_notes" in parsed, false);
  assert.equal(parsePublicPaymentPortal({ ...portal, installments: [{ ...portal.installments[0], status: "secret" }] }), null);
});

test("an open invoice past its due date is overdue", () => {
  assert.equal(isInvoiceOverdue(invoice(), "2026-12-13"), true);
  assert.equal(isInvoiceOverdue(invoice(), "2026-12-01"), false);
  assert.equal(isInvoiceOverdue(invoice({ status: "paid" }), "2026-12-13"), false);
  assert.equal(isInvoiceOverdue(invoice({ status: "pending_approval" }), "2026-12-13"), false);
  assert.equal(isInvoiceOverdue(invoice({ dueDate: "" }), "2026-12-13"), false);
  assert.equal(invoiceDisplayStatus(invoice(), "2026-12-13"), "overdue");
  assert.equal(invoiceDisplayStatus(invoice(), "2026-11-20"), "sent");
});

test("days late counts whole days and clamps early dates", () => {
  assert.equal(daysLate("2026-12-01", "2026-12-13"), 12);
  assert.equal(daysLate("2026-12-20", "2026-12-13"), -7);
  assert.equal(daysLate("", "2026-12-13"), 0);
});

test("invoice filters select the right rows", () => {
  const paid = invoice({ status: "paid", amountPaid: 1000 });
  const part = invoice({ status: "part_paid", amountPaid: 400 });
  assert.equal(matchesInvoiceFilter(paid, "paid", "2026-12-13"), true);
  assert.equal(matchesInvoiceFilter(part, "paid", "2026-12-13"), false);
  assert.equal(matchesInvoiceFilter(part, "part_paid", "2026-12-13"), true);
  assert.equal(matchesInvoiceFilter(part, "open", "2026-12-13"), true);
  assert.equal(matchesInvoiceFilter(part, "overdue", "2026-12-13"), true);
  assert.equal(matchesInvoiceFilter(paid, "all", "2026-12-13"), true);
});

test("the reminder names the balance, the due date and the days late", () => {
  const reminder = buildPaymentReminder({
    company: "Northwind Traders",
    contact: "Ada Obi",
    invoiceNumber: "LT-2026-0001",
    totalAmount: 1000,
    amountPaid: 400,
    dueDate: "2026-12-01",
    currency: "USD",
    today: "2026-12-13",
  });
  assert.equal(reminder.subject, "Payment reminder: invoice LT-2026-0001");
  assert.match(reminder.body, /Hello Ada Obi,/);
  assert.match(reminder.body, /\$600/);
  assert.match(reminder.body, /12 days ago/);
  assert.match(reminder.body, /received \$400/);
});

test("a mailto link needs a real address", () => {
  const reminder = { subject: "S", body: "B" };
  assert.equal(reminderMailtoLink(undefined, reminder), null);
  assert.equal(reminderMailtoLink("not-an-address", reminder), null);
  assert.match(reminderMailtoLink("ada@example.com", reminder), /^mailto:ada@example\.com\?subject=S&body=B$/);
});

test("the invoice CSV starts with a header and carries the balance", () => {
  const rows = invoiceCsvRows(
    [
      {
        ...invoice({ status: "part_paid", amountPaid: 400 }),
        invoiceNumber: "LT-1",
        company: "Northwind Traders",
        description: "Pilot",
        paymentTerms: "net_30",
      },
    ],
    "2026-12-13",
  );
  assert.equal(rows[0][0], "Invoice");
  assert.deepEqual(rows[1], ["LT-1", "Northwind Traders", "Pilot", "net_30", "", "2026-12-01", 1000, 400, 600, "Overdue"]);
});

test("the payment CSV marks voided rows", () => {
  const rows = paymentCsvRows([
    {
      paidAt: "2026-12-02",
      invoiceNumber: "LT-1",
      company: "Northwind Traders",
      amount: 250,
      method: "bank_transfer",
      voidedAt: "2026-12-03",
    },
  ]);
  assert.equal(rows[0][7], "Voided");
  assert.equal(rows[1][7], "Yes");
  assert.equal(rows[1][5], "");
});

test("win/loss totals per owner ignore open deals in the rate", () => {
  const rows = summarizeWinLoss([
    { owner: "Ada", stage: "Closed Won", value: 100 },
    { owner: "Ada", stage: "Closed Lost", value: 50 },
    { owner: "Ada", stage: "Proposal", value: 70 },
    { owner: "Ben", stage: "Closed Lost", value: 10 },
  ]);
  const ada = rows.find((row) => row.owner === "Ada");
  const ben = rows.find((row) => row.owner === "Ben");
  assert.equal(ada.wonCount, 1);
  assert.equal(ada.lostCount, 1);
  assert.equal(ada.openCount, 1);
  assert.equal(ada.winRate, 50);
  assert.equal(ben.winRate, 0);
  assert.equal(rows[0].owner, "Ada");
});

test("churn reasons group by text and add up the money", () => {
  const rows = churnReasonCounts([
    { reason: "Price", outstandingAmount: 100 },
    { reason: "  price ", outstandingAmount: 50 },
    { reason: "Moved to a competitor", outstandingAmount: 0 },
    { reason: "", outstandingAmount: 0 },
  ]);
  assert.equal(rows[0].reason, "Price");
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].outstanding, 150);
  assert.equal(rows.length, 3);
});
