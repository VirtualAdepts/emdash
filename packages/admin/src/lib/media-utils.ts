import type { MediaItem, MediaProviderItem } from "./api/media.js";

export function providerItemToMediaItem(
	providerId: string,
	item: MediaProviderItem,
): MediaItem & { provider: string; meta?: Record<string, unknown> } {
	return {
		id: item.id,
		filename: item.filename,
		mimeType: item.mimeType,
		url: item.previewUrl || "",
		size: item.size || 0,
		width: item.width,
		height: item.height,
		alt: item.alt,
		createdAt: new Date().toISOString(),
		provider: providerId,
		meta: item.meta,
	} as MediaItem & { provider: string; meta?: Record<string, unknown> };
}

/** Matches Content-Type parameters, e.g. "; charset=binary" */
const MEDIA_TYPE_PARAMS = /;.*$/;

export interface MeasuredMediaIdentity {
	sha256: string;
	contentType: string;
	byteSize: number;
}

/**
 * Measure the identity of the bytes the media endpoint serves for an item:
 * SHA-256, byte length and served media type. Throws if the bytes cannot be read.
 */
export async function measureMediaIdentity(
	item: Pick<MediaItem, "url" | "mimeType">,
): Promise<MeasuredMediaIdentity> {
	// WebCrypto only exists in secure contexts (HTTPS or localhost)
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) throw new Error("Hashing an image requires a secure context (HTTPS)");

	const response = await fetch(item.url);
	if (!response.ok) throw new Error(`Could not read image (HTTP ${response.status})`);

	const bytes = await response.arrayBuffer();
	if (bytes.byteLength === 0) throw new Error("Image is empty");

	const digest = await subtle.digest("SHA-256", bytes);
	const servedType = response.headers.get("Content-Type") || item.mimeType;

	return {
		sha256: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(""),
		contentType: servedType.replace(MEDIA_TYPE_PARAMS, "").trim().toLowerCase(),
		byteSize: bytes.byteLength,
	};
}

export function getFileIcon(mimeType: string): string {
	if (mimeType.startsWith("video/")) return "🎬";
	if (mimeType.startsWith("audio/")) return "🎵";
	if (mimeType.includes("pdf")) return "📄";
	if (mimeType.includes("document") || mimeType.includes("word")) return "📝";
	if (mimeType.includes("spreadsheet") || mimeType.includes("excel")) return "📊";
	return "📁";
}

export function formatFileSize(bytes: number): string {
	if (bytes === 0) return "0 B";
	const k = 1024;
	const sizes = ["B", "KB", "MB", "GB"];
	const i = Math.floor(Math.log(bytes) / Math.log(k));
	return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}
