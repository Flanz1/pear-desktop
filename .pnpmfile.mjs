// A new worktree installs in seconds instead of about a minute: node_modules
// links to packages already unpacked in the pnpm store instead of unpacking them
// again. CI and releases keep pnpm's default layout.
// pnpm-lock.yaml holds this file's checksum, so run `pnpm install` after an edit.
const isCI = !['', '0', 'false'].includes((process.env.CI ?? '').toLowerCase());

export const hooks = {
  updateConfig: (config) =>
    isCI ? config : { ...config, virtualStoreType: 'global' },
};
