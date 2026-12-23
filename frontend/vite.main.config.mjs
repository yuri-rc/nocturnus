import { defineConfig } from 'vite';

/**
 * Stubs out optional `x11` dependency referenced by `dbus-next` so Rollup/Vite
 * does not emit an unresolvable `require('x11')` in the packaged `asar` bundle.
 */
function ignoreOptionalX11Plugin() {
  const virtualId = '\0virtual:dbus-next-x11-stub';
  return {
    name: 'ignore-optional-x11',
    resolveId(source) {
      if (source === 'x11') return virtualId;
      return null;
    },
    load(id) {
      if (id === virtualId) return 'export default null;';
      return null;
    },
  };
}

// https://vitejs.dev/config
export default defineConfig({
  plugins: [ignoreOptionalX11Plugin()],
  resolve: {
    alias: {
      // Force dbus-next to get CommonJS jsbi (ESM build breaks JSBI.BigInt in Rollup bundle)
      jsbi: 'jsbi/dist/jsbi-cjs.js',
    },
  },
});
