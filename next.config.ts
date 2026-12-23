import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native or worker-based packages that must be loaded by Node rather than bundled.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp", "@napi-rs/canvas", "unpdf", "linkedom", "mammoth"],
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
