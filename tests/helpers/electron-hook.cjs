// Loaded into the app before its own code (see app.mjs).
const { app } = require('electron');

// Starting the app makes it the system's handler for its links. A test run must
// not take that over from the installed app.
app.setAsDefaultProtocolClient = () => false;

// An unpackaged app opens developer tools, which slow the page down and could be
// mistaken for the app window.
app.on('web-contents-created', (_event, contents) => {
  contents.openDevTools = () => {};
});
