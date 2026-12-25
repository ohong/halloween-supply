import type { NextConfig } from "next";
import { withBotId } from "botid/next/config";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingIncludes: {
    "/api/outfits": ["./public/costumes/*.png", "./public/products/price-tiers/**"],
    "/api/chat": ["./public/costumes/*.png", "./public/products/price-tiers/**"],
  },
  outputFileTracingExcludes: {
    "/api/try-on": ["./public/costumes/**", "./public/products/price-tiers/**", "./public/products/*.jpg", "./public/videos/**", "./public/draco/**"],
    "/api/try-on/3d": ["./public/**"],
    "/api/try-on/3d/status": ["./public/**"],
    "/api/outfits": ["./public/costumes/models/**", "./public/products/*-cutout.png", "./public/products/*.jpg", "./public/videos/**", "./public/draco/**"],
    "/api/chat": ["./public/costumes/models/**", "./public/products/*-cutout.png", "./public/products/*.jpg", "./public/videos/**", "./public/draco/**"],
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
