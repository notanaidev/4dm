# Vendored code

- `preact-htm.js` is `htm/preact/standalone.module.js` from **htm 3.1.1** (https://github.com/developit/htm), copied unchanged.
  htm, Copyright Google LLC: Apache License 2.0. Preact, bundled inside it, Copyright Jason Miller: MIT License.

Fonts in `public/fonts`: Geist (Vercel) and Bricolage Grotesque, Latin subsets from Fontsource, both under the SIL Open Font License 1.1 (license files alongside).

supabase-js 2.119.2 (MIT, Copyright Supabase) loads from jsDelivr in `index.html`, locked to its exact file with a Subresource Integrity hash.

Icons in `src/ui/icons.js` are from **Phosphor Icons** (`@phosphor-icons/core` 2.1.1, https://phosphoricons.com), MIT License, Copyright (c) 2023 Phosphor Icons. Full text in `LICENSE-phosphor.txt`.

Background blur in calls uses Google's **MediaPipe Selfie Segmentation** (`@mediapipe/selfie_segmentation` 0.1.1675465747,
https://github.com/google/mediapipe), Apache License 2.0, Copyright The MediaPipe Authors. The files in `mediapipe/` are copied
unchanged from that npm package (the SIMD WebAssembly build and the landscape model only). License text: https://www.apache.org/licenses/LICENSE-2.0
