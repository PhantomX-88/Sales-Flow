import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { canAccessView, allowedViewsForRole, navSectionsForRole } = require("../lib/navigation.ts");

test("owner and admin can open Churn, sales rep and finance cannot", () => {
  assert.equal(canAccessView("owner", "churn"), true);
  assert.equal(canAccessView("admin", "churn"), true);
  assert.equal(canAccessView("sales_rep", "churn"), false);
  assert.equal(canAccessView("finance", "churn"), false);
});

test("finance only sees invoices and settings", () => {
  assert.deepEqual(allowedViewsForRole("finance"), ["invoices", "settings"]);
});

test("bookkeepers can see invoices and churn reports without management views", () => {
  assert.deepEqual(allowedViewsForRole("viewer"), ["invoices", "churn"]);
  assert.equal(canAccessView("viewer", "team"), false);
  assert.equal(canAccessView("viewer", "approvals"), false);
});

test("sales rep does not see manager views", () => {
  const views = allowedViewsForRole("sales_rep");
  for (const blocked of ["churn", "reports", "invoices", "team", "approvals", "audit"]) {
    assert.equal(views.includes(blocked), false, `${blocked} should not be visible to a sales rep`);
  }
});

test("navigation sections match the role rules", () => {
  assert.equal(navSectionsForRole("finance").length, 2);
  assert.equal(navSectionsForRole("finance")[0].items[0].key, "invoices");
  assert.equal(navSectionsForRole("viewer")[1].items[0].key, "churn");
});