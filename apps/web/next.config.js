/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@mersadx/shared"],
  experimental: {
    turbo: { rules: { "*.svg": { loaders: ["@svgr/webpack"], as: "*.tsx" } } }
  }
}

module.exports = nextConfig
