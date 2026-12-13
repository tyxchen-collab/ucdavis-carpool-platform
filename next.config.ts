import type { NextConfig } from 'next';
const config: NextConfig = {
  distDir: process.env.DAVIS_INTEGRATION_MODE === 'true' ? '.next-integration' : '.next',
  // Confirmation token hashes are bearer credentials, including in local development.
  logging: { incomingRequests: { ignore: [/\/auth\/confirm(?:[/?]|$)/] } },
};
export default config;
