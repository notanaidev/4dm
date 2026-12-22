#!/usr/bin/env python3
"""Makes MediaPipe Face Mesh run without 'unsafe-eval' in the Content-Security-Policy.

Its WebAssembly glue builds three small functions from text (new Function). The selfie segmentation package next to it,
a newer build of the same code, writes them as ordinary functions, so those are used instead.
Run on a freshly copied face_mesh_solution_simd_wasm_bin.js: python3 scripts/patch-face-mesh.py"""
from pathlib import Path
D = Path(__file__).resolve().parent.parent / "public/src/vendor/mediapipe"
mesh, seg = D / "face_mesh_solution_simd_wasm_bin.js", (D / "selfie_segmentation_solution_simd_wasm_bin.js").read_text()

def function(src, name):
    i = src.index(f"function {name}("); k = src.index("{", i); depth = 0; quote = None; j = k
    while True:  # to the matching }, skipping text in quotes
        c = src[j]
        if quote:
            if c == "\\": j += 1
            elif c == quote: quote = None
        elif c in "\"'`": quote = c
        elif c == "{": depth += 1
        elif c == "}":
            depth -= 1
            if not depth: return src[i:j + 1]
        j += 1

s = mesh.read_text()
for name in ("createNamedFunction", "craftInvokerFunction", "__emval_get_method_caller"):
    new = function(seg, name).replace("emval_lookupTypes(", "__emval_lookupTypes(").replace("emval_addMethodCaller(", "__emval_addMethodCaller(")  # their names in this older build
    if "emval_registeredMethods" in new: new = "var emval_registeredMethods={};" + new
    s = s.replace(function(s, name), new)
assert "new Function" not in s and "new_(Function" not in s
mesh.write_text(s)
