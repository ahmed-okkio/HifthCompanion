import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { sep } from "node:path";

// One id per deployment, shared by Next and the client (query-cache buster, PRD 0016 E5).
// ponytail: commit sha, so local rebuilds of a dirty tree share an id; fine outside prod.
const buildId =
  process.env.VERCEL_DEPLOYMENT_ID ??
  process.env.VERCEL_GIT_COMMIT_SHA ??
  (() => { try { return execSync("git rev-parse HEAD").toString().trim(); } catch { return "dev"; } })();

// pnpm's shared store lives outside the project, so Turbopack has to be told it may read it.
const real = realpathSync(`${__dirname}/node_modules/next`);
const storeAt = real.indexOf(`${sep}links${sep}`);
const store = storeAt < 0 ? undefined : real.slice(0, storeAt + 6);

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Without this a lockfile further up (e.g. in the home folder) becomes the workspace root.
  turbopack: { root: __dirname },
  ...(store && { experimental: { turbopackAdditionalRoots: { pnpm: { path: store } } } }),
  generateBuildId: () => buildId,
  env: {
    NEXT_PUBLIC_BUILD_ID: buildId,
    // Defined so prod bundles constant-fold the e2e gate and drop the browser mock client.
    NEXT_PUBLIC_PLAYWRIGHT_TEST: process.env.NEXT_PUBLIC_PLAYWRIGHT_TEST ?? 'false',
  },
  // Mushaf pages never change; let browsers and the CDN keep them for good.
  async headers() {
    return [{ source: '/quran-pages/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
  images: {
    // Vercel's image optimizer returns 402 once the plan's optimization quota is
    // exhausted, which blanks every next/image (logo + Mushaf pages). Serve images
    // unoptimized so they load straight from source (Supabase storage / public/).
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'raw.githubusercontent.com',
        pathname: '/QuranHub/quran-pages-images/**',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
