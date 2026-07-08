# TODO - Signal Stripper fixes

- [x] Fix invalid HTML in `public/index.html` (remove stray markdown code fences)
- [x] Make clicking a room in `LIVE ROOMS` immediately join it when username is present
- [x] Harden server events in `server.js` (input validation)
- [x] Prevent chat broadcasts when room/username/message is missing
- [x] Validate private messaging target and message
- [x] Keep `rooms` set from growing forever by removing empty rooms on disconnect
- [x] Add Enter-to-send behavior in `public/index.html`

