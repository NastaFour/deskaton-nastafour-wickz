/**
 * Next.js 15 runtime configuration for Kairos.
 * Isolates @react-pdf/renderer from SSR bundling and disables Node canvas shims.
 */
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["@react-pdf/renderer"],
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
