"use strict";

var MIN_REP = 30;
var MAX_SIZE_REP = 150;
var MAX_COORDINATE = 1000000000;
var MAX_NAME_LENGTH = 255;

function normalizeCoordinate(value) {
	if (typeof value !== "number" || !isFinite(value)) return null;
	var coordinate = Math.trunc(value);
	if (Math.abs(coordinate) > MAX_COORDINATE) return null;
	return coordinate;
}

function normalizeBounds(from, to) {
	if (!Array.isArray(from) || from.length !== 2 || !Array.isArray(to) || to.length !== 2) return null;
	var fromX = normalizeCoordinate(from[0]);
	var fromY = normalizeCoordinate(from[1]);
	var toX = normalizeCoordinate(to[0]);
	var toY = normalizeCoordinate(to[1]);
	if (fromX === null || fromY === null || toX === null || toY === null) return null;
	var minX = Math.min(fromX, toX);
	var minY = Math.min(fromY, toY);
	var maxX = Math.max(fromX, toX);
	var maxY = Math.max(fromY, toY);
	if (maxX <= minX || maxY <= minY) return null;
	return {
		minX: minX,
		minY: minY,
		maxX: maxX,
		maxY: maxY,
		width: maxX - minX,
		height: maxY - minY,
		distance: (maxX - minX) + (maxY - minY)
	};
}

function maxRegionDistance(reputation) {
	var x = Number(reputation);
	if (!isFinite(x) || x < 0) x = 0;
	x = Math.min(x, MAX_SIZE_REP);
	return 2 * (x * x) + 500 * x - 6666;
}

function validateCreation(from, to, reputation, premium) {
	var bounds = normalizeBounds(from, to);
	if (!bounds) return { error: "Invalid protected region coordinates.", bounds: null };
	if (!premium) {
		var rep = Number(reputation);
		if (!isFinite(rep) || rep < MIN_REP) {
			return { error: "You must have at least " + MIN_REP + "! or Premium.", bounds: bounds };
		}
		var maxDistance = maxRegionDistance(rep);
		if (bounds.distance > maxDistance) {
			return {
				error: "A region " + maxDistance + "px or bigger requires more rep or premium. You tried to make a region " + bounds.distance + "px big.",
				bounds: bounds
			};
		}
	}
	return { error: null, bounds: bounds };
}

module.exports = {
	MIN_REP: MIN_REP,
	MAX_SIZE_REP: MAX_SIZE_REP,
	MAX_COORDINATE: MAX_COORDINATE,
	MAX_NAME_LENGTH: MAX_NAME_LENGTH,
	normalizeCoordinate: normalizeCoordinate,
	normalizeBounds: normalizeBounds,
	maxRegionDistance: maxRegionDistance,
	validateCreation: validateCreation
};
