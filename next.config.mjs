/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep `next dev` from generating AGENTS.md in the repository.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  webpack(config) {
    // The logo engine always receives ONNX Runtime from public/onnxruntime, so skip its static import.
    config.resolve.alias["onnxruntime-web/wasm"] = false;
    return config;
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive, nosnippet, noimageindex",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
