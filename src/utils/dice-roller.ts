/**
 * Dice Roller Utility
 * Handles parsing and rolling of standard RPG dice notation (ndm + mod)
 */

import { findDice } from "./dice-expression";

/** More dice than this are a typo, and rolling them would freeze Obsidian while typing. */
export const MAX_DICE = 1000;

export interface RollResult {
	notation: string;
	total: number;
	rolls: number[];
	modifier: number;
	sides: number | "f";
	comparison?: {
		operator: string;
		target: number;
		success: boolean;
	};
	forceFlag?: "S" | "F";
}

/** Options for formatting a dice result into a line. */
export interface DiceFormatOptions {
	/** When true, show individual dice values instead of summing (e.g. 4d6=6,5,4,2) */
	detailMode?: boolean;
	/** Label for the highest individual die. Only shown when detailMode is true. Empty string = hide. */
	highLabel?: string;
	/** Whether to show the high annotation. Default: true. */
	showHigh?: boolean;
	/** Label for the lowest individual die. Only shown when detailMode is true. */
	lowLabel?: string;
	/** Whether to show the low annotation. Default: true. */
	showLow?: boolean;
	/** Optional roller function to use for individual segments. */
	roller?: (notation: string) => RollResult | null;
}

export class DiceRoller {
	/**
	 * Parse and roll a dice notation string
	 * Example: "2d6 + 4", "1d10 - 1", "d20"
	 */
	static roll(notation: string): RollResult | null {
		// Clean notation: remove spaces (but keep track of original for flags)
		const original = notation.trim();
		const clean = original.replace(/\s+/g, "").toLowerCase();

		// Remove context tags [...] before parsing dice to prevent them from interfering
		const cleanWithoutContext = clean.replace(/\[.*?\]/g, "");

		// Keep, drop and explode need the advanced roller. Without it, the 3 in
		// "4d6kh3" would count as a modifier.
		if (/d(?:\d+|f)[!kd]/.test(cleanWithoutContext)) return null;

		// Use a unified regex to find dice pools (e.g., 2d6, 4df) or static modifiers (e.g., +5, -2)
		const tokenRegex = /([+-]?)(?:(\d*)d(\d+|f)|(\d+))/gi;

		const rolls: number[] = [];
		let total = 0;
		let totalModifier = 0;
		let match: RegExpExecArray | null;
		let firstSides: number | "f" = 6;
		let foundAny = false;

		// We need to stop parsing dice/mods when we hit a comparison operator
		const compMatch = /(.+?)(vs|>=|<=|≥|≤|>|<)[a-z]*(\d+)/.exec(cleanWithoutContext);
		const expressionPart = (compMatch && compMatch[1]) ? compMatch[1] : cleanWithoutContext;

		while ((match = tokenRegex.exec(expressionPart)) !== null) {
			foundAny = true;
			const sign = match[1] === "-" ? -1 : 1;

			if (match[3]) {
				const count = match[2] ? parseInt(match[2]) : 1;
				const sidesRaw = match[3];
				const isFate = sidesRaw.toLowerCase() === "f";
				const sides = isFate ? "f" : parseInt(sidesRaw);
				if (sides === 0 || rolls.length + count > MAX_DICE) return null;

				if (rolls.length === 0) firstSides = sides;

				for (let i = 0; i < count; i++) {
					let r: number;
					if (isFate) {
						r = Math.floor(DiceRoller.getRandom() * 3) - 1;
					} else {
						r = Math.floor(DiceRoller.getRandom() * (sides as number)) + 1;
					}
					rolls.push(r);
					total += (r * sign);
				}
			} else if (match[4]) {
				const val = parseInt(match[4]) * sign;
				totalModifier += val;
				total += val;
			}
		}

		if (!foundAny && !compMatch) return null;

		// Handle comparison
		let comparison;
		if (compMatch && compMatch[2] && compMatch[3]) {
			const op = compMatch[2];
			const target = parseInt(compMatch[3]);
			let success = false;

			if (op === ">=" || op === "≥" || op === "vs") {
				success = total >= target;
			} else if (op === "<=" || op === "≤") {
				success = total <= target;
			} else if (op === ">") {
				success = total > target;
			} else if (op === "<") {
				success = total < target;
			}

			comparison = { operator: op, target, success };
		}

		// Handle forced S/F flag at the end
		let forceFlag: "S" | "F" | undefined;
		if (original.endsWith(" S")) forceFlag = "S";
		else if (original.endsWith(" F")) forceFlag = "F";

		return {
			notation,
			total,
			rolls,
			modifier: totalModifier,
			sides: firstSides,
			comparison,
			forceFlag
		};
	}

	/**
	 * Extracts the dice notation from a Lonelog line, without earlier results.
	 * Example: "d: 2d6 + 4 -> 10" returns "2d6 + 4"
	 * Example: "? Are there 3 guards? (d6=6)" returns "d6"
	 * Example: "tbl: d100=42" returns "d100"
	 */
	static extractNotation(line: string): string | null {
		const rolls = findDice(line.split("->")[0] ?? "");
		return rolls.length > 0 ? rolls.map((roll) => roll.notation).join(", ") : null;
	}

	/**
	 * Formats a roll result back into the line, replacing or appending the result.
	 * Text around the roll stays as it is.
	 *
	 * Standard mode  → "d: 2d6=9"
	 * Detail mode    → "d: 4d6=6,5,4,2  (High=6) (Low=2)"
	 *
	 * If detailMode labels are empty strings, that annotation is omitted.
	 */
	static formatResult(
		line: string,
		result: RollResult,
		options: DiceFormatOptions & { tableOutcome?: string } = {}
	): string {
		const arrowIndex = line.indexOf("->");
		const content = arrowIndex !== -1 ? line.substring(0, arrowIndex) : line;
		const rolls = findDice(content);

		let finalLine = "";
		let position = 0;
		for (const roll of rolls) {
			// With one roll, use the result provided instead of rolling again
			const rollResult = rolls.length === 1
				? result
				: options.roller ? options.roller(roll.notation) : DiceRoller.roll(roll.notation);
			finalLine += content.slice(position, roll.start);
			if (rollResult) {
				const { value, flag } = DiceRoller.formatValue(rollResult, options);
				finalLine += `${roll.head}=${value}${roll.tail}${flag}`;
			} else {
				finalLine += content.slice(roll.start, roll.end);
			}
			position = roll.end;
		}
		finalLine += content.slice(position);

		// A table outcome replaces the old one; otherwise the old one stays
		if (options.tableOutcome) return `${finalLine.trimEnd()} -> ${options.tableOutcome}`;
		return arrowIndex !== -1 ? `${finalLine.trimEnd()} ${line.substring(arrowIndex)}` : finalLine;
	}

	private static formatValue(rollResult: RollResult, options: DiceFormatOptions): { value: string; flag: string } {
		const { detailMode = false, highLabel = "High", showHigh = true, lowLabel = "Low", showLow = true } = options;
		const isFate = rollResult.sides === "f";
		const total = isFate && rollResult.total >= 0 ? `+${rollResult.total}` : String(rollResult.total);
		const flag = rollResult.comparison
			? (rollResult.comparison.success ? " S" : " F")
			: rollResult.forceFlag ? ` ${rollResult.forceFlag}` : "";

		const showDetail = detailMode && rollResult.rolls.length > 0
			&& (rollResult.modifier !== 0 || rollResult.rolls.length > 1 || rollResult.comparison !== undefined);
		if (!showDetail) return { value: total, flag };

		let dice: string;
		if (isFate) {
			dice = rollResult.rolls.map((r) => (r === 1 ? "+" : r === -1 ? "-" : "0")).join(",");
		} else {
			const sorted = [...rollResult.rolls].sort((a, b) => b - a);
			const annotations: string[] = [];
			if (showHigh && highLabel !== "") annotations.push(`(${highLabel}=${sorted[0]})`);
			if (showLow && lowLabel !== "") annotations.push(`(${lowLabel}=${sorted[sorted.length - 1]})`);
			dice = sorted.join(",") + (annotations.length > 0 ? `  ${annotations.join(" ")}` : "");
		}
		const { modifier } = rollResult;
		const modifierPart = modifier === 0 ? "" : ` (${modifier > 0 ? "+" : ""}${modifier})`;
		return { value: `${dice}${modifierPart} = ${total}`, flag };
	}

	/**
	 * Cryptographically stronger random number generation if available
	 */
	private static getRandom(): number {
		if (typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function") {
			const array = new Uint32Array(1);
			window.crypto.getRandomValues(array);
			const val = array[0];
			if (val !== undefined) {
				return val / (0xffffffff + 1);
			}
		}
		return Math.random();
	}
}
