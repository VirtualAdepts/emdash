import * as React from "react";

import type { MediaItem } from "../../lib/api.js";
import { MediaCheckScope } from "../../lib/media-check-scope.js";
import { canonicalMediaProviderId, measureMediaIdentity } from "../../lib/media-utils.js";

export const MediaCheckContext = React.createContext<MediaCheckScope | null>(null);

/** Commits only the latest selection, after measuring local bytes. */
export function useMeasuredSelection(value: unknown) {
	const parent = React.useContext(MediaCheckContext);
	const [local] = React.useState(() => new MediaCheckScope());
	const scope = parent ?? local;
	const active = React.useRef<ReturnType<MediaCheckScope["begin"]> | null>(null);
	const [state, setState] = React.useState<"idle" | "checking" | "failed">("idle");
	const valueKey = JSON.stringify(value);
	const cancel = React.useCallback(() => {
		const check = active.current;
		active.current = null;
		check?.cancel();
	}, []);
	React.useLayoutEffect(() => {
		setState("idle");
		return cancel;
	}, [valueKey, scope, cancel]);

	const select = React.useCallback(
		(item: MediaItem, commit: (identity: Record<string, unknown>) => void) => {
			cancel();
			if (canonicalMediaProviderId(item.provider) !== "local") {
				setState("idle");
				commit({});
				return;
			}
			if (!item.storageKey) {
				setState("failed");
				return;
			}
			const check = scope.begin();
			active.current = check;
			check.signal.addEventListener(
				"abort",
				() => {
					if (active.current !== check) return;
					active.current = null;
					setState("idle");
				},
				{ once: true },
			);
			setState("checking");
			void measureMediaIdentity(item, { signal: check.signal }).then(
				(identity) => {
					if (!check.current() || active.current !== check) return;
					check.finish();
					active.current = null;
					setState("idle");
					commit({ ...identity });
					return undefined;
				},
				() => {
					if (!check.current() || active.current !== check) return;
					check.finish();
					active.current = null;
					setState("failed");
					return undefined;
				},
			);
		},
		[cancel, scope],
	);
	return { select, cancel, state };
}
