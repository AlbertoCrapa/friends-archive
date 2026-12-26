import type { NextConfig } from 'next';
import path from 'path';

// Nobody may frame the app, sniff a type, or read our paths from a referrer.
// Location is ours alone (cinemas near you); camera and microphone are nobody's.
const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Discover is a section of Home now; old links and bookmarks still land on it.
  redirects: async () => [{ source: '/discover', destination: '/dashboard#public-groups', permanent: false }],
  headers: async () => [{ source: '/:path*', headers: SECURITY_HEADERS }],
  outputFileTracingRoot: path.join(__dirname),
  experimental: {
    // Seconds a page you have opened (dynamic) or a tab loaded ahead (static) is
    // shown again without asking the server. Next keeps dynamic pages for 0 by
    // default, so every tap waited. Your own changes: lib/freshness.ts.
    staleTimes: { dynamic: 180, static: 300 },
    serverActions: {
      allowedOrigins: ['localhost:3000'],
    },
  },
};

export default nextConfig;
