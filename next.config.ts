import { assertLocalEnv } from './lib/env/local.mjs';
import type { NextConfig } from "next";

assertLocalEnv(process.env);

const nextConfig: NextConfig = {
  /* config options here */
};

export default nextConfig;
