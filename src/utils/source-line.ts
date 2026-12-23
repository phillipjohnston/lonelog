/**
 * Find the line of a note that a rendered line came from, or null if that is
 * not certain. `expected` is where it should be; the note can have changed
 * since it was rendered. The line in the note can have a prefix, such as "> "
 * or "- ".
 */
export function findSourceLine(
	lines: string[],
	rendered: string,
	section: { lineStart: number; lineEnd: number },
	expected?: number
): number | null {
	const text = rendered.trim();
	const matches = (index: number) => lines[index]?.trimEnd().endsWith(text) ?? false;
	if (!text) return null;
	if (expected !== undefined && matches(expected)) return expected;
	const found: number[] = [];
	for (let i = section.lineStart; i <= section.lineEnd; i++) if (matches(i)) found.push(i);
	return found.length === 1 ? found[0]! : null;
}
