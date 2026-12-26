import { chromium } from "@playwright/test"; import { generatePhotos } from "./e2e/generated-photos.ts"; import { writeFileSync, linkSync } from "node:fs";
const b = await chromium.launch(); const page = await b.newPage();
const files = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ name: `${i}.jpg`, width: 4000, height: 3000, color: `hsl(${i * 45} 50% 45%)`, topColor: `hsl(${i * 45 + 30} 60% 65%)`, noisy: true })));
for (let i = 0; i < 130; i++) i < 8 ? writeFileSync(`/tmp/pics/${i}.jpg`, files[i].buffer) : linkSync(`/tmp/pics/${i % 8}.jpg`, `/tmp/pics/${i}.jpg`);
await b.close();
