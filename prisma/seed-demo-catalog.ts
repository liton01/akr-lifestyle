/**
 * Demo catalogue for launch: women's bags (the main range), kids' clothing and smart gadgets,
 * with real product photography in prisma/demo-images and new homepage banners.
 *
 *   npm run db:seed:demo
 *
 * Safe to run more than once: categories, products (by SKU) and banners (by title) that already
 * exist are left untouched, so edits made in Admin are never overwritten. All products, prices
 * and stock levels are samples. Replace them in Admin → Products.
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { getStorage } from "../src/server/storage";
import { storageKey, type UploadFolder } from "../src/server/storage/images";

const db = new PrismaClient();
const DAY = 86_400_000;
const HOUR = 3_600_000;
const IMAGE_DIR = join(process.cwd(), "prisma", "demo-images");

async function upload(name: string, folder: UploadFolder) {
  const buffer = await readFile(join(IMAGE_DIR, `${name}.webp`));
  const { width = 1024, height = 1024 } = await sharp(buffer).metadata();
  const stored = await getStorage().put(storageKey(folder), buffer, "image/webp");
  return { url: stored.url, key: stored.key, width, height };
}

// ─────────────────────────────────────────────────────────────────────────────
// Categories and brands
// ─────────────────────────────────────────────────────────────────────────────

type SeedCategory = { name: string; slug: string; description: string; image: string; children: { name: string; slug: string; description: string; image: string }[] };

/** New top-level ranges. Negative sort orders put them first in the navigation. */
const CATEGORIES: (SeedCategory & { sortOrder: number })[] = [
  {
    name: "Women's Bags",
    slug: "womens-bags",
    description: "Handbags, shoulder bags, crossbody bags, totes and wallets in on-trend colours and finishes.",
    image: "bag-bella-top-handle",
    sortOrder: -20,
    children: [
      { name: "Handbags", slug: "handbags", description: "Structured top-handle bags and satchels for work and evenings out.", image: "bag-aria-satchel" },
      { name: "Shoulder Bags", slug: "shoulder-bags", description: "Quilted, hobo and baguette styles that sit comfortably on the shoulder.", image: "bag-luna-quilted" },
      { name: "Crossbody Bags", slug: "crossbody-bags", description: "Hands-free camera bags, saddle bags and phone pouches.", image: "bag-zara-camera" },
      { name: "Tote Bags", slug: "tote-bags", description: "Roomy totes for work, shopping and travel.", image: "bag-hana-tote" },
      { name: "Wallets & Clutches", slug: "wallets-clutches", description: "Zip wallets, card holders and evening clutches.", image: "bag-rosa-long-wallet" },
    ],
  },
  {
    name: "Kids' Clothing",
    slug: "kids-clothing",
    description: "Soft, comfortable and stylish outfits for babies, girls and boys.",
    image: "kids-tulle-party-dress",
    sortOrder: -10,
    children: [
      { name: "Baby (0–18 months)", slug: "baby-clothing", description: "Gentle organic cotton sets and rompers for little ones.", image: "kids-baby-romper-set" },
      { name: "Girls", slug: "girls-clothing", description: "Party dresses and summer dresses for girls aged 2–9.", image: "kids-gingham-dress" },
      { name: "Boys", slug: "boys-clothing", description: "Smart shirts, shorts and outfit sets for boys aged 2–9.", image: "kids-boys-denim-set" },
    ],
  },
];

const BRANDS = [
  { name: "Velora", slug: "velora", description: "Everyday handbags, crossbody bags and wallets in premium vegan leather." },
  { name: "Little Bloom", slug: "little-bloom", description: "Soft, playful clothing for babies and kids." },
];

const KIDS_SIZES = ["0–6 mo", "6–12 mo", "12–18 mo", "2–3 yrs", "4–5 yrs", "6–7 yrs", "8–9 yrs"];

// ─────────────────────────────────────────────────────────────────────────────
// Products
// ─────────────────────────────────────────────────────────────────────────────

type SeedProduct = {
  name: string;
  slug: string;
  sku: string;
  category: string;
  brand: string;
  productType: string;
  image: string;
  price: number;
  compareAtPrice?: number;
  costPrice: number;
  sale?: { price: number; startsInDays: number; endsInDays: number };
  stock?: number;
  /** Kids' sizes: one variant per size, each with its own stock. */
  sizes?: [size: string, stock: number][];
  flags?: { featured?: boolean; newArrival?: boolean; bestSeller?: boolean };
  short: string;
  description: string;
  specs: [string, string][];
  soldCount?: number;
  weightGrams?: number;
};

const PRODUCTS: SeedProduct[] = [
  // ── Handbags ───────────────────────────────────────────────────────────────
  {
    name: "Bella Top-Handle Handbag",
    slug: "bella-top-handle-handbag",
    sku: "VL-BELLA-COG",
    category: "handbags",
    brand: "velora",
    productType: "Handbag",
    image: "bag-bella-top-handle",
    price: 3450,
    compareAtPrice: 4200,
    costPrice: 1900,
    stock: 24,
    flags: { featured: true, bestSeller: true, newArrival: true },
    short: "Structured cognac handbag with a gold turn-lock and a detachable shoulder strap.",
    description:
      "Bella is the bag that goes with everything. Its structured shape, smooth cognac finish and polished gold turn-lock look polished at the office and just as good at dinner.\n\nInside, a zip pocket and two slip pockets keep your phone, keys and cards in order. Carry it by the top handle or clip on the adjustable strap to wear it on the shoulder or crossbody.",
    specs: [
      ["Material", "Premium vegan leather (PU)"],
      ["Size", "26 × 19 × 11 cm"],
      ["Strap", "Detachable, adjustable 100–120 cm"],
      ["Closure", "Flap with turn-lock"],
      ["Inside", "1 zip pocket, 2 slip pockets"],
      ["Colour", "Cognac brown"],
    ],
    soldCount: 236,
    weightGrams: 720,
  },
  {
    name: "Mila Mini Handbag",
    slug: "mila-mini-handbag",
    sku: "VL-MILA-CRM",
    category: "handbags",
    brand: "velora",
    productType: "Handbag",
    image: "bag-mila-mini",
    price: 2650,
    costPrice: 1450,
    stock: 30,
    flags: { featured: true, newArrival: true },
    short: "Boxy mini bag in cream pebbled finish with a fine gold chain strap.",
    description:
      "Small in size, big on style. Mila's boxy silhouette and soft cream pebbled finish make it the perfect partner for weddings, parties and weekend brunch.\n\nIt fits your phone, a lipstick and a card holder. Hold it by the top handle or wear it on the shoulder with the gold chain strap.",
    specs: [
      ["Material", "Pebbled vegan leather (PU)"],
      ["Size", "18 × 14 × 8 cm"],
      ["Strap", "Detachable gold chain, 110 cm"],
      ["Closure", "Flap with push-lock"],
      ["Colour", "Cream"],
    ],
    soldCount: 142,
    weightGrams: 480,
  },
  {
    name: "Aria Structured Satchel",
    slug: "aria-structured-satchel",
    sku: "VL-ARIA-BLK",
    category: "handbags",
    brand: "velora",
    productType: "Handbag",
    image: "bag-aria-satchel",
    price: 3890,
    costPrice: 2150,
    stock: 18,
    flags: { bestSeller: true },
    short: "Polished black saffiano satchel with rolled handles and a gold turn-lock.",
    description:
      "Aria brings a touch of luxury to the working week. The scratch-resistant saffiano texture keeps its shape and its shine, and the roomy main compartment holds a tablet, diary and make-up pouch.\n\nProtective metal feet, a centre zip divider and a detachable strap make it as practical as it is elegant.",
    specs: [
      ["Material", "Saffiano-texture vegan leather"],
      ["Size", "30 × 22 × 13 cm"],
      ["Strap", "Detachable, adjustable"],
      ["Inside", "Centre zip divider, 3 pockets"],
      ["Colour", "Black"],
    ],
    soldCount: 168,
    weightGrams: 850,
  },
  // ── Shoulder bags ──────────────────────────────────────────────────────────
  {
    name: "Luna Quilted Chain Shoulder Bag",
    slug: "luna-quilted-chain-shoulder-bag",
    sku: "VL-LUNA-BLK",
    category: "shoulder-bags",
    brand: "velora",
    productType: "Shoulder bag",
    image: "bag-luna-quilted",
    price: 3250,
    costPrice: 1750,
    sale: { price: 2790, startsInDays: -2, endsInDays: 21 },
    stock: 26,
    flags: { featured: true, bestSeller: true },
    short: "Diamond-quilted black shoulder bag with a gold chain-and-leather strap.",
    description:
      "A timeless quilted design that never goes out of style. Luna's soft diamond quilting, gold clasp and woven chain strap give any outfit an instant upgrade.\n\nWear the strap doubled on the shoulder or long as a crossbody. The slim interior has a zip pocket and a phone pocket.",
    specs: [
      ["Material", "Quilted vegan leather (PU)"],
      ["Size", "24 × 15 × 7 cm"],
      ["Strap", "Chain and leather, wear single or doubled"],
      ["Closure", "Flap with gold clasp"],
      ["Colour", "Black"],
    ],
    soldCount: 214,
    weightGrams: 560,
  },
  {
    name: "Sienna Slouchy Hobo Bag",
    slug: "sienna-slouchy-hobo-bag",
    sku: "VL-SIENNA-TPE",
    category: "shoulder-bags",
    brand: "velora",
    productType: "Shoulder bag",
    image: "bag-sienna-hobo",
    price: 2950,
    costPrice: 1600,
    stock: 20,
    flags: { newArrival: true },
    short: "Relaxed taupe hobo in buttery-soft finish, big enough for every day.",
    description:
      "Sienna is soft, slouchy and effortlessly cool. The buttery finish drapes naturally, and the wide strap sits comfortably on the shoulder all day.\n\nThere is plenty of room for a water bottle, umbrella and everything else your day needs, with a zip pocket to keep small things safe.",
    specs: [
      ["Material", "Soft vegan leather (PU)"],
      ["Size", "34 × 30 × 12 cm"],
      ["Strap", "Wide shoulder strap, 28 cm drop"],
      ["Closure", "Magnetic snap"],
      ["Colour", "Taupe"],
    ],
    soldCount: 74,
    weightGrams: 610,
  },
  {
    name: "Nora Croc-Effect Baguette Bag",
    slug: "nora-croc-effect-baguette-bag",
    sku: "VL-NORA-BRG",
    category: "shoulder-bags",
    brand: "velora",
    productType: "Shoulder bag",
    image: "bag-nora-baguette",
    price: 2450,
    costPrice: 1300,
    stock: 22,
    flags: { featured: true, newArrival: true },
    short: "Glossy burgundy croc-effect baguette with a short shoulder strap.",
    description:
      "The '90s baguette is back. Nora's glossy croc-effect finish and deep burgundy colour turn a simple outfit into a statement.\n\nThe short strap tucks neatly under the arm, and the zip top keeps your essentials secure.",
    specs: [
      ["Material", "Croc-embossed vegan leather"],
      ["Size", "26 × 13 × 6 cm"],
      ["Strap", "Adjustable short strap"],
      ["Closure", "Zip top"],
      ["Colour", "Burgundy"],
    ],
    soldCount: 96,
    weightGrams: 420,
  },
  // ── Crossbody bags ─────────────────────────────────────────────────────────
  {
    name: "Zara Camera Crossbody Bag",
    slug: "zara-camera-crossbody-bag",
    sku: "VL-ZARA-TAN",
    category: "crossbody-bags",
    brand: "velora",
    productType: "Crossbody bag",
    image: "bag-zara-camera",
    price: 2250,
    compareAtPrice: 2750,
    costPrice: 1200,
    stock: 35,
    flags: { featured: true, bestSeller: true },
    short: "Tan camera bag with tassel zip and a wide woven guitar strap.",
    description:
      "Zara keeps your hands free and your look on point. The compact camera-bag shape holds your phone, wallet and keys, and the wide striped guitar strap spreads the weight for all-day comfort.\n\nA front slip pocket keeps your phone within reach, and the tassel zip pull adds a playful touch.",
    specs: [
      ["Material", "Vegan leather with woven strap"],
      ["Size", "21 × 14 × 7 cm"],
      ["Strap", "Wide guitar strap, adjustable"],
      ["Closure", "Zip top with tassel"],
      ["Colour", "Tan"],
    ],
    soldCount: 258,
    weightGrams: 450,
  },
  {
    name: "Ivy Phone Crossbody Pouch",
    slug: "ivy-phone-crossbody-pouch",
    sku: "VL-IVY-SGE",
    category: "crossbody-bags",
    brand: "velora",
    productType: "Crossbody bag",
    image: "bag-ivy-phone-pouch",
    price: 1290,
    costPrice: 650,
    stock: 48,
    flags: { newArrival: true },
    short: "Slim sage phone pouch with card slots and a thin adjustable strap.",
    description:
      "Ivy is your phone, wallet and bag in one. It fits phones up to 6.9 inches, with three card slots and a cash pocket on the front.\n\nLight enough to forget you are wearing it, so it's ideal for shopping, travel and evenings out.",
    specs: [
      ["Material", "Vegan leather (PU)"],
      ["Size", "19 × 11 × 2.5 cm"],
      ["Fits", "Phones up to 6.9 inches"],
      ["Strap", "Adjustable, 120 cm"],
      ["Colour", "Sage green"],
    ],
    soldCount: 131,
    weightGrams: 210,
  },
  {
    name: "Eden Saddle Crossbody Bag",
    slug: "eden-saddle-crossbody-bag",
    sku: "VL-EDEN-BRN",
    category: "crossbody-bags",
    brand: "velora",
    productType: "Crossbody bag",
    image: "bag-eden-saddle",
    price: 2690,
    costPrice: 1450,
    stock: 16,
    short: "Half-moon saddle bag in rich chocolate brown with antique brass buckle.",
    description:
      "Inspired by classic equestrian design, Eden's curved saddle shape and antique brass buckle have a vintage charm that only gets better with time.\n\nThe flap opens to a roomy interior with a zip pocket, and the strap adjusts for shoulder or crossbody wear.",
    specs: [
      ["Material", "Vintage-finish vegan leather"],
      ["Size", "23 × 20 × 8 cm"],
      ["Strap", "Adjustable, 105–125 cm"],
      ["Closure", "Flap with buckle and magnetic snap"],
      ["Colour", "Chocolate brown"],
    ],
    soldCount: 58,
    weightGrams: 540,
  },
  // ── Totes ──────────────────────────────────────────────────────────────────
  {
    name: "Hana Leather-Look Tote with Pouch",
    slug: "hana-leather-look-tote-with-pouch",
    sku: "VL-HANA-CML",
    category: "tote-bags",
    brand: "velora",
    productType: "Tote bag",
    image: "bag-hana-tote",
    price: 3990,
    compareAtPrice: 4590,
    costPrice: 2200,
    stock: 15,
    flags: { featured: true, bestSeller: true },
    short: "Spacious camel tote with long handles and a matching zip pouch.",
    description:
      "Hana carries your whole day: laptop, notebook, water bottle and more. The long handles sit comfortably on the shoulder, and the soft camel finish goes with every outfit.\n\nA matching zip pouch keeps cosmetics or cables organised and doubles as a clutch.",
    specs: [
      ["Material", "Smooth vegan leather (PU)"],
      ["Size", "38 × 30 × 14 cm"],
      ["Fits", "Laptops up to 14 inches"],
      ["Includes", "Matching zip pouch, 22 × 14 cm"],
      ["Colour", "Camel"],
    ],
    soldCount: 187,
    weightGrams: 900,
  },
  {
    name: "Coastal Canvas Tote Bag",
    slug: "coastal-canvas-tote-bag",
    sku: "VL-COASTAL-NAT",
    category: "tote-bags",
    brand: "velora",
    productType: "Tote bag",
    image: "bag-coastal-canvas-tote",
    price: 1490,
    costPrice: 700,
    stock: 40,
    short: "Heavy cotton canvas tote with tan leather-look handles and base.",
    description:
      "Simple, sturdy and endlessly useful. Coastal is made from thick cotton canvas with a reinforced leather-look base, ready for groceries, beach days and college.\n\nAn inner zip pocket keeps your phone and keys safe.",
    specs: [
      ["Material", "Heavy cotton canvas, vegan leather trim"],
      ["Size", "40 × 34 × 14 cm"],
      ["Closure", "Open top with snap"],
      ["Care", "Spot clean"],
      ["Colour", "Natural / tan"],
    ],
    soldCount: 89,
    weightGrams: 520,
  },
  {
    name: "Vera Work Tote with Laptop Sleeve",
    slug: "vera-work-tote-with-laptop-sleeve",
    sku: "VL-VERA-BLK",
    category: "tote-bags",
    brand: "velora",
    productType: "Tote bag",
    image: "bag-vera-work-tote",
    price: 3450,
    costPrice: 1900,
    stock: 21,
    flags: { newArrival: true },
    short: "Lightweight black nylon work tote with a padded laptop sleeve.",
    description:
      "Vera is made for busy workdays. The water-resistant nylon body is light, tough and easy to wipe clean, and the padded sleeve protects laptops up to 15.6 inches.\n\nA zip top, key clip and organiser pockets keep everything in its place.",
    specs: [
      ["Material", "Water-resistant nylon, vegan leather trim"],
      ["Size", "40 × 30 × 15 cm"],
      ["Fits", "Laptops up to 15.6 inches"],
      ["Closure", "Zip top"],
      ["Colour", "Black"],
    ],
    soldCount: 63,
    weightGrams: 780,
  },
  // ── Wallets & clutches ─────────────────────────────────────────────────────
  {
    name: "Rosa Long Zip Wallet",
    slug: "rosa-long-zip-wallet",
    sku: "VL-ROSA-BLS",
    category: "wallets-clutches",
    brand: "velora",
    productType: "Wallet",
    image: "bag-rosa-long-wallet",
    price: 1190,
    costPrice: 550,
    stock: 45,
    flags: { bestSeller: true },
    short: "Blush pink zip-around wallet with 12 card slots and a coin pocket.",
    description:
      "Rosa keeps cards, cash and coins neatly organised. The zip-around design keeps everything secure, and the slim profile slips easily into any bag.\n\nInside there are 12 card slots, two note sections, a zip coin pocket and a phone-sized compartment.",
    specs: [
      ["Material", "Vegan leather (PU)"],
      ["Size", "19 × 10 × 2.5 cm"],
      ["Card slots", "12"],
      ["Closure", "Zip-around"],
      ["Colour", "Blush pink"],
    ],
    soldCount: 176,
    weightGrams: 180,
  },
  {
    name: "Slim Card Holder",
    slug: "velora-slim-card-holder",
    sku: "VL-CARD-BLK",
    category: "wallets-clutches",
    brand: "velora",
    productType: "Wallet",
    image: "bag-slim-card-holder",
    price: 690,
    costPrice: 300,
    stock: 60,
    short: "Minimal black card holder with four slots and a gold edge detail.",
    description:
      "For days when you only need the essentials. This slim card holder has four card slots and a centre pocket for folded notes, and it fits easily into a pocket or mini bag.\n\nIt also makes a great gift.",
    specs: [
      ["Material", "Saffiano-texture vegan leather"],
      ["Size", "10.5 × 7.5 cm"],
      ["Card slots", "4 plus centre pocket"],
      ["Colour", "Black with gold edge"],
    ],
    soldCount: 120,
    weightGrams: 40,
  },
  {
    name: "Celeste Pearl Evening Clutch",
    slug: "celeste-pearl-evening-clutch",
    sku: "VL-CELESTE-CHP",
    category: "wallets-clutches",
    brand: "velora",
    productType: "Clutch",
    image: "bag-celeste-clutch",
    price: 1850,
    costPrice: 950,
    stock: 14,
    flags: { featured: true, newArrival: true },
    short: "Pleated champagne satin clutch with a pearl clasp and gold chain.",
    description:
      "Celeste is made for weddings, parties and every special occasion. Soft pleated satin catches the light, and the pearl-embellished kiss-lock clasp adds a touch of glamour.\n\nCarry it as a clutch or wear it on the shoulder with the slim gold chain.",
    specs: [
      ["Material", "Satin with pearl clasp"],
      ["Size", "22 × 13 × 6 cm"],
      ["Strap", "Removable gold chain, 110 cm"],
      ["Closure", "Kiss-lock"],
      ["Colour", "Champagne gold"],
    ],
    soldCount: 82,
    weightGrams: 320,
  },
  // ── Kids' clothing ─────────────────────────────────────────────────────────
  {
    name: "Floral Tulle Party Dress",
    slug: "floral-tulle-party-dress",
    sku: "LB-TULLE-PNK",
    category: "girls-clothing",
    brand: "little-bloom",
    productType: "Dress",
    image: "kids-tulle-party-dress",
    price: 1650,
    compareAtPrice: 1990,
    costPrice: 850,
    sizes: [["2–3 yrs", 8], ["4–5 yrs", 10], ["6–7 yrs", 8], ["8–9 yrs", 5]],
    flags: { featured: true, newArrival: true, bestSeller: true },
    short: "Blush pink party dress with layered tulle skirt and 3D flower details.",
    description:
      "Every little girl will feel like a princess in this dress. A soft satin bodice with 3D flower appliqués sits above a full, layered tulle skirt that twirls beautifully.\n\nIt's fully lined in cotton for comfort, with a hidden back zip and a satin bow. Perfect for birthdays, weddings and Eid.",
    specs: [
      ["Fabric", "Satin bodice, tulle skirt, cotton lining"],
      ["Fit", "Regular, knee length"],
      ["Closure", "Hidden back zip"],
      ["Care", "Hand wash cold, do not tumble dry"],
      ["Ages", "2–9 years"],
    ],
    soldCount: 154,
    weightGrams: 300,
  },
  {
    name: "Organic Cotton Baby Romper Set",
    slug: "organic-cotton-baby-romper-set",
    sku: "LB-BABY-SGE",
    category: "baby-clothing",
    brand: "little-bloom",
    productType: "Baby set",
    image: "kids-baby-romper-set",
    price: 1190,
    costPrice: 560,
    sizes: [["0–6 mo", 12], ["6–12 mo", 14], ["12–18 mo", 9]],
    flags: { newArrival: true },
    short: "Three-piece sage set: romper, pants and knotted hat in organic cotton.",
    description:
      "Gentle on delicate skin, this three-piece set is made from soft, breathable organic cotton. The short-sleeve romper has easy snap fastenings for quick changes, with stretchy pants and a matching knotted hat.\n\nA thoughtful gift for new parents.",
    specs: [
      ["Fabric", "100% organic cotton"],
      ["Includes", "Romper, pants and hat"],
      ["Fastening", "Nickel-free snaps"],
      ["Care", "Machine wash 30°C"],
      ["Ages", "0–18 months"],
    ],
    soldCount: 97,
    weightGrams: 220,
  },
  {
    name: "Boys' Denim Shirt & Chino Shorts Set",
    slug: "boys-denim-shirt-chino-shorts-set",
    sku: "LB-DENIM-SET",
    category: "boys-clothing",
    brand: "little-bloom",
    productType: "Outfit set",
    image: "kids-boys-denim-set",
    price: 1450,
    costPrice: 720,
    sizes: [["2–3 yrs", 9], ["4–5 yrs", 11], ["6–7 yrs", 7], ["8–9 yrs", 4]],
    flags: { featured: true },
    short: "Light denim shirt with beige chino shorts and a brown belt.",
    description:
      "A smart-casual outfit for parties, family visits and days out. The soft chambray-denim shirt pairs with comfortable chino shorts with an adjustable inner waist, and the belt comes included.\n\nEverything is breathable cotton, made for warm Bangladeshi weather.",
    specs: [
      ["Fabric", "Cotton chambray shirt, cotton twill shorts"],
      ["Includes", "Shirt, shorts and belt"],
      ["Waist", "Adjustable inner elastic"],
      ["Care", "Machine wash 30°C"],
      ["Ages", "2–9 years"],
    ],
    soldCount: 71,
    weightGrams: 380,
  },
  {
    name: "Girls' Gingham Ruffle Summer Dress",
    slug: "girls-gingham-ruffle-summer-dress",
    sku: "LB-GINGHAM-YLW",
    category: "girls-clothing",
    brand: "little-bloom",
    productType: "Dress",
    image: "kids-gingham-dress",
    price: 990,
    costPrice: 450,
    sizes: [["2–3 yrs", 10], ["4–5 yrs", 12], ["6–7 yrs", 9], ["8–9 yrs", 6]],
    flags: { bestSeller: true },
    short: "Sunny yellow gingham cotton dress with ruffle sleeves and tie waist.",
    description:
      "Bright, breezy and easy to wear. This cotton gingham dress has fluttery ruffle sleeves and a tie waist for a perfect fit.\n\nIt's light and breathable for hot days, and easy to wash and wear again and again.",
    specs: [
      ["Fabric", "100% cotton"],
      ["Fit", "Regular, knee length"],
      ["Closure", "Back buttons, tie waist"],
      ["Care", "Machine wash 30°C"],
      ["Ages", "2–9 years"],
    ],
    soldCount: 118,
    weightGrams: 180,
  },
  // ── Gadgets ────────────────────────────────────────────────────────────────
  {
    name: "Voltix MagGo Magnetic Wireless Power Bank 10,000mAh",
    slug: "voltix-maggo-magnetic-wireless-power-bank",
    sku: "VX-MAGGO-10K",
    category: "power-charging",
    brand: "voltix",
    productType: "Power bank",
    image: "gadget-magnetic-powerbank",
    price: 2490,
    compareAtPrice: 2990,
    costPrice: 1350,
    stock: 32,
    flags: { featured: true, newArrival: true, bestSeller: true },
    short: "Snap-on magnetic power bank with 15W wireless and 20W USB-C charging.",
    description:
      "Snap it on and keep going. MagGo attaches magnetically to MagSafe iPhones and magnetic cases, so you can charge wirelessly while you use your phone.\n\nThe 10,000mAh battery gives about two full charges, and the USB-C port delivers 20W fast charging to any phone or earbuds.",
    specs: [
      ["Capacity", "10,000 mAh"],
      ["Wireless output", "Up to 15 W, magnetic"],
      ["USB-C", "20 W in / out (PD)"],
      ["Compatibility", "iPhone 12 and newer, magnetic cases"],
      ["Warranty", "6 months"],
    ],
    soldCount: 201,
    weightGrams: 210,
  },
  {
    name: "3-in-1 Bluetooth Selfie Stick Tripod",
    slug: "bluetooth-selfie-stick-tripod",
    sku: "VX-SELFIE-TRI",
    category: "mobile-accessories",
    brand: "voltix",
    productType: "Selfie stick",
    image: "gadget-selfie-tripod",
    price: 1290,
    costPrice: 600,
    stock: 40,
    flags: { newArrival: true },
    short: "Extendable selfie stick that turns into a tripod, with wireless remote.",
    description:
      "Capture group photos, vlogs and video calls with ease. This selfie stick extends to 100 cm, and its legs fold out into a steady tripod.\n\nThe detachable Bluetooth remote works from up to 10 metres away, and the 360° holder fits phones from 4.7 to 6.9 inches.",
    specs: [
      ["Length", "20 cm folded, 100 cm extended"],
      ["Remote", "Bluetooth, 10 m range"],
      ["Holder", "360° rotation, phones 4.7–6.9 inches"],
      ["Battery", "Replaceable CR2032 in remote"],
      ["Warranty", "3 months"],
    ],
    soldCount: 88,
    weightGrams: 190,
  },
  {
    name: "Smart Bluetooth Tracker Tag (4-Pack)",
    slug: "smart-bluetooth-tracker-tag-4-pack",
    sku: "VX-TAG-4PK",
    category: "smart-gadgets",
    brand: "voltix",
    productType: "Tracker",
    image: "gadget-tracker-tags",
    price: 1890,
    costPrice: 950,
    stock: 28,
    flags: { bestSeller: true },
    short: "Find keys, bags and wallets with your phone. Four tags in one pack.",
    description:
      "Never lose your keys again. Attach a tag to your keys, bag or wallet, then ring it from your phone, or see where you last left it on a map.\n\nEach tag has a loud built-in speaker and a replaceable battery that lasts up to a year.",
    specs: [
      ["In the box", "4 tags with key-ring loops"],
      ["Range", "Up to 60 m (open space)"],
      ["Battery", "Replaceable CR2032, up to 1 year"],
      ["Works with", "Android and iOS app"],
      ["Warranty", "6 months"],
    ],
    soldCount: 109,
    weightGrams: 80,
  },
  {
    name: "Magnetic Car Mount with Wireless Charging",
    slug: "magnetic-car-mount-wireless-charging",
    sku: "VX-CARMAG-15W",
    category: "mobile-accessories",
    brand: "voltix",
    productType: "Car mount",
    image: "gadget-car-mount",
    price: 1990,
    costPrice: 1000,
    stock: 25,
    short: "Air-vent magnetic mount that charges your phone wirelessly at 15W.",
    description:
      "Keep your phone in view and fully charged on every drive. The strong magnets hold your phone firmly on bumpy roads, and the built-in 15W wireless charger tops it up as you go.\n\nThe vent clip fits most cars and the ball joint turns 360° for the perfect angle.",
    specs: [
      ["Charging", "Up to 15 W wireless"],
      ["Mount", "Air-vent clip, 360° ball joint"],
      ["Compatibility", "MagSafe iPhones, magnetic cases"],
      ["In the box", "Mount, USB-C cable"],
      ["Warranty", "6 months"],
    ],
    soldCount: 67,
    weightGrams: 160,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Banners
// ─────────────────────────────────────────────────────────────────────────────

const HERO_SLIDES = [
  {
    image: "banner-hero-bags",
    eyebrow: "New season · Women's bags",
    title: "Carry the season in style",
    subtitle: "Handbags, shoulder bags and crossbody bags in rich, on-trend finishes, delivered across Bangladesh.",
    ctaLabel: "Shop women's bags",
    linkUrl: "/category/womens-bags",
    secondaryCtaLabel: "New arrivals",
    secondaryLinkUrl: "/shop?sort=newest",
    textTone: "LIGHT" as const,
  },
  {
    image: "banner-hero-totes",
    eyebrow: "Everyday essentials",
    title: "Totes & crossbodies for every day",
    subtitle: "Roomy totes, camera bags and phone pouches made for work, shopping and weekends.",
    ctaLabel: "Shop tote bags",
    linkUrl: "/category/tote-bags",
    secondaryCtaLabel: "Crossbody bags",
    secondaryLinkUrl: "/category/crossbody-bags",
    textTone: "DARK" as const,
  },
  {
    image: "banner-hero-kids",
    eyebrow: "Kids' collection",
    title: "Little outfits, big smiles",
    subtitle: "Party dresses, smart sets and soft baby essentials for ages 0–9.",
    ctaLabel: "Shop kids' clothing",
    linkUrl: "/category/kids-clothing",
    secondaryCtaLabel: null,
    secondaryLinkUrl: null,
    textTone: "DARK" as const,
  },
  {
    image: "banner-hero-gadgets",
    eyebrow: "Smart gadgets",
    title: "Tech that keeps up with you",
    subtitle: "Magnetic power banks, car mounts, tracker tags and mobile accessories.",
    ctaLabel: "Shop gadgets",
    linkUrl: "/category/gadgets",
    secondaryCtaLabel: "View offers",
    secondaryLinkUrl: "/offers",
    textTone: "LIGHT" as const,
  },
];

const PROMO_TILES = [
  {
    image: "banner-promo-handbags",
    title: "The Handbag Edit",
    subtitle: "Quilted, baguette and top-handle styles from ৳2,450",
    ctaLabel: "Shop the edit",
    linkUrl: "/category/womens-bags",
  },
  {
    image: "banner-promo-kids",
    title: "Kids' Party Wear",
    subtitle: "Tulle dresses and smart outfit sets for every celebration",
    ctaLabel: "Shop kids",
    linkUrl: "/category/kids-clothing",
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Seeding
// ─────────────────────────────────────────────────────────────────────────────

async function seedCategories() {
  const ids = new Map<string, string>();
  let created = 0;
  for (const root of CATEGORIES) {
    let parent = await db.category.findUnique({ where: { slug: root.slug } });
    if (!parent) {
      const image = await upload(root.image, "categories");
      parent = await db.category.create({
        data: { name: root.name, slug: root.slug, description: root.description, imageUrl: image.url, sortOrder: root.sortOrder, isActive: true },
      });
      created += 1;
    }
    ids.set(root.slug, parent.id);
    for (const [index, child] of root.children.entries()) {
      let existing = await db.category.findUnique({ where: { slug: child.slug } });
      if (!existing) {
        const image = await upload(child.image, "categories");
        existing = await db.category.create({
          data: { name: child.name, slug: child.slug, description: child.description, parentId: parent.id, imageUrl: image.url, sortOrder: index * 10, isActive: true },
        });
        created += 1;
      }
      ids.set(child.slug, existing.id);
    }
  }
  // Gadgets go into the existing Gadgets sub-categories.
  for (const slug of ["power-charging", "mobile-accessories", "smart-gadgets"]) {
    const category = await db.category.findUnique({ where: { slug }, select: { id: true } });
    if (category) ids.set(slug, category.id);
  }
  return { ids, created };
}

async function seedBrands() {
  const ids = new Map<string, string>();
  const maxSort = (await db.brand.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0;
  for (const [index, brand] of BRANDS.entries()) {
    const saved = await db.brand.upsert({ where: { slug: brand.slug }, create: { ...brand, sortOrder: maxSort + (index + 1) * 10 }, update: {} });
    ids.set(brand.slug, saved.id);
  }
  for (const slug of ["voltix", "akr-signature"]) {
    const brand = await db.brand.findUnique({ where: { slug }, select: { id: true } });
    if (brand) ids.set(slug, brand.id);
  }
  return ids;
}

async function seedKidsSizes() {
  const attribute = await db.attribute.upsert({
    where: { slug: "kids-size" },
    create: { name: "Kids Size", slug: "kids-size", displayType: "TEXT", sortOrder: 50 },
    update: {},
  });
  const values = new Map<string, string>();
  for (const [index, value] of KIDS_SIZES.entries()) {
    const saved = await db.attributeValue.upsert({
      where: { attributeId_value: { attributeId: attribute.id, value } },
      create: { attributeId: attribute.id, value, sortOrder: index * 10 },
      update: {},
    });
    values.set(value, saved.id);
  }
  return { attributeId: attribute.id, values };
}

async function seedProducts(
  categoryIds: Map<string, string>,
  brandIds: Map<string, string>,
  sizes: Awaited<ReturnType<typeof seedKidsSizes>>,
  adminId: string | null,
) {
  const now = Date.now();
  let created = 0;
  // Created in reverse so the first products in the list are the most recent (the homepage
  // "Featured" row lists the most recently updated first).
  for (const [position, p] of [...PRODUCTS.entries()].reverse()) {
    if (await db.product.findUnique({ where: { sku: p.sku }, select: { id: true } })) continue;
    const categoryId = categoryIds.get(p.category);
    const brandId = brandIds.get(p.brand);
    if (!categoryId || !brandId) throw new Error(`Missing category or brand for ${p.sku}`);

    const image = await upload(p.image, "products");
    const product = await db.product.create({
      data: {
        name: p.name,
        slug: p.slug,
        sku: p.sku,
        shortDescription: p.short,
        description: p.description,
        categoryId,
        brandId,
        productType: p.productType,
        price: p.price.toFixed(2),
        compareAtPrice: p.compareAtPrice?.toFixed(2) ?? null,
        costPrice: p.costPrice.toFixed(2),
        salePrice: p.sale?.price.toFixed(2) ?? null,
        saleStartsAt: p.sale ? new Date(now + p.sale.startsInDays * DAY) : null,
        saleEndsAt: p.sale ? new Date(now + p.sale.endsInDays * DAY) : null,
        lowStockThreshold: 5,
        weightGrams: p.weightGrams ?? null,
        status: "ACTIVE",
        isFeatured: p.flags?.featured ?? false,
        isNewArrival: p.flags?.newArrival ?? false,
        isBestSeller: p.flags?.bestSeller ?? false,
        specifications: p.specs.map(([label, value]) => ({ label, value })),
        soldCount: p.soldCount ?? 0,
        // Newest first in the order listed above, so "New arrivals" leads with the bags.
        publishedAt: new Date(now - position * HOUR),
        images: {
          create: [{ url: image.url, storageKey: image.key, alt: p.name, width: image.width, height: image.height, sortOrder: 0 }],
        },
      },
    });

    const variants = p.sizes
      ? p.sizes.map(([size, stock], index) => ({ sku: `${p.sku}-${index + 1}`, name: size, size, stock }))
      : [{ sku: p.sku, name: "Default", size: null, stock: p.stock ?? 0 }];
    for (const [index, v] of variants.entries()) {
      const valueId = v.size ? sizes.values.get(v.size) : undefined;
      if (v.size && !valueId) throw new Error(`Unknown size ${v.size}`);
      const variant = await db.productVariant.create({
        data: {
          productId: product.id,
          sku: v.sku,
          name: v.name,
          isDefault: !p.sizes,
          sortOrder: index,
          options: valueId ? { create: [{ attributeId: sizes.attributeId, attributeValueId: valueId }] } : undefined,
          inventory: { create: { quantity: v.stock } },
        },
      });
      if (v.stock > 0) {
        await db.inventoryMovement.create({
          data: {
            variantId: variant.id,
            sku: variant.sku,
            productName: product.name,
            type: "INITIAL_STOCK",
            quantityChange: v.stock,
            quantityBefore: 0,
            quantityAfter: v.stock,
            reason: "Demo catalogue",
            actorId: adminId,
            dedupeKey: `variant:${variant.id}:initial`,
          },
        });
      }
    }
    created += 1;
  }
  return created;
}

/**
 * Adds the new hero slides and promo tiles. The first time they are added, the older hero and
 * promo banners are switched off (not deleted), so they can be turned back on in Admin → Banners.
 */
async function seedBanners() {
  const added: string[] = [];
  for (const [index, slide] of HERO_SLIDES.entries()) {
    if (await db.banner.findFirst({ where: { placement: "HOME_HERO", title: slide.title } })) continue;
    const { image: name, ...data } = slide;
    const image = await upload(name, "banners");
    const banner = await db.banner.create({ data: { ...data, imageUrl: image.url, placement: "HOME_HERO", sortOrder: index * 10, isActive: true } });
    added.push(banner.id);
  }
  for (const [index, tile] of PROMO_TILES.entries()) {
    if (await db.banner.findFirst({ where: { placement: "HOME_PROMO", title: tile.title } })) continue;
    const { image: name, ...data } = tile;
    const image = await upload(name, "banners");
    const banner = await db.banner.create({ data: { ...data, imageUrl: image.url, placement: "HOME_PROMO", sortOrder: index * 10, isActive: true } });
    added.push(banner.id);
  }
  let switchedOff = 0;
  if (added.length) {
    const result = await db.banner.updateMany({
      where: { placement: { in: ["HOME_HERO", "HOME_PROMO"] }, id: { notIn: added }, isActive: true, title: { notIn: [...HERO_SLIDES, ...PROMO_TILES].map((b) => b.title) } },
      data: { isActive: false },
    });
    switchedOff = result.count;
  }
  return { added: added.length, switchedOff };
}

async function main() {
  console.log("Adding the AKR Lifestyle demo catalogue…");
  const admin = await db.user.findFirst({ where: { role: "ADMIN" }, select: { id: true } });

  const categories = await seedCategories();
  console.log(`• Categories (${categories.created} created)`);

  const brandIds = await seedBrands();
  console.log("• Brands");

  const sizes = await seedKidsSizes();
  console.log("• Kids sizes");

  const products = await seedProducts(categories.ids, brandIds, sizes, admin?.id ?? null);
  console.log(`• Products (${products} created)`);

  const banners = await seedBanners();
  console.log(`• Banners (${banners.added} created, ${banners.switchedOff} older hero/promo banners switched off)`);

  console.log("Demo catalogue ready. Storefront caches refresh within 5 minutes (or restart the dev server).");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
