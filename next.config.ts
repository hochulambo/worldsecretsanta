import type { NextConfig } from "next";

const shareImageFiles = [
  "./src/fonts/NotoSans-Bold.ttf",
  "./src/fonts/NotoSansDevanagari-Bold.ttf",
  "./src/fonts/NotoSansSC-Regular.otf",
  "./public/art/opened-present.jpg",
  "./public/logo/logo-horizontal.png",
];

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite"],
  devIndicators: false,
  // The share image reads these at runtime. File tracing does not see readFile paths.
  outputFileTracingIncludes: {
    "/granted/[id]/preview": shareImageFiles,
    "/granted/[id]/preview/route": shareImageFiles,
  },
};

export default nextConfig;
