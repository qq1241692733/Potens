import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3123";
const OUT = "D:/Cache/Temp";
const scheme = process.argv[2] === "dark" ? "dark" : "light";
const name = `help-${scheme}`;

const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
  colorScheme: scheme,
});
const page = await ctx.newPage();
await page.goto(`${BASE}/help`, { waitUntil: "load", timeout: 180000 });
await page.waitForTimeout(2500);

// The app shell scrolls an inner container, not the document, so `fullPage`
// would only capture the viewport. Find the real scroller and grow the window
// to fit it instead.
const info = await page.evaluate(() => {
  const all = [...document.querySelectorAll("div,main,section")];
  const scrollers = all
    .filter((el) => el.scrollHeight - el.clientHeight > 200)
    .map((el) => ({
      cls: el.className?.toString().slice(0, 80),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
  return { doc: document.documentElement.scrollHeight, scrollers };
});
console.log(JSON.stringify(info, null, 2));

const tallest = Math.max(
  1000,
  ...info.scrollers.map((s) => s.scrollHeight),
  info.doc,
);
console.log(name, "target height", tallest);

await page.setViewportSize({ width: 1440, height: Math.min(tallest + 40, 12000) });
await page.waitForTimeout(1200);

await page.screenshot({ path: `${OUT}/${name}-full.png` });
await page.setViewportSize({ width: 1440, height: 1000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/${name}-top.png` });
await browser.close();
console.log("done", name);
