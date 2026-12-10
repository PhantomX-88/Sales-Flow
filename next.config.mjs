import { securityHeaders } from "./lib/csp.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          isProduction: process.env.NODE_ENV === "production",
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        }),
      },
    ];
  },
  experimental: {
    // `lucide-react` and `recharts` ship large barrel files. Rewriting the named
    // imports to direct module paths keeps the dev server from having to read
    // hundreds of icon/chart modules before the first paint.
    optimizePackageImports: ["lucide-react", "recharts"],
  },
};

export default nextConfig;
