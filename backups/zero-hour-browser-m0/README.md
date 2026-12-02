# ZERO HOUR — M0 backup record

This branch is an isolated backup/design record for the browser prototype. It was created from `main`; the repository's `main` branch has not been modified.

## Files currently committed

- `TARGET-HARDWARE-AND-REALISM.md` — M0 status, target-PC constraints, performance reality and safe game-only combat scope.
- `README.md` — this manifest.

**Important:** the actual ZIP/source payload has not yet been committed to this branch. The ZIP remains available as a separate file in the current ChatGPT conversation. Do not treat this branch as a complete source-code backup until that archive or its extracted source files are added.

## Validation of the local ZIP before this branch was created

- Archive: `zero-hour-prototype.zip`
- Size: 21,033 bytes.
- SHA-256: `caff940d96d5589b4f02dae4cfae91259af8619fd984334f06d3f1e3b2b366e2`
- `npm run check` — passed JavaScript syntax checks for the server, game client and map data.
- `unzip -t` — archive integrity passed.

Browser gameplay, online multiplayer, dependency installation and target-PC performance were not verified.

## Next step

Add the source files themselves under `backups/zero-hour-browser-m0/source/` before calling this a complete GitHub source backup.