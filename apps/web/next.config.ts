import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@twiggy-genie/shared'],
};

export default nextConfig;
