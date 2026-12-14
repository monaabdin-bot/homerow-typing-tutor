/**
 * Netlify build for the hosted trial:
 *  1. build the web app (web/dist, published as static files)
 *  2. bundle the API into server/dist/netlify-fn.mjs (served by netlify/functions/api.mjs at /api/*)
 */
import { execSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

execSync('npm run build -w web', { stdio: 'inherit' });
const indexHtml = readFileSync('web/dist/index.html', 'utf8');
mkdirSync('server/dist', { recursive: true });
await build({
  entryPoints: ['server/src/netlifyFunction.ts'],
  outfile: 'server/dist/netlify-fn.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  loader: { '.sql': 'text' },
  define: { __INDEX_HTML__: JSON.stringify(indexHtml) },
  external: ['pg-native'],
  // CommonJS dependencies inside an ES module bundle need a real require()
  banner: { js: "import { createRequire as __hrCreateRequire } from 'module'; const require = __hrCreateRequire(import.meta.url);" },
  logLevel: 'info',
});
console.log('server bundle ready');
