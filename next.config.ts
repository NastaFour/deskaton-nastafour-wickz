/**
 * Next.js 15 runtime configuration for KairosBy.
 * Isolates @react-pdf/renderer from SSR bundling, disables Node canvas shims,
 * and enforces strict security headers (CSP, Permissions-Policy, COOP, nosniff, X-Frame-Options).
 */
import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

const CSP_POLICY = [
  "default-src 'self'",
  isProduction
    ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // data: is required by @react-pdf/renderer's bundled WASM loader in browser PDF exports.
  "connect-src 'self' data: https://api.fda.gov",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(process.env.VERCEL === "1" || process.env.ENABLE_HSTS_UPGRADE === "1"
    ? ["upgrade-insecure-requests"]
    : []),
].join("; ");

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["@react-pdf/renderer"],
  async headers() {
    const baseHeaders = [
      { key: "Content-Security-Policy", value: CSP_POLICY },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=()" },
    ];
    if (isProduction) {
      baseHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      });
    }
    return [{ source: "/(.*)", headers: baseHeaders }];
  },
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
