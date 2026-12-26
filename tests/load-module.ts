import path from 'node:path';

import { createServer } from 'vite';

type Stubs = Record<string, Record<string, unknown>>;

const root = path.resolve(import.meta.dirname, '..');
const stubStore = globalThis as { __moduleStubs?: Stubs };

/**
 * Loads a source file the way the app build does (`@/` alias, extensionless
 * imports), with the given imports replaced. Lets unit tests run code that
 * imports Electron or other app modules without starting the app.
 *
 * @param file - path relative to the repo root
 * @param stubs - import specifier, as written in the source -> its exports
 */
export const loadModule = async <T>(file: string, stubs: Stubs): Promise<T> => {
  stubStore.__moduleStubs = stubs;
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    // Packages resolved from node_modules would bypass the stubs below
    ssr: { noExternal: Object.keys(stubs) },
    resolve: { alias: { '@': path.join(root, 'src') } },
    plugins: [
      {
        name: 'module-stubs',
        enforce: 'pre',
        resolveId: {
          order: 'pre',
          handler: (id) => (id in stubs ? `\0stub:${id}` : undefined),
        },
        load(id) {
          if (!id.startsWith('\0stub:')) return;
          const name = id.slice('\0stub:'.length);
          const from = `globalThis.__moduleStubs[${JSON.stringify(name)}]`;
          return Object.keys(stubs[name])
            .map((key) =>
              key === 'default'
                ? `export default ${from}.default;`
                : `export const ${key} = ${from}.${key};`,
            )
            .join('\n');
        },
      },
    ],
  });
  try {
    return (await server.ssrLoadModule(`/${file}`)) as T;
  } finally {
    await server.close();
  }
};
