// Square store thumbnail: the key art in art-src/thumbnail.png (1024x1024, Codex image generation),
// cropped in on the clash, with a big gold title, the Korean name on a ribbon and a blue-vs-red 2 VS 2
// badge, all set in the game's own font so the thumbnail still reads at store-grid size (~200px).
//
//   node scripts/make-thumbnail.mjs  ->  docs/thumbnail.png (1024x1024)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const data = (path, type) => `data:${type};base64,${readFileSync(join(ROOT, path)).toString("base64")}`;

// The title font is the game's own (Black Han Sans, from @fontsource), loaded from node_modules.
const fontCss = pathToFileURL(join(ROOT, "node_modules/@fontsource/black-han-sans/index.css")).href;
const html = `<!doctype html><html><head><link rel="stylesheet" href="${fontCss}"><style>
html, body { margin: 0; background: #000; }
canvas { display: block; }
</style></head><body><span style="font-family:'Black Han Sans';position:absolute;opacity:0">크로니클 매니저 CHRONICLES MANAGER 2VS2</span><canvas id="c" width="1024" height="1024"></canvas></body></html>`;
const htmlPath = join(tmpdir(), "chronicle-thumbnail.html");
writeFileSync(htmlPath, html);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 1024 });
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(async (art) => {
    await document.fonts.load("180px 'Black Han Sans'", "CHRONICLES MANAGER 2VS");
    await document.fonts.load("48px 'Black Han Sans'", "크로니클 매니저 2:2 실시간 대전");
    const img = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = art; });
    const c = document.getElementById("c").getContext("2d");
    // The art, closer in on the clash and a little brighter, so the champions read at store-grid size.
    c.filter = "saturate(1.35) contrast(1.12) brightness(1.1)";
    c.drawImage(img, 70, 150, 884, 884, 0, 0, 1024, 1024);
    c.filter = "none";
    // Team colours bleed in from the sides: blue on the left, red on the right.
    const side = (x0, x1, rgb) => {
      const g = c.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, `rgba(${rgb},0.42)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), 1024);
    };
    side(0, 300, "40,110,255");
    side(1024, 724, "255,40,40");
    // Dark at the top for the title and at the bottom for the 2 VS 2 badge.
    const band = (y0, y1, a) => {
      const g = c.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, `rgba(10,5,3,${a})`);
      g.addColorStop(1, "rgba(10,5,3,0)");
      c.fillStyle = g;
      c.fillRect(0, Math.min(y0, y1), 1024, Math.abs(y1 - y0));
    };
    band(0, 470, 0.9);
    band(1024, 780, 0.85);
    // Big outlined title text with a gold face, fitted to a width.
    const title = (str, size, y, maxW, faces, edge, x = 512) => {
      c.font = `${size}px 'Black Han Sans'`;
      const w = c.measureText(str).width;
      const k = Math.min(1, maxW / w);
      c.save();
      c.translate(x, y);
      c.scale(k, 1);
      c.textAlign = "center";
      c.textBaseline = "top";
      c.lineJoin = "round";
      c.fillStyle = "rgba(0,0,0,0.75)";
      c.fillText(str, 0, edge * 1.6);
      c.strokeStyle = "#140a05";
      c.lineWidth = edge * 2;
      c.strokeText(str, 0, 0);
      const g = c.createLinearGradient(0, size * 0.1, 0, size * 0.95);
      faces.forEach(([at, col]) => g.addColorStop(at, col));
      c.fillStyle = g;
      c.fillText(str, 0, 0);
      c.restore();
    };
    const GOLD = [[0, "#fff6c4"], [0.45, "#ffd24a"], [0.55, "#f0a21c"], [1, "#b8620c"]];
    title("CHRONICLES", 168, 34, 960, GOLD, 12);
    title("MANAGER", 208, 196, 900, GOLD, 14);
    // Korean name on a red ribbon under the title.
    c.font = "50px 'Black Han Sans'";
    const kr = "크로니클 매니저";
    const kw = c.measureText(kr).width + 70;
    c.fillStyle = "#140a05";
    c.fillRect(512 - kw / 2 - 6, 420 - 6, kw + 12, 76);
    c.fillStyle = "#b3201c";
    c.fillRect(512 - kw / 2, 420, kw, 64);
    c.fillStyle = "#e0453a";
    c.fillRect(512 - kw / 2, 420, kw, 8);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#fff2d6";
    c.fillText(kr, 512, 455);
    // 2 VS 2: blue team number, VS, red team number.
    const BLUE = [[0, "#d8ecff"], [0.5, "#5fb0ff"], [1, "#1a4fd0"]];
    const RED = [[0, "#ffe0d8"], [0.5, "#ff6a55"], [1, "#c01818"]];
    title("2", 200, 800, 300, BLUE, 14, 300);
    title("VS", 150, 830, 300, GOLD, 12, 512);
    title("2", 200, 800, 300, RED, 14, 724);
  }, data("art-src/thumbnail.png", "image/png"));
  await (await page.$("#c")).screenshot({ path: join(ROOT, "docs/thumbnail.png") });
  console.log("docs/thumbnail.png");
} finally {
  await browser.close();
}
