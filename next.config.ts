import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // native SQLite driver must stay a Node.js external
  serverExternalPackages: ["better-sqlite3"],
  // migrations are read from disk at runtime, so ship them with every server function (needed on Vercel)
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  // hide the dev-mode "N" badge: it covers the sidebar clock controls during demos
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
