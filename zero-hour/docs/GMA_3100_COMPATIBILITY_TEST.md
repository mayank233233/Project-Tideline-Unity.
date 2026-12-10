# GMA 3100 — WebGL 1 compatibility test

## Purpose

This is the first hardware gate for the legacy target PC:

- Pentium Dual-Core E5200, 2.50 GHz
- Intel GMA 3100
- 3 GB RAM
- Windows 8.1 x86
- 1440×900 display

The page uses the project's locally installed Babylon.js 9.38.1 bundle and explicitly disables WebGL 2. It checks WebGL 1 context creation, a minimal GLSL ES 1.00 shader compile/link/draw, a Babylon.js scene render, context loss, driver limits, and the reported renderer identity.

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
| \`legacy-intel-hardware-candidate\` | The string resembles a GMA 3100-era G31/G33 device; this is not proof by itself. |
| \`unclassified\` | The browser did not expose a recognizable renderer identity. |

The 60-second frame statistics measure one rotating box. They are a diagnostic of this page only. They do **not** pass the game's 30 FPS acceptance gate, which still requires 60 seconds of representative active gameplay on the target PC.

A CI run using SwiftShader or another software renderer can prove the page and its code work, but cannot prove the GMA 3100 works. The JSON report from the physical target PC is required for that decision.

## Next gate

- If WebGL 1 initialization or shader/draw checks fail, stop browser-renderer feature work and investigate the legacy browser/driver path.
- If the renderer identifies as software, do not treat the result as hardware acceleration.
- If WebGL 1 passes and the renderer resembles the GMA 3100, launch the actual game and collect a separate 60-second active-gameplay profile. The simple-box benchmark is not a substitute.
