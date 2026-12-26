# Checking a plugin in the real app

`helpers/app.mjs` starts the built app with a throwaway profile, so it never touches your own settings or login. Build first (`pnpm build`), then run one test file. If you installed with `--ignore-scripts`, run `pnpm install-electron` once as well.

```bash
pnpm exec playwright test tests/ambient-mode.test.js
```

For a new check, copy that file, or use the helper in a script of your own:

```js
import { launchApp } from './helpers/app.mjs';

const { page, logs, close, play, next, player, togglePlugin } = await launchApp({
  plugins: { visualizer: { enabled: true } },
});
try {
  await play(); // returns once a song plays and the plugins are attached
  await next(); // the same, for the next song
  await player('pauseVideo'); // any method of the page's player
  await togglePlugin('Visualizer'); // by its name in the Plugins menu
  console.log(logs); // console output and errors of the page and the main process
} finally {
  await close();
}
```

- By default the app shows `helpers/player.html`, a small offline stand-in for the music page with a real 30-second clip. There are no ads, no consent form and no network. If your plugin needs an element or player method it doesn't have, add it there.
- `launchApp({ online: true })` opens the real page. Use it for one last check of anything that depends on how that page behaves: it replaces the timer functions, for example. Ads there can take minutes.
- Wait for what you need (`play`, `next`, `expect.poll`, `page.waitForFunction`) instead of sleeping for a fixed time.
