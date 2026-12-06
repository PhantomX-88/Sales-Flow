import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const supabase = require("../lib/supabase.ts");
const { callTeamRoute, TeamRouteError } = require("../lib/team-api.ts");

test("team API converts network failures into a recoverable connection error", async () => {
  const previousGetSupabaseClient = supabase.getSupabaseClient;
  const previousFetch = global.fetch;
  supabase.getSupabaseClient = () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: "test-token" } } }),
    },
  });
  global.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };

  try {
    await assert.rejects(
      callTeamRoute("/api/team/invite", { email: "member@example.com" }),
      (error) =>
        error instanceof TeamRouteError &&
        error.code === "NETWORK_ERROR" &&
        error.status === 0 &&
        /Check your connection/.test(error.message),
    );
  } finally {
    supabase.getSupabaseClient = previousGetSupabaseClient;
    global.fetch = previousFetch;
  }
});
