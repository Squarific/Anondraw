"use strict";

var MAX_HTTP_URL_LENGTH = 2048;
var MAX_CLICKABLE_TARGET_LENGTH = 255;

function hasControlCharacters(value) {
	return /[\u0000-\u001f\u007f]/.test(value);
}

function isSafeHttpUrl(value) {
	if (typeof value !== "string") return false;
	var trimmed = value.trim();
	if (!trimmed || trimmed.length > MAX_HTTP_URL_LENGTH) return false;
	if (hasControlCharacters(trimmed)) return false;
	try {
		var parsed = new URL(trimmed);
		return parsed.protocol === "http:" || parsed.protocol === "https:";
	} catch (e) {
		return false;
	}
}

// Clickable canvas areas either jump to a canvas coordinate pair or open an
// http(s) page. Keep the two accepted forms in one place so the HTTP and
// realtime entrypoints enforce the same policy.
function normalizeClickableTarget(value) {
	if (typeof value !== "string") return null;
	var trimmed = value.trim();
	if (!trimmed || trimmed.length > MAX_CLICKABLE_TARGET_LENGTH) return null;
	if (hasControlCharacters(trimmed)) return null;

	var coordinateMatch = /^(-?\d{1,10})\s*,\s*(-?\d{1,10})$/.exec(trimmed);
	if (coordinateMatch) {
		var x = parseInt(coordinateMatch[1], 10);
		var y = parseInt(coordinateMatch[2], 10);
		if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) return null;
		return x + "," + y;
	}

	if (!isSafeHttpUrl(trimmed)) return null;
	return trimmed;
}

module.exports = {
	MAX_HTTP_URL_LENGTH: MAX_HTTP_URL_LENGTH,
	MAX_CLICKABLE_TARGET_LENGTH: MAX_CLICKABLE_TARGET_LENGTH,
	isSafeHttpUrl: isSafeHttpUrl,
	normalizeClickableTarget: normalizeClickableTarget
};
