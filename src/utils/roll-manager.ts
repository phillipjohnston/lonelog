/**
 * Roll Manager Utility
 * Shared logic for processing lines with dice notation and table resolution.
 */

import { DiceRoller } from "./dice-roller";
import { findDice } from "./dice-expression";
import { AdvancedDiceRoller } from "./advanced-dice-roller";
import { TableResolver, TableDefinition } from "./table-resolver";
import { LonelogSettings } from "../settings";

export class RollManager {
	/** Whether the settings allow this roll. "4d6kh3" needs the dice notation add-on. */
	static canRoll(notation: string, settings: LonelogSettings): boolean {
		const roller = settings.enableDiceNotationAddon ? AdvancedDiceRoller : DiceRoller;
		return notation.split(", ").every((part) => roller.roll(part) !== null);
	}

	/**
	 * Processes a single line of text, rolling dice and resolving tables if applicable.
	 * Returns the modified line text, or the original if nothing was changed.
	 */
	static processLine(
		lineText: string,
		settings: LonelogSettings,
		tables: Map<string, TableDefinition>
	): string {
		const content = lineText.split("->")[0] ?? "";
		const rolls = findDice(content);
		const roll = rolls[0];
		if (!roll) return lineText;

		const roller = settings.enableDiceNotationAddon
			? (notation: string) => AdvancedDiceRoller.roll(notation)
			: (notation: string) => DiceRoller.roll(notation);
		const result = roller(roll.notation);
		if (!result) return lineText;

		// A table is named before the roll: "tbl: Forest d6", or in a generator "  Forest: d6"
		const name = content.slice(0, roll.start).replace(/^\s*tbl:/i, "").replace(/:\s*$/, "").trim().toLowerCase();
		const table = rolls.length === 1 ? tables.get(name) : undefined;

		return DiceRoller.formatResult(lineText, result, {
			detailMode: settings.diceDetailMode,
			highLabel: settings.diceHighLabel,
			showHigh: settings.showDiceHigh,
			lowLabel: settings.diceLowLabel,
			showLow: settings.showDiceLow,
			tableOutcome: table ? TableResolver.resolveEntry(table, result.total) ?? undefined : undefined,
			roller,
		});
	}
}
