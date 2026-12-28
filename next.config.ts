import { assertLocalEnv } from './lib/env/local.mjs';
import { assertDeployEnv } from './lib/env/deploy.mjs';
import type { NextConfig } from "next";

assertLocalEnv(process.env);
if (process.env.VERCEL_ENV || process.env.APP_ENV === 'production') assertDeployEnv(process.env);

const nextConfig: NextConfig = {
  devIndicators: false,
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
