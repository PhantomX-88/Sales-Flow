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
