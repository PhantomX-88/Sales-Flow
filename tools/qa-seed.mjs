/**
 * Seed a QA workspace with one account per role.
 *
 * Run only against the QA project (uwgcoyenvmpvjstptnue). Never production.
 *
 *   QA_SUPABASE_URL=https://<qa-ref>.supabase.co \
 *   QA_SERVICE_ROLE_KEY=<qa service role key> \
 *   node tools/qa-seed.mjs
 *
 * The script is safe to run again: it reuses existing users and rows.
 */
const url = (process.env.QA_SUPABASE_URL || "").replace(/\/$/, "");
const serviceKey = process.env.QA_SERVICE_ROLE_KEY;
const password = process.env.QA_TEST_PASSWORD || "QaTestPass!2026";

if (!url || !serviceKey) {
  console.error("Set QA_SUPABASE_URL and QA_SERVICE_ROLE_KEY first.");
  process.exit(1);
}
if (url.includes("oyktlcotfrzuczmfupqf")) {
  console.error("Refusing to seed the production project.");
  process.exit(1);
}

const authHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
};

const restHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

const ACCOUNTS = [
  { role: "owner", email: "qa.owner@salesflow.test", name: "QA Owner" },
  { role: "admin", email: "qa.admin@salesflow.test", name: "QA Admin" },
  { role: "sales_manager", email: "qa.manager@salesflow.test", name: "QA Manager" },
  { role: "sales_rep", email: "qa.rep@salesflow.test", name: "QA Rep" },
  { role: "finance", email: "qa.finance@salesflow.test", name: "QA Finance" },
];

async function findUserByEmail(email) {
  // The QA auth schema returns 500 for large pages, so page in small steps.
  for (let page = 1; page <= 300; page += 1) {
    const response = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=2`, {
      headers: authHeaders,
    });
    if (!response.ok) continue;
    const body = await response.json();
    const users = body.users || [];
    const hit = users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit.id;
    if (users.length === 0) return null;
  }
  return null;
}

async function ensureUser(account) {
  const existing = await findUserByEmail(account.email);
  if (existing) return existing;

  const response = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: account.name },
    }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`createUser ${account.email}: ${JSON.stringify(body)}`);
  return body.id;
}

async function rest(path, init = {}) {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { ...restHeaders, ...(init.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`REST ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const ids = {};
  for (const account of ACCOUNTS) {
    ids[account.role] = await ensureUser(account);
  }

  const existingOrg = await rest("organizations?slug=eq.qa-workspace&select=id");
  let organizationId = existingOrg?.[0]?.id;

  if (!organizationId) {
    const org = await rest("organizations", {
      method: "POST",
      body: JSON.stringify({
        name: "QA Workspace",
        slug: "qa-workspace",
        tag: "qa-lab",
        industry: "Software",
        country: "NG",
        expected_sub_users: 5,
        revenue_target: 500000,
        currency: "USD",
        target_period: "quarterly",
        expected_transactions_per_month: 20,
        average_deal_size: 5000,
        team_type: "inside",
        enabled_features: ["invoices", "churn", "reports"],
      }),
    });
    organizationId = org[0].id;
  }

  for (const account of ACCOUNTS) {
    await rest("organization_members?on_conflict=organization_id,user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        organization_id: organizationId,
        user_id: ids[account.role],
        role: account.role,
        status: "active",
      }),
    });
  }

  const existingDeal = await rest(
    `opportunities?organization_id=eq.${organizationId}&company=eq.QA%20Northwind&select=id`,
  );
  let opportunityId = existingDeal?.[0]?.id;

  if (!opportunityId) {
    const deal = await rest("opportunities", {
      method: "POST",
      body: JSON.stringify({
        organization_id: organizationId,
        company: "QA Northwind",
        contact: "Ada Obi",
        email: "ada@qa-northwind.test",
        stage: "Proposal",
        value: 1000,
        probability: 60,
        owner: "QA Rep",
        owner_id: ids.sales_rep,
        created_by: ids.owner,
        expected_close_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        created_date: new Date().toISOString().slice(0, 10),
        last_activity: "Just now",
        lead_source: "Other",
      }),
    });
    opportunityId = deal[0].id;
  }

  const existingInvoice = await rest(
    `invoices?organization_id=eq.${organizationId}&invoice_number=eq.QA-0001&select=id`,
  );
  let invoiceId = existingInvoice?.[0]?.id;

  if (!invoiceId) {
    const invoice = await rest("invoices", {
      method: "POST",
      body: JSON.stringify({
        organization_id: organizationId,
        opportunity_id: opportunityId,
        invoice_number: "QA-0001",
        description: "QA pilot licence",
        amount: 1000,
        subtotal: 1000,
        total_amount: 1000,
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        status: "sent",
        created_by: ids.owner,
      }),
    });
    invoiceId = invoice[0].id;
  }

  console.log(
    JSON.stringify(
      {
        organizationId,
        opportunityId,
        invoiceId,
        accounts: ACCOUNTS.map((account) => ({ role: account.role, email: account.email })),
        password,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
