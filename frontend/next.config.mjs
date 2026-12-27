import path from 'path'
import { fileURLToPath } from 'url'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))
const monorepoRoot = path.join(projectRoot, '..')

// The backend listens on 127.0.0.1; `localhost` can resolve to ::1 first and be refused on some systems.
const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:8000'
// React's development build needs eval; production only needs WebAssembly, for the Python interpreter.
const scriptEval = process.env.NODE_ENV === 'production' ? "'wasm-unsafe-eval'" : "'unsafe-eval'"

/** @type {import('next').NextConfig} */
const nextConfig = {
  // `next dev` would otherwise write an AGENTS.md into the source tree on every start.
  agentRules: false,
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
  },
  async redirects() {
    return [
      ...['web-development', 'mobile-development', 'ai-development', 'hosting-deployment', 'cybersecurity', 'machine-learning', 'data-science'].map(category => ({
        source: `/resources/${category}/:path*`, destination: '/resources', permanent: true,
      })),
      // The Examples gallery filters by board, which replaced the two category pages.
      { source: '/categories', destination: '/projects', permanent: true },
      { source: '/categories/:slug*', destination: '/projects', permanent: true },
      { source: '/about', destination: '/docs#open-source', permanent: true },
      { source: '/faq', destination: '/docs#questions', permanent: true },
      // Parts that were listed twice now have one page each.
      ...[
        ['components/relay-module-5v', 'arduino/relay-module-5v'],
        ['components/ds3231-rtc', 'arduino/ds3231-rtc'],
        ['components/rc522-rfid', 'arduino/rfid-rc522'],
        ['arduino/esp8266-wifi', 'esp32/esp8266-nodemcu'],
        ['arduino/ky-026-flame-digital', 'arduino/flame-sensor-module'],
      ].map(([from, to]) => ({ source: `/resources/${from}`, destination: `/resources/${to}`, permanent: true })),
    ]
  },
  async rewrites() {
    return [
      { source: '/api/workbench/:path*', destination: `${backendUrl}/api/workbench/:path*` },
      { source: '/api/studio/:path*', destination: `${backendUrl}/api/studio/:path*` },
      { source: '/api/projects/:path*', destination: `${backendUrl}/api/projects/:path*` },
      { source: '/api/agent/info', destination: `${backendUrl}/api/agent/info` },
      { source: '/api/agent/models', destination: `${backendUrl}/api/agent/models` },
      { source: '/api/agent/test', destination: `${backendUrl}/api/agent/test` },
      { source: '/api/agent/client-results/:id', destination: `${backendUrl}/api/agent/client-results/:id` },
      { source: '/api/agent', destination: `${backendUrl}/api/agent` },
      { source: '/api/compile/:path*', destination: `${backendUrl}/api/compile/:path*` },
      { source: '/api/health', destination: `${backendUrl}/api/health` },
    ]
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: [],
    formats: ['image/avif', 'image/webp'],
    unoptimized: false,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
    // The default 30 s cuts off a first compile (which can take two minutes) and a model that thinks for long.
    proxyTimeout: 180_000,
  },
  async headers() {
    return [
      {
        // The editor's files carry a content hash in their names (editor.api-CalNCsUg.js), so a changed file gets a
        // new URL and the old one can be kept for good. Without this every visit revalidates dozens of files.
        source: '/monaco/vs/:file(.*-[A-Za-z0-9_-]{8}\\.(?:js|css|wasm|ttf))',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline' ${scriptEval}`,
              "worker-src 'self' blob:",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https: blob:",
              "font-src 'self' data:",
              // 3D board models are embedded from Sketchfab only after the visitor asks to load one.
              "frame-src https://sketchfab.com",
              // AI providers are called by the backend, never by the page.
              "connect-src 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}

export default nextConfig
