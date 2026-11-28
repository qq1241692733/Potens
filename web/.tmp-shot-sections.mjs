import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3123";
const OUT = "D:/Cache/Temp";

const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});

async function open(scheme) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/help`, { waitUntil: "load", timeout: 180000 });
  await page.waitForTimeout(2500);
  const h = await page.evaluate(() => {
    const el = [...document.querySelectorAll("div")].find(
      (e) => e.scrollHeight - e.clientHeight > 200,
    );
    return el ? el.scrollHeight : document.documentElement.scrollHeight;
  });
  await page.setViewportSize({ width: 1440, height: Math.min(h + 40, 12000) });
  await page.waitForTimeout(1200);
  return { ctx, page };
}

// 1. dark full page
{
  const { ctx, page } = await open("dark");
  await page.screenshot({ path: `${OUT}/help-dark-full.png` });
  await ctx.close();
  console.log("dark full done");
}

// 2. section crops (light)
{
  const { ctx, page } = await open("light");
  const headings = [
    ["完成基础配置", "setup"],
    ["你的第一条测试链路", "workflow"],
    ["每个菜单是做什么的", "map"],
    ["常见问题", "faq"],
  ];
  const boxes = [];
  for (const [text, slug] of headings) {
    const el = page.locator(`h2:has-text("${text}")`).first();
    const box = await el.boundingBox();
    boxes.push({ slug, y: box ? Math.max(0, box.y - 12) : null, text });
  }
  console.log(JSON.stringify(boxes));
  const total = await page.evaluate(() => {
    const el = [...document.querySelectorAll("div")].find(
      (e) => e.scrollHeight - e.clientHeight > 200,
    );
    return el ? el.scrollHeight : document.documentElement.scrollHeight;
  });
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.y == null) continue;
    const nextY = boxes[i + 1]?.y ?? total;
    const height = Math.min(nextY - b.y - 8, 2400);
    await page.screenshot({
      path: `${OUT}/help-section-${b.slug}.png`,
      clip: { x: 260, y: b.y, width: 1180, height },
    });
    console.log("crop", b.slug, "y", b.y, "h", height);
  }
  await ctx.close();
}

await browser.close();
console.log("done");
