# ZERO HOUR — M0 browser prototype backup

This folder preserves the original M0 browser prototype as an archive. It is intentionally isolated on the `zero-hour-browser-m0-backup` branch; the repository's `main` branch is unchanged.

## Contents

- `zero-hour-prototype.zip.b64` — Base64 text encoding of the complete ZIP archive.
- Archive SHA-256: `caff940d96d5589b4f02dae4cfae91259af8619fd984334f06d3f1e3b2b366e2`
- Original ZIP size: 21,033 bytes.

## Restore on Windows PowerShell

From this folder, run:

```powershell
$encoded = Get-Content .\zero-hour-prototype.zip.b64 -Raw
[IO.File]::WriteAllBytes('zero-hour-prototype.zip', [Convert]::FromBase64String($encoded))
Get-FileHash .\zero-hour-prototype.zip -Algorithm SHA256
```

The resulting SHA-256 should match the value above. Then extract the ZIP and follow its README.

## Validation performed before backup

- `npm run check` — passed JavaScript syntax checks for the server, game client and map data.
- `unzip -t zero-hour-prototype.zip` — passed archive integrity check.
- Browser rendering, live networking, performance on the target PC and dependency installation were not verified.

This is an M0 source backup, not a finished release.