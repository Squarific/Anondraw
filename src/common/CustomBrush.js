"use strict";

// A custom brush tip is a 7x7 monochrome bitmap encoded as 14 lowercase hex
// characters (two hex digits per row, bit 6 = leftmost column). The pattern is
// stored on the path drawing itself so collaboration, saved rooms and the image
// server render the same tip without any extra server-side brush storage.
var GRID_SIZE = 7;
var PATTERN_LENGTH = 14;
var SPACING_FACTOR = 0.5;
var MIN_SPACING = 0.5;
var MAX_DABS = 20000;
var MAX_CELL_STAMPS = 60000;
var PATTERN_PATTERN = /^[0-9a-f]{14}$/;

function normalizePattern(value) {
	if (typeof value !== "string") return null;
	var pattern = value.trim().toLowerCase();
	if (!PATTERN_PATTERN.test(pattern)) return null;
	var nonEmpty = false;
	for (var k = 0; k < PATTERN_LENGTH; k += 2) {
		if (parseInt(pattern.substr(k, 2), 16) !== 0) {
			nonEmpty = true;
			break;
		}
	}
	return nonEmpty ? pattern : null;
}

function decodePattern(pattern) {
	var normalized = normalizePattern(pattern);
	if (!normalized) return null;
	var cells = [];
	for (var row = 0; row < GRID_SIZE; row++) {
		var byte = parseInt(normalized.substr(row * 2, 2), 16);
		for (var col = 0; col < GRID_SIZE; col++) {
			if (byte & (1 << (GRID_SIZE - 1 - col))) cells.push([col, row]);
		}
	}
	return cells;
}

function getMaxDabsForCells(cellCount) {
	var cells = Math.max(1, Math.floor(Number(cellCount) || 1));
	return Math.max(1, Math.min(MAX_DABS, Math.floor(MAX_CELL_STAMPS / cells)));
}

function getDabs(renderPoints, cellCount) {
	var dabs = [];
	if (!Array.isArray(renderPoints) || !renderPoints.length) return dabs;
	var maxDabs = getMaxDabsForCells(cellCount);

	function addDab(x, y, width) {
		if (dabs.length >= maxDabs) return false;
		dabs.push({ x: x, y: y, width: width });
		return true;
	}

	var first = renderPoints[0];
	if (!first || !isFinite(first.x) || !isFinite(first.y) || !isFinite(first.width) || first.width <= 0) return dabs;
	addDab(first.x, first.y, first.width);
	if (dabs.length >= maxDabs) return dabs;

	var since = 0;
	for (var i = 1; i < renderPoints.length; i++) {
		var p0 = renderPoints[i - 1];
		var p1 = renderPoints[i];
		if (!p1 || !isFinite(p1.x) || !isFinite(p1.y) || !isFinite(p1.width) || p1.width <= 0) continue;
		var dx = p1.x - p0.x;
		var dy = p1.y - p0.y;
		var distance = Math.sqrt(dx * dx + dy * dy);
		if (!(distance > 0.0001)) continue;

		var step = Math.max(MIN_SPACING, ((p0.width + p1.width) / 2) * SPACING_FACTOR);
		var pos = 0;
		while (dabs.length < maxDabs) {
			var next = step - since;
			if (next < 0) next = 0;
			if (pos + next > distance) {
				since += distance - pos;
				break;
			}
			pos += next;
			var t = pos / distance;
			addDab(
				p0.x + dx * t,
				p0.y + dy * t,
				p0.width + (p1.width - p0.width) * t
			);
			since = 0;
			if (dabs.length >= maxDabs) break;
			if (next === 0 && pos === 0) pos = 0;
		}
		if (dabs.length >= maxDabs) break;
	}

	if (dabs.length < maxDabs && renderPoints.length > 1) {
		var lastPoint = renderPoints[renderPoints.length - 1];
		var lastDab = dabs[dabs.length - 1];
		if (lastPoint && lastDab && isFinite(lastPoint.x) && isFinite(lastPoint.y) &&
			isFinite(lastPoint.width) && lastPoint.width > 0) {
			var ldx = lastPoint.x - lastDab.x;
			var ldy = lastPoint.y - lastDab.y;
			if (Math.sqrt(ldx * ldx + ldy * ldy) > 0.0001) {
				addDab(lastPoint.x, lastPoint.y, lastPoint.width);
			}
		}
	}
	return dabs;
}

module.exports = {
	GRID_SIZE: GRID_SIZE,
	PATTERN_LENGTH: PATTERN_LENGTH,
	SPACING_FACTOR: SPACING_FACTOR,
	MIN_SPACING: MIN_SPACING,
	MAX_DABS: MAX_DABS,
	MAX_CELL_STAMPS: MAX_CELL_STAMPS,
	normalizePattern: normalizePattern,
	decodePattern: decodePattern,
	getMaxDabsForCells: getMaxDabsForCells,
	getDabs: getDabs
};
