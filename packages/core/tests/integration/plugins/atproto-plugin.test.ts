/**
 * The AT Protocol plugin, run the way the runtime runs it: the published
 * descriptor adapts the sandbox entry, and the hooks and routes get a real
 * plugin context over a real database. Only the remote PDS is faked.
 *
 * The context exposes exactly the storage collections the descriptor declares
 * and rejects queries on fields they do not index.
 */

import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { atprotoPlugin } from "../../../../plugins/atproto/src/index.js";
import sandboxPlugin from "../../../../plugins/atproto/src/sandbox-entry.js";
import type { Database } from "../../../src/database/types.js";
import { adaptSandboxEntry } from "../../../src/plugins/adapt-sandbox-entry.js";
import { PluginContextFactory } from "../../../src/plugins/context.js";
import { createHookPipeline, type HookPipeline } from "../../../src/plugins/hooks.js";
import type { PluginContext, ResolvedPlugin } from "../../../src/plugins/types.js";
import { setupTestDatabase, teardownTestDatabase } from "../../utils/test-db.js";

const DID = "did:plc:test";

function post(id: string, status = "published"): Record<string, unknown> {
	// The shape core passes to content hooks (a ContentItem)
	return {
		id,
		type: "posts",
		slug: `slug-${id}`,
		status,
		data: { title: `Title ${id}` },
		publishedAt: "2026-01-01T00:00:00.000Z",
	};
}

function syncRecord(contentId: string, status: "synced" | "error", lastSyncedAt: string) {
	return {
		collection: "posts",
		contentId,
		atUri: status === "synced" ? `at://${DID}/site.standard.document/rkey-${contentId}` : "",
		atCid: status === "synced" ? "cid" : "",
		publishedAt: lastSyncedAt,
		lastSyncedAt,
		status,
	};
}

describe("atproto plugin against its declared storage", () => {
	let db: Kysely<Database>;
	let plugin: ResolvedPlugin;
	let pipeline: HookPipeline;
	let ctx: PluginContext;
	let requests: Array<{ method: string; body: Record<string, unknown> }>;
	let pdsFails: boolean;

	beforeEach(async () => {
		db = await setupTestDatabase();
		plugin = adaptSandboxEntry(sandboxPlugin as never, atprotoPlugin());
		pipeline = createHookPipeline([plugin], { db });
		ctx = new PluginContextFactory({ db }).createContext(plugin);

		await ctx.kv.set("settings:handle", "test.example");
		await ctx.kv.set("settings:appPassword", "test-app-password");
		await ctx.kv.set("settings:siteUrl", "https://site.example");
		await ctx.kv.set("settings:enableBskyCrosspost", false);
		await ctx.kv.set("state:did", DID);
		await ctx.kv.set("state:accessJwt", "test-access-token");
		await ctx.kv.set("state:publicationUri", `at://${DID}/site.standard.publication/pub`);

		requests = [];
		pdsFails = false;
		vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
			const method = new URL(url).pathname.replace("/xrpc/", "");
			const sent = typeof init?.body === "string" ? init.body : "{}";
			const body = JSON.parse(sent) as Record<string, unknown>;
			requests.push({ method, body });
			if (pdsFails) return new Response("unavailable", { status: 500 });
			const rkey = typeof body.rkey === "string" ? body.rkey : `rkey-${requests.length}`;
			return Response.json({ uri: `at://${DID}/${String(body.collection)}/${rkey}`, cid: "cid" });
		});
	});

	afterEach(async () => {
		vi.unstubAllGlobals();
		await teardownTestDatabase(db);
	});

	function storedRecord(key: string) {
		return ctx.storage.publications!.get(key);
	}

	async function seed(synced: number, errors: number) {
		const items = Array.from({ length: synced + errors }, (_, i) => {
			const contentId = String(i).padStart(4, "0");
			const lastSyncedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
			const status = i < synced ? ("synced" as const) : ("error" as const);
			return { id: `posts:${contentId}`, data: syncRecord(contentId, status, lastSyncedAt) };
		});
		await ctx.storage.publications!.putMany(items);
	}

	function callRoute(name: string, input?: unknown) {
		return plugin.routes[name]!.handler({
			...ctx,
			input,
			request: new Request("https://site.example/"),
			requestMeta: {},
		} as never);
	}

	it("saves the sync record when published content is saved", async () => {
		const [result] = await pipeline.runContentAfterSave(post("p1"), "posts", true);

		expect(result?.success).toBe(true);
		expect(requests.map((r) => r.method)).toEqual(["com.atproto.repo.createRecord"]);
		expect(await storedRecord("posts:p1")).toMatchObject({
			collection: "posts",
			contentId: "p1",
			status: "synced",
			atUri: `at://${DID}/site.standard.document/rkey-1`,
		});
	});

	it("updates the same remote document on a later save", async () => {
		await pipeline.runContentAfterSave(post("p1"), "posts", true);
		await pipeline.runContentAfterSave(post("p1"), "posts", false);

		expect(requests.map((r) => r.method)).toEqual([
			"com.atproto.repo.createRecord",
			"com.atproto.repo.putRecord",
		]);
		expect(requests[1]!.body.rkey).toBe("rkey-1");
		expect(await ctx.storage.publications!.count()).toBe(1);
	});

	it("ignores drafts", async () => {
		await pipeline.runContentAfterSave(post("p1", "draft"), "posts", true);

		expect(requests).toEqual([]);
		expect(await ctx.storage.publications!.count()).toBe(0);
	});

	it("records a failed sync without failing the hook", async () => {
		pdsFails = true;

		const [result] = await pipeline.runContentAfterSave(post("p1"), "posts", true);

		expect(result?.success).toBe(true);
		expect(await storedRecord("posts:p1")).toMatchObject({
			status: "error",
			retryCount: 1,
			errorMessage: expect.stringContaining("createRecord failed (500)"),
		});
	});

	it("deletes the remote document and the record when content is deleted", async () => {
		await ctx.storage.publications!.put(
			"posts:p1",
			syncRecord("p1", "synced", "2026-01-01T00:00:00.000Z"),
		);

		const [result] = await pipeline.runContentAfterDelete("p1", "posts", false);

		expect(result?.success).toBe(true);
		expect(requests).toEqual([
			{
				method: "com.atproto.repo.deleteRecord",
				body: { repo: DID, collection: "site.standard.document", rkey: "rkey-p1" },
			},
		]);
		expect(await storedRecord("posts:p1")).toBeNull();
	});

	it("links the synced document in page metadata", async () => {
		await ctx.storage.publications!.put(
			"posts:p1",
			syncRecord("p1", "synced", "2026-01-01T00:00:00.000Z"),
		);
		await ctx.storage.publications!.put(
			"posts:p2",
			syncRecord("p2", "error", "2026-01-01T00:00:00.000Z"),
		);
		const metadataFor = (id: string) =>
			pipeline.runPageMetadata({ page: { content: { collection: "posts", id } } } as never);

		expect(await metadataFor("p1")).toEqual([
			{
				pluginId: "atproto",
				contributions: [
					{
						kind: "link",
						rel: "site.standard.document",
						href: `at://${DID}/site.standard.document/rkey-p1`,
						key: "atproto-document",
					},
				],
			},
		]);
		expect(await metadataFor("p2")).toEqual([]);
		expect(await metadataFor("missing")).toEqual([]);
	});

	// More records than one storage page holds (100)
	it("counts every record by status", async () => {
		await seed(130, 2);

		expect(await callRoute("status")).toMatchObject({
			configured: true,
			connected: true,
			stats: { synced: 130, errors: 2, pending: 0 },
		});
		expect(await callRoute("admin", { type: "page_load", page: "widget:sync-status" })).toEqual({
			blocks: [
				{
					type: "fields",
					fields: [
						{ label: "Handle", value: "@test.example" },
						{ label: "Status", value: "Connected" },
						{ label: "Synced", value: "130" },
						{ label: "Errors", value: "2" },
					],
				},
			],
		});
	});

	it("lists the most recently synced records first", async () => {
		await seed(130, 2);

		const recent = (await callRoute("recent-syncs")) as { items: Array<{ id: string }> };
		expect(recent.items).toHaveLength(20);
		expect(recent.items[0]!.id).toBe("posts:0131");
		expect(recent.items[19]!.id).toBe("posts:0112");

		const page = (await callRoute("admin", { type: "page_load", page: "/status" })) as {
			blocks: Array<{ type: string; rows?: Array<{ contentId: string }> }>;
		};
		const table = page.blocks.find((block) => block.type === "table");
		expect(table?.rows).toHaveLength(10);
		expect(table?.rows?.[0]?.contentId).toBe("0131");
	});
});
