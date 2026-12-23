import type { ParsedProgress } from "./parser";

const NUMBER = String.raw`\d+(?:\.\d+)?`;
const NAMES: Record<ParsedProgress["type"], string> = { clock: "(?:E|Clock)", track: "Track", timer: "Timer" };

function format(value: number): string {
	return String(parseFloat(value.toFixed(4)));
}

/**
 * Change the value of one clock, track or timer in a line. The value in the
 * line counts, not the one shown in the panel, which can be out of date.
 * Returns null if the line has no such tag.
 */
export function changeProgress(line: string, type: ParsedProgress["type"], name: string, delta: number): string | null {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	// The value, or for "[E:Alarm 2/6 -> 3/6]" the last one
	const tag = new RegExp(
		String.raw`(\[${NAMES[type]}:\s*${escaped}\s+(?:${NUMBER}(?:/${NUMBER})?\s*->\s*)?)(${NUMBER})((?:/${NUMBER})?\])`,
		"g"
	);
	// The panel shows the last tag with a name
	const last = [...line.matchAll(tag)].pop();
	if (!last || last.index === undefined) return null;
	const [whole, before = "", value = "0", after = ""] = last;
	const next = Math.max(0, parseFloat(value) + delta);
	return `${line.slice(0, last.index)}${before}${format(next)}${after}${line.slice(last.index + whole.length)}`;
}
