import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
	ContentEditor,
	type FieldDescriptor,
	type ContentEditorProps,
} from "../../src/components/ContentEditor";
import type { ContentItem } from "../../src/lib/api";
import { render } from "../utils/render.tsx";

// Mock child components that have complex dependencies
vi.mock("../../src/components/PortableTextEditor", () => ({
	PortableTextEditor: ({ placeholder }: any) => (
		<div data-testid="portable-text-editor">{placeholder}</div>
	),
}));

vi.mock("../../src/components/RevisionHistory", () => ({
	RevisionHistory: () => <div data-testid="revision-history">Revision History</div>,
}));

vi.mock("../../src/components/TaxonomySidebar", () => ({
	TaxonomySidebar: () => <div data-testid="taxonomy-sidebar">Taxonomy</div>,
}));

const mediaPicker = vi.hoisted(() => ({ items: [] as unknown[] }));

vi.mock("../../src/components/MediaPickerModal", () => ({
	// When open, exposes one button that selects every queued item in order
	MediaPickerModal: ({ open, onSelect }: any) =>
		open ? (
			<button
				type="button"
				onClick={() => {
					for (const item of mediaPicker.items) onSelect(item);
				}}
			>
				Pick test media
			</button>
		) : null,
}));

vi.mock("../../src/components/editor/DocumentOutline", () => ({
	DocumentOutline: () => <div data-testid="doc-outline">Outline</div>,
}));

vi.mock("@tanstack/react-router", async () => {
	const actual = await vi.importActual("@tanstack/react-router");
	return {
		...actual,
		Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
	};
});

vi.mock("../../src/lib/api", async () => {
	const actual = await vi.importActual("../../src/lib/api");
	return {
		...actual,
		getPreviewUrl: vi.fn().mockResolvedValue({ url: "https://example.com/preview" }),
	};
});

const defaultFields: Record<string, FieldDescriptor> = {
	title: { kind: "string", label: "Title", required: true },
	body: { kind: "string", label: "Body" },
};

const MOVE_TO_TRASH_PATTERN = /Move to Trash/i;

function makeItem(overrides: Partial<ContentItem> = {}): ContentItem {
	return {
		id: "item-1",
		type: "posts",
		slug: "my-post",
		status: "draft",
		data: { title: "My Post", body: "Some content" },
		authorId: null,
		createdAt: "2025-01-15T10:30:00Z",
		updatedAt: "2025-01-15T10:30:00Z",
		publishedAt: null,
		scheduledAt: null,
		liveRevisionId: null,
		draftRevisionId: null,
		...overrides,
	};
}

function renderEditor(props: Partial<ContentEditorProps> = {}) {
	const defaultProps: ContentEditorProps = {
		collection: "posts",
		collectionLabel: "Post",
		fields: defaultFields,
		isNew: true,
		onSave: vi.fn(),
		...props,
	};
	return render(<ContentEditor {...defaultProps} />);
}

describe("ContentEditor", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("slug generation", () => {
		it("auto-generates slug from title for new items", async () => {
			const screen = await renderEditor({ isNew: true });
			const titleInput = screen.getByLabelText("Title");
			await titleInput.fill("Hello World Post");

			const slugInput = screen.getByLabelText("Slug");
			await expect.element(slugInput).toHaveValue("hello-world-post");
		});

		it("slug accepts manual override", async () => {
			const screen = await renderEditor({ isNew: true });
			const slugInput = screen.getByLabelText("Slug");
			await slugInput.fill("custom-slug");
			await expect.element(slugInput).toHaveValue("custom-slug");

			// After manual edit, typing in title should NOT update slug
			const titleInput = screen.getByLabelText("Title");
			await titleInput.fill("New Title");
			await expect.element(slugInput).toHaveValue("custom-slug");
		});

		it("slug is editable for new items", async () => {
			const screen = await renderEditor({ isNew: true });
			const slugInput = screen.getByLabelText("Slug");
			await expect.element(slugInput).toBeEnabled();
		});
	});

	describe("field rendering", () => {
		it("renders string fields as text inputs", async () => {
			const screen = await renderEditor({
				fields: { title: { kind: "string", label: "Title" } },
			});
			const input = screen.getByLabelText("Title");
			await expect.element(input).toBeInTheDocument();
		});

		it("renders boolean fields as switches", async () => {
			const screen = await renderEditor({
				fields: { featured: { kind: "boolean", label: "Featured" } },
			});
			const toggle = screen.getByRole("switch");
			await expect.element(toggle).toBeInTheDocument();
		});

		it("renders number fields as number inputs", async () => {
			const screen = await renderEditor({
				fields: { order: { kind: "number", label: "Order" } },
			});
			const input = screen.getByLabelText("Order");
			await expect.element(input).toHaveAttribute("type", "number");
		});

		it("renders select fields as select dropdowns", async () => {
			const screen = await renderEditor({
				fields: {
					color: {
						kind: "select",
						label: "Color",
						options: [
							{ value: "red", label: "Red" },
							{ value: "blue", label: "Blue" },
						],
					},
				},
			});
			// Select renders a combobox role
			const select = screen.getByRole("combobox");
			await expect.element(select).toBeInTheDocument();
		});

		it("renders multiSelect fields as checkbox group", async () => {
			const screen = await renderEditor({
				fields: {
					tags: {
						kind: "multiSelect",
						label: "Tags",
						options: [
							{ value: "news", label: "News" },
							{ value: "tech", label: "Tech" },
							{ value: "sports", label: "Sports" },
						],
					},
				},
			});
			const checkboxes = screen.getByRole("checkbox", { exact: false });
			await expect.element(checkboxes.first()).toBeInTheDocument();
			// All option labels should be present
			await expect.element(screen.getByText("News")).toBeInTheDocument();
			await expect.element(screen.getByText("Tech")).toBeInTheDocument();
			await expect.element(screen.getByText("Sports")).toBeInTheDocument();
		});

		it("toggling a multiSelect checkbox updates the saved value", async () => {
			const onSave = vi.fn();
			const item = makeItem({
				data: { title: "Test", tags: ["news", "sports"] },
			});
			const screen = await renderEditor({
				isNew: false,
				item,
				onSave,
				fields: {
					title: { kind: "string", label: "Title", required: true },
					tags: {
						kind: "multiSelect",
						label: "Tags",
						options: [
							{ value: "news", label: "News" },
							{ value: "tech", label: "Tech" },
							{ value: "sports", label: "Sports" },
						],
					},
				},
			});

			const checkboxes = screen.getByRole("checkbox", { exact: false });
			const all = checkboxes.all();

			// Uncheck "sports" (index 2, currently checked)
			await all[2]!.click();
			await expect.element(all[2]!).not.toBeChecked();

			// Check "tech" (index 1, currently unchecked)
			await all[1]!.click();
			await expect.element(all[1]!).toBeChecked();

			// Save and verify the data sent to onSave
			const saveBtn = screen.getByRole("button", { name: "Save" });
			await saveBtn.click();

			expect(onSave).toHaveBeenCalledWith(
				expect.objectContaining({
					data: expect.objectContaining({
						tags: ["news", "tech"],
					}),
				}),
			);
		});

		it("multiSelect checkboxes reflect existing values", async () => {
			const item = makeItem({
				data: { title: "Test", tags: ["news", "sports"] },
			});
			const screen = await renderEditor({
				isNew: false,
				item,
				fields: {
					title: { kind: "string", label: "Title", required: true },
					tags: {
						kind: "multiSelect",
						label: "Tags",
						options: [
							{ value: "news", label: "News" },
							{ value: "tech", label: "Tech" },
							{ value: "sports", label: "Sports" },
						],
					},
				},
			});
			// Verify the checkbox group renders with correct checked state via aria
			const checkboxes = screen.getByRole("checkbox", { exact: false });
			const all = checkboxes.all();
			// Should have 3 checkboxes
			expect(all).toHaveLength(3);
			// news (checked), tech (unchecked), sports (checked)
			await expect.element(all[0]!).toBeChecked();
			await expect.element(all[1]!).not.toBeChecked();
			await expect.element(all[2]!).toBeChecked();
		});

		it("renders json fields as a textarea", async () => {
			const screen = await renderEditor({
				fields: { metadata: { kind: "json", label: "Metadata" } },
				isNew: true,
			});
			const textarea = screen.getByLabelText("Metadata");
			await expect.element(textarea).toBeInTheDocument();
			// JSON field uses a textarea element
			expect(textarea.element().tagName).toBe("TEXTAREA");
		});

		it("renders json fields with object values as formatted JSON", async () => {
			const jsonData = { foo: "bar", num: 42 };
			const screen = await renderEditor({
				fields: { metadata: { kind: "json", label: "Metadata" } },
				item: makeItem({ data: { title: "Test", body: "", metadata: jsonData } }),
			});
			const textarea = screen.getByLabelText("Metadata");
			await expect.element(textarea).toHaveValue(JSON.stringify(jsonData, null, 2));
		});
	});

	describe("saving", () => {
		it("save form calls onSave with formData including slug", async () => {
			const onSave = vi.fn();
			const screen = await renderEditor({ isNew: true, onSave });

			const titleInput = screen.getByLabelText("Title");
			await titleInput.fill("Test Title");

			const saveBtn = screen.getByRole("button", { name: "Save" });
			await saveBtn.click();

			expect(onSave).toHaveBeenCalledWith(
				expect.objectContaining({
					data: expect.objectContaining({ title: "Test Title" }),
					slug: "test-title",
					bylines: [],
				}),
			);
		});

		it("SaveButton shows correct dirty state for new items", async () => {
			const screen = await renderEditor({ isNew: true });
			// New items are always dirty
			const saveBtn = screen.getByRole("button", { name: "Save" });
			await expect.element(saveBtn).toBeEnabled();
		});

		it("SaveButton is disabled (Saved) for existing item with no changes", async () => {
			const item = makeItem();
			const screen = await renderEditor({ isNew: false, item });
			const savedBtn = screen.getByRole("button", { name: "Saved" });
			await expect.element(savedBtn).toBeDisabled();
		});

		it("keeps edited values after autosave completes without queuing another autosave", async () => {
			vi.useFakeTimers();

			try {
				const item = makeItem();
				const onAutosave = vi.fn();
				const props: ContentEditorProps = {
					collection: "posts",
					collectionLabel: "Post",
					fields: defaultFields,
					isNew: false,
					item,
					onSave: vi.fn(),
					onAutosave,
					isAutosaving: false,
					lastAutosaveAt: null,
				};

				const screen = await render(<ContentEditor {...props} />);
				const titleInput = screen.getByLabelText("Title");
				await titleInput.fill("Updated title");

				await vi.advanceTimersByTimeAsync(2000);
				expect(onAutosave).toHaveBeenCalledTimes(1);

				await screen.rerender(<ContentEditor {...props} isAutosaving={true} />);
				const autosavedItem = makeItem({
					updatedAt: "2026-04-12T18:38:00Z",
					data: { title: "Updated title", body: "Some content" },
				});
				await screen.rerender(
					<ContentEditor
						{...props}
						item={autosavedItem}
						isAutosaving={false}
						lastAutosaveAt={new Date("2026-04-12T18:38:00Z")}
					/>,
				);

				await expect.element(screen.getByLabelText("Title")).toHaveValue("Updated title");
				await vi.advanceTimersByTimeAsync(2500);
				expect(onAutosave).toHaveBeenCalledTimes(1);
			} finally {
				vi.useRealTimers();
			}
		});
	});

	describe("delete", () => {
		it("shows delete button for existing items", async () => {
			const item = makeItem();
			const onDelete = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onDelete });
			const deleteBtn = screen.getByRole("button", { name: MOVE_TO_TRASH_PATTERN });
			await expect.element(deleteBtn).toBeInTheDocument();
		});

		it("delete button opens confirmation dialog and confirming calls onDelete", async () => {
			const item = makeItem();
			const onDelete = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onDelete });

			// Click the delete trigger button
			const deleteBtn = screen.getByRole("button", { name: MOVE_TO_TRASH_PATTERN });
			await deleteBtn.click();

			// Dialog should appear with "Move to Trash?" title
			await expect.element(screen.getByText("Move to Trash?")).toBeInTheDocument();

			// There are multiple "Move to Trash" buttons - click the last one (the dialog confirm)
			const allBtns = document.querySelectorAll("button");
			const trashBtns = [...allBtns].filter((b) => b.textContent?.trim() === "Move to Trash");
			if (trashBtns[1]) {
				trashBtns[1].click();
			}

			await vi.waitFor(() => {
				expect(onDelete).toHaveBeenCalled();
			});
		});

		it("does not show delete button for new items", async () => {
			const screen = await renderEditor({ isNew: true });
			await expect
				.element(screen.getByText("Move to Trash"), { timeout: 100 })
				.not.toBeInTheDocument();
		});
	});

	describe("publish actions", () => {
		it("shows Publish button for draft items", async () => {
			const item = makeItem({ status: "draft" });
			const onPublish = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onPublish });
			const publishBtn = screen.getByRole("button", { name: "Publish" });
			await expect.element(publishBtn).toBeInTheDocument();
		});

		it("publish button calls onPublish", async () => {
			const item = makeItem({ status: "draft" });
			const onPublish = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onPublish });
			const publishBtn = screen.getByRole("button", { name: "Publish" });
			await publishBtn.click();
			expect(onPublish).toHaveBeenCalled();
		});

		it("shows Unpublish for published items with supportsDrafts", async () => {
			const item = makeItem({
				status: "published",
				liveRevisionId: "rev-1",
				draftRevisionId: "rev-1",
			});
			const onUnpublish = vi.fn();
			const screen = await renderEditor({
				isNew: false,
				item,
				onUnpublish,
				supportsDrafts: true,
			});
			const unpublishBtn = screen.getByRole("button", { name: "Unpublish" });
			await expect.element(unpublishBtn).toBeInTheDocument();
		});

		it("unpublish button calls onUnpublish", async () => {
			const item = makeItem({
				status: "published",
				liveRevisionId: "rev-1",
				draftRevisionId: "rev-1",
			});
			const onUnpublish = vi.fn();
			const screen = await renderEditor({
				isNew: false,
				item,
				onUnpublish,
				supportsDrafts: true,
			});
			const unpublishBtn = screen.getByRole("button", { name: "Unpublish" });
			await unpublishBtn.click();
			expect(onUnpublish).toHaveBeenCalled();
		});
	});

	describe("distraction-free mode", () => {
		it("toggle adds fixed class for distraction-free mode", async () => {
			const screen = await renderEditor({ isNew: true });
			const enterBtn = screen.getByRole("button", { name: "Enter distraction-free mode" });
			await enterBtn.click();

			// The form should now have the fixed inset-0 class
			const form = document.querySelector("form");
			expect(form?.classList.toString()).toContain("fixed");
		});

		it("escape exits distraction-free mode", async () => {
			const screen = await renderEditor({ isNew: true });
			const enterBtn = screen.getByRole("button", { name: "Enter distraction-free mode" });
			await enterBtn.click();

			// Verify we're in distraction-free mode
			let form = document.querySelector("form");
			expect(form?.classList.toString()).toContain("fixed");

			// Press Escape
			document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

			// Wait for the state to update
			await vi.waitFor(() => {
				form = document.querySelector("form");
				expect(form?.classList.toString()).not.toContain("fixed");
			});
		});
	});

	describe("scheduler", () => {
		it("shows scheduler when Schedule for later is clicked", async () => {
			const item = makeItem({ status: "draft" });
			const onSchedule = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onSchedule });

			const scheduleBtn = screen.getByRole("button", { name: "Schedule for later" });
			await scheduleBtn.click();

			// Should now show the datetime input
			await expect.element(screen.getByLabelText("Schedule for")).toBeInTheDocument();
			// And a Schedule submit button
			await expect.element(screen.getByRole("button", { name: "Schedule" })).toBeInTheDocument();
		});

		it("shows Publish button for scheduled items", async () => {
			const item = makeItem({ status: "scheduled", scheduledAt: "2026-06-01T12:00:00Z" });
			const onPublish = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onPublish });

			const publishBtn = screen.getByRole("button", { name: "Publish" });
			await expect.element(publishBtn).toBeInTheDocument();
		});

		it("publish button on scheduled item calls onPublish", async () => {
			const item = makeItem({ status: "scheduled", scheduledAt: "2026-06-01T12:00:00Z" });
			const onPublish = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onPublish });

			const publishBtn = screen.getByRole("button", { name: "Publish" });
			await publishBtn.click();
			expect(onPublish).toHaveBeenCalled();
		});

		it("shows Unschedule button in sidebar for scheduled items", async () => {
			const item = makeItem({ status: "scheduled", scheduledAt: "2026-06-01T12:00:00Z" });
			const onUnschedule = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onUnschedule });

			// Unschedule should be in the sidebar, not in the header
			const unscheduleBtn = screen.getByRole("button", { name: "Unschedule" });
			await expect.element(unscheduleBtn).toBeInTheDocument();
		});

		it("unschedule button calls onUnschedule", async () => {
			const item = makeItem({ status: "scheduled", scheduledAt: "2026-06-01T12:00:00Z" });
			const onUnschedule = vi.fn();
			const screen = await renderEditor({ isNew: false, item, onUnschedule });

			const unscheduleBtn = screen.getByRole("button", { name: "Unschedule" });
			await unscheduleBtn.click();
			expect(onUnschedule).toHaveBeenCalled();
		});
	});

	describe("heading", () => {
		it("shows 'New Post' heading for new items", async () => {
			const screen = await renderEditor({ isNew: true, collectionLabel: "Post" });
			await expect.element(screen.getByText("New Post")).toBeInTheDocument();
		});

		it("shows 'Edit Post' heading for existing items", async () => {
			const item = makeItem();
			const screen = await renderEditor({ isNew: false, item, collectionLabel: "Post" });
			await expect.element(screen.getByText("Edit Post")).toBeInTheDocument();
		});
	});

	describe("image field identity", () => {
		// SHA-256("abc"), FIPS 180-2 test vector
		const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
		const pngHeaders = { "Content-Type": "image/png" };

		const imageFields: Record<string, FieldDescriptor> = {
			title: { kind: "string", label: "Title", required: true },
			featured_image: { kind: "image", label: "Featured image" },
		};

		function localMedia(overrides: Record<string, unknown> = {}) {
			return {
				id: "media-1",
				filename: "cover.png",
				mimeType: "image/png",
				url: "/_emdash/api/media/file/01ABC.png",
				storageKey: "01ABC.png",
				// Deliberately different from the measured length: the saved value must come from the bytes
				size: 999,
				width: 1200,
				height: 630,
				alt: "Cover",
				createdAt: "2025-01-15T10:30:00Z",
				...overrides,
			};
		}

		function savedImage(storageKey: string) {
			return { id: storageKey, provider: "local", alt: "", meta: { storageKey } };
		}

		const body = (text: string) => new TextEncoder().encode(text);

		/** Serves the bytes immediately, like the media endpoint */
		function serve(text = "abc") {
			const fetchMock = vi
				.fn()
				.mockImplementation(async () => new Response(body(text), { headers: pngHeaders }));
			vi.stubGlobal("fetch", fetchMock);
			return fetchMock;
		}

		/** Stays pending until released and ignores the abort signal (the worst case for stale results) */
		function gatedFetch(text = "abc") {
			let release: () => void = () => {};
			const gate = new Promise<void>((resolve) => {
				release = resolve;
			});
			const fetchMock = vi.fn(async () => {
				await gate;
				return new Response(body(text), { headers: pngHeaders });
			});
			vi.stubGlobal("fetch", fetchMock);
			return { fetchMock, release: () => release() };
		}

		/** Never answers, but rejects when aborted, like a real fetch */
		function hangingFetch() {
			const fetchMock = vi.fn(
				(_url: string, init?: RequestInit) =>
					new Promise<Response>((_resolve, reject) => {
						init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
							once: true,
						});
					}),
			);
			vi.stubGlobal("fetch", fetchMock);
			return fetchMock;
		}

		const signalOf = (fetchMock: ReturnType<typeof vi.fn>, call = 0) =>
			(fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].signal as AbortSignal;

		function editorProps(overrides: Partial<ContentEditorProps> = {}): ContentEditorProps {
			return {
				collection: "posts",
				collectionLabel: "Post",
				fields: imageFields,
				isNew: true,
				onSave: vi.fn(),
				...overrides,
			};
		}

		const itemWithCover = (storageKey: string, overrides: Partial<ContentItem> = {}) =>
			makeItem({ data: { title: "Post", featured_image: savedImage(storageKey) }, ...overrides });

		async function pickAndSave(onSave: ReturnType<typeof vi.fn>) {
			const screen = await renderEditor({ isNew: true, onSave, fields: imageFields });
			await screen.getByLabelText("Title").fill("Post with cover");
			await screen.getByRole("button", { name: "Select image" }).click();
			await screen.getByRole("button", { name: "Pick test media" }).click();
			return screen;
		}

		const coverSrc = () => document.querySelector("#field-featured_image img")?.getAttribute("src");

		afterEach(() => {
			vi.unstubAllGlobals();
			mediaPicker.items = [];
		});

		describe("measurement", () => {
			it("saves the measured sha256, contentType and byteSize in featured_image.meta", async () => {
				const fetchMock = serve("abc");
				mediaPicker.items = [localMedia()];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await expect
					.element(screen.getByRole("button", { name: "Remove image" }))
					.toBeInTheDocument();
				await screen.getByRole("button", { name: "Save" }).click();

				expect(fetchMock).toHaveBeenCalledWith(
					"/_emdash/api/media/file/01ABC.png",
					expect.objectContaining({ signal: expect.any(AbortSignal), cache: "no-store" }),
				);
				expect(onSave).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.objectContaining({
							featured_image: expect.objectContaining({
								id: "media-1",
								provider: "local",
								meta: {
									storageKey: "01ABC.png",
									sha256: ABC_SHA256,
									contentType: "image/png",
									byteSize: 3,
								},
							}),
						}),
					}),
				);
			});

			it("does not attach the image, and says so, when its bytes cannot be read", async () => {
				vi.stubGlobal(
					"fetch",
					vi.fn().mockResolvedValue(new Response("missing", { status: 404, headers: pngHeaders })),
				);
				mediaPicker.items = [localMedia()];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);

				await expect.element(screen.getByRole("alert")).toBeInTheDocument();
				await expect
					.element(screen.getByRole("button", { name: "Select image" }))
					.toBeInTheDocument();
				await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
				await screen.getByRole("button", { name: "Save" }).click();
				expect(onSave).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.not.objectContaining({ featured_image: expect.anything() }),
					}),
				);
			});

			it("leaves external-provider media untouched and does not fetch it", async () => {
				const fetchMock = serve("abc");
				mediaPicker.items = [
					localMedia({
						provider: "cloudflare-images",
						storageKey: undefined,
						url: "https://imagedelivery.net/abc/img/public",
						meta: { variants: ["public"] },
					}),
				];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await screen.getByRole("button", { name: "Save" }).click();

				expect(fetchMock).not.toHaveBeenCalled();
				expect(onSave).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.objectContaining({
							featured_image: expect.objectContaining({
								provider: "cloudflare-images",
								meta: { variants: ["public"] },
							}),
						}),
					}),
				);
			});

			it("does not fetch or hold up an image picked from the URL tab (no storageKey)", async () => {
				const fetchMock = serve("abc");
				mediaPicker.items = [
					{
						id: "",
						filename: "x.png",
						mimeType: "image/unknown",
						url: "https://example.com/x.png",
						size: 0,
						width: 10,
						height: 10,
						createdAt: "2025-01-15T10:30:00Z",
					},
				];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await screen.getByRole("button", { name: "Save" }).click();

				expect(fetchMock).not.toHaveBeenCalled();
				const saved = onSave.mock.calls.at(-1)?.[0].data.featured_image;
				expect(saved).toEqual(expect.objectContaining({ id: "", provider: "local" }));
				expect(saved.meta.sha256).toBeUndefined();
			});
		});

		describe("cancellation", () => {
			it("keeps the most recent selection when an earlier one finishes measuring last", async () => {
				let releaseFirst: (response: Response) => void = () => {};
				const first = new Promise<Response>((resolve) => {
					releaseFirst = resolve;
				});
				vi.stubGlobal(
					"fetch",
					vi
						.fn()
						.mockImplementation((url: string) =>
							url.endsWith("FIRST.png")
								? first
								: Promise.resolve(new Response(body("abc"), { headers: pngHeaders })),
						),
				);
				mediaPicker.items = [
					localMedia({
						id: "first",
						storageKey: "FIRST.png",
						url: "/_emdash/api/media/file/FIRST.png",
					}),
					localMedia({
						id: "second",
						storageKey: "SECOND.png",
						url: "/_emdash/api/media/file/SECOND.png",
					}),
				];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await expect
					.element(screen.getByRole("button", { name: "Remove image" }))
					.toBeInTheDocument();
				releaseFirst(new Response(body("different bytes"), { headers: pngHeaders }));
				await new Promise((resolve) => setTimeout(resolve, 50));
				await screen.getByRole("button", { name: "Save" }).click();

				expect(onSave).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.objectContaining({
							featured_image: expect.objectContaining({
								id: "second",
								meta: expect.objectContaining({ storageKey: "SECOND.png", sha256: ABC_SHA256 }),
							}),
						}),
					}),
				);
			});

			it("aborts the superseded request itself when a newer image is chosen", async () => {
				const fetchMock = vi.fn((url: string, init?: RequestInit) =>
					url.endsWith("FIRST.png")
						? new Promise<Response>((_resolve, reject) => {
								init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
									once: true,
								});
							})
						: Promise.resolve(new Response(body("abc"), { headers: pngHeaders })),
				);
				vi.stubGlobal("fetch", fetchMock);
				mediaPicker.items = [
					localMedia({
						id: "first",
						storageKey: "FIRST.png",
						url: "/_emdash/api/media/file/FIRST.png",
					}),
					localMedia({
						id: "second",
						storageKey: "SECOND.png",
						url: "/_emdash/api/media/file/SECOND.png",
					}),
				];

				const screen = await pickAndSave(vi.fn());
				await expect
					.element(screen.getByRole("button", { name: "Remove image" }))
					.toBeInTheDocument();

				expect(signalOf(fetchMock, 0).aborted).toBe(true);
				expect(signalOf(fetchMock, 1).aborted).toBe(false);
			});

			it("aborts the request and keeps the old data when Remove is pressed while verifying", async () => {
				const fetchMock = hangingFetch();
				mediaPicker.items = [localMedia({ id: "b", storageKey: "B.png" })];
				const onSave = vi.fn();
				const screen = await render(
					<ContentEditor
						{...editorProps({ isNew: false, item: itemWithCover("A.png"), onSave })}
					/>,
				);

				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();
				await screen.getByRole("button", { name: "Remove image" }).click();

				expect(signalOf(fetchMock).aborted).toBe(true);
				await expect.element(screen.getByRole("status")).not.toBeInTheDocument();
				await screen.getByRole("button", { name: "Save" }).click();
				expect(onSave.mock.calls.at(-1)?.[0].data.featured_image).toBeFalsy();
			});

			it("aborts the request when the editor unmounts while verifying", async () => {
				const fetchMock = hangingFetch();
				mediaPicker.items = [localMedia()];
				const screen = await render(<ContentEditor {...editorProps()} />);

				await screen.getByRole("button", { name: "Select image" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();
				await screen.unmount();

				expect(signalOf(fetchMock).aborted).toBe(true);
			});

			it("drops a pending selection when the editor data is restored or reset", async () => {
				const { fetchMock, release } = gatedFetch("abc");
				mediaPicker.items = [localMedia({ id: "b", storageKey: "B.png" })];
				const props = editorProps({ isNew: false, item: itemWithCover("A.png") });
				const screen = await render(<ContentEditor {...props} />);

				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();

				// e.g. a revision restore: the parent hands the editor different item data
				await screen.rerender(
					<ContentEditor
						{...props}
						item={itemWithCover("RESTORED.png", { updatedAt: "2025-02-01T00:00:00Z" })}
					/>,
				);
				await vi.waitFor(() => expect(coverSrc()).toBe("/_emdash/api/media/file/RESTORED.png"));

				release();
				await new Promise((resolve) => setTimeout(resolve, 100));

				expect(coverSrc()).toBe("/_emdash/api/media/file/RESTORED.png");
				expect(signalOf(fetchMock).aborted).toBe(true);
				await expect.element(screen.getByRole("status")).not.toBeInTheDocument();
			});
		});

		describe("content owner", () => {
			it("keeps a pending selection when the same item is re-rendered with equal values", async () => {
				const { fetchMock, release } = gatedFetch("abc");
				mediaPicker.items = [localMedia({ id: "pick", storageKey: "PICK.png" })];
				const props = editorProps({ isNew: false, item: itemWithCover("SHARED.png") });
				const screen = await render(<ContentEditor {...props} />);

				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();

				// A refetch hands the editor a new object whose watched values are all equal
				await screen.rerender(<ContentEditor {...props} item={itemWithCover("SHARED.png")} />);
				await screen.rerender(<ContentEditor {...props} item={itemWithCover("SHARED.png")} />);
				await expect.element(screen.getByRole("status")).toBeInTheDocument();
				expect(signalOf(fetchMock).aborted).toBe(false);

				release();
				await expect.poll(coverSrc).toBe("/_emdash/api/media/file/PICK.png");
			});

			// Everything the editor watches (updatedAt, data, slug, status) is identical between the
			// two owners, so only the owner identity can tell the switch apart.
			it("drops a pending selection when only the item id changes (cached route switch)", async () => {
				const { fetchMock, release } = gatedFetch("abc");
				mediaPicker.items = [localMedia({ id: "pick", storageKey: "PICK.png" })];
				const props = editorProps({
					isNew: false,
					item: itemWithCover("SHARED.png", { id: "item-A" }),
				});
				const screen = await render(<ContentEditor {...props} />);

				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();

				await screen.rerender(
					<ContentEditor {...props} item={itemWithCover("SHARED.png", { id: "item-B" })} />,
				);
				await expect.element(screen.getByRole("status")).not.toBeInTheDocument();

				release();
				await new Promise((resolve) => setTimeout(resolve, 100));

				expect(coverSrc()).toBe("/_emdash/api/media/file/SHARED.png");
				expect(signalOf(fetchMock).aborted).toBe(true);
			});

			it("drops a pending selection when only the collection changes", async () => {
				const { fetchMock, release } = gatedFetch("abc");
				mediaPicker.items = [localMedia({ id: "pick", storageKey: "PICK.png" })];
				const props = editorProps({ isNew: false, item: itemWithCover("SHARED.png") });
				const screen = await render(<ContentEditor {...props} />);

				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				await expect.element(screen.getByRole("status")).toBeInTheDocument();

				await screen.rerender(<ContentEditor {...props} collection="pages" />);
				await expect.element(screen.getByRole("status")).not.toBeInTheDocument();

				release();
				await new Promise((resolve) => setTimeout(resolve, 100));

				expect(coverSrc()).toBe("/_emdash/api/media/file/SHARED.png");
				expect(signalOf(fetchMock).aborted).toBe(true);
			});
		});

		describe("saving while verifying", () => {
			it("ignores a direct form submit while an image is verifying", async () => {
				const { release } = gatedFetch("abc");
				mediaPicker.items = [localMedia()];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await expect.element(screen.getByRole("status")).toBeInTheDocument();
				document.querySelector("form")?.requestSubmit();
				await new Promise((resolve) => setTimeout(resolve, 50));
				expect(onSave).not.toHaveBeenCalled();

				release();
				await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
			});

			it("holds autosave while an image is verifying", async () => {
				const { release } = gatedFetch("abc");
				mediaPicker.items = [localMedia({ id: "pick", storageKey: "PICK.png" })];
				const onAutosave = vi.fn();
				const screen = await render(
					<ContentEditor
						{...editorProps({ isNew: false, item: itemWithCover("A.png"), onAutosave })}
					/>,
				);

				// Dirty the form so an autosave is due, then start a selection that stays pending
				await screen.getByLabelText("Title").fill("Edited title");
				await screen.getByRole("button", { name: "Change" }).click();
				await screen.getByRole("button", { name: "Pick test media" }).click();
				// With onAutosave set the editor has its own status region, so match ours by text
				await expect.element(screen.getByText("Verifying image…")).toBeInTheDocument();

				// Longer than the editor's 2s autosave delay
				await new Promise((resolve) => setTimeout(resolve, 2500));
				expect(onAutosave).not.toHaveBeenCalled();

				release();
			});

			it("disables Save until the selection has been applied", async () => {
				const { release } = gatedFetch("abc");
				mediaPicker.items = [localMedia()];
				const onSave = vi.fn();

				const screen = await pickAndSave(onSave);
				await expect.element(screen.getByRole("status")).toBeInTheDocument();
				await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();
				expect(onSave).not.toHaveBeenCalled();

				release();
				await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
				await screen.getByRole("button", { name: "Save" }).click();
				expect(onSave).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.objectContaining({
							featured_image: expect.objectContaining({
								meta: expect.objectContaining({ sha256: ABC_SHA256 }),
							}),
						}),
					}),
				);
			});
		});
	});
});
