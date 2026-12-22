# Vendored code

- `preact-htm.js` is `htm/preact/standalone.module.js` from **htm 3.1.1** (https://github.com/developit/htm), copied unchanged.
  htm, Copyright Google LLC: Apache License 2.0. Preact, bundled inside it, Copyright Jason Miller: MIT License.

Fonts in `public/fonts`: Onest, Latin subset from Fontsource, under the SIL Open Font License 1.1 (license file alongside).

supabase-js 2.119.2 (MIT, Copyright Supabase) loads from jsDelivr in `index.html`, locked to its exact file with a Subresource Integrity hash.

Icons in `src/ui/icons.js` are from **Phosphor Icons** (`@phosphor-icons/core` 2.1.1, https://phosphoricons.com), MIT License, Copyright (c) 2023 Phosphor Icons. Full text in `LICENSE-phosphor.txt`.

Background blur in calls uses Google's **MediaPipe Selfie Segmentation** (`@mediapipe/selfie_segmentation` 0.1.1675465747,
https://github.com/google/mediapipe), Apache License 2.0, Copyright The MediaPipe Authors. The files in `mediapipe/` are copied
unchanged from that npm package (the SIMD WebAssembly build and the landscape model only). License text: https://www.apache.org/licenses/LICENSE-2.0

Face filters in calls use Google's **MediaPipe Face Mesh** (`@mediapipe/face_mesh` 0.4.1633559619, same project, license and
copyright), also in `mediapipe/` (the SIMD build only). One file is changed: in `face_mesh_solution_simd_wasm_bin.js`, three
functions that built code from text are replaced so it runs under our Content-Security-Policy (`scripts/patch-face-mesh.py`).
The filters' artwork is 4leaf's own, drawn in `src/filters.js`.
