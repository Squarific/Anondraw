"use strict";

var Canvas = require("canvas");
var OverviewBackfill = require("./OverviewBackfill.js");

async function main() {
	var options = OverviewBackfill.parseArgs(process.argv.slice(2));
	options.Canvas = Canvas;
	await OverviewBackfill.run(options);
}

if (require.main === module) {
	main().catch(function (err) {
		console.error("[overview-backfill] fatal:", err && err.stack ? err.stack : err);
		process.exit(1);
	});
}
