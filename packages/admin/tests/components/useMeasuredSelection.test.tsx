import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
	MediaCheckContext,
	useMeasuredSelection,
} from "../../src/components/media/useMeasuredSelection.js";
import type { MediaItem } from "../../src/lib/api.js";
import { MediaCheckScope } from "../../src/lib/media-check-scope.js";
import { measureMediaIdentity, type MeasuredMediaIdentity } from "../../src/lib/media-utils.js";
import { render } from "../utils/render.tsx";

vi.mock("../../src/lib/media-utils.js", async (original) => ({
	...(await original<typeof import("../../src/lib/media-utils.js")>()),
	measureMediaIdentity: vi.fn(),
}));

const identity = { sha256: "a".repeat(64), contentType: "image/png", byteSize: 3 };
const image = {
	id: "local",
	provider: "local",
	storageKey: "image.png",
	url: "/media/image.png",
} as MediaItem;
function deferred() {
	let resolve!: (value: MeasuredMediaIdentity) => void;
	let reject!: (reason: Error) => void;
	const promise = new Promise<MeasuredMediaIdentity>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

function Harness({
	scope,
	commit,
	item = image,
}: {
	scope: MediaCheckScope;
	commit: (identity: Record<string, unknown>) => void;
	item?: MediaItem;
}) {
	return (
		<MediaCheckContext.Provider value={scope}>
			<Field commit={commit} item={item} />
		</MediaCheckContext.Provider>
	);
}
function Field({
	commit,
	item,
}: {
	commit: (identity: Record<string, unknown>) => void;
	item: MediaItem;
}) {
	const [value, setValue] = React.useState("original");
	const check = useMeasuredSelection(value);
	return (
		<>
			<button type="button" onClick={() => check.select(item, commit)}>
				Pick
			</button>
			<button type="button" onClick={() => setValue("restored")}>
				Restore value
			</button>
			<button type="button" onClick={check.cancel}>
				Remove
			</button>
			<p role="status">{check.state}</p>
		</>
	);
}

beforeEach(() => {
	vi.mocked(measureMediaIdentity).mockReset();
});

describe("measured image selections", () => {
	it("holds the save gate until the measured identity is committed", async () => {
		const read = deferred();
		vi.mocked(measureMediaIdentity).mockReturnValue(read.promise);
		const scope = new MediaCheckScope();
		const commit = vi.fn();
		const screen = await render(<Harness scope={scope} commit={commit} />);
		await screen.getByRole("button", { name: "Pick" }).click();
		expect(scope.pending).toBe(true);
		expect(commit).not.toHaveBeenCalled();
		read.resolve(identity);
		await vi.waitFor(() => expect(commit).toHaveBeenCalledWith(identity));
		expect(scope.pending).toBe(false);
	});

	it("keeps the previous value and reports a failed read", async () => {
		vi.mocked(measureMediaIdentity).mockRejectedValue(new Error("unreadable"));
		const scope = new MediaCheckScope();
		const commit = vi.fn();
		const screen = await render(<Harness scope={scope} commit={commit} />);
		await screen.getByRole("button", { name: "Pick" }).click();
		await expect.element(screen.getByRole("status")).toHaveTextContent("failed");
		expect(commit).not.toHaveBeenCalled();
		expect(scope.pending).toBe(false);
	});

	for (const cancel of ["reselect", "restore value", "remove", "owner reset", "unmount"]) {
		it(`ignores an uncancellable old response after ${cancel}`, async () => {
			const old = deferred();
			const fresh = deferred();
			vi.mocked(measureMediaIdentity)
				.mockReturnValueOnce(old.promise)
				.mockReturnValueOnce(fresh.promise);
			const scope = new MediaCheckScope();
			const commit = vi.fn();
			const screen = await render(<Harness scope={scope} commit={commit} />);
			await screen.getByRole("button", { name: "Pick" }).click();
			const signal = vi.mocked(measureMediaIdentity).mock.calls[0][1]?.signal;
			if (cancel === "reselect") await screen.getByRole("button", { name: "Pick" }).click();
			else if (cancel === "restore value")
				await screen.getByRole("button", { name: "Restore value" }).click();
			else if (cancel === "remove") await screen.getByRole("button", { name: "Remove" }).click();
			else if (cancel === "owner reset") scope.cancelAll();
			else await screen.unmount();
			expect(signal?.aborted).toBe(true);
			old.resolve(identity);
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(commit).not.toHaveBeenCalled();
			expect(scope.pending).toBe(cancel === "reselect");
			if (cancel === "reselect") {
				fresh.resolve({ ...identity, byteSize: 4 });
				await vi.waitFor(() =>
					expect(commit).toHaveBeenCalledExactlyOnceWith({ ...identity, byteSize: 4 }),
				);
			}
		});
	}

	it("refuses an unlinked local image without bypassing measurement", async () => {
		const commit = vi.fn();
		const screen = await render(
			<Harness
				scope={new MediaCheckScope()}
				commit={commit}
				item={{ ...image, storageKey: undefined } as MediaItem}
			/>,
		);
		await screen.getByRole("button", { name: "Pick" }).click();
		await expect.element(screen.getByRole("status")).toHaveTextContent("failed");
		expect(commit).not.toHaveBeenCalled();
	});
});
