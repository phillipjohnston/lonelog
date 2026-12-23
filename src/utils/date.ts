/** Today as YYYY-MM-DD in the local time zone. `toISOString()` gives the UTC date, which can be tomorrow's. */
export function localToday(now: Date = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
