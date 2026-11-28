import type { NextConfig } from "next";
import { withBotId } from "botid/next/config";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  serverExternalPackages: ["falkordb"],
  partialPrefetching: true,
  outputFileTracingIncludes: {
    "/api/try-on": ["./public/costumes/**", "./public/products/**"],
    "/api/live-mirror/reference": ["./public/products/**"],
    "/api/outfits": ["./public/costumes/**", "./public/products/price-tiers/**"],
    "/api/chat": ["./public/costumes/**", "./public/products/price-tiers/**"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// BotID proxy rewrites; the protected route list is in instrumentation-client.ts.
export default withBotId(nextConfig);
