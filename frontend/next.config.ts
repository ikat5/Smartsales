import type { NextConfig } from "next";

// The browser calls /api/*; Next.js forwards it to FastAPI, so no CORS setup is needed.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Old page addresses (before the admin/company split) go to the company area.
  async redirects() {
    return ["setup", "forecast", "hotspots", "distribution", "targets", "routes", "upload", "about"].map((p) => ({
      source: `/${p}`,
      destination: `/company/${p}`,
      permanent: false,
    }));
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
