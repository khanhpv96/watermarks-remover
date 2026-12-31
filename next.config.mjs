/** @type {import('next').NextConfig} */
const nextConfig = {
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
