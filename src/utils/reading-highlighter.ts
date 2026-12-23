/**
 * Lonelog Syntax Highlighter — Reading Mode
 * Handles reading-mode highlighting for ```lonelog code blocks AND global document notation.
 * Uses shared tokenizer for consistent highlighting across modes.
 */

import { App, MarkdownPostProcessorContext, Notice, TFile } from "obsidian";
import { tokenizeLines, getTokenClass, Token } from "./lonelog-tokenizer";
import { DiceRoller } from "./dice-roller";
import { CardRoller } from "./card-roller";
import { TableResolver } from "./table-resolver";
import { RollManager } from "./roll-manager";
import { findSourceLine } from "./source-line";
import { LonelogSettings, getParserOptions } from "../settings";

function asString(value: unknown): string {
	return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

/**
 * Change the line of the note that a rendered line came from. `change` gets the
 * line without a prefix such as "> ", and returns the new one, or null to leave
 * the note alone.
 */
async function changeSourceLine(
	app: App,
	ctx: MarkdownPostProcessorContext,
	blockEl: HTMLElement,
	rawLine: string,
	lineIndexInBlock: number | null,
	change: (text: string, lines: string[], index: number) => string | null
): Promise<void> {
	const section = ctx.getSectionInfo(blockEl);
	const file = app.vault.getAbstractFileByPath(ctx.sourcePath);
	if (!section || !(file instanceof TFile)) return;

	let found = false;
	await app.vault.process(file, (data) => {
		const lines = data.split("\n");
		const expected = lineIndexInBlock === null ? undefined : section.lineStart + lineIndexInBlock;
		const index = findSourceLine(lines, rawLine, section, expected);
		if (index === null) return data;
		found = true;
		const line = lines[index] ?? "";
		const start = line.lastIndexOf(rawLine.trim());
		const changed = change(line.slice(start), lines, index);
		if (changed === null) return data;
		lines[index] = line.slice(0, start) + changed;
		return lines.join("\n");
	});
	if (!found) new Notice("The note has changed since it was displayed, or has this line twice. Nothing was rolled.");
}

/**
 * Renders a single line of Lonelog notation into a target element.
 * Adds interactive dice buttons if enabled.
 */
function renderLine(
	app: App,
	settings: LonelogSettings,
	rawLine: string,
	tokens: Token[],
	container: HTMLElement,
	ctx: MarkdownPostProcessorContext,
	lineIndexInBlock: number | null, // null if not in a code block
	blockEl: HTMLElement // The element that defines the context for line number mapping
): void {
	const lineEl = container.createDiv({ cls: "ll-line" });

	// Render each token as a span (or text node if plain text)
	for (const token of tokens) {
		if (token.type === "text") {
			lineEl.appendChild(container.ownerDocument.createTextNode(token.text));
		} else {
			lineEl.createSpan({
				cls: getTokenClass(token.type, "ll"),
				text: token.text,
			});
		}
	}

	// Add 🎲 button if it's a rollable line (d:, ?, tbl:, or gen:)
	const trimmedLine = asString(rawLine).trimStart().toLowerCase();
	const isIndented = rawLine.startsWith(" ") || rawLine.startsWith("\t");
	
	if (
		settings.enableDiceRoller &&
		(trimmedLine.startsWith("d:") ||
			trimmedLine.startsWith("?") ||
			trimmedLine.startsWith("tbl:") ||
			trimmedLine.startsWith("gen:") ||
			isIndented)
	) {
		const notation = DiceRoller.extractNotation(rawLine);
		if (notation && RollManager.canRoll(notation, settings)) {
			const btn = lineEl.createSpan({
				cls: "lonelog-dice-widget",
				text: "🎲",
				attr: { title: `Roll ${notation} (inserts result)`, role: "button", tabindex: "0" },
			});

			const doRoll = () => changeSourceLine(app, ctx, blockEl, rawLine, lineIndexInBlock, (text, lines, index) => {
				const tables = TableResolver.parseTables(lines.join("\n"));
				if (!text.toLowerCase().startsWith("gen:")) return RollManager.processLine(text, settings, tables);
				// A generator rolls the indented lines below it
				for (let i = index + 1; i < lines.length; i++) {
					const line = lines[i] ?? "";
					if (/^\s+\S/.test(line)) lines[i] = RollManager.processLine(line, settings, tables);
					else if (line.trim() !== "") break;
				}
				return text;
			});

			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				void doRoll();
			});
			btn.addEventListener("keydown", (e: KeyboardEvent) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					e.stopPropagation();
					void doRoll();
				}
			});
		}
	}
	
	// Add 🎴 button if it's a card notation directly on the line
	if (settings.enableCardAddon) {
		const cardRequests = CardRoller.extractCardRequests(rawLine);
		if (cardRequests.length > 0) {
			const notation = cardRequests.map(c => c.original).join(", ");
			const btn = lineEl.createSpan({
				cls: "lonelog-card-widget lonelog-dice-widget",
				text: "🎴",
				attr: { title: `Draw ${notation}`, role: "button", tabindex: "0" },
			});

			const doDraw = () => changeSourceLine(app, ctx, blockEl, rawLine, lineIndexInBlock, (text) =>
				CardRoller.processLine(text, settings.inlineCardDescriptions)
			);

			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				void doDraw();
			});
			btn.addEventListener("keydown", (e: KeyboardEvent) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					e.stopPropagation();
					void doDraw();
				}
			});
		}
	}
}

/**
 * Markdown code block processor for ```lonelog blocks.
 */
export const lonelogBlockProcessor = (app: App, settings: LonelogSettings) => (
	source: string,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext
): void => {
	const pre = el.createEl("pre", { cls: "ll-block" });
	const lines = source.split("\n");

	if (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
		lines.pop();
	}

	const tokenLines = tokenizeLines(lines, getParserOptions(settings));

	lines.forEach((rawLine, index) => {
		// In a code block, line 0 is the fence, so first content line is offset 1
		renderLine(app, settings, rawLine, tokenLines[index] || [], pre, ctx, index + 1, el);
	});
};

/**
 * Global Markdown post-processor for standard document elements.
 * Scans paragraphs, list items, etc. for Lonelog notation.
 */
export const lonelogGlobalProcessor = (app: App, settings: LonelogSettings) => (
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext
): void => {
	// Skip if inside a code block (already handled by specialized processor or ignored)
	if (el.tagName === "PRE" || el.closest("pre")) return;

	// Target elements that typically contain single-line notation
	const targets = el.querySelectorAll("p, li, blockquote");
	if (targets.length === 0 && (el.tagName === "P" || el.tagName === "LI" || el.tagName === "BLOCKQUOTE")) {
		// el itself might be a target depending on how Obsidian calls the processor
		processTarget(el, app, settings, ctx);
	} else {
		targets.forEach(target => processTarget(target as HTMLElement, app, settings, ctx));
	}
};

function processTarget(
	target: HTMLElement,
	app: App,
	settings: LonelogSettings,
	ctx: MarkdownPostProcessorContext
): void {
	// Rendering replaces the content by its text, which would remove links,
	// images, checkboxes and nested lists. Leave anything but plain text alone.
	if (Array.from(target.children).some((child) => child.tagName !== "BR")) return;

	// Only process if the text content starts with a Lonelog symbol or contains inline tags
	const text = typeof target.innerText === "string" ? target.innerText : target.textContent ?? "";
	const trimmed = text.trimStart();
	
	// Fast check: does it look like Lonelog?
	const isLonelog = /^(?:[?@]|d:)|=>|->|\[#?\w+:/.test(trimmed);
	if (!isLonelog) return;

	// We'll replace the content with rendered Lonelog lines
	// Warning: This might break other Obsidian plugins that rely on the original DOM structure
	// but for plain text notation it is generally safe.
	const rawLines = text.split("\n");
	const tokenLines = tokenizeLines(rawLines);
	target.empty();
	target.addClass("ll-global-container");
	
	rawLines.forEach((line, idx) => {
		// The section can be a whole list, so the line is looked up by its text
		renderLine(app, settings, line, tokenLines[idx] || [], target, ctx, null, target);
	});
}
