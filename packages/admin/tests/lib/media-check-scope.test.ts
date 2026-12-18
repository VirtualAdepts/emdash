import { describe, expect, it } from "vitest";

import { MediaCheckScope } from "../../src/lib/media-check-scope.js";

describe("MediaCheckScope", () => {
	it("keeps saves pending until every nested or dark-image check finishes", () => {
		const counts: number[] = [];
		const scope = new MediaCheckScope((count) => counts.push(count));
		const first = scope.begin();
		const second = scope.begin();
		first.finish();
		first.finish();
		expect(scope.pending).toBe(true);
		expect(first.current()).toBe(false);
		expect(second.current()).toBe(true);
		second.finish();
		expect(scope.pending).toBe(false);
		expect(counts).toEqual([1, 2, 1, 0]);
	});

	it("invalidates ignored-abort completions on restore and starts a fresh generation", () => {
		const scope = new MediaCheckScope();
		const old = scope.begin();
		scope.cancelAll();
		const current = scope.begin();
		expect(old.signal.aborted).toBe(true);
		expect(old.current()).toBe(false);
		old.finish();
		expect(scope.pending).toBe(true);
		expect(current.current()).toBe(true);
		current.cancel();
		expect(current.signal.aborted).toBe(true);
		expect(scope.pending).toBe(false);
	});

	it("invalidates all results before synchronous abort callbacks can commit", () => {
		const scope = new MediaCheckScope();
		const first = scope.begin();
		const second = scope.begin();
		let couldCommit = false;
		first.signal.addEventListener("abort", () => {
			couldCommit = second.current();
		});
		scope.cancelAll();
		expect(couldCommit).toBe(false);
	});
});
