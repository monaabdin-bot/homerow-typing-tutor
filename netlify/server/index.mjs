// Netlify Server entry: starts the HomeRow API (bundled by scripts/build-netlify.mjs).
import { start } from '../../server/dist/netlify.mjs';

export const config = { path: '/api/*' };

await start();
