import { afterEach, describe, expect, it, vi } from "vitest";

import { measureMediaIdentity } from "../../src/lib/media-utils";

// SHA-256("abc"), FIPS 180-2 test vector
const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const item = { url: "/_emdash/api/media/file/01ABC.png", mimeType: "image/jpeg" };
const png = { "Content-Type": "image/png" };
const bytes = (text: string) => new TextEncoder().encode(text);

function stubFetch(response: Response) {
	const fetchMock = vi.fn().mockResolvedValue(response);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

/** Like a real fetch: rejects with the signal's reason when aborted before headers arrive */
function stubHangingFetch() {
	const seen: { signal?: AbortSignal } = {};
	const fetchMock = vi.fn(
		(_url: string, init?: RequestInit) =>
			new Promise<Response>((_resolve, reject) => {
				seen.signal = init?.signal ?? undefined;
				init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
			}),
	);
	vi.stubGlobal("fetch", fetchMock);
	return { fetchMock, seen };
}

/**
 * Like a real fetch: headers arrive immediately and the body stream is errored by the
 * signal's reason when aborted. `produce` decides what the body does.
 */
function stubStreamingFetch(
	produce: (controller: ReadableStreamDefaultController<Uint8Array>) => void | (() => void),
	headers: Record<string, string> = png,
) {
	const seen: { signal?: AbortSignal } = {};
	const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
		seen.signal = init?.signal ?? undefined;
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				const cleanup = produce(controller);
				init?.signal?.addEventListener(
					"abort",
					() => {
						cleanup?.();
						controller.error(init.signal?.reason);
					},
					{ once: true },
				);
			},
		});
		return Promise.resolve(new Response(body, { headers }));
	});
	vi.stubGlobal("fetch", fetchMock);
	return { fetchMock, seen };
}

describe("measureMediaIdentity", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	describe("measurement", () => {
		it("measures sha256, byte length and served type from the bytes the endpoint serves", async () => {
			const fetchMock = stubFetch(new Response(bytes("abc"), { headers: png }));

			const identity = await measureMediaIdentity(item);

			expect(fetchMock).toHaveBeenCalledWith(
				item.url,
				expect.objectContaining({ signal: expect.any(AbortSignal) }),
			);
			expect(identity).toEqual({ sha256: ABC_SHA256, contentType: "image/png", byteSize: 3 });
		});

		it("bypasses the HTTP cache so the bytes measured are the ones served now", async () => {
			const fetchMock = stubFetch(new Response(bytes("abc"), { headers: png }));

			await measureMediaIdentity(item);

			expect(fetchMock).toHaveBeenCalledWith(
				item.url,
				expect.objectContaining({ cache: "no-store" }),
			);
		});

		it("normalises the served Content-Type to a lowercase media type without parameters", async () => {
			stubFetch(
				new Response(bytes("abc"), { headers: { "Content-Type": "IMAGE/PNG; charset=binary" } }),
			);

			const identity = await measureMediaIdentity(item);

			expect(identity.contentType).toBe("image/png");
		});

		it("rejects when the endpoint sends no Content-Type rather than guessing one", async () => {
			stubFetch(new Response(bytes("abc")));

			await expect(measureMediaIdentity(item)).rejects.toThrow(/Content-Type/);
		});

		it("rejects when the endpoint does not return the file", async () => {
			stubFetch(new Response("missing", { status: 404, headers: png }));

			await expect(measureMediaIdentity(item)).rejects.toThrow();
		});

		it("rejects an empty file rather than attesting an empty-bytes identity", async () => {
			stubFetch(new Response(new Uint8Array(0), { headers: png }));

			await expect(measureMediaIdentity(item)).rejects.toThrow();
		});

		it("rejects when WebCrypto is unavailable (non-secure context)", async () => {
			stubFetch(new Response(bytes("abc"), { headers: png }));
			vi.stubGlobal("crypto", {});

			await expect(measureMediaIdentity(item)).rejects.toThrow(/secure context|HTTPS/i);
		});
	});

	describe("cancellation", () => {
		it("does not start a request when the signal is already aborted", async () => {
			const fetchMock = stubFetch(new Response(bytes("abc"), { headers: png }));
			const controller = new AbortController();
			controller.abort();

			await expect(measureMediaIdentity(item, { signal: controller.signal })).rejects.toThrow();
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("aborts the request itself, not just the result, when the caller aborts before headers", async () => {
			const { seen } = stubHangingFetch();
			const controller = new AbortController();

			const pending = measureMediaIdentity(item, { signal: controller.signal });
			controller.abort(new DOMException("superseded", "AbortError"));

			await expect(pending).rejects.toMatchObject({ name: "AbortError" });
			expect(seen.signal?.aborted).toBe(true);
		});

		it("does not return a result when aborted while the digest is still pending", async () => {
			stubFetch(new Response(bytes("abc"), { headers: png }));
			let finishDigest: (hash: ArrayBuffer) => void = () => {};
			const digest = vi.fn(
				() =>
					new Promise<ArrayBuffer>((resolve) => {
						finishDigest = resolve;
					}),
			);
			vi.stubGlobal("crypto", { subtle: { digest } });
			const controller = new AbortController();

			const pending = measureMediaIdentity(item, { signal: controller.signal });
			await vi.waitFor(() => expect(digest).toHaveBeenCalled());
			controller.abort(new DOMException("superseded", "AbortError"));
			finishDigest(new ArrayBuffer(32));

			await expect(pending).rejects.toMatchObject({ name: "AbortError" });
		});

		it("aborts the body read when the caller aborts mid-body", async () => {
			const { seen } = stubStreamingFetch((c) => {
				c.enqueue(bytes("ab"));
			});
			const controller = new AbortController();

			const pending = measureMediaIdentity(item, { signal: controller.signal });
			await new Promise((resolve) => setTimeout(resolve, 20));
			controller.abort(new DOMException("removed", "AbortError"));

			await expect(pending).rejects.toMatchObject({ name: "AbortError" });
			expect(seen.signal?.aborted).toBe(true);
		});
	});

	describe("resource bounds", () => {
		it("gives up when no response headers arrive within the stall window", async () => {
			const { seen } = stubHangingFetch();

			await expect(measureMediaIdentity(item, { stallMs: 30 })).rejects.toThrow(/stalled/i);
			expect(seen.signal?.aborted).toBe(true);
		});

		it("gives up when the body stalls after starting", async () => {
			const { seen } = stubStreamingFetch((c) => {
				c.enqueue(bytes("ab"));
			});

			await expect(measureMediaIdentity(item, { stallMs: 30 })).rejects.toThrow(/stalled/i);
			expect(seen.signal?.aborted).toBe(true);
		});

		it("gives up on a slow trickle that keeps progressing but exceeds the overall deadline", async () => {
			const { seen } = stubStreamingFetch((c) => {
				const timer = setInterval(() => c.enqueue(bytes("x")), 10);
				return () => clearInterval(timer);
			});

			await expect(measureMediaIdentity(item, { stallMs: 1000, totalMs: 100 })).rejects.toThrow(
				/timed out/i,
			);
			expect(seen.signal?.aborted).toBe(true);
		});

		it("rejects up front when Content-Length exceeds the byte bound", async () => {
			const { seen } = stubStreamingFetch(() => {}, { ...png, "Content-Length": "100" });

			await expect(measureMediaIdentity(item, { maxBytes: 10 })).rejects.toThrow(/too large/i);
			expect(seen.signal?.aborted).toBe(true);
		});

		it("stops reading a body that grows past the byte bound even without Content-Length", async () => {
			const { seen } = stubStreamingFetch((c) => {
				for (let i = 0; i < 4; i++) c.enqueue(bytes("12345"));
			});

			await expect(measureMediaIdentity(item, { maxBytes: 12 })).rejects.toThrow(/too large/i);
			expect(seen.signal?.aborted).toBe(true);
		});

		it("gives a body that starts after slow headers its own stall window", async () => {
			// Headers arrive after 200ms and the first bytes 200ms after that: each gap is inside
			// stallMs, but the total since the request started is not.
			const fetchMock = vi.fn(
				(_url: string, init?: RequestInit) =>
					new Promise<Response>((resolve, reject) => {
						init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
							once: true,
						});
						setTimeout(() => {
							const stream = new ReadableStream<Uint8Array>({
								start(controller) {
									init?.signal?.addEventListener(
										"abort",
										() => controller.error(init.signal?.reason),
										{ once: true },
									);
									setTimeout(() => {
										controller.enqueue(bytes("abc"));
										controller.close();
									}, 200);
								},
							});
							resolve(new Response(stream, { headers: png }));
						}, 200);
					}),
			);
			vi.stubGlobal("fetch", fetchMock);

			const identity = await measureMediaIdentity(item, { stallMs: 300 });

			expect(identity).toEqual({ sha256: ABC_SHA256, contentType: "image/png", byteSize: 3 });
		});

		it("accepts a body exactly at the byte bound", async () => {
			stubFetch(new Response(bytes("abc"), { headers: png }));

			const identity = await measureMediaIdentity(item, { maxBytes: 3 });

			expect(identity.byteSize).toBe(3);
		});
	});
});
