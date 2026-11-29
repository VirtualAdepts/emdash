import { afterEach, describe, expect, it, vi } from "vitest";

import { measureMediaIdentity } from "../../src/lib/media-utils";

// SHA-256("abc"), FIPS 180-2 test vector
const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const item = { url: "/_emdash/api/media/file/01ABC.png", mimeType: "image/jpeg" };

function stubFetch(response: Response) {
	const fetchMock = vi.fn().mockResolvedValue(response);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

describe("measureMediaIdentity", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("measures sha256, byte length and served type from the bytes the endpoint serves", async () => {
		const fetchMock = stubFetch(
			new Response(new TextEncoder().encode("abc"), { headers: { "Content-Type": "image/png" } }),
		);

		const identity = await measureMediaIdentity(item);

		expect(fetchMock).toHaveBeenCalledWith(item.url);
		expect(identity).toEqual({ sha256: ABC_SHA256, contentType: "image/png", byteSize: 3 });
	});

	it("normalises the served Content-Type to a lowercase media type without parameters", async () => {
		stubFetch(
			new Response(new TextEncoder().encode("abc"), {
				headers: { "Content-Type": "IMAGE/PNG; charset=binary" },
			}),
		);

		const identity = await measureMediaIdentity(item);

		expect(identity.contentType).toBe("image/png");
	});

	it("falls back to the item's mimeType when the endpoint sends no Content-Type", async () => {
		stubFetch(new Response(new TextEncoder().encode("abc")));

		const identity = await measureMediaIdentity(item);

		expect(identity.contentType).toBe("image/jpeg");
	});

	it("rejects when the endpoint does not return the file", async () => {
		stubFetch(new Response("missing", { status: 404 }));

		await expect(measureMediaIdentity(item)).rejects.toThrow();
	});

	it("rejects an empty file rather than attesting an empty-bytes identity", async () => {
		stubFetch(new Response(new Uint8Array(0)));

		await expect(measureMediaIdentity(item)).rejects.toThrow();
	});

	it("rejects when WebCrypto is unavailable (non-secure context)", async () => {
		stubFetch(new Response(new TextEncoder().encode("abc")));
		vi.stubGlobal("crypto", {});

		await expect(measureMediaIdentity(item)).rejects.toThrow(/secure context|HTTPS/i);
	});
});
