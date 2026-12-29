import { assertLocalEnv } from './lib/env/local.mjs';
import { assertDeployEnv } from './lib/env/deploy.mjs';
import type { NextConfig } from "next";

assertLocalEnv(process.env);
if (process.env.VERCEL_ENV || process.env.APP_ENV === 'production') assertDeployEnv(process.env);

const nextConfig: NextConfig = {
  devIndicators: false,
  // The u experience walks every page in one session on a shared local host.
  ...(process.env.NEXT_PUBLIC_LOCAL_UIUX_LAYER === 'u' ? {
    onDemandEntries: { maxInactiveAge: 10_000, pagesBufferLength: 2 },
  } : {}),
  // OAuth checks the exact issuer/Host. Preserve loopback IPs in NextRequest.url
  // instead of NextURL normalizing 127.0.0.1 to localhost.
  skipProxyUrlNormalize: true,
  async headers() {
    return ['/oauth/authorize', '/settings/connections', '/ai-confirm/:proposalId', '/trip/:id/ai-confirm/:proposalId'].map(source => ({
      source, headers: [
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }));
  },
  // The dev server otherwise prints Server Action arguments, including the caller's access token.
  logging: { serverFunctions: false },
};

export default nextConfig;
