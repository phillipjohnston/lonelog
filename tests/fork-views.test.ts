/** The helpers the panels share. */
import type { App, TFile, WorkspaceLeaf } from "obsidian";
import { clearForRedraw, openAtLine } from "../src/ui/view-helpers";

function leafShowing(path?: string) {
	const opened: unknown[] = [];
	const leaf = {
		getViewState: () => ({ state: { file: path } }),
		openFile: (_: TFile, options: unknown) => { opened.push(options); return Promise.resolve(); },
	} as unknown as WorkspaceLeaf;
	return { leaf, opened };
}

async function jump(options: { recent: "panel" | "other"; noteIsOpen: boolean }) {
	const [panel, other, note, created] = [leafShowing(), leafShowing("b.md"), leafShowing("a.md"), leafShowing()];
	const app = {
		workspace: {
			getMostRecentLeaf: () => (options.recent === "panel" ? panel : other).leaf,
			getLeavesOfType: () => [other.leaf, ...(options.noteIsOpen ? [note.leaf] : [])],
			getLeaf: (kind: string | false) => (kind === "tab" ? created : options.recent === "panel" ? panel : other).leaf,
			revealLeaf: () => Promise.resolve(),
		},
	} as unknown as App;
	await openAtLine(app, { path: "a.md" } as never, 7, panel.leaf);
	return Object.entries({ panel, other, note, created }).filter(([, l]) => l.opened.length > 0).map(([name]) => name);
}

test("a link in a dashboard doesn't replace the dashboard", async () => {
	expect(await jump({ recent: "panel", noteIsOpen: true })).toEqual(["note"]);
	expect(await jump({ recent: "panel", noteIsOpen: false })).toEqual(["created"]);
	expect(await jump({ recent: "other", noteIsOpen: false })).toEqual(["other"]);
});

test("a panel stays scrolled when it is drawn again", () => {
	const container = {
		scrollTop: 120,
		empty() { this.scrollTop = 0; },
		ownerDocument: { defaultView: { requestAnimationFrame: (run: () => void) => run() } },
	};
	clearForRedraw(container as unknown as HTMLElement, true);
	expect(container.scrollTop).toBe(120);
	clearForRedraw(container as unknown as HTMLElement, false);
	expect(container.scrollTop).toBe(0);
});
