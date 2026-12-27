/** Product video limits, shared by the admin form and the upload route. */
export const MAX_VIDEO_MB = 50;
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;

/** Formats that play in every current browser. Phone .mov files are not among them. */
export const VIDEO_EXTENSIONS = { "video/mp4": "mp4", "video/webm": "webm" } as const;
export type VideoContentType = keyof typeof VIDEO_EXTENSIONS;
