/**
 * Content-Security-Policy builder, kept out of next.config.mjs so it can be
 * tested. Next.js injects inline bootstrap scripts, so script-src allows
 * 'unsafe-inline'; everything else stays same-origin.
 */
function supabaseOrigins(supabaseUrl) {
  if (!supabaseUrl) return ["https://*.supabase.co", "wss://*.supabase.co"];
  try {
    const url = new URL(supabaseUrl);
    const socket = url.origin.replace(/^http/, "ws");
    return [url.origin, socket];
  } catch {
    return ["https://*.supabase.co", "wss://*.supabase.co"];
  }
}

export function buildContentSecurityPolicy({ isProduction, supabaseUrl }) {
  const connect = ["'self'", ...supabaseOrigins(supabaseUrl)].join(" ");
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ];
  if (isProduction) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

export function securityHeaders({ isProduction, supabaseUrl }) {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy({ isProduction, supabaseUrl }) },
    ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
  ];
}
