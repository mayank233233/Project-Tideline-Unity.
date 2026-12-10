# GMA 3100 — WebGL 1 compatibility test

## Purpose

This is the first hardware gate for the legacy target PC:

- Pentium Dual-Core E5200, 2.50 GHz
- Intel GMA 3100
- 3 GB RAM
- Windows 8.1 x86
- 1440×900 display

The page uses the project's locally installed Babylon.js 9.38.1 bundle and explicitly disables WebGL 2. It checks WebGL 1 context creation, a minimal GLSL ES 1.00 shader compile/link/draw, a Babylon.js scene render, context loss, driver limits, the reported renderer identity, and the ANGLE/OpenGL backend string when exposed. The 60-second measurement window starts at the first recorded animation frame (not the button click), and its report is withheld until the samples span a complete 60 seconds. If the page is hidden during measurement, the result is marked invalid and cannot meet the target.

## Run the test

From the \`zero-hour\` directory:

\`\`\`sh
npm install
npm start
\`\`\`

Open this local URL on the target PC:

\`\`\`text
http://127.0.0.1:8080/compatibility.html
\`\`\`

Keep the browser window in the foreground. Click **START 60-SECOND TEST** and do not switch tabs or run other graphics-heavy applications during the measurement. Download the JSON report when the test ends.

## Interpret the result

| Report field | Meaning |
|---|---|
| \`webGL1.status = webgl1-unavailable\` | The browser/driver could not create the required context. |
| \`shader-pipeline-failed\` | The WebGL 1 shader could not compile or link. |
| \`draw-pipeline-failed\` | The minimal WebGL draw did not complete cleanly. |
| \`webgl1-basic-pass\` | WebGL 1 and the basic Babylon.js scene rendered. |
| \`capabilities.rendererClass = software\` | The renderer string identifies a software rasterizer. |
| \`legacy-intel-hardware-candidate\` | The reported string resembles a GMA 3100-era G31/G33 device; it is only a candidate, not proof of hardware acceleration. |
| \`rendererBackend = angle-direct3d9\` | The browser reports an ANGLE Direct3D 9 backend string. This does not independently prove hardware acceleration. |
| \`rendererBackend = software\` | A software renderer signature was detected. |
| \`unclassified\` | The browser did not expose a a recognizable renderer identity or backend. |

The 60-second frame statistics measure one rotating box. They are a diagnostic of this page only. They do **not** pass the game's 30 FPS acceptance gate, which still requires 60 seconds of representative active gameplay on the target PC.

A CI run using SwiftShader or another software renderer can prove the page and its code work, but cannot prove the GMA 3100 works. The JSON report from the physical target PC is required for that decision.

## Next gate

- If WebGL 1 initialization or shader/draw checks fail, stop browser-renderer feature work and investigate the legacy browser/driver path.
- If the renderer identifies as software, do not treat the result as hardware acceleration.
- If WebGL 1 passes and the renderer resembles the GMA 3100, launch the actual game and collect a separate 60-second active-gameplay profile. The simple-box benchmark is not a substitute.
