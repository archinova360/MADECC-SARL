import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const INLINE_PACKAGES = ['@noble/hashes'];

const externalizePackagesPlugin = {
  name: 'externalize-packages-except-esm-only',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === 'entry-point') return null;
      // Keep relative, absolute, and Node subpath imports resolved by esbuild
      if (
        args.path.startsWith('.') ||
        args.path.startsWith('/') ||
        args.path.startsWith('node:')
      ) {
        return null;
      }
      // Inline ESM-only packages so CommonJS output works across Node 18/20/22
      if (
        INLINE_PACKAGES.some(
          (pkg) => args.path === pkg || args.path.startsWith(`${pkg}/`)
        )
      ) {
        return null;
      }
      // Keep all other bare npm dependencies external
      return { path: args.path, external: true };
    });
  },
};

const apiDir = path.resolve('api');
fs.mkdirSync(apiDir, { recursive: true });

const staleCjsEntry = path.join(apiDir, 'index.cjs');
if (fs.existsSync(staleCjsEntry)) {
  fs.unlinkSync(staleCjsEntry);
}

await esbuild.build({
  entryPoints: ['src/server/vercelHandler.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'api/_server.cjs',
  plugins: [externalizePackagesPlugin],
  footer: {
    js: `
if (module.exports && typeof module.exports.default === 'function') {
  const _vercelHandlerFn = module.exports.default;
  _vercelHandlerFn.default = _vercelHandlerFn;
  _vercelHandlerFn.config = module.exports.config;
  module.exports = _vercelHandlerFn;
}
`,
  },
  logLevel: 'info',
});

console.log('Built api/_server.cjs successfully (served via api/index.js).');
