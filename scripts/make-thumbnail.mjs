// Square store thumbnail: the key art in art-src/thumbnail.png (1024x1024, Codex image generation) with
// the title set in the game's own font on top.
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
</style></head><body><span style="font-family:'Black Han Sans';position:absolute;opacity:0">크로니클 매니저 CHRONICLE MANAGER 2VS2</span><canvas id="c" width="1024" height="1024"></canvas></body></html>`;
const htmlPath = join(tmpdir(), "chronicle-thumbnail.html");
writeFileSync(htmlPath, html);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 1024 });
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(async (art) => {
    await document.fonts.load("88px 'Black Han Sans'", "크로니클 매니저");
    await document.fonts.load("44px 'Black Han Sans'", "CHRONICLE MANAGER 2VS2");
    const img = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = art; });
    const c = document.getElementById("c").getContext("2d");
    c.imageSmoothingEnabled = img.width < 1024 ? false : true;
    c.drawImage(img, 0, 0, 1024, 1024);
    // A stepped dark band behind the title, in 4px pixels like the art.
    for (let row = 0; row < 22; row++) {
      c.fillStyle = `rgba(12,7,4,${Math.max(0, 0.72 - row * 0.033).toFixed(3)})`;
      c.fillRect(0, row * 12, 1024, 12);
    }
    const text = (str, size, y, fill, edge) => {
      c.font = `${size}px 'Black Han Sans'`;
      c.textAlign = "center";
      c.textBaseline = "top";
      c.fillStyle = "#120c08";
      for (const [dx, dy] of [[-edge, 0], [edge, 0], [0, -edge], [0, edge], [-edge, -edge], [edge, edge], [-edge, edge], [edge, -edge], [0, edge * 2], [edge, edge * 2], [-edge, edge * 2]]) c.fillText(str, 512 + dx, y + dy);
      c.fillStyle = fill;
      c.fillText(str, 512, y);
    };
    text("크로니클 매니저", 112, 40, "#ffe08a", 8);
    text("CHRONICLE MANAGER  ·  2 VS 2", 40, 172, "#efe0bd", 4);
  }, data("art-src/thumbnail.png", "image/png"));
  await (await page.$("#c")).screenshot({ path: join(ROOT, "docs/thumbnail.png") });
  console.log("docs/thumbnail.png");
} finally {
  await browser.close();
}
