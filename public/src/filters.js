// Camera filters for calls. Everything happens on this device: the camera picture goes through a small WebGL shader
// (funny warps and colour looks), then face filters are drawn over it where Google's MediaPipe face mesh says your
// face is (bundled in vendor/mediapipe, about 10 MB, fetched the first time a filter needs it).
// To add a filter, add a line to FILTERS. Drawings use a face-sized grid: 100 is the width of the face, y points down.

// ---------- Drawing ----------
let g; // the canvas being drawn on
const TAU = Math.PI * 2, shapes = new Map();
const path = (d) => shapes.get(d) || shapes.set(d, new Path2D(d)).get(d);
const fill = (d, color) => { g.fillStyle = color; g.fill(typeof d === "string" ? path(d) : d, "evenodd"); };
const line = (d, color, w = 2) => { g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.stroke(path(d)); };
const oval = (x, y, rx, ry, color, turn = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, TAU); g.fillStyle = color; g.fill(); };
const ring = (x, y, rx, ry, color, w) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.strokeStyle = color; g.lineWidth = w; g.stroke(); };
const down = (y0, y1, ...colors) => { const k = g.createLinearGradient(0, y0, 0, y1); colors.forEach((c, i) => k.addColorStop(i / (colors.length - 1), c)); return k; };
const glow = (x, y, r, ...colors) => { const k = g.createRadialGradient(x, y, 0, x, y, r); colors.forEach((c, i) => k.addColorStop(i / (colors.length - 1), c)); return k; };
const both = (fn) => { for (const s of [-1, 1]) { g.save(); g.scale(s, 1); fn(s); g.restore(); } }; // left and right
const emoji = (e, x, y, size, turn = 0) => { g.save(); g.translate(x, y); g.rotate(turn); g.font = `${size}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(e, 0, 0); g.restore(); };
const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5; return x - Math.floor(x); }; // the same "random" number for the same i

const TOP = 10, CHIN = 152, NOSE = 4, LIP = 164, MOUTH = 14, BETWEEN = 168; // points of the face mesh
const EYES = [[33, 133], [263, 362]];
const OUTLINE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

/** A face in this picture: points in pixels, and at() to draw on the face-sized grid at one of them, turned and tilted with the face. */
export function faceOf(marks, w, h) {
  const p = (i) => [marks[i].x * w, marks[i].y * h];
  const from = (a, b) => [(marks[b].x - marks[a].x) * w, (marks[b].y - marks[a].y) * h, (marks[b].z - marks[a].z) * w];
  const across = from(234, 454), up = from(TOP, CHIN), size = Math.hypot(...across), tall = Math.hypot(...up);
  const f = {
    p, size,
    open: Math.min(1, Math.max(0, Math.hypot(...from(13, 14)) / size * 5 - .15)), // the mouth, 0 to 1
    mid: (a, b) => { const [x, y] = p(a), [X, Y] = p(b); return [(x + X) / 2, (y + Y) / 2]; },
    at(where, draw) {
      const [x, y] = typeof where === "number" ? p(where) : where;
      g.save();
      g.transform(across[0] / 100, across[1] / 100, up[0] / tall * size / 100, up[1] / tall * size / 100, x, y);
      draw();
      g.restore();
    },
    eyes: (draw) => EYES.forEach(([a, b], i) => f.at(f.mid(a, b), () => { g.scale(i ? 1 : -1, 1); draw(i); })), // drawn as the right-hand one, mirrored for the other
  };
  return f;
}
const skin = (f, color) => { g.beginPath(); OUTLINE.forEach((i) => g.lineTo(...f.p(i))); g.closePath(); g.fillStyle = color; g.fill(); };

/** A soft closed line through points of the face, `grow` times its size, with slightly uneven edges like something painted on. */
const loop = (shape, f, ids, grow, rough = 0) => {
  const pts = ids.map((i) => f.p(i)), cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const at = pts.map(([x, y], i) => { const k = grow + (rnd(i + ids[0]) - .5) * rough; return [cx + (x - cx) * k, cy + (y - cy) * k]; });
  const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  shape.moveTo(...half(at.at(-1), at[0]));
  at.forEach((p, i) => shape.quadraticCurveTo(...p, ...half(p, at[(i + 1) % at.length])));
  shape.closePath();
};

// Pieces several filters share
const snout = (f, color, shine = "rgba(255,255,255,.55)") => f.at(NOSE, () => { fill("M-13,-5 C-13,-12 13,-12 13,-5 C13,3 5,10 0,10 C-5,10 -13,3 -13,-5Z", color); oval(-4, -6, 4.5, 2, shine, -.2); });
const whiskers = (f, color) => f.at(LIP, () => both(() => { line("M22,-4 Q42,-12 60,-11 M22,1 Q44,0 63,4 M21,6 Q40,11 57,19", color, 1.5); for (const [x, y] of [[13, -3], [17, 3], [11, 4]]) oval(x, y, 1.1, 1.1, color); }));
const tongue = (f) => f.open > .08 && f.at(MOUTH, () => { const n = .35 + f.open * .65; g.scale(1, n); fill("M-13,-4 C-16,20 -13,44 0,44 C13,44 16,20 13,-4 C6,-8 -6,-8 -13,-4Z", down(-4, 44, "#d9546d", "#ff8fa3")); line("M0,0 L0,27", "rgba(150,30,60,.45)", 1.6); });
const roundEars = (f, outer, inner) => f.at(TOP, () => both(() => { oval(43, -30, 21, 21, outer); oval(43, -28, 12, 12, inner); }));
const lenses = (f, shape, rim, glass, width = 3) => {
  f.at(BETWEEN, () => line("M-8,1 Q0,-5 8,1", rim, width));
  f.eyes(() => { fill(shape, glass); line(shape, rim, width); line("M17,-3 L31,-5", rim, width); });
};
const orbit = (f, items, t, size = 20) => f.at(TOP, () => {
  items.map((e, i) => ({ e, a: t * 1.5 + i / items.length * TAU })).sort((a, b) => Math.sin(a.a) - Math.sin(b.a))
    .forEach(({ e, a }) => { g.globalAlpha = .55 + .45 * (Math.sin(a) + 1) / 2; emoji(e, Math.cos(a) * 68, -26 + Math.sin(a) * 13, size * (.8 + .25 * Math.sin(a)), Math.sin(t * 3 + a) * .25); });
});
const rising = (f, e, t, n = 9) => f.at(BETWEEN, () => { for (let i = 0; i < n; i++) { const k = (t * .35 + rnd(i)) % 1; g.globalAlpha = Math.min(1, (1 - k) * 2.2); emoji(e, (rnd(i + 40) - .5) * 150 + Math.sin(t * 2 + i) * 6, 30 - k * 135, 9 + rnd(i + 9) * 13, Math.sin(t + i) * .3); } });
const falling = (w, h, t, n, draw, speed = .16) => { for (let i = 0; i < n; i++) { const y = ((rnd(i) + t * speed * (.6 + rnd(i + 5) * .8)) % 1.1 - .05) * h; g.save(); g.translate(((rnd(i + 70) + Math.sin(t * .8 + i) * .02) % 1) * w, y); draw(i, h / 100); g.restore(); } };
const hat = (f, draw) => f.at(TOP, draw);

// ---------- The filters ----------
const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const SOCKETS = [[70, 63, 105, 66, 107, 55, 189, 244, 121, 120, 119, 118, 117, 111, 143, 156], [300, 293, 334, 296, 336, 285, 413, 464, 350, 349, 348, 347, 346, 340, 372, 383]];
const CLAY = [151, 337, 299, 333, 298, 301, 368, 447, 366, 401, 435, 367, 364, 394, 395, 369, 396, 175, 171, 140, 170, 169, 135, 138, 215, 177, 137, 227, 139, 71, 68, 104, 69, 108]; // just inside the edge of the face
const FACE = {
  spa(f) {
    const mask = new Path2D();
    loop(mask, f, CLAY, 1.06, .02); SOCKETS.forEach((s) => loop(mask, f, s, 1.17, .08)); loop(mask, f, LIPS, 1.12, .05); loop(mask, f, [195, 281, 275, 279, 358, 327, 2, 98, 129, 49, 45, 51], .94, .06);
    fill(mask, "rgba(190,208,164,.9)"); // evenodd: the eyes, nose and lips stay clear
    g.save(); g.clip(mask, "evenodd");
    f.at(NOSE, () => {
      for (let i = 0; i < 70; i++) { // smears, in every direction
        g.save(); g.translate((rnd(i) - .5) * 100, rnd(i + 200) * 112 - 60); g.rotate((rnd(i + 90) - .5) * 2.4);
        const w = 7 + rnd(i + 400) * 15;
        g.beginPath(); g.moveTo(-w, 0); g.quadraticCurveTo(0, (rnd(i + 33) - .5) * 18, w, 0);
        g.strokeStyle = i % 3 ? `rgba(228,238,204,${.07 + rnd(i) * .16})` : `rgba(118,142,112,${.06 + rnd(i) * .13})`; g.lineWidth = 1.5 + rnd(i + 7) * 7; g.lineCap = "round"; g.stroke(); g.restore();
      }
      for (let i = 0; i < 60; i++) oval((rnd(i + 500) - .5) * 100, rnd(i + 600) * 112 - 60, .5 + rnd(i) * .5, .5, "rgba(96,112,78,.35)");
    });
    g.strokeStyle = "rgba(108,130,96,.5)"; g.lineWidth = f.size * .014; g.stroke(mask); // a thicker, darker edge
    g.restore();
    f.at(127, () => { // a hibiscus tucked by the ear
      g.translate(-13, 0); g.rotate(-.25); g.scale(.86, .86);
      for (let i = 0; i < 5; i++) { g.save(); g.rotate(i * TAU / 5); fill("M0,0 C-9,-5 -13,-15 -9,-22 C-7,-25 -4,-23 -2,-26 C0,-28 3,-24 6,-25 C11,-22 12,-9 0,0Z", glow(0, 0, 27, "#a3123c", "#ee4468", "#ff8a9e")); line("M0,-3 Q-2,-12 -3,-21 M0,-3 Q2,-12 4,-20", "rgba(255,205,212,.5)", .6); g.restore(); }
      line("M0,0 Q-7,2 -15,-3", "#f7c7a0", 1.8); for (let i = 0; i < 9; i++) oval(-9 - i * .9, .8 - i * .55 + (i % 2 ? 2 : -2), 1, 1, "#ffc83d");
    });
  },
  puppy(f) {
    f.at(TOP, () => both(() => { fill("M22,-24 C36,-46 62,-44 72,-20 C82,8 82,46 68,58 C54,66 47,40 44,12 C42,-4 32,-14 22,-24Z", down(-40, 60, "#a8683c", "#6b3d20")); fill("M40,-22 C54,-30 64,-16 68,4 C71,24 68,42 62,46 C55,42 55,18 51,2 C49,-8 46,-16 40,-22Z", "rgba(60,28,12,.45)"); }));
    f.at(f.mid(...EYES[1]), () => oval(3, -4, 23, 24, "rgba(122,72,38,.42)", .3));
    f.at(LIP, () => { oval(-13, 0, 17, 12, "rgba(255,246,236,.55)", .15); oval(13, 0, 17, 12, "rgba(255,246,236,.55)", -.15); both(() => { for (const [x, y] of [[12, -3], [18, 1], [12, 4]]) oval(x, y, 1.2, 1.2, "rgba(70,40,25,.8)"); }); });
    snout(f, "#2a1a14"); tongue(f);
  },
  kitty(f) {
    f.at(TOP, () => both(() => { fill("M16,-20 C22,-46 38,-66 48,-72 C58,-54 62,-28 58,-4 C44,-14 30,-20 16,-20Z", down(-72, 0, "#4c4c57", "#2b2b33")); fill("M27,-24 C31,-42 40,-54 46,-59 C52,-44 54,-28 52,-13 C44,-19 36,-23 27,-24Z", down(-60, -12, "#ffb3c7", "#e8849f")); }));
    snout(f, "#ff8fae"); whiskers(f, "rgba(255,255,255,.95)");
  },
  bunny(f) {
    f.at(TOP, () => both(() => { fill("M10,-16 C4,-60 12,-112 28,-114 C46,-114 48,-58 38,-12 C28,-18 18,-19 10,-16Z", down(-114, -10, "#ffffff", "#e6dfe6")); fill("M19,-24 C15,-60 20,-98 28,-99 C38,-98 38,-58 32,-22 C28,-25 23,-26 19,-24Z", down(-100, -20, "#ffc4d6", "#f594b3")); }));
    f.at(NOSE, () => fill("M-9,-6 C-6,-10 6,-10 9,-6 C9,0 3,5 0,6 C-3,5 -9,0 -9,-6Z", "#ff8fae")); whiskers(f, "rgba(255,255,255,.9)");
    f.at(13, () => { fill("M-9,-2 h8.4 v13 q-4,3 -8.4,0z M.6,-2 h8.4 v13 q-4,3 -8.4,0z", "#fff"); line("M-9,-2 h8.4 v13 q-4,3 -8.4,0z M.6,-2 h8.4 v13 q-4,3 -8.4,0z", "rgba(0,0,0,.18)", .8); });
  },
  bear(f) { roundEars(f, down(-52, -8, "#9a6236", "#6d4122"), "#d9a277"); f.at(LIP, () => oval(0, -6, 27, 21, "rgba(233,196,156,.62)")); snout(f, "#33201a"); },
  panda(f) { roundEars(f, "#17171b", "#2e2e35"); f.eyes(() => { g.beginPath(); g.ellipse(2, 3, 20, 25, -.5, 0, TAU); g.ellipse(0, 0, 12.5, 6.5, 0, 0, TAU); g.fillStyle = "rgba(18,18,22,.86)"; g.fill("evenodd"); }); snout(f, "#17171b"); },
  fox(f) {
    f.at(TOP, () => both(() => { fill("M12,-18 C22,-48 44,-74 58,-80 C66,-54 68,-24 60,2 C46,-10 28,-18 12,-18Z", down(-80, 0, "#f5862e", "#d9601a")); fill("M50,-68 C56,-74 58,-78 58,-80 C62,-68 64,-58 65,-48 C60,-56 54,-62 50,-68Z", "#2b1a14"); fill("M29,-24 C35,-42 46,-54 54,-58 C58,-42 58,-26 55,-12 C47,-18 38,-23 29,-24Z", "#fff1e2"); }));
    f.at(50, () => oval(-2, 8, 19, 17, "rgba(255,247,238,.55)", .5)); f.at(280, () => oval(2, 8, 19, 17, "rgba(255,247,238,.55)", -.5)); snout(f, "#22150f"); whiskers(f, "rgba(40,24,16,.8)");
  },
  reindeer(f, t) {
    f.at(TOP, () => both(() => { line("M20,-20 C26,-46 40,-60 40,-88 M27,-44 C40,-48 52,-56 56,-70 M38,-66 C30,-74 26,-82 26,-94", "#5b3a22", 8); line("M20,-20 C26,-46 40,-60 40,-88 M27,-44 C40,-48 52,-56 56,-70 M38,-66 C30,-74 26,-82 26,-94", "#94663f", 4.5); fill("M40,-20 C52,-36 74,-36 84,-26 C76,-8 56,-2 42,-6Z", "#8a5a36"); fill("M50,-20 C58,-29 70,-30 77,-25 C70,-14 60,-10 50,-12Z", "#e8b48e"); }));
    f.at(NOSE, () => { const r = 34 + Math.sin(t * 4) * 5; oval(0, -2, r, r, glow(0, -2, r, "rgba(255,40,40,.6)", "rgba(255,40,40,0)")); oval(0, -2, 14, 13, glow(-4, -7, 19, "#ff8a7a", "#e01f26", "#a30d14")); oval(-5, -8, 4, 2.6, "rgba(255,255,255,.8)", -.5); });
  },
  santa(f) {
    f.at(17, () => { fill("M-52,-34 C-58,18 -34,66 0,76 C34,66 58,18 52,-34 C44,-14 30,-8 17,-12 C9,-4 -9,-4 -17,-12 C-30,-8 -44,-14 -52,-34Z", down(-34, 76, "#ffffff", "#dfe4ea")); for (let i = 0; i < 5; i++) line(`M${-26 + i * 13},${14 + (i % 2) * 6} q4,16 0,28`, "rgba(150,165,180,.45)", 2); });
    f.at(LIP, () => both(() => fill("M0,1 C10,-8 28,-7 40,8 C28,10 12,13 0,6Z", "#fff")));
    hat(f, () => { fill("M-50,-12 C-46,-62 -8,-92 36,-84 C60,-80 76,-58 82,-32 C70,-44 58,-46 48,-44 C52,-32 52,-20 50,-12Z", down(-90, -10, "#f0383f", "#b3131d")); line("M40,-64 C46,-56 48,-50 48,-44", "rgba(90,0,8,.4)", 2.5); oval(82, -26, 13, 13, glow(78, -31, 18, "#fff", "#e2e6ea")); fill("M-56,-20 C-30,-32 30,-32 56,-20 C62,-14 62,-2 55,2 C30,-9 -30,-9 -55,2 C-62,-2 -62,-14 -56,-20Z", down(-30, 2, "#ffffff", "#dde2e8")); });
  },
  crown(f, t) {
    hat(f, () => {
      fill("M-43,-10 L-50,-54 L-26,-32 L0,-66 L26,-32 L50,-54 L43,-10 Q0,4 -43,-10Z", down(-66, 0, "#ffe89a", "#f2b41f", "#c07d08")); line("M-43,-10 L-50,-54 L-26,-32 L0,-66 L26,-32 L50,-54 L43,-10", "rgba(255,246,200,.8)", 1.4); fill("M-43,-10 Q0,4 43,-10 L44.5,-19 Q0,-5 -44.5,-19Z", "#a86a06");
      [[0, -66, "#ff4d6d"], [-50, -54, "#4db8ff"], [50, -54, "#4db8ff"]].forEach(([x, y, c]) => oval(x, y, 5, 5, glow(x - 1.5, y - 2, 6, "#fff", c)));
      [[-26, -14, "#4db8ff"], [0, -10, "#ff4d6d"], [26, -14, "#4db8ff"]].forEach(([x, y, c]) => oval(x, y, 4.2, 3.6, c));
      for (let i = 0; i < 4; i++) { const k = (t * .7 + i * .25) % 1; g.globalAlpha = Math.sin(k * Math.PI); emoji("✨", [-38, 34, -6, 48][i], [-60, -46, -78, -22][i], 13); }
    });
  },
  flowers(f) {
    hat(f, () => { line("M-58,14 C-46,-18 -20,-26 0,-26 C20,-26 46,-18 58,14", "#3f7a3a", 5);
      const C = ["#ff8fb1", "#fff2b8", "#c79bff", "#ff6f91", "#c79bff", "#fff2b8", "#ff8fb1"];
      C.forEach((c, i) => { const a = (i - 3) / 3, x = a * 54, y = -26 + a * a * 34, r = 13.5 - Math.abs(a) * 2.5; oval(x + 11, y + 5, 8, 4, "#5b9e52", .5); oval(x - 11, y + 4, 8, 4, "#4a8a44", -.5); for (let k = 0; k < 5; k++) oval(x + Math.cos(k * TAU / 5 + i) * r * .6, y + Math.sin(k * TAU / 5 + i) * r * .6, r * .52, r * .52, c); oval(x, y, r * .36, r * .36, c === "#fff2b8" ? "#f0a81c" : "#ffe27a"); }); });
    f.at(50, () => oval(0, 4, 13, 9, glow(0, 4, 13, "rgba(255,110,140,.5)", "rgba(255,110,140,0)"))); f.at(280, () => oval(0, 4, 13, 9, glow(0, 4, 13, "rgba(255,110,140,.5)", "rgba(255,110,140,0)")));
  },
  angel(f, t) { hat(f, () => { g.translate(0, -62 + Math.sin(t * 2) * 2.5); g.save(); g.scale(1, .55); oval(0, 0, 66, 66, glow(0, 0, 66, "rgba(255,240,170,.55)", "rgba(255,240,170,0)")); g.restore(); ring(0, 0, 40, 11, "#f2bb30", 8); ring(0, -1, 40, 11, "#fff3b8", 4); }); f.at(CHIN, () => both(() => { for (let i = 0; i < 4; i++) fill(`M58,${28 - i * 3} C${82 + i * 6},${-18 - i * 20} ${116 + i * 3},${-34 - i * 14} ${124 - i * 2},${-30 - i * 16} C${122},${-6 - i * 8} ${96},${26 - i * 4} 58,${34 - i * 3}Z`, i % 2 ? "rgba(255,255,255,.95)" : "rgba(226,234,246,.95)"); })); },
  devil(f, t) { skin(f, "rgba(200,20,20,.16)"); hat(f, () => both(() => { fill("M20,-14 C20,-34 32,-54 58,-66 C52,-48 52,-28 44,-8 C36,-14 28,-16 20,-14Z", down(-66, -8, "#4a0508", "#c4151d", "#ef3b35")); line("M27,-24 q8,-1 17,5 M31,-36 q7,0 15,6", "rgba(60,0,4,.45)", 2); })); f.eyes(() => { const r = 13 + Math.sin(t * 6) * 1.5; oval(0, 0, r, r * .7, glow(0, 0, r, "rgba(255,190,40,.75)", "rgba(255,40,0,0)")); }); },
  shades(f) { f.at(BETWEEN, () => fill("M-12,-6 Q0,-10 12,-6 L10,-1 Q0,-5 -10,-1Z", "#0c0c0f")); f.eyes(() => { fill("M-15,-9 C-4,-13 14,-13 24,-10 C24,6 17,17 4,17 C-8,17 -14,6 -15,-9Z", down(-12, 17, "#050507", "#2c2c38")); fill("M-6,-8 L4,-10 L-3,10 L-9,4Z", "rgba(255,255,255,.2)"); line("M22,-7 L33,-6", "#0c0c0f", 5); }); },
  hearts(f, t) { lenses(f, "M0,18 C-20,4 -21,-13 -9,-14 C-4,-14 -1,-11 0,-7 C1,-11 4,-14 9,-14 C21,-13 20,4 0,18Z", "#ff2e63", "rgba(255,70,120,.5)", 3.4); f.eyes(() => fill("M-12,-8 q3,-4 7,-2 q-6,4 -7,10 q-3,-4 0,-8z", "rgba(255,255,255,.6)")); rising(f, "💗", t, 5); },
  nerd(f) { lenses(f, "M-16,-8 Q-16,-14 -10,-14 L11,-14 Q17,-14 17,-8 L17,7 Q17,14 10,14 L-9,14 Q-16,14 -16,7Z", "#17171b", "rgba(210,235,255,.18)", 4.4); f.at(BETWEEN, () => { g.fillStyle = "#f3f3f3"; g.fillRect(-5, -5, 10, 7); }); f.at(CHIN, () => { g.translate(0, 27); both(() => { fill("M3,0 C12,-15 28,-17 31,-13 L31,13 C28,17 12,15 3,0Z", down(-16, 16, "#e23b4e", "#9d1526")); oval(18, 0, 2, 2, "#fff"); }); oval(0, 0, 6, 7, "#c02638"); }); },
  gent(f) {
    hat(f, () => { fill("M-36,-16 L-40,-86 Q0,-98 40,-86 L36,-16 Q0,-6 -36,-16Z", down(-95, -10, "#2c2c34", "#0e0e12")); fill("M-36.7,-28 L-36,-16 Q0,-6 36,-16 L36.7,-28 Q0,-18 -36.7,-28Z", "#a51c30"); fill("M-66,-14 Q0,14 66,-14 Q62,-22 36,-19 Q0,-8 -36,-19 Q-62,-22 -66,-14Z", down(-22, 6, "#25252c", "#08080a")); line("M-30,-80 L-27,-32", "rgba(255,255,255,.13)", 5); });
    f.at(LIP, () => both(() => fill("M0,-4 C10,-11 24,-5 32,3 C38,9 47,7 46,-3 C54,9 42,18 30,14 C18,10 8,9 0,4Z", down(-10, 16, "#3b2416", "#170d07"))));
    f.at(f.mid(...EYES[1]), () => { oval(0, 0, 19, 19, "rgba(255,255,255,.12)"); ring(0, 0, 19, 19, "#e8b93c", 3); line("M17,9 C30,34 26,64 34,88", "#e8b93c", 1.3); });
  },
  pirate(f) {
    f.at(f.mid(...EYES[0]), () => { line("M-32,-13 Q0,-20 84,-42", "#111", 2.6); fill("M-17,-11 Q0,-17 17,-11 C18,6 9,17 0,17 C-9,17 -18,6 -17,-11Z", down(-15, 17, "#2b2b30", "#0a0a0c")); });
    hat(f, () => { fill("M-74,-8 C-70,-50 -34,-46 -22,-66 C-8,-78 8,-78 22,-66 C34,-46 70,-50 74,-8 C50,-26 20,-22 0,-14 C-20,-22 -50,-26 -74,-8Z", down(-76, -8, "#2a2a31", "#0b0b0e")); line("M-74,-8 C-50,-26 -20,-22 0,-14 C20,-22 50,-26 74,-8", "#e4b437", 3.6); line("M-15,-32 L15,-54 M15,-32 L-15,-54", "#f1efe6", 4.2); oval(0, -47, 9.5, 9, "#f1efe6"); fill("M-5,-41 h10 v6 h-10z", "#f1efe6"); oval(-3.6, -47, 2.4, 2.8, "#111"); oval(3.6, -47, 2.4, 2.8, "#111"); });
    f.at(LIP, () => both(() => fill("M0,-3 C10,-7 22,-2 34,8 C22,10 8,8 0,3Z", "#20130b")));
  },
  party(f, t) { hat(f, () => { g.rotate(.13); fill("M-28,-12 L4,-96 L33,-12 Q2,-2 -28,-12Z", down(-96, -8, "#ff5fa2", "#8b5cff")); g.save(); g.clip(path("M-28,-12 L4,-96 L33,-12 Q2,-2 -28,-12Z")); for (let i = 0; i < 4; i++) line(`M-40,${-10 - i * 22} L40,${-34 - i * 22}`, ["#ffe14d", "#4de0ff", "#fff", "#7dff8a"][i], 5); g.restore(); for (let i = 0; i < 9; i++) oval(4 + Math.cos(i * TAU / 9) * 6, -97 + Math.sin(i * TAU / 9) * 6, 4.4, 4.4, i % 2 ? "#ffe14d" : "#fff"); }); confetti(t, f); },
  clown(f) {
    hat(f, () => { for (const [x, y, r, c] of [[-52, 6, 20, 0], [-60, 28, 17, 1], [-46, -16, 21, 2], [-28, -30, 20, 3], [52, 6, 20, 1], [60, 28, 17, 0], [46, -16, 21, 3], [28, -30, 20, 2], [0, -37, 21, 0]]) oval(x, y, r, r, glow(x - 5, y - 7, r * 1.3, ["#ff8a5c", "#ffd84d", "#5ce1ff", "#ff7ac2"][c], ["#e2401b", "#f29f05", "#1c8fd6", "#d42a86"][c])); });
    f.eyes(() => { fill("M-3,-30 L4,-9 L-10,-9Z M-3,30 L4,10 L-10,10Z", "rgba(40,120,255,.75)"); });
    [50, 280].forEach((i) => f.at(i, () => oval(0, 6, 13, 12, "rgba(255,70,90,.5)"))); f.at(NOSE, () => { oval(0, -1, 17, 16, glow(-5, -7, 23, "#ff9b8f", "#ef1f2d", "#a50914")); oval(-6, -8, 4.4, 3, "rgba(255,255,255,.8)", -.5); });
    f.at(MOUTH, () => { g.beginPath(); g.ellipse(0, 0, 38, 19 + f.open * 14, 0, 0, TAU); g.ellipse(0, 1, 26, 8 + f.open * 14, 0, 0, TAU); g.fillStyle = "rgba(230,30,50,.72)"; g.fill("evenodd"); });
  },
  astronaut(f) { f.at(f.mid(TOP, CHIN), () => { g.translate(0, -16); fill("M-74,84 C-60,70 60,70 74,84 L100,140 L-100,140Z", down(70, 140, "#eef1f5", "#aab4c0")); oval(0, 0, 80, 92, glow(-28, -40, 150, "rgba(190,225,255,.05)", "rgba(120,180,255,.24)")); ring(0, 0, 84, 96, "#f3f5f8", 13); ring(0, 0, 90, 102, "#a9b3bf", 2.5); ring(0, 0, 77, 89, "#6f7a87", 2); line("M-62,-34 C-56,-58 -40,-74 -22,-80", "rgba(255,255,255,.75)", 7); line("M-66,-14 l1,-6", "rgba(255,255,255,.75)", 7); both((s) => { fill("M82,-14 h13 q5,0 5,5 v26 q0,5 -5,5 h-13z", s > 0 ? "#e2483d" : "#3a7bd5"); }); }); },
  alien(f, t) { skin(f, "rgba(70,220,110,.36)"); hat(f, () => both((s) => { const k = Math.sin(t * 3 + s) * 5; line(`M18,-18 Q26,-46 ${40 + k},-68`, "#3fae5c", 4.4); oval(40 + k, -72, 9, 9, glow(38 + k, -76, 13, "#e8ffd0", "#55d66f", "#1f8f43")); })); f.eyes(() => { g.rotate(-.35); oval(1, 0, 24, 15, "#08080c"); oval(9, -5, 6, 3.4, "rgba(255,255,255,.85)", -.3); oval(-9, 5, 3, 1.8, "rgba(255,255,255,.4)"); }); },
  vampire(f) { skin(f, "rgba(225,230,255,.24)"); f.eyes(() => { oval(0, 4, 19, 12, glow(0, 4, 19, "rgba(90,0,50,.42)", "rgba(90,0,50,0)")); }); f.at(13, () => both(() => fill("M7,-1 L16,-2 C15,7 13,14 10.5,18 C8.5,13 7,7 7,-1Z", down(-2, 18, "#fff", "#dfe3ee")))); f.at(17, () => { fill("M10,2 q3,9 0,14 q-4,3 -5,-2 q0,-6 5,-12z", "#b3081b"); }); f.at(CHIN, () => both(() => { fill("M6,44 C24,20 46,-2 84,-40 C92,-8 96,40 92,80 L6,80Z", down(-40, 80, "#2a1020", "#0b0509")); fill("M6,44 C24,20 46,-2 78,-32 C74,0 60,40 34,80 L6,80Z", down(-30, 80, "#c3132c", "#5d0612")); })); },
  freckles(f) { [50, 280].forEach((i, s) => f.at(i, () => { oval(0, 0, 18, 13, glow(0, 0, 18, "rgba(255,90,120,.5)", "rgba(255,90,120,0)")); for (let k = 0; k < 9; k++) oval((rnd(k + s * 20) - .5) * 30, (rnd(k + 50 + s * 20) - .5) * 15, 1.3, 1.2, "rgba(120,62,34,.7)"); fill("M0,9 C-6,4 -6,0 -3,0 C-1,0 0,1 0,2 C0,1 1,0 3,0 C6,0 6,4 0,9Z", "rgba(255,60,100,.75)"); })); f.at(5, () => { for (let k = 0; k < 5; k++) oval((k - 2) * 5, rnd(k) * 6 - 6, 1.2, 1.1, "rgba(120,62,34,.6)"); }); f.eyes(() => line("M17,-3 l7,-5 M14,-7 l5,-6 M9,-9 l3,-6", "rgba(20,12,10,.9)", 1.6)); },
  hero(f) { f.at(BETWEEN, () => { g.save(); g.translate(0, 4); const m = new Path2D("M0,-15 C18,-25 44,-22 57,-13 C55,8 40,22 22,20 C11,18 5,9 0,7 C-5,9 -11,18 -22,20 C-40,22 -55,8 -57,-13 C-44,-22 -18,-25 0,-15Z"); for (const s of [-1, 1]) { m.moveTo(s * 23 + 13.5, -4); m.ellipse(s * 23, -4, 13.5, 7.5, 0, 0, TAU); } fill(m, down(-24, 22, "#3f7bff", "#1b36b8")); g.restore(); }); hat(f, () => { fill("M0,4 L-9,-9 L9,-9Z", "#ffd23d"); }); },
  butterflies(f, t) { orbit(f, ["🦋", "🦋", "🌸", "🦋", "🌸"], t, 21); },
  love(f, t) { f.eyes(() => { const k = 1 + Math.max(0, Math.sin(t * 7)) * .16; g.scale(k, k); fill("M0,17 C-21,3 -20,-13 -9,-13 C-4,-13 -1,-10 0,-6 C1,-10 4,-13 9,-13 C20,-13 21,3 0,17Z", down(-13, 17, "#ff6b8b", "#e0123f")); oval(-8, -6, 3.6, 2.4, "rgba(255,255,255,.75)", -.6); }); rising(f, "❤️", t); },
  dizzy(f, t) { orbit(f, ["⭐", "💫", "⭐", "🐤", "⭐", "💫"], t * 1.5, 18); },
  rich(f, t) { f.eyes(() => { oval(0, 0, 16, 16, glow(-4, -6, 24, "#fff0a8", "#f2b41f", "#a86a06")); }); EYES.forEach((e) => f.at(f.mid(...e), () => { g.font = "bold 24px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#7a4a00"; g.fillText("$", 0, 1); })); rising(f, "💸", t, 7); },
  crying(f, t) { f.eyes(() => { fill("M-11,3 Q0,9 11,3 C13,30 14,58 15,84 Q3,92 -9,84 C-9,58 -11,30 -11,3Z", down(0, 90, "rgba(130,205,255,.85)", "rgba(90,180,255,.35)")); for (let i = 0; i < 4; i++) { const k = (t * 1.3 + i * .25) % 1; line(`M${-5 + i * 3.4},${8 + k * 66} v9`, "rgba(255,255,255,.7)", 2); } oval(0, 3, 12, 4, "rgba(200,235,255,.8)"); }); },
};
const MOUTHS = { // these wait for you to open your mouth
  rainbow(f, t) { f.at(MOUTH, () => { const n = f.open; g.translate(0, -2); ["#ff4d4d", "#ff9f43", "#ffe14d", "#4cd964", "#4da3ff", "#a55eea"].forEach((c, i) => { const x = -15 + i * 5, wave = Math.sin(t * 5 + i * .5) * 3; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x * 1.1 + wave, 50 * n, x * 1.7 - wave, 95 * n, x * 2 + wave, 150 * n); g.lineTo(x * 2 + 10.6 + wave, 150 * n); g.bezierCurveTo((x + 5.4) * 1.7 - wave, 95 * n, (x + 5.4) * 1.1 + wave, 50 * n, x + 5.4, 0); g.fillStyle = c; g.fill(); }); for (let i = 0; i < 5; i++) emoji("✨", (rnd(i) - .5) * 90, ((t * .8 + rnd(i + 8)) % 1) * 140 * n, 12); }); },
  fire(f, t) { f.at(MOUTH, () => { g.globalCompositeOperation = "lighter"; for (let i = 0; i < 26; i++) { const k = (t * 1.6 + i / 26) % 1, r = (6 + k * 24) * f.open; const c = k < .3 ? "255,235,140" : k < .6 ? "255,140,30" : "220,40,10"; oval((rnd(i) - .5) * 52 * k + Math.sin(t * 9 + i) * 3, k * 125 * f.open, r, r * 1.25, glow((rnd(i) - .5) * 52 * k, k * 125 * f.open, r * 1.3, `rgba(${c},${.75 * (1 - k)})`, `rgba(${c},0)`)); } }); },
  bubbles(f, t) { f.at(MOUTH, () => { for (let i = 0; i < 12; i++) { const k = (t * .4 + i / 12) % 1, x = (rnd(i) - .4) * 130 * k, y = 4 - k * (60 + rnd(i + 3) * 80), r = (4 + rnd(i + 6) * 11) * Math.min(1, k * 4); g.globalAlpha = 1 - k * k; oval(x, y, r, r, glow(x - r * .3, y - r * .4, r * 1.5, "rgba(255,255,255,.1)", "rgba(150,210,255,.35)", "rgba(255,170,240,.6)")); ring(x, y, r, r, "rgba(255,255,255,.75)", .9); oval(x - r * .4, y - r * .45, r * .22, r * .14, "#fff", -.6); } }); },
};
const confetti = (t) => falling(g.canvas.width, g.canvas.height, t, 46, (i, u) => { g.rotate(t * 3 + i); g.fillStyle = ["#ff5fa2", "#ffe14d", "#4de0ff", "#7dff8a", "#b98cff"][i % 5]; g.fillRect(-u, -u * .5 * Math.cos(t * 5 + i), u * 2, u * Math.cos(t * 5 + i)); }, .3);
const SCENE = { // drawn over the whole picture, face or not
  snow(w, h, t) { falling(w, h, t, 70, (i, u) => { const r = u * (.4 + rnd(i + 3) * 1.1); oval(0, 0, r, r, "rgba(255,255,255,.9)"); }); },
  hearts(w, h, t) { falling(w, h, -t + 1e4, 18, (i, u) => emoji(["💖", "💕", "💗"][i % 3], 0, 0, u * (5 + rnd(i) * 5), Math.sin(t + i) * .3), .13); },
  confetti: (w, h, t) => confetti(t),
};

// Warps: a list of [x, y, radius, strength (above 0 grows, below 0 shrinks), twist]
const at = (f, i, r, k, twist = 0) => [...(typeof i === "number" ? f.p(i) : i), r * f.size, k, twist];
const WARP = {
  bigeyes: (f) => EYES.map((e) => at(f, f.mid(...e), .34, .62)),
  bigmouth: (f) => [at(f, f.mid(13, 14), .56, .68)],
  tiny: (f) => [at(f, f.mid(BETWEEN, 13), .95, -1.1)],
  bighead: (f) => [at(f, f.mid(TOP, BETWEEN), 1.05, .55)],
  cheeks: (f) => [at(f, 205, .42, .55), at(f, 425, .42, .55)],
  bignose: (f) => [at(f, NOSE, .36, .68)],
  swirl: (f, t) => [at(f, NOSE, .85, 0, Math.sin(t * 1.4) * 2.6)],
  baby: (f) => [...EYES.map((e) => at(f, f.mid(...e), .36, .5)), at(f, f.mid(13, 14), .4, -.5), at(f, CHIN, .6, -.45)],
};

const LOOKS = ["none", "mono", "warm", "cool", "vintage", "neon", "dreamy", "vhs", "comic", "pixels", "thermal", "night", "mirror", "kaleido", "wavy", "disco"];
const look = (name) => ({ look: LOOKS.indexOf(name) });

/** group: which tab it's under. `mouth`: only shows with your mouth open. */
export const FILTERS = [
  ["spa", "Spa day", "🌺"], ["puppy", "Puppy", "🐶"], ["kitty", "Kitty", "🐱"], ["bunny", "Bunny", "🐰"], ["fox", "Fox", "🦊"], ["bear", "Bear", "🐻"], ["panda", "Panda", "🐼"],
  ["santa", "Santa", "🎅"], ["reindeer", "Reindeer", "🦌"], ["crown", "Royal", "👑"], ["flowers", "Flowers", "🌸"], ["butterflies", "Butterflies", "🦋"], ["freckles", "Freckles", "☺️"],
  ["angel", "Angel", "😇"], ["devil", "Devil", "😈"], ["shades", "Shades", "😎"], ["hearts", "Heart glasses", "💗"], ["nerd", "Nerd", "🤓"], ["gent", "Gentleman", "🎩"],
  ["pirate", "Pirate", "🏴‍☠️"], ["hero", "Hero", "🦸"], ["astronaut", "Astronaut", "🧑‍🚀"], ["alien", "Alien", "👽"], ["vampire", "Vampire", "🧛"], ["clown", "Clown", "🤡"],
  ["party", "Party", "🥳"], ["love", "In love", "😍"], ["rich", "Rich", "🤑"], ["dizzy", "Dizzy", "😵‍💫"],
].map(([id, name, icon]) => ({ id, name, icon, group: "Faces", draw: FACE[id], ...(id === "spa" && look("dreamy")) })).concat([
  ["bigeyes", "Big eyes", "👀"], ["bigmouth", "Big mouth", "👄"], ["bignose", "Big nose", "👃"], ["bighead", "Big brain", "🧠"], ["tiny", "Tiny face", "🤏"], ["cheeks", "Chubby cheeks", "🐹"],
  ["baby", "Baby face", "👶"], ["swirl", "Swirl", "🌀"],
].map(([id, name, icon]) => ({ id, name, icon, group: "Funny", warp: WARP[id] })), [
  { id: "crying", name: "Crying", icon: "😭", group: "Funny", draw: FACE.crying },
  { id: "rainbow", name: "Rainbow", icon: "🌈", group: "Funny", draw: MOUTHS.rainbow, mouth: true },
  { id: "fire", name: "Fire breath", icon: "🔥", group: "Funny", draw: MOUTHS.fire, mouth: true },
  { id: "bubbles", name: "Bubbles", icon: "🫧", group: "Funny", draw: MOUTHS.bubbles, mouth: true },
], [
  ["mono", "Black & white", "🖤"], ["warm", "Golden", "🌅"], ["cool", "Icy", "🧊"], ["vintage", "Vintage", "📷"], ["dreamy", "Dreamy", "☁️"], ["neon", "Neon", "💜"], ["vhs", "VHS", "📼"], ["comic", "Comic", "💥"],
  ["pixels", "Pixels", "👾"], ["thermal", "Heat vision", "🌡️"], ["night", "Night vision", "🔦"], ["disco", "Disco", "🪩"], ["mirror", "Mirror", "🪞"], ["kaleido", "Kaleidoscope", "🔮"], ["wavy", "Wavy", "🌊"],
].map(([id, name, icon]) => ({ id, name, icon, group: "Looks", ...look(id) })), [
  { id: "snow", name: "Snow", icon: "❄️", group: "Looks", scene: SCENE.snow, ...look("cool") },
  { id: "loves", name: "Hearts", icon: "💕", group: "Looks", scene: SCENE.hearts },
  { id: "confetti", name: "Confetti", icon: "🎉", group: "Looks", scene: SCENE.confetti },
]);
const needsFace = (f) => !!(f.draw || f.warp);

// ---------- The shader ----------
const VERT = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D img;uniform vec2 res;uniform float t;uniform int look;uniform vec4 w[4];uniform float tw[4];
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 px(vec2 p){return texture2D(img,clamp(p/res,vec2(.001),vec2(.999))).rgb;}
float rand(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 hsv(float h,float s,float b){return b*mix(vec3(1.),clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.),s);}
float edge(vec2 p,float s){float a=lum(px(p+vec2(s,0.)))-lum(px(p-vec2(s,0.))),b=lum(px(p+vec2(0.,s)))-lum(px(p-vec2(0.,s)));return sqrt(a*a+b*b);}
vec3 soft(vec2 p,float s){vec3 c=vec3(0.);for(int i=0;i<12;i++){float a=float(i)*2.4;c+=px(p+vec2(cos(a),sin(a))*s*sqrt(float(i)+1.)*.6);}return c/12.;}
void main(){vec2 p=v*res;float u=res.y/480.;
for(int i=0;i<4;i++){float r=w[i].z;if(r>0.){vec2 d=p-w[i].xy;float q=length(d)/r;if(q<1.){float f=(1.-q*q);f*=f;float a=tw[i]*f;d=mat2(cos(a),-sin(a),sin(a),cos(a))*d;p=w[i].xy+d*(1.-w[i].w*f);}}}
if(look==9){float s=9.*u;p=(floor(p/s)+.5)*s;}
if(look==12){p.x=res.x*.5-abs(p.x-res.x*.5);}
if(look==13){vec2 d=p-res*.5;float a=atan(d.y,d.x)+t*.12,k=6.2832/8.;a=abs(mod(a,k)-k*.5);p=res*.5+vec2(cos(a),sin(a))*length(d)*.85;}
if(look==14){p+=vec2(sin(p.y/(26.*u)+t*3.)*9.,cos(p.x/(34.*u)+t*2.3)*7.)*u;}
if(look==7){float l=floor(p.y/(3.*u));p.x+=(rand(vec2(l,floor(t*12.)))-.5)*3.*u+step(.985,rand(vec2(floor(p.y/(22.*u)),floor(t*4.))))*16.*u;}
vec3 c=px(p);float l=lum(c),vig=1.-smoothstep(.35,.95,length(v-.5)*1.25);
if(look==1){c=vec3(smoothstep(.04,.96,l));}
else if(look==2){c=pow(c,vec3(.88,.97,1.12))*vec3(1.1,1.02,.86)+vec3(.04,.02,0.);}
else if(look==3){c=mix(vec3(l),c,.82)*vec3(.88,1.,1.17)+vec3(0.,.02,.05);}
else if(look==4){c=mix(c,vec3(l)*vec3(1.12,.94,.7),.72);c=c*.86+.09;c*=.62+.38*vig;c+=(rand(p+fract(t))-.5)*.075;}
else if(look==5){float e=smoothstep(.05,.32,edge(p,1.5*u));c=mix(c*vec3(.32,.14,.5),hsv(fract(v.x*.5+v.y*.4+t*.12),.85,1.),e)+e*.12;}
else if(look==6){vec3 b=soft(p,6.*u);c=1.-(1.-c)*(1.-b*b*.72);c=mix(c,c*vec3(1.05,.97,1.06),.8);}
else if(look==7){c=vec3(px(p+vec2(2.6*u,0.)).r,c.g,px(p-vec2(2.6*u,0.)).b);c*=.9+.1*sin(p.y/u*2.1);c=mix(c,vec3(lum(c)),.18)+(rand(p+fract(t))-.5)*.1;c*=.75+.25*vig;}
else if(look==8){vec3 q=floor(soft(p,1.6*u)*5.+.5)/5.;q=mix(vec3(lum(q)),q,1.55);vec2 h=mat2(.707,-.707,.707,.707)*p/(5.*u);float dot_=length(fract(h)-.5);q*=lum(q)<.5&&dot_<(.5-lum(q))*.9?.62:1.;c=q*(1.-smoothstep(.1,.24,edge(p,1.4*u)));}
else if(look==10){c=l<.25?mix(vec3(.03,0.,.25),vec3(.45,0.,.65),l*4.):l<.5?mix(vec3(.45,0.,.65),vec3(.95,.2,.2),l*4.-1.):l<.75?mix(vec3(.95,.2,.2),vec3(1.,.75,.1),l*4.-2.):mix(vec3(1.,.75,.1),vec3(1.,1.,.9),l*4.-3.);}
else if(look==11){float n=pow(l,.75)*1.15+(rand(p+fract(t))-.5)*.16;c=vec3(.12,1.,.3)*n*(.88+.12*sin(p.y/u*2.));c*=smoothstep(.72,.42,length((v-.5)*vec2(res.x/res.y,1.)));}
else if(look==15){vec3 a=hsv(fract(t*.22+v.x*.25),.75,1.),b=hsv(fract(t*.22+.45-v.y*.3),.75,1.);c*=mix(a,b,.5+.5*sin(t*2.+v.x*4.))*1.35+.1;vec2 q=(v-.5)*vec2(res.x/res.y,1.);float an=t*.5;q=mat2(cos(an),-sin(an),sin(an),cos(an))*q;c+=smoothstep(.12,.0,length(fract(q*6.)-.5))*.42*hsv(rand(floor(q*6.)),.5,1.);}
gl_FragColor=vec4(c,1.);}`;
function shader() {
  const cv = document.createElement("canvas"), gl = cv.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error("no WebGL");
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p"); gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
  const at = Object.fromEntries(["res", "t", "look", "w", "tw"].map((n) => [n, gl.getUniformLocation(prog, n)]));
  return {
    draw(img, w, h, t, lookId, warps) {
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      const list = new Float32Array(16), twist = new Float32Array(4);
      warps.slice(0, 4).forEach((x, i) => { list.set(x.slice(0, 4), i * 4); twist[i] = x[4]; });
      gl.uniform2f(at.res, w, h); gl.uniform1f(at.t, t % 1000); gl.uniform1i(at.look, lookId);
      gl.uniform4fv(at.w, list); gl.uniform1fv(at.tw, twist);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return cv;
    },
    stop: () => gl.getExtension("WEBGL_lose_context")?.loseContext(), // iPhones allow only a few of these at once
  };
}

// ---------- Running it on the camera ----------
const DIR = new URL("vendor/mediapipe/", import.meta.url).href;
let meshLoad = null;
const loadMesh = () => (meshLoad ||= new Promise((ok, fail) => {
  const el = document.createElement("script");
  el.src = DIR + "face_mesh.js"; el.onload = ok;
  el.onerror = () => { meshLoad = null; fail(new Error("Couldn't load face filters. Check your connection.")); };
  document.head.append(el);
}));

/** Draw filters over a camera. `source()`: the track to use right now. `onFace(found)`: whether a face filter can see a face. */
export function startFilters(source, onFace) {
  const gpu = shader();
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true;
  let filter = null, mesh = null, shown = null, cur = null, busy = false, live = true, seen = null;
  const show = (img, w, h, marks) => {
    if (!filter) return;
    const t = performance.now() / 1000, faces = marks.map((m) => faceOf(m, w, h));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    g = ctx;
    g.drawImage(gpu.draw(img, w, h, t, filter.look || 0, filter.warp ? faces.flatMap((f) => filter.warp(f, t)) : []), 0, 0);
    if (filter.draw) for (const f of faces) if (!filter.mouth || f.open > .05) filter.draw(f, t);
    filter.scene?.(w, h, t);
    shown?.();
    if (needsFace(filter) && seen !== faces.length > 0) onFace(seen = faces.length > 0);
  };
  const tick = async () => {
    const track = source();
    if (track && track !== cur) { cur = track; v.srcObject = new MediaStream([track]); v.play().catch(() => {}); } // the camera was switched or restarted
    if (busy || !live || !track || !filter || v.readyState < 2 || !v.videoWidth) return;
    if (!needsFace(filter)) return show(v, v.videoWidth, v.videoHeight, []);
    busy = true;
    try { await mesh.send({ image: v }); } catch {}
    busy = false;
  };
  const timer = setInterval(tick, 40);
  const out = cv.captureStream(24).getVideoTracks()[0];
  return {
    out, stream: new MediaStream([out]),
    async use(next) {
      if (needsFace(next) && !mesh) {
        await loadMesh();
        const m = new window.FaceMesh({ locateFile: (f) => DIR + f });
        m.setOptions({ maxNumFaces: 2, minDetectionConfidence: .5, minTrackingConfidence: .5 });
        m.onResults((r) => live && show(r.image, r.image.width, r.image.height, r.multiFaceLandmarks || []));
        await m.initialize(); // fails where WebAssembly or WebGL isn't available
        mesh = m;
      }
      filter = next; seen = null; onFace(true);
      await Promise.race([new Promise((ok) => { shown = ok; }), new Promise((ok) => setTimeout(ok, 2000))]); // so the picture never goes black
    },
    stop() { live = false; clearInterval(timer); out.stop(); v.srcObject = null; mesh?.close?.().catch?.(() => {}); mesh = null; gpu.stop(); },
  };
}
