import type { App, TFile, WorkspaceLeaf } from "obsidian";

/** Go to a line of a note, without replacing the view (`from`) that the link is in. */
export async function openAtLine(app: App, file: TFile | null, line: number, from: WorkspaceLeaf): Promise<void> {
	if (!file) return;
	const { workspace } = app;
	const showsFile = (leaf: WorkspaceLeaf | null) => leaf?.getViewState().state?.file === file.path;
	const recent = workspace.getMostRecentLeaf();
	const open = showsFile(recent) ? recent : workspace.getLeavesOfType("markdown").find(showsFile);
	const leaf = open ?? workspace.getLeaf(recent === from ? "tab" : false);
	// Unlike moving the cursor, this works in reading view as well
	await leaf.openFile(file, { active: true, eState: { line } });
	await workspace.revealLeaf(leaf);
}

/** Empty a panel to draw it again. It stays scrolled where it was, unless it shows another note now. */
export function clearForRedraw(container: HTMLElement, sameNote: boolean): void {
	const { scrollTop } = container;
	container.empty();
	if (!sameNote || scrollTop === 0) return;
	// The new content is drawn right after this
	container.ownerDocument.defaultView?.requestAnimationFrame(() => (container.scrollTop = scrollTop));
}
