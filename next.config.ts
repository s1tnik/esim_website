import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      ...[
        "/account/:path*",
        "/admin/:path*",
        "/auth/:path*",
        "/login",
        "/checkout/:path*",
        "/orders/:path*",
        "/esims/:path*",
        "/api/v1/esims/:path*",
        "/api/admin/:path*",
      ].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
    ];
  },
};
export default nextConfig;
