/**
 * Demo gallery media: side views, close-ups and a short video for some of the demo products
 * created by seed-demo-catalog.ts.
 *
 *   npm run db:seed:media
 *
 * The extra photos are made from the main demo photo (turned view and close-up crops), so they are
 * placeholders: replace them with real photos and videos in Admin → Products.
 * Safe to run more than once: photos are added only to products that still have a single photo,
 * and a video only to products without one.
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { getStorage } from "../src/server/storage";
import { storageKey } from "../src/server/storage/images";

const SIZE = 1024;
/** Square crop of the 1024 × 1024 main photo. */
type Crop = { left: number; top: number; size: number; alt: string };

export const DEMO_MEDIA: { slug: string; image: string; closeUps: [Crop, Crop] }[] = [
  {
    slug: "celeste-pearl-evening-clutch",
    image: "bag-celeste-clutch",
    closeUps: [
      { left: 286, top: 80, size: 460, alt: "Pearl clasp close-up" },
      { left: 40, top: 430, size: 500, alt: "Pleated satin and chain close-up" },
    ],
  },
  {
    slug: "bella-top-handle-handbag",
    image: "bag-bella-top-handle",
    closeUps: [
      { left: 330, top: 380, size: 460, alt: "Turn-lock close-up" },
      { left: 270, top: 0, size: 500, alt: "Top handle close-up" },
    ],
  },
  {
    slug: "luna-quilted-chain-shoulder-bag",
    image: "bag-luna-quilted",
    closeUps: [
      { left: 290, top: 590, size: 420, alt: "Quilting and clasp close-up" },
      { left: 250, top: 10, size: 500, alt: "Chain strap close-up" },
    ],
  },
  {
    slug: "zara-camera-crossbody-bag",
    image: "bag-zara-camera",
    closeUps: [
      { left: 10, top: 290, size: 500, alt: "Zip and tassel close-up" },
      { left: 520, top: 120, size: 480, alt: "Striped strap close-up" },
    ],
  },
  {
    slug: "nora-croc-effect-baguette-bag",
    image: "bag-nora-baguette",
    closeUps: [
      { left: 260, top: 510, size: 480, alt: "Croc-effect texture close-up" },
      { left: 60, top: 100, size: 460, alt: "Strap buckle close-up" },
    ],
  },
  {
    slug: "mila-mini-handbag",
    image: "bag-mila-mini",
    closeUps: [
      { left: 270, top: 420, size: 460, alt: "Clasp close-up" },
      { left: 250, top: 60, size: 480, alt: "Top handle close-up" },
    ],
  },
  {
    slug: "floral-tulle-party-dress",
    image: "kids-tulle-party-dress",
    closeUps: [
      { left: 270, top: 180, size: 470, alt: "Bow and floral bodice close-up" },
      { left: 250, top: 530, size: 480, alt: "Tulle layers close-up" },
    ],
  },
  {
    slug: "voltix-maggo-magnetic-wireless-power-bank",
    image: "gadget-magnetic-powerbank",
    closeUps: [
      { left: 180, top: 10, size: 460, alt: "Magnetic alignment close-up" },
      { left: 520, top: 560, size: 460, alt: "USB-C cable close-up" },
    ],
  },
];

/** The other side: mirrored and narrowed as if turned, with the plain backdrop carried to the edges. */
async function turnedView(photo: Buffer) {
  const width = Math.round(SIZE * 0.78);
  const side = Math.floor((SIZE - width) / 2);
  const turned = await sharp(photo).resize(SIZE, SIZE).flop().resize(width, SIZE, { fit: "fill" }).toBuffer();
  return sharp(turned)
    .extend({ left: side, right: SIZE - width - side, extendWith: "copy" })
    .webp({ quality: 86 })
    .toBuffer();
}

export async function demoViews(photo: Buffer, closeUps: Crop[]) {
  const crops = closeUps.map(async ({ left, top, size, alt }) => ({
    alt,
    data: await sharp(photo).extract({ left, top, width: size, height: size }).resize(SIZE, SIZE, { kernel: "lanczos3" }).sharpen({ sigma: 0.8 }).webp({ quality: 86 }).toBuffer(),
  }));
  return [{ alt: "Side view", data: await turnedView(photo) }, ...(await Promise.all(crops))];
}

async function main() {
  const db = new PrismaClient();
  const storage = getStorage();
  let photos = 0;
  let videos = 0;
  try {
    for (const { slug, image, closeUps } of DEMO_MEDIA) {
      const product = await db.product.findUnique({ where: { slug }, select: { id: true, name: true, videoUrl: true, images: { select: { url: true, sortOrder: true } } } });
      if (!product) {
        console.log(`- ${slug}: not in this database, skipped`);
        continue;
      }
      const done: string[] = [];
      if (product.images.length === 1) {
        const views = await demoViews(await readFile(join(process.cwd(), "prisma", "demo-images", `${image}.webp`)), closeUps);
        const stored = await Promise.all(views.map(async (view) => ({ alt: view.alt, ...(await storage.put(storageKey("products"), view.data, "image/webp")) })));
        const first = product.images[0]!.sortOrder + 1;
        await db.productImage.createMany({
          data: stored.map((view, index) => ({ productId: product.id, url: view.url, storageKey: view.key, alt: `${product.name} — ${view.alt}`, width: SIZE, height: SIZE, sortOrder: first + index })),
        });
        photos += stored.length;
        done.push(`${stored.length} photos`);
      }
      if (!product.videoUrl && product.images[0]) {
        const file = await readFile(join(process.cwd(), "prisma", "demo-videos", `${image}.mp4`));
        const video = await storage.put(storageKey("products", "mp4"), file, "video/mp4");
        await db.product.update({ where: { id: product.id }, data: { videoUrl: video.url, videoStorageKey: video.key, videoPosterUrl: product.images[0].url } });
        videos += 1;
        done.push("1 video");
      }
      console.log(`- ${product.name}: ${done.length ? `added ${done.join(" and ")}` : "already has its own media, left unchanged"}`);
    }
    console.log(`Done. ${photos} photos and ${videos} videos added.`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.includes("seed-demo-media")) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
