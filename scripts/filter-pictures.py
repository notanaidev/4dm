"""Redraws public/filters.webp: a small picture of every call filter, in the order of FILTERS, ten to a row.
Run it after adding a filter, with `npm start` going: python3 scripts/filter-pictures.py (needs playwright, Pillow and Chrome)."""
import asyncio, base64, io, pathlib
from PIL import Image
from playwright.async_api import async_playwright
HERE = pathlib.Path(__file__).parent
CELL, ROW = 112, 10
DRAW = """async ([shut, open]) => {
  const { FILTERS, startFilters } = await import('/src/filters.js'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pic = async (d) => { const i = new Image(); i.src = d; await i.decode(); return i; };
  const faces = [await pic(shut), await pic(open)], cam = document.createElement('canvas'); cam.width = 640; cam.height = 480;
  const c = cam.getContext('2d'); let face = 0; const beat = setInterval(() => c.drawImage(faces[face], 0, 0), 40);
  const fx = startFilters(() => track, () => {}), track = cam.captureStream(25).getVideoTracks()[0];
  const v = document.createElement('video'); v.muted = true; v.srcObject = fx.stream; const out = [];
  for (const f of FILTERS) {
    face = f.mouth ? 1 : 0; await fx.use(f); v.play().catch(() => {}); await wait(f.id === FILTERS[0].id ? 6000 : 1500); console.log(f.id);
    const o = document.createElement('canvas'); o.width = o.height = 224;
    const [x, y, s] = f.group === 'Looks' ? [100, 20, 440] : [110, 0, 420];
    o.getContext('2d').drawImage(v, x, y, s, s, 0, 0, 224, 224); out.push(o.toDataURL('image/png'));
  }
  clearInterval(beat); fx.stop(); return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome", args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await b.new_page(viewport={"width": 640, "height": 480})
        await pg.goto((HERE / "face.html").as_uri())
        shot = lambda png: "data:image/png;base64," + base64.b64encode(png).decode()
        shut = shot(await pg.screenshot()); await pg.evaluate("mouth(1)"); wide = shot(await pg.screenshot())
        pg.on("console", lambda m: print(m.text[:150], flush=True))
        await pg.goto("http://localhost:8788/CREDITS.none")
        pics = [Image.open(io.BytesIO(base64.b64decode(d.split(",")[1]))).convert("RGB") for d in await pg.evaluate(DRAW, [shut, wide])]
        await b.close()
    sheet = Image.new("RGB", (ROW * CELL, -(-len(pics) // ROW) * CELL))
    for i, im in enumerate(pics): sheet.paste(im.resize((CELL, CELL), Image.LANCZOS), (i % ROW * CELL, i // ROW * CELL))
    sheet.save(HERE.parent / "public/filters.webp", quality=82, method=6); print(len(pics), sheet.size)
asyncio.run(main())
