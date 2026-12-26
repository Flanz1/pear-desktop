// Loaded into the app before its own code (see app.mjs).
const { app } = require('electron');

// Starting the app makes it the system's handler for its links. A test run must
// not take that over from the installed app.
app.setAsDefaultProtocolClient = () => false;

// The app also sets whether it starts at login, under the installed app's name.
// With a test profile that would switch the user's autostart off.
app.setLoginItemSettings = () => {};

// An unpackaged app opens developer tools, which slow the page down and could be
// mistaken for the app window.
app.on('web-contents-created', (_event, contents) => {
  contents.openDevTools = () => {};
});
