import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// Remote image host for S3-compatible storage (e.g. https://cdn.example.com)
const remotePatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [];
if (process.env.S3_PUBLIC_URL) {
  try {
    const url = new URL(process.env.S3_PUBLIC_URL);
    remotePatterns.push({
      protocol: url.protocol.replace(":", "") as "http" | "https",
      hostname: url.hostname,
      port: url.port,
      pathname: `${url.pathname.replace(/\/$/, "")}/**`,
    });
  } catch {
    // Invalid URL is reported by env validation at runtime.
  }
}

/** Origins used by S3-compatible storage: `files` serves media, `uploads` receives signed video uploads. */
function storageOrigins() {
  if (process.env.STORAGE_PROVIDER !== "s3") return { files: "", uploads: "" };
  const origin = (value: string | undefined) => {
    try {
      return value ? new URL(value).origin : "";
    } catch {
      return "";
    }
  };
  const bucket = process.env.S3_BUCKET ?? "";
  const endpoint = origin(process.env.S3_ENDPOINT || `https://s3.${process.env.S3_REGION}.amazonaws.com`);
  const pathStyle = ["true", "1"].includes(process.env.S3_FORCE_PATH_STYLE ?? "");
  return { files: origin(process.env.S3_PUBLIC_URL), uploads: pathStyle ? endpoint : endpoint.replace("://", `://${bucket}.`) };
}

const storage = storageOrigins();

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `media-src 'self' blob: ${storage.files}`.trim(),
  `connect-src 'self' ${storage.uploads}${isProd ? "" : " ws: wss:"}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self' https://*.sslcommerz.com",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    localPatterns: [
      { pathname: "/media/**", search: "" },
      { pathname: "/images/**", search: "" },
    ],
    remotePatterns,
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
