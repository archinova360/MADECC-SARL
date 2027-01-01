import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const handler = require('./_server.cjs');

export const config = {
  api: {
    bodyParser: false,
  },
};

export default function vercelEntry(req, res) {
  return handler(req, res);
}
