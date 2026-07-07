/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The trading engine runs as a long-lived singleton inside the Next.js
  // server process; instrumentation boots it once at server start.
  serverExternalPackages: [],
};

export default nextConfig;
