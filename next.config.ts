import { assertLocalEnv } from './lib/env/local.mjs';
import type { NextConfig } from "next";

assertLocalEnv(process.env);

const nextConfig: NextConfig = {
  devIndicators: false,
  // The dev server otherwise prints Server Action arguments, including the caller's access token.
  logging: { serverFunctions: false },
};

export default nextConfig;
