// Shared reputation benefits copy used by the FAQ (including prerendered SEO
// pages) and the editor. Kept in the main bundle so public pages do not need
// to download the editor just to render the FAQ answer.
var ReputationBenefits = {
	ZOOMED_OUT_MIN_REP: 2,
	BIG_BRUSH_MIN_REP: 5,
	UPVOTE_MIN_REP: 7,
	MEMBER_MIN_REP: 15,
	SPAWN_MIN_REP: 25,
	REGION_MIN_REP: 30,
	IGNORE_INK_REP: 50,
	MODERATE_REGION_MIN_REP: 100,

	getText: function getText () {
		var p = this;
		return [
			"Everyone can draw, chat, and use brush and text sizes up to 20.",
			"At " + p.ZOOMED_OUT_MIN_REP + " reputation, you can draw while zoomed out.",
			"At " + p.BIG_BRUSH_MIN_REP + " reputation, you can use brush and text sizes above 20 and generate larger grids (more than 5 squares, wider than 1000 pixels, or squares larger than 200 pixels).",
			"At " + p.UPVOTE_MIN_REP + " reputation, you can give reputation to other players who have less reputation than you. Premium members can give up to 5 reputation to anyone, regardless of reputation.",
			"At " + p.MEMBER_MIN_REP + " reputation, you can join member-only rooms and share an IP with other players without reduced ink regeneration.",
			"At " + p.SPAWN_MIN_REP + " reputation, you can draw in the active spawn area and import images.",
			"At " + p.REGION_MIN_REP + " reputation, you can create one protected region; larger regions unlock as your reputation grows (premium removes the region limits).",
			"At " + p.IGNORE_INK_REP + " reputation, drawing in public rooms no longer uses ink.",
			"At " + p.MODERATE_REGION_MIN_REP + " reputation, you get protected-region moderator abilities (view region history and remove regions) and can add layers in any room."
		].join("\n");
	}
};
