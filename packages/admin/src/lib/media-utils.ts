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

/**
 * Ceiling on a file we will download to measure: the CMS's own upload limit
 * (MAX_UPLOAD_SIZE in core), so nothing the CMS accepted is refused here. Any stricter
 * limit is the consumer's policy to enforce, not this editor's.
 */
const MAX_MEASURE_BYTES = 50 * 1024 * 1024;
/** Give up if no response headers or body bytes arrive for this long */
const STALL_MS = 15_000;
/** Give up if the whole measurement takes longer than this */
const TOTAL_MS = 120_000;

export interface MeasuredMediaIdentity {
	sha256: string;
	contentType: string;
	byteSize: number;
}

export interface MeasureMediaOptions {
	/** Aborts the request and the body read; the result then rejects with the signal's reason */
	signal?: AbortSignal;
	stallMs?: number;
	totalMs?: number;
	maxBytes?: number;
}

const tooLarge = () => new Error("Image is too large to verify");

async function readBounded(
	response: Response,
	maxBytes: number,
	onProgress: () => void,
): Promise<Uint8Array<ArrayBuffer>> {
	if (!response.body) throw new Error("Image response has no readable body");

	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) throw tooLarge();
		chunks.push(value);
		onProgress();
	}

	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

/**
 * Measure the identity of the bytes the media endpoint serves for an item:
 * SHA-256, byte length and served media type. Throws if the bytes cannot be read.
 *
 * The request and body read are bounded (stall and overall deadlines, byte ceiling) and
 * cancelled by `options.signal`; on every failure path the request is aborted so the
 * connection and any buffered body are released.
 */
export async function measureMediaIdentity(
	item: Pick<MediaItem, "url">,
	options: MeasureMediaOptions = {},
): Promise<MeasuredMediaIdentity> {
	const { signal, stallMs = STALL_MS, totalMs = TOTAL_MS, maxBytes = MAX_MEASURE_BYTES } = options;

	// WebCrypto only exists in secure contexts (HTTPS or localhost)
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) throw new Error("Hashing an image requires a secure context (HTTPS)");
	signal?.throwIfAborted();

	// One controller carries the caller's signal and our own deadlines, so whichever fires
	// cancels both the request and the body read.
	const controller = new AbortController();
	const forwardAbort = () => controller.abort(signal?.reason);
	signal?.addEventListener("abort", forwardAbort, { once: true });
	let stallTimer: ReturnType<typeof setTimeout> | undefined;
	const armStall = () => {
		clearTimeout(stallTimer);
		stallTimer = setTimeout(() => controller.abort(new Error("Image download stalled")), stallMs);
	};
	const totalTimer = setTimeout(
		() => controller.abort(new Error("Image download timed out")),
		totalMs,
	);

	let completed = false;
	try {
		armStall();
		// no-store: measure what the server serves now, never a copy the HTTP cache kept
		const response = await fetch(item.url, { signal: controller.signal, cache: "no-store" });
		// The body gets its own stall window now that the headers have arrived
		armStall();
		if (!response.ok) throw new Error(`Could not read image (HTTP ${response.status})`);

		const servedType = response.headers.get("Content-Type");
		if (!servedType) throw new Error("Image response has no Content-Type");
		if (Number(response.headers.get("Content-Length")) > maxBytes) throw tooLarge();

		const bytes = await readBounded(response, maxBytes, armStall);
		controller.signal.throwIfAborted();
		if (bytes.byteLength === 0) throw new Error("Image is empty");

		const digest = await subtle.digest("SHA-256", bytes);
		// WebCrypto can't be cancelled, so an abort during the digest is only seen here
		controller.signal.throwIfAborted();
		completed = true;
		return {
			sha256: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(""),
			contentType: servedType.replace(MEDIA_TYPE_PARAMS, "").trim().toLowerCase(),
			byteSize: bytes.byteLength,
		};
	} finally {
		clearTimeout(stallTimer);
		clearTimeout(totalTimer);
		signal?.removeEventListener("abort", forwardAbort);
		if (!completed) controller.abort();
	}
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
