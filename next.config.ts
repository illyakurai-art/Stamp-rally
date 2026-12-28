import type { NextConfig } from "next";

const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  allowedDevOrigins: ["100.102.137.159", "192.168.1.200", "192.168.1.101"],
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "qoniejhhzixwzgtzlngo.supabase.co",
        pathname: "/storage/v1/object/public/artists-cards/**",
      },
      {
        protocol: "https",
        hostname: "qoniejhhzixwzgtzlngo.supabase.co",
        pathname: "/storage/v1/render/image/public/artists-cards/**",
      },
    ],
  },
};

export default nextConfig;
