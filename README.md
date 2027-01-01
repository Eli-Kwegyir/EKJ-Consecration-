# Consecration

**Open the app:** https://eli-kwegyir.github.io/EKJ-Consecration-/

On iPhone: open the link in Safari, tap Share, then Add to Home Screen.

A private notes app for meditation and prayer. It installs to the iPhone Home Screen and works offline.

Notes are kept only on the device. This repository holds the app's code and never any notes. A backup is one readable HTML file, saved and restored from the All days screen.

Plain HTML, CSS and JavaScript, with no build step. Change `VERSION` in `sw.js` with every release.

To run it: `python3 -m http.server`, then open http://localhost:8000. To test it: `node tests/today.test.js` (needs Playwright).
