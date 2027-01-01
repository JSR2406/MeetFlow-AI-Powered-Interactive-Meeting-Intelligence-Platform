import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      allowedOrigins: ["localhost:3000"],
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
  // Type errors must block release builds.
  eslint: {
    // ESLint is run separately via `pnpm lint`.
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
