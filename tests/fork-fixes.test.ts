/** Bugs fixed in this fork. Kept apart from the upstream tests, so that merging stays easy. */
jest.mock(
	"obsidian",
	() => {
		const quote = (v: string) => (/^[\w-]*$/.test(v) ? v : JSON.stringify(v));
		return {
			Modal: class {},
			Notice: class {},
			TFile: class {},
			EditorSuggest: class { constructor(public app: unknown) {} },
			PluginSettingTab: class {},
			Setting: class {},
			getFrontMatterInfo: (text: string) => {
				const match = /^---\n([\s\S]*?)---\n/.exec(text);
				return match
					? { exists: true, frontmatter: match[1], from: 4, to: 4 + match[1]!.length, contentStart: match[0].length }
					: { exists: false, frontmatter: "", from: 0, to: 0, contentStart: 0 };
			},
			parseYaml: (yaml: string) => {
				if (yaml.includes("{[")) throw new Error("bad YAML");
				const entries = yaml.split("\n").filter(Boolean).map((line) => line.split(/:\s*/, 2) as [string, string]);
				return Object.fromEntries(entries);
			},
			stringifyYaml: (value: Record<string, string>) =>
				Object.entries(value).map(([key, v]) => `${key}: ${quote(v)}\n`).join(""),
		};
	},
	{ virtual: true }
);

import type { App, Editor, EditorSuggestContext } from "obsidian";
import * as templates from "../src/commands/templates";
import { DEFAULT_SETTINGS, type LonelogSettings } from "../src/settings";
import { LonelogAutoComplete } from "../src/utils/autocomplete";
import { CardRoller } from "../src/utils/card-roller";
import { DiceRoller } from "../src/utils/dice-roller";
import { AdvancedDiceRoller } from "../src/utils/advanced-dice-roller";
import { NotationParser } from "../src/utils/parser";
import { RollManager } from "../src/utils/roll-manager";
import { TableResolver, type TableDefinition } from "../src/utils/table-resolver";

interface Pos { line: number; ch: number }

class FakeEditor {
	from: Pos = { line: 0, ch: 0 };
	to: Pos = { line: 0, ch: 0 };
	constructor(public text: string) {}
	offset(pos: Pos): number {
		const lines = this.text.split("\n");
		return Math.min(lines.slice(0, pos.line).reduce((sum, line) => sum + line.length + 1, 0) + pos.ch, this.text.length);
	}
	offsetToPos(offset: number): Pos {
		const lines = this.text.slice(0, offset).split("\n");
		return { line: lines.length - 1, ch: lines[lines.length - 1]!.length };
	}
	getValue() { return this.text; }
	getLine(line: number) { return this.text.split("\n")[line] ?? ""; }
	getCursor(which?: string) { return which === "from" ? this.from : this.to; }
	setCursor(pos: Pos) { this.from = this.to = pos; }
	getSelection() { return this.text.slice(this.offset(this.from), this.offset(this.to)); }
	replaceRange(text: string, from: Pos, to: Pos = from) {
		this.text = this.text.slice(0, this.offset(from)) + text + this.text.slice(this.offset(to));
	}
	replaceSelection(text: string) { this.replaceRange(text, this.from, this.to); }
}

const asEditor = (editor: FakeEditor) => editor as unknown as Editor;
const settings = (changes: Partial<LonelogSettings> = {}): LonelogSettings => ({ ...DEFAULT_SETTINGS, ...changes });
const noTables = new Map<string, TableDefinition>();
const process = (line: string, changes?: Partial<LonelogSettings>, tables = noTables) =>
	RollManager.processLine(line, settings(changes), tables);

/** Every die shows this share of its sides: 0 is the lowest, just under 1 the highest. */
function fixDice(share: number) {
	jest.spyOn(Math, "random").mockReturnValue(share);
}

afterEach(() => jest.restoreAllMocks());

describe("only the roll is rolled", () => {
	beforeEach(() => fixDice(0.5)); // d6=4, d20=11

	test.each([
		["? Are there 3 guards? (d6)", "? Are there 3 guards? (d6=4)"],
		["? Would Frodo follow? (d6=6)", "? Would Frodo follow? (d6=4)"],
		["d: Stealth d20+3 vs DC 12", "d: Stealth d20+3 vs DC 12=14 S"],
		["d: d20+5=2 F -> Fail", "d: d20+5=16 -> Fail"],
		["d: d20+5=6 vs TN 15 -> Fail", "d: d20+5=16 vs TN 15 S -> Fail"],
		["d: 2d6=5 (stealth)", "d: 2d6=8 (stealth)"],
		["d: 2d6=5, 1d20=3", "d: 2d6=8, 1d20=11"],
		["d: 2d6 [power-2] + 1", "d: 2d6 [power-2] + 1=9"],
	])("%s", (line, expected) => expect(process(line)).toBe(expected));

	test.each(["? Would Frodo follow?", "  Note: 3 guards", "  HP: 12/20", "d: 4d6kh3", "d: 99999999d6", "d: 1d0"])(
		"%s is left alone",
		(line) => expect(process(line)).toBe(line)
	);

	test("rolling again gives the same line in detail mode", () => {
		const detail = { diceDetailMode: true };
		const once = process("d: 2d6+1 vs 8", detail);
		expect(once).toBe("d: 2d6+1 vs 8=4,4  (High=4) (Low=4) (+1) = 9 S");
		expect(process(once, detail)).toBe(once);
	});

	test("the advanced roller keeps the highest", () => {
		expect(process("d: 4d6kh3", { enableDiceNotationAddon: true })).toBe("d: 4d6kh3=12");
		expect(AdvancedDiceRoller.roll("99999999d6")).toBeNull();
	});
});

test("a table is found by its whole name, and the modifier counts", () => {
	fixDice(0);
	const tables = TableResolver.parseTables("tbl: Wildfire (d6)\n  1: Smoke\n  2: Flames\n");
	expect(process("tbl: Wildfire d6", {}, tables)).toBe("tbl: Wildfire d6=1 -> Smoke");
	expect(process("tbl: Wildfire d6+1=6 -> Old", {}, tables)).toBe("tbl: Wildfire d6+1=2 -> Flames");
});

test("two draws on one line are two cards", () => {
	const values = [0.1, 0.1, 0.1, 0.9, 0.9, 0.9];
	jest.spyOn(Math, "random").mockImplementation(() => values.shift() ?? 0.5);
	const [first, second] = CardRoller.processLine("d: draw, draw", false)!.replace("d: ", "").split(", ");
	expect(first).not.toBe(second);
	expect(second).toMatch(/^draw=./);
});

test("a joker has no description if those are off", () => {
	fixDice(0);
	expect(CardRoller.drawStandard(false)).toBe("RJkr");
});

describe("threads", () => {
	const text = "[Thread:Find the ring|Open]\n[Thread:Find the ring|Closed]\n[#Thread:Find the ring]\n[Thread:";
	const complete = (content: string, name: string) => {
		const editor = new FakeEditor(content);
		const line = content.split("\n").length - 1;
		const ch = editor.getLine(line).length;
		const context = { editor: asEditor(editor), start: { line, ch }, end: { line, ch }, query: "" } as unknown as EditorSuggestContext;
		const suggest = new LonelogAutoComplete({} as App);
		(suggest as unknown as { context: unknown }).context = context;
		const suggestion = (suggest.getSuggestions(context) as Array<{ name: string }>).find((s) => s.name === name)!;
		suggest.selectSuggestion(suggestion as never, {} as KeyboardEvent);
		return editor;
	};

	test("a mention does not open a closed thread", () => {
		expect(NotationParser.parse(text).threads.get("Find the ring")?.state).toBe("Closed");
	});

	test("completing a closed thread keeps it closed, with the cursor at the end", () => {
		const editor = complete(text, "Find the ring");
		expect(editor.getLine(3)).toBe("[Thread:Find the ring|Closed");
		expect(editor.getCursor().ch).toBe(editor.getLine(3).length);
	});

	test("a track without a maximum completes without one", () => {
		expect(complete("[Track:Doom 3]\n[Track:", "Doom").getLine(1)).toBe("[Track:Doom 3");
	});
});

describe("code blocks", () => {
	const toggle = (text: string, from: Pos, to: Pos) => {
		const editor = new FakeEditor(text);
		editor.from = from;
		editor.to = to;
		templates.TemplateCommands.toggleCodeBlock(asEditor(editor));
		return editor.text;
	};

	test("unwrapping keeps the parts of the lines that were not selected", () => {
		expect(toggle("a\n```lonelog\nfirst line\nlast line\n```\nb", { line: 2, ch: 6 }, { line: 3, ch: 4 }))
			.toBe("a\nfirst line\nlast line\nb");
	});

	test("wrapping puts the fences on their own lines", () => {
		expect(toggle("before d: 2d6 after\nnext", { line: 0, ch: 7 }, { line: 0, ch: 13 }))
			.toBe("```lonelog\nbefore d: 2d6 after\n```\nnext");
	});

	test("a block in another language is not unwrapped", () => {
		expect(toggle("```js\nx\n```", { line: 1, ch: 0 }, { line: 1, ch: 1 })).toBe("```js\n```lonelog\nx\n```\n```");
	});
});

test("scene S3z is followed by S3za", () => {
	const editor = new FakeEditor("## Session 1\n### S3z *Memory*\n");
	editor.setCursor({ line: 2, ch: 0 });
	expect(templates.TemplateCommands.getNextSceneNumber(asEditor(editor))).toBe("S3za");
});

test("the original roller still sums simple rolls", () => {
	fixDice(0.5);
	expect(DiceRoller.roll("2d6+1")?.total).toBe(9);
});

describe("campaign header", () => {
	const insert = (text: string) => {
		const editor = new FakeEditor(text);
		const done = templates.insertProperties(asEditor(editor), { title: "Ruins: Part 1", pcs: "[PC:Alex|HP 8]" });
		return { done, text: editor.text };
	};

	test("values are quoted", () => {
		expect(insert("Text").text).toBe('---\ntitle: "Ruins: Part 1"\npcs: "[PC:Alex|HP 8]"\n---\nText');
	});

	test("existing properties are kept, and only missing ones added", () => {
		expect(insert("---\ntitle: Mine\ntags: x\n---\nText").text)
			.toBe('---\ntitle: Mine\ntags: x\npcs: "[PC:Alex|HP 8]"\n---\nText');
	});

	test("a note with invalid properties is left alone", () => {
		expect(insert("---\ntitle: {[\n---\n")).toEqual({ done: false, text: "---\ntitle: {[\n---\n" });
	});
});
