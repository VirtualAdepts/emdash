/** Tracks image reads across all fields in one editor, including nested fields. */
export class MediaCheckScope {
	private readonly checks = new Set<AbortController>();

	constructor(private readonly changed: (pending: number) => void = () => {}) {}

	get pending(): boolean {
		return this.checks.size > 0;
	}

	begin() {
		const controller = new AbortController();
		this.checks.add(controller);
		this.changed(this.checks.size);
		const finish = () => {
			if (this.checks.delete(controller)) this.changed(this.checks.size);
		};
		return {
			signal: controller.signal,
			current: () => this.checks.has(controller) && !controller.signal.aborted,
			finish,
			cancel: () => {
				controller.abort();
				finish();
			},
		};
	}

	/** Invalidates results before aborting reads, even when a transport ignores abort. */
	cancelAll() {
		const checks = [...this.checks];
		this.checks.clear();
		for (const controller of checks) controller.abort();
		if (checks.length) this.changed(0);
	}
}
