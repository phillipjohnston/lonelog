/** Modules that only exist in this fork. */
jest.mock("obsidian", () => ({ Notice: class {} }), { virtual: true });

import { needsLastUpdate } from "../src/commands/frontmatter";
import { localToday } from "../src/utils/date";
import { changeProgress } from "../src/utils/progress-tag";
import { findSourceLine } from "../src/utils/source-line";

test("today is the local date", () => {
	expect(localToday(new Date(2026, 11, 23, 23, 59))).toBe("2026-12-23");
	expect(localToday(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
});

test("last_update only changes in notes set up by the plugin", () => {
	expect(needsLastUpdate({ ruleset: "TOR", last_update: "2026-01-01" }, "2026-01-02")).toBe(true);
	expect(needsLastUpdate({ ruleset: "TOR", last_update: "2026-01-02" }, "2026-01-02")).toBe(false);
	expect(needsLastUpdate({ start_date: "2026-01-01" }, "2026-01-02")).toBe(false);
	expect(needsLastUpdate({ start_date: "2026-01-01", last_update: "x" }, "2026-01-02")).toBe(false);
	expect(needsLastUpdate(undefined, "2026-01-02")).toBe(false);
});

test.each([
	["[E:Alarm 2/6] and [E:Doom 1/4]", "clock", "Doom", 1, "[E:Alarm 2/6] and [E:Doom 2/4]"],
	["[Clock:Alarm 2/6]", "clock", "Alarm", -1, "[Clock:Alarm 1/6]"],
	["[E:Alarm 2/6 ->3/6]", "clock", "Alarm", 1, "[E:Alarm 2/6 ->4/6]"],
	["[Track:Vow (old) 0.5/10]", "track", "Vow (old)", 1, "[Track:Vow (old) 1.5/10]"],
	["[Track:Doom 0]", "track", "Doom", -1, "[Track:Doom 0]"],
	["[Timer:Torch 3]", "timer", "Torch", -1, "[Timer:Torch 2]"],
	["[Timer:Torch 3]", "timer", "Lamp", 1, null],
] as const)("changing progress in %s", (line, type, name, delta, expected) => {
	expect(changeProgress(line, type, name, delta)).toBe(expected);
});

test("a rendered line is found again, or not at all", () => {
	const lines = ["```lonelog", "d: 2d6", "d: 1d20", "```", "> d: 1d8", "- same", "- same"];
	const section = { lineStart: 0, lineEnd: 6 };
	expect(findSourceLine(lines, "d: 1d20", section, 2)).toBe(2);
	expect(findSourceLine(lines, "d: 1d20", section, 1)).toBe(2);
	expect(findSourceLine(lines, "d: 1d8", section)).toBe(4);
	expect(findSourceLine(lines, "same", section)).toBeNull();
	expect(findSourceLine(lines, "gone", section, 1)).toBeNull();
});
