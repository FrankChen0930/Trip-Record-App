import { assertLocalEnv } from './lib/env/local.mjs';
import { assertDeployEnv } from './lib/env/deploy.mjs';
import type { NextConfig } from "next";

assertLocalEnv(process.env);
if (process.env.VERCEL_ENV || process.env.APP_ENV === 'production') assertDeployEnv(process.env);

const nextConfig: NextConfig = {
  devIndicators: false,
  // The dev server otherwise prints Server Action arguments, including the caller's access token.
  logging: { serverFunctions: false },
};

export default nextConfig;
