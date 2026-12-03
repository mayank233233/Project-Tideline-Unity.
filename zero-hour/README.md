# ZERO HOUR — Babylon.js browser build (M0.3)

ZERO HOUR is a small local browser practice prototype. M0.3 replaces the hand-written raw-WebGL renderer with Babylon.js and imports an original, material-separated glTF 2.0 industrial training-bay environment.

## Requirements

- Node.js 18.20.8 or newer
- npm 10 or newer
- A browser and graphics driver that expose WebGL 1
- Internet access for the first npm install, unless the two npm packages are already cached

## Install and run

From this directory:

```sh
npm install
npm test
npm run check
npm start
```

Open `http://127.0.0.1:8080`. Babylon.js and its glTF loader are installed locally by npm and served from `node_modules`; the running game does not fetch the engine from a third-party CDN. The server exposes only the two required engine bundle paths and the public game assets.

## Controls

- `W A S D`: move relative to camera yaw
- Mouse: look up/down/left/right
- Right mouse + move: look fallback when Pointer Lock is unavailable
- Left click: activate the fictional Arc Pulse target-practice interaction
- `Esc`: release Pointer Lock / pause

The camera's vertical input sign is inverted exactly once in `InputController.applyMouseDelta()`. Pointer Lock and right-mouse fallback share the same sensitivity and pitch clamp. Input state is cleared on focus loss and tab visibility loss.

## M0.3 renderer and environment

- Renderer: Babylon.js 9.38.1, configured to create WebGL 1 only. WebGL 2 is deliberately disabled so the tested renderer path matches the legacy graphics requirement.
- Asset pipeline: Babylon.js glTF loader imports `public/assets/training-bay.gltf`, an original locally stored glTF 2.0 scene with separate material meshes.
- Environment: enclosed industrial training bay with segmented wall cladding, reinforced structural frames, overhead ducts and pipe runs, service lights, louvred ventilation, framed rolling doors, a control station, floor panel seams and safety markings, plus the existing cover layout.
- Materials: small 128×128 repeatable canvas textures for concrete, floor plating, brushed metal, painted metal, rubber, warning paint, signal panels and dark metal. These are stylised procedural materials, not scanned photo textures.
- Lighting: one hemispheric light and one directional light; no real-time shadows, SSAO, bloom, PBR post-processing, WebGPU or WebGL 2-only features.
- Performance profile: antialiasing off, fixed 0.5 internal render scale, low-cost standard materials, static imported mesh world matrices and no physics engine.

The environment is now an imported asset rather than a long list of runtime cube calls. It is still a custom low-poly game environment, not photorealistic art or CS2/Valorant-level content. Character models, animation, sound, multiplayer, server-authoritative gameplay, round progression and a production asset library are not implemented.

## M0.4 — Detailed industrial prop pack and image-based materials

M0.4 adds `public/assets/training-bay-props.gltf`, a separate glTF 2.0 prop scene with ten placements built from five reusable authored assemblies: axial ventilation/fan modules, electrical control cabinets, pressure-pump/valve skids, overhead cable trays, and rear bulkhead door drives. These models include fan blades and machined intake rings, cooling fins, inset instrument faces, tactile switches, cable glands, insulated hoses, pressure gauges, valve handwheels, cable bundles, clamp rings and fasteners. The prop meshes are not runtime cube decorations.

The prop pack embeds three PNG image maps: base colour, tangent-space normal, and metallic/roughness. Each glTF PBR material references the complete map set. The game retains these imported maps and uses conservative material response, one ambient light and one directional light. This visibility pass relocates the side-wall fans, cabinets and floor pump skids into the actual gameplay camera frustum, brightens their PBR response, and reduces the nearest target so it no longer hides the range. The existing room shell remains a separate asset.

The map images are original tiling textures created by the project asset builder; they are not scanned or photogrammetry textures. The environment remains stylised low-poly artwork, not photorealistic production art. The maps add surface response and fine variation without adding expensive real-time post-processing.

Verification checks the prop pack's five authored mesh types, ten placements, five PBR materials, three embedded image maps, modeled vertex count, camera-visible placement bounds, and successful Babylon import in CI. CI still uses SwiftShader and does not verify performance on the E5200/GMA 3100.

## M0.5 — Visible machinery and authored image-based surface maps

M0.5 builds on the M0.4 glTF prop assemblies rather than recreating them. The fan modules, electrical cabinets and pressure-pump skids have been repositioned into the normal gameplay camera frustum and away from the existing cover blockers. The fan housings are angled toward the player view; the pump skids sit at the edge of the practice lanes. The imported machinery remains a separate glTF scene.

The main environment now uses eight local, tileable 256×256 albedo image maps for concrete, floor plating, steel, painted steel, rubber, hazard paint, control panels and dark metal. These replace the runtime-generated DynamicTexture material surfaces. The imported M0.4 prop pack continues to use its embedded base-colour, tangent-space normal and metallic/roughness PNG maps.

The material conversion no longer multiplies an already-coloured image map by the original low glTF albedo factor a second time. Lighting has been raised modestly for readability without adding real-time shadows or post-processing. All images are served locally; no third-party texture CDN is used.

The browser smoke test now checks that all eight environment surface maps load in addition to the three embedded prop maps and the detailed glTF meshes. CI remains a software-rendered check and does not establish E5200/GMA 3100 performance or driver compatibility.

## M0.6 — Artist-authored industrial assets

M0.6 introduces two external artist-authored industrial models from Poly Haven: Portable Generator and Power Box 01. Both are released under CC0 1.0 Universal. Their official Blender source projects and dependencies are retained under source-assets/polyhaven; the browser uses the official glTF exports under public/assets/m06.

The runtime import is deliberately restricted to a WebGL 1-compatible material path. Base-colour maps are reduced to 512 pixels maximum; normal, occlusion and metallic/roughness maps are removed from these two runtime exports, and the PBR materials are converted to StandardMaterial instances. This reduces shader complexity but does not claim the assets are fully physically based. Their detailed geometry remains artist-authored, rather than regenerated from application code.

The current pair adds the documented source triangle count of the two models to the scene. The runtime loader measures triangles after import and rejects the pair if the total exceeds 60,000. It uses static meshes, two camera-visible placements brought inward from the side walls, with approximate collision bounds. This is an art-quality milestone, not a measured 60-FPS result.

Asset names, authors, source URLs, licence and runtime paths are stored in public/assets/m06/manifest.json. The original Blender projects are retained for future editing and retopology. CI validates both Blender file signatures, glTF dependencies, the lightweight material profile, the real browser import and the captured gameplay view.


## Verification status

The CI workflow installs the pinned npm packages, runs Node tests and opens the game in headless Chromium with SwiftShader. The browser smoke test checks WebGL 1, Babylon's reported WebGL version, glTF import, scene rendering, start/pause and uncaught browser errors.

A passing SwiftShader check is not a GMA 3100 test. Windows 8.1 browser compatibility, the installed Intel driver, actual target-PC frame rate, visual quality on the physical monitor and memory use remain unverified. Do not interpret the in-game FPS counter or CI result as a target-PC performance guarantee.

## Scope

This remains a local practice prototype, not a complete multiplayer FPS. The targets and Arc Pulse are fictional arcade elements. The old `materials.js` and `geometry.js` modules remain only for their isolated regression tests; the Babylon renderer does not use the old raw-WebGL pipeline.
