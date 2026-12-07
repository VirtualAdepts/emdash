import { readFileSync } from "node:fs";

import { adaptSandboxEntry } from "emdash/plugins/adapt-sandbox-entry";
import { describe, it, expect, vi } from "vitest";

import { atprotoPlugin } from "../src/index.js";
import sandboxPlugin from "../src/sandbox-entry.js";

// Behaviour over real plugin storage is covered in
// packages/core/tests/integration/plugins/atproto-plugin.test.ts.

/** The plugin as the runtime resolves it from the published descriptor */
function resolvePlugin() {
	return adaptSandboxEntry(sandboxPlugin as never, atprotoPlugin());
}

/** Plugin context with in-memory KV and only the given storage */
function context(settings: Record<string, unknown> = {}, publications: object = {}) {
	const kv = new Map(Object.entries(settings));
	return {
		kv: {
			get: async (key: string) => kv.get(key) ?? null,
			set: async (key: string, value: unknown) => void kv.set(key, value),
		},
		storage: { publications },
		log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
		entries: kv,
	};
}

function callRoute(name: string, ctx: object, input?: unknown) {
	return resolvePlugin().routes[name]!.handler({ ...ctx, input } as never);
}

describe("atprotoPlugin descriptor", () => {
	it("returns a standard-format PluginDescriptor", () => {
		const descriptor = atprotoPlugin();
		expect(descriptor.id).toBe("atproto");
		expect(descriptor.version).toBe("0.1.0");
		expect(descriptor.format).toBe("standard");
		expect(descriptor.adminPages).toHaveLength(1);
		expect(descriptor.adminWidgets).toHaveLength(1);
		// Standard-format plugins are configured at runtime, not through options
		expect(descriptor.options).toBeUndefined();
	});

	it("points at the sandbox entry the package exports", () => {
		const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")) as {
			name: string;
			exports: Record<string, unknown>;
		};
		expect(atprotoPlugin().entrypoint).toBe(`${pkg.name}/sandbox`);
		expect(pkg.exports["./sandbox"]).toBe("./dist/sandbox-entry.mjs");
	});

	it("declares the publications storage collection", () => {
		expect(atprotoPlugin().storage).toEqual({
			publications: { indexes: ["contentId", "platform", "publishedAt"] },
		});
	});
});

describe("resolved sandbox plugin", () => {
	it("has the declared identity and capabilities", () => {
		const plugin = resolvePlugin();
		expect(plugin.id).toBe("atproto");
		expect(plugin.version).toBe("0.1.0");
		// network:fetch:any implies network:fetch
		expect(plugin.capabilities).toEqual(["read:content", "network:fetch:any", "network:fetch"]);
	});

	it("registers the install, content and page hooks", () => {
		expect(Object.keys(resolvePlugin().hooks).toSorted()).toEqual([
			"content:afterDelete",
			"content:afterSave",
			"page:metadata",
			"plugin:install",
		]);
	});

	it("does not let a failed sync stop later afterSave hooks", () => {
		expect(resolvePlugin().hooks["content:afterSave"]!.errorPolicy).toBe("continue");
	});

	it("has the API and admin routes", () => {
		expect(Object.keys(resolvePlugin().routes).toSorted()).toEqual([
			"admin",
			"recent-syncs",
			"status",
			"sync-publication",
			"test-connection",
			"verification",
		]);
	});

	it("uses the declared collection when content is deleted", async () => {
		const get = vi.fn().mockResolvedValue(null);
		const hook = resolvePlugin().hooks["content:afterDelete"]!;

		await expect(
			hook.handler({ id: "test", collection: "posts" } as never, context({}, { get }) as never),
		).resolves.toBeUndefined();
		expect(get).toHaveBeenCalledWith("posts:test");
	});
});

describe("Block Kit settings page", () => {
	type Page = {
		blocks: Array<{
			type: string;
			fields?: Array<{ type: string; action_id: string; initial_value?: unknown }>;
			submit?: { action_id: string };
		}>;
		toast?: { type: string };
	};

	it("offers the connection settings, with the app password as a secret", async () => {
		const page = (await callRoute("admin", context(), {
			type: "page_load",
			page: "/status",
		})) as Page;
		const form = page.blocks.find((block) => block.type === "form")!;

		expect(form.fields!.map((field) => [field.action_id, field.type])).toEqual([
			["handle", "text_input"],
			["appPassword", "secret_input"],
			["pdsHost", "text_input"],
			["siteUrl", "text_input"],
			["enableCrosspost", "toggle"],
		]);
		expect(form.submit!.action_id).toBe("save_settings");
	});

	it("saves the form and keeps the stored app password when left blank", async () => {
		const ctx = context({ "settings:appPassword": "stored-test-password" });

		const page = (await callRoute("admin", ctx, {
			type: "form_submit",
			action_id: "save_settings",
			values: { handle: "test.example", appPassword: "", siteUrl: "https://site.example" },
		})) as Page;

		expect(page.toast?.type).toBe("success");
		expect(ctx.entries.get("settings:handle")).toBe("test.example");
		expect(ctx.entries.get("settings:siteUrl")).toBe("https://site.example");
		expect(ctx.entries.get("settings:appPassword")).toBe("stored-test-password");
	});
});

describe("reading sync records", () => {
	// The Cloudflare sandbox bridge ignores `cursor` and returns one on every
	// page, so reading until the cursor is empty would never finish.
	it("stops when the store does not advance", async () => {
		const query = vi.fn().mockResolvedValue({
			items: [
				{ id: "posts:a", data: { status: "synced", lastSyncedAt: "2026-01-01T00:00:00.000Z" } },
				{ id: "posts:b", data: { status: "error", lastSyncedAt: "2026-01-02T00:00:00.000Z" } },
			],
			hasMore: true,
			cursor: "posts:b",
		});

		const status = (await callRoute("status", context({}, { query }))) as { stats: unknown };

		expect(status.stats).toEqual({ synced: 1, errors: 1, pending: 0 });
		expect(query).toHaveBeenCalledTimes(2);
	});
});
