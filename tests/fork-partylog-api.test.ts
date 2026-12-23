/** Bugs fixed in this fork: Partylog, syntax colors, and the public API. */
import type { TFile } from "obsidian";
import { createLonelogApi } from "../src/api";
import { NotationParser } from "../src/utils/parser";
import { PartylogParser } from "../src/utils/partylog-parser";
import { tokenizeLines } from "../src/utils/lonelog-tokenizer";

const block = (...lines: string[]) => ["```partylog", ...lines, "```"].join("\n");

describe("Partylog", () => {
	test("a narrative keeps its paragraphs, and ends with its block", () => {
		const parsed = PartylogParser.parse(`${block("\\---", "One.", "", "Two.")}\n${block("@(Kael) Runs")}`);
		expect(parsed.narrativeBlocks.map((n) => n.text)).toEqual(["One.\n\nTwo."]);
		expect(parsed.timeline.map((e) => e.text)).toEqual(["Runs"]);
	});

	test("scenes are the same as in the scene list", () => {
		const text = (heading: string) => `## Session 1\n### S1 *Inn*\n${heading}\n${block("@ Go")}`;
		expect(PartylogParser.parse(text("### A dark room")).timeline[0]?.sceneNumber).toBe("S1");
		expect(PartylogParser.parse(text("### S1a *Memory*")).timeline[0]?.sceneNumber).toBe("S1a");
	});

	test("custom session and scene names apply to the timeline", () => {
		const options = { enableCustomSessionSceneRules: true, customSessionPattern: "Chapter", customScenePattern: "Scene" };
		const entry = PartylogParser.parse(`## Chapter 4\n### Scene 2 Harbor\n${block("@ Go")}`, options).timeline[0];
		expect([entry?.sessionNumber, entry?.sceneNumber]).toEqual([4, "Scene 2"]);
	});

	test.each([
		[["[Party:Gold 100]", "[Party:Gold-20]"], "Gold", "80"],
		[["[Party:Gold 100-20]"], "Gold", "80"],
		[["[Party:Gold+50]"], "Gold", "+50"],
		[["[Party:Healing Potions 3]"], "Healing Potions", "3"],
		[["[Party:Reputation well-known]"], "Reputation", "well-known"],
		[["[Party:Wagon:intact->broken]"], "Wagon", "broken"],
	])("party resources: %s", (tags, key, value) => {
		expect(PartylogParser.parse(block(...tags)).partyResources.get(key)?.value).toBe(value);
	});

	test("states written as a change, and results written by the roller", () => {
		const parsed = PartylogParser.parse(block("[Goal:Escape|Active->Done]", "[Thread:Ring|Open->Closed]", "d(Kael): 2d6 vs 8=11 S"));
		expect(parsed.goals.get("Escape")?.state).toBe("Done");
		expect(parsed.threads.get("Ring")?.state).toBe("Closed");
		expect(parsed.timeline[0]?.dice?.resultCode).toBe("S");
	});

	test("campaign values lose their quotes", () => {
		const parsed = PartylogParser.parse('---\ntitle: "Ruins: Part 1"\nplayers:\n  - "Alex"\n---\n');
		expect(parsed.campaignHeader).toEqual({ title: "Ruins: Part 1", players: ["Alex"] });
	});
});

describe("syntax colors", () => {
	const shown = (line: string) => tokenizeLines([line])[0]!.map((token) => token.text).join("");

	test.each(["[PC:Alex|HP 8->6|Stress 1->2] hurt", "=> [N:Guard|calm->angry] -> x", "d: 2d6=8 -> Hit [F:Orc|HP 5->1]"])(
		"%s is shown exactly once",
		(line) => expect(shown(line)).toBe(line)
	);

	test("scene and session headings have a color", () => {
		expect(tokenizeLines(["### S1 *Inn*"])[0]?.[0]?.type).toBe("scene");
	});

	test("a second tag can continue on the next line", () => {
		const [, second] = tokenizeLines(["[N:Guard] [PC:Alex", "| HP 8]"]);
		expect(second?.[0]?.type).toBe("tag");
	});
});

test("currencies can have two words", () => {
	const { wealth } = NotationParser.parse("[Wealth:Gold Pieces 10|Silver 5]\n[Wealth:Gold Pieces +5]");
	expect(Object.fromEntries(wealth)).toEqual({ "Gold Pieces": "15", Silver: "5" });
});

test("a log with 20,000 tags parses quickly", () => {
	const text = Array.from({ length: 20000 }, (_, i) => `=> meets [N:Guard ${i % 50}|calm]`).join("\n");
	const start = Date.now();
	expect(NotationParser.parse(text).npcs.get("Guard 49")?.lastMention).toBe(19999);
	expect(Date.now() - start).toBeLessThan(1500);
});

describe("API", () => {
	const create = (vault: object = {}) =>
		createLonelogApi({
			app: { vault, metadataCache: {} } as never,
			settings: {} as never,
			activateView: () => Promise.resolve(),
			showViewSelectorMenu: () => undefined,
		}).api;
	const { combat, partylog, progress } = create();
	const idOf = (text: string, index = 0) => combat.parseContent(text)[index]!.id;

	test("updating a goal keeps the text around it and blank lines", () => {
		const text = block("=> Free! [Goal:Escape|Active] at last", "", "@ Run");
		const result = partylog.mutate.upsertGoalInContent(text, { type: "goal", name: "Escape", state: "Done" });
		expect(result.content).toBe(block("=> Free! [Goal:Escape|Done] at last", "", "@ Run"));
	});

	test("updating a combatant changes that one, and an ally stays an ally", () => {
		const text = "[COMBAT]\n[F:Orc|HP 5] hits [N:Bree|HP 4]\n[/COMBAT]";
		const result = combat.mutate.updateCombatantInContent(text, idOf(text), { name: "Bree", stats: ["HP 1", "cost $&"] });
		expect(result.content).toBe("[COMBAT]\n[F:Orc|HP 5] hits [N:Bree|HP 1|cost $&]\n[/COMBAT]");
	});

	test("removing a combatant keeps the rest of the line, and removes every mention", () => {
		const text = "[COMBAT]\n[F:Orc|HP 5]\nKael hits [F:Orc|HP 1] and [F:Wolf]\n[/COMBAT]";
		const { content } = combat.mutate.removeCombatantInContent(text, idOf(text), "Orc");
		expect(content).toBe("[COMBAT]\nKael hits  and [F:Wolf]\n[/COMBAT]");
	});

	test("a combatant joins the open encounter, not the closed one before it", () => {
		const text = "[COMBAT]\n[/COMBAT]\n[COMBAT]\n[F:Orc]";
		expect(combat.mutate.addCombatantInContent(text, { type: "foe", name: "Wolf" }).content).toBe(`${text}\n[F:Wolf]`);
	});

	test("lines go after the last one of an encounter that ends at a heading", () => {
		const text = "[COMBAT]\n[F:Orc]\n### S2 *Next*";
		expect(combat.mutate.advanceRoundInEncounterInContent(text, idOf(text), 2).content).toBe("[COMBAT]\n[F:Orc]\nRd2\n### S2 *Next*");
	});

	test("a track does not need a maximum", () => {
		expect(progress.mutate.upsertInContent("[Track:Doom 3]", { kind: "track", name: "Doom", current: 4 }).content).toBe("[Track:Doom 4]");
	});

	test("two changes at the same moment don't undo each other", async () => {
		let text = block("@ Go");
		const api = create({
			read: () => Promise.resolve(text),
			process: (_: TFile, change: (data: string) => string) => Promise.resolve().then(() => (text = change(text))),
			modify: (_: TFile, data: string) => Promise.resolve().then(() => void (text = data)),
		});
		const file = { extension: "md" } as never;
		const results = await Promise.allSettled([
			api.partylog.mutate.appendEntryToFile(file, { type: "consequence", text: "One" }),
			api.partylog.mutate.appendEntryToFile(file, { type: "consequence", text: "Two" }),
		]);
		expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
		expect(text).toBe(block("@ Go", "=> One"));
	});
});
