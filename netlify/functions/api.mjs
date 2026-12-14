// Netlify Function: serves the HomeRow API at /api/* (code bundled by scripts/build-netlify.mjs).
import { handler } from '../../server/dist/netlify-fn.mjs';

export default async (req, context) => handler(req, context);

export const config = { path: '/api/*' };
