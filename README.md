# Consecration

A private notes app for meditation and prayer. It installs to the iPhone Home Screen and works offline.

Notes are kept only on the device. This repository holds the app's code and never any notes.

Plain HTML, CSS and JavaScript, with no build step. Change `VERSION` in `sw.js` with every release.

To run it: `python3 -m http.server`, then open http://localhost:8000. To test it: `node tests/today.test.js` (needs Playwright).
