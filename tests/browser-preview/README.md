# Synthetic browser preview

Run `node tests/browser-preview/server.mjs`, then open
http://127.0.0.1:4187/preview. This separate loopback-only test server renders
real components with in-memory fixtures and mocked boundaries. It is not a
production route, does not load environment files and cannot save real records.
Reloading resets its data. Do not mistake synthetic outcomes or legacy matching
experiments for live database acceptance. The production feature gates remain OFF.
