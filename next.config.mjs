// Safety headers sent with every page. They stop the app being shown inside another site, stop browsers guessing
// file types, limit what a page may load, and keep the address of private pages from leaking to other sites.
const csp = [
  "default-src 'self'",
  "img-src 'self' data: blob: https:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"),
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // These packages must be loaded by Node at runtime, not bundled.
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'nodemailer', 'bcryptjs', 'exceljs', 'sharp', '@vladmandic/face-api', '@tensorflow/tfjs', '@tensorflow/tfjs-backend-wasm'],
  // The face finder reads its model file and the tfjs wasm files from disk at run time; make sure the host ships them with the pages that need them.
  outputFileTracingIncludes: {
    '/reception/[slug]': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/documents/[id]/desk': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/documents/[id]/mark': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/admin/events/[slug]/documents': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/portal/[slug]': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/portal/[slug]/[tab]': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
    '/portal': ['./lib/models/**', './node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm'],
  },

  // Spreadsheet imports are uploaded through server actions (files up to 5 MB).
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  poweredByHeader: false,
  // Lets a phone on the same Wi-Fi (or an HTTPS tunnel such as cloudflared) use the dev server. Only affects `npm run dev`.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*', '*.trycloudflare.com'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
      // An ID document may be shown inside our own pages (hotel reception's pop-up shows a PDF in a frame). Other sites still cannot frame it.
      {
        source: '/documents/:id',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'") },
        ],
      },
    ];
  },
};

export default nextConfig;
