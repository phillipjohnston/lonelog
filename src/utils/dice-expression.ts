/**
 * Finds dice rolls in a line of text, together with their earlier results.
 *
 * Only the roll itself is ever rolled or rewritten. Everything around it is
 * prose: numbers in it are not modifiers, and "Would Frodo" has no Fate die.
 */

export interface DiceExpression {
	/** Offset of the roll in the text. */
	start: number;
	/** Offset after the roll, its earlier result, and its target. */
	end: number;
	/** What to roll, e.g. "2d6 + 1" or "d20+5 vs TN 15". */
	notation: string;
	/** The roll as written, up to where the result goes. */
	head: string;
	/** A target that was written after the result, e.g. " vs TN 15". */
	tail: string;
}

const DICE = String.raw`\d*d(?:\d+|f)!?(?:[kd][hl]?\d*)?(?![A-Za-z0-9])`;
const SUM = String.raw`(?:\d+\s*[+-]\s*)?${DICE}(?:\s*[+-]\s*(?:${DICE}|\d+(?![A-Za-z0-9])))*`;
const TARGET = String.raw`\s*(?:vs|>=|<=|≥|≤|!=|>|<)\s*(?:[A-Za-z]{1,6}\s*)?\d+`;
const FLAG = String.raw`(?:\s+[SF](?![A-Za-z]))?`;
const VALUE = String.raw`(?:[+-]?\d+|[+-])`;
// "=9", or in detail mode "=6,5,4,2  (High=6) (Low=2) (+1) = 18"
const RESULT = String.raw`\s*=\s*${VALUE}(?:,${VALUE})*(?:\s+\((?:[^()=]*=\s*-?\d+|[+-]\d+)\))*(?:\s*=\s*[+-]?\d+)?${FLAG}`;

const EXPRESSION = new RegExp(`(?<![A-Za-z0-9])(${SUM})(${TARGET})?(${FLAG})(${RESULT})?(${TARGET}${FLAG})?`, "gi");

export function findDice(text: string): DiceExpression[] {
	// Context such as "[power-2]" is not part of the roll. Keep the offsets.
	const masked = text.replace(/\[[^\]]*\]/g, (context) => " ".repeat(context.length));
	return [...masked.matchAll(EXPRESSION)].map((match) => {
		const start = match.index ?? 0;
		const [whole, sum = "", target = "", flag = "", , lateTarget = ""] = match;
		// A target can only follow the roll or its result, not both
		const tail = target ? "" : lateTarget.replace(/\s+[SF]$/, "");
		const headEnd = start + sum.length + target.length;
		return {
			start,
			end: target ? start + whole.length - lateTarget.length : start + whole.length,
			notation: `${sum}${target || tail}${flag}`.trim(),
			head: text.slice(start, headEnd),
			tail,
		};
	});
}
