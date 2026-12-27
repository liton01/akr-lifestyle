import { describe, expect, it } from "vitest";
import { MAX_VIDEO_BYTES } from "@/lib/video";
import { productInputSchema } from "@/lib/validation/catalog";
import { createVideoUpload, isVideoKey, sniffVideo } from "@/server/storage/videos";

describe("product video uploads", () => {
  it("recognises MP4 and WebM by content, not by name", () => {
    expect(sniffVideo(Buffer.from("\0\0\0\x20ftypisom", "latin1"))).toBe("video/mp4");
    expect(sniffVideo(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]))).toBe("video/webm");
    expect(sniffVideo(Buffer.from("<html><script>"))).toBeNull();
    expect(sniffVideo(Buffer.alloc(0))).toBeNull();
  });

  it("only accepts keys it could have issued", () => {
    expect(isVideoKey("products/2026/12/abc123.mp4")).toBe(true);
    expect(isVideoKey("products/2026/12/abc123.webp")).toBe(false);
    expect(isVideoKey("branding/2026/12/abc123.mp4")).toBe(false);
    expect(isVideoKey("products/2026/12/../../x.mp4")).toBe(false);
  });

  it("rejects other formats, empty files and files over the limit", async () => {
    await expect(createVideoUpload("video/quicktime", 1000)).rejects.toThrow(/MP4 or WebM/);
    await expect(createVideoUpload("video/mp4", 0)).rejects.toThrow(/empty/);
    await expect(createVideoUpload("video/mp4", Number.NaN)).rejects.toThrow(/empty/);
    await expect(createVideoUpload("video/mp4", MAX_VIDEO_BYTES + 1)).rejects.toThrow(/smaller/);
  });
});

describe("product video validation", () => {
  const product = { name: "Test Bag", sku: "tb-1", description: "A bag", categoryId: "cat", price: "1000", lowStockThreshold: "5", status: "ACTIVE" };

  it("is optional and refuses unsafe links", () => {
    expect(productInputSchema.parse(product).video).toBeNull();
    expect(productInputSchema.parse({ ...product, video: { url: "/media/products/2026/12/a.mp4", storageKey: "products/2026/12/a.mp4" } }).video).toMatchObject({ posterUrl: null });
    expect(productInputSchema.safeParse({ ...product, video: { url: "" } }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...product, video: { url: "javascript:alert(1)" } }).success).toBe(false);
  });
});
