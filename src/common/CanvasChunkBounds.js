"use strict";

var CHUNK_SIZE = 1024;
// Each chunk context is a 1024x1024 canvas (~4 MB while rendering a save
// batch). Bounding the per-drawing and per-batch chunk footprint prevents a
// single extreme-coordinate drawing or far-apart fill rectangles from causing
// the image server to allocate thousands of canvases or iterate an enormous
// chunk grid.
var MAX_CHUNKS_PER_DRAWING = 64;
var MAX_CHUNKS_PER_RENDER_BATCH = 64;
var CHUNK_EPSILON = 1e-7;

function chunkKey(cx, cy) {
	return cx + "," + cy;
}

function addKey(set, cx, cy, limit) {
	if (!isFinite(cx) || !isFinite(cy)) return false;
	set.add(chunkKey(Math.floor(cx), Math.floor(cy)));
	return set.size <= limit;
}

function chunkRange(minX, minY, maxX, maxY) {
	var startX = Math.floor(minX / CHUNK_SIZE);
	var endX = Math.floor((maxX - CHUNK_EPSILON) / CHUNK_SIZE);
	var startY = Math.floor(minY / CHUNK_SIZE);
	var endY = Math.floor((maxY - CHUNK_EPSILON) / CHUNK_SIZE);
	if (startX > endX || startY > endY) return null;
	return {
		startX: startX,
		endX: endX,
		startY: startY,
		endY: endY,
		width: endX - startX + 1,
		height: endY - startY + 1
	};
}

function addRect(set, x, y, width, height, limit) {
	limit = limit > 0 ? limit : MAX_CHUNKS_PER_DRAWING;
	if (typeof x !== "number" || typeof y !== "number" ||
		typeof width !== "number" || typeof height !== "number" ||
		!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height) ||
		width <= 0 || height <= 0) return false;
	var minX = Math.min(x, x + width);
	var maxX = Math.max(x, x + width);
	var minY = Math.min(y, y + height);
	var maxY = Math.max(y, y + height);
	var range = chunkRange(minX, minY, maxX, maxY);
	if (!range) return false;
	if (range.width > limit || range.height > limit || range.width * range.height > limit) return false;
	for (var cx = range.startX; cx <= range.endX; cx++) {
		for (var cy = range.startY; cy <= range.endY; cy++) {
			if (!addKey(set, cx, cy, limit)) return false;
		}
	}
	return true;
}

function segmentIntersectsRect(x1, y1, x2, y2, minX, minY, maxX, maxY) {
	var dx = x2 - x1;
	var dy = y2 - y1;
	var t0 = 0;
	var t1 = 1;
	function clip(p, q) {
		if (p === 0) return q >= 0;
		var r = q / p;
		if (p < 0) {
			if (r > t1) return false;
			if (r > t0) t0 = r;
		} else {
			if (r < t0) return false;
			if (r < t1) t1 = r;
		}
		return true;
	}
	return clip(-dx, x1 - minX) &&
		clip(dx, maxX - x1) &&
		clip(-dy, y1 - minY) &&
		clip(dy, maxY - y1);
}

function addSegment(set, x1, y1, x2, y2, pad, limit) {
	limit = limit > 0 ? limit : MAX_CHUNKS_PER_DRAWING;
	if (typeof x1 !== "number" || typeof y1 !== "number" ||
		typeof x2 !== "number" || typeof y2 !== "number" ||
		!isFinite(x1) || !isFinite(y1) || !isFinite(x2) || !isFinite(y2)) return false;
	pad = typeof pad === "number" && isFinite(pad) && pad > 0 ? pad : 0;
	if (pad >= CHUNK_SIZE) return false;
	var startCx = Math.floor(x1 / CHUNK_SIZE);
	var startCy = Math.floor(y1 / CHUNK_SIZE);
	var endCx = Math.floor(x2 / CHUNK_SIZE);
	var endCy = Math.floor(y2 / CHUNK_SIZE);
	var steps = Math.abs(endCx - startCx) + Math.abs(endCy - startCy);
	if (steps > limit + 2) return false;
	var dx = x2 - x1;
	var dy = y2 - y1;
	var stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
	var stepY = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
	var tDeltaX = dx !== 0 ? Math.abs(CHUNK_SIZE / dx) : Infinity;
	var tDeltaY = dy !== 0 ? Math.abs(CHUNK_SIZE / dy) : Infinity;
	var nextX = dx > 0 ? (startCx + 1) * CHUNK_SIZE : startCx * CHUNK_SIZE;
	var nextY = dy > 0 ? (startCy + 1) * CHUNK_SIZE : startCy * CHUNK_SIZE;
	var tMaxX = dx !== 0 ? (nextX - x1) / dx : Infinity;
	var tMaxY = dy !== 0 ? (nextY - y1) / dy : Infinity;
	var cx = startCx;
	var cy = startCy;
	var neighbor = pad > 0 ? 1 : 0;
	var maxIterations = limit * 4 + 16;
	for (var iteration = 0; iteration < maxIterations; iteration++) {
		for (var nx = cx - neighbor; nx <= cx + neighbor; nx++) {
			for (var ny = cy - neighbor; ny <= cy + neighbor; ny++) {
				var cellMinX = nx * CHUNK_SIZE;
				var cellMinY = ny * CHUNK_SIZE;
				if (segmentIntersectsRect(x1, y1, x2, y2,
					cellMinX - pad, cellMinY - pad,
					cellMinX + CHUNK_SIZE + pad, cellMinY + CHUNK_SIZE + pad)) {
					if (!addKey(set, nx, ny, limit)) return false;
				}
			}
		}
		if (cx === endCx && cy === endCy) break;
		if (tMaxX < tMaxY) {
			cx += stepX;
			tMaxX += tDeltaX;
		} else {
			cy += stepY;
			tMaxY += tDeltaY;
		}
	}
	return set.size <= limit;
}

function addCircle(set, x, y, radius, limit) {
	if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || radius < 0) return false;
	return addRect(set, x - radius, y - radius, Math.max(radius * 2, CHUNK_EPSILON), Math.max(radius * 2, CHUNK_EPSILON), limit);
}

// Keep these transformations in sync with TiledCanvas.getSymmetryDrawingCopies
// so mirrored copies are counted in the same chunks the renderer will touch.
function getSymmetryMatrices(symmetry) {
	if (!symmetry || typeof symmetry !== "object") return [[1, 0, 0, 1, 0, 0]];
	var mode = symmetry.mode, cx = Number(symmetry.x), cy = Number(symmetry.y);
	if (!isFinite(cx) || !isFinite(cy) || mode === "off") return [[1, 0, 0, 1, 0, 0]];
	if (mode === "vertical") return [[1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 2 * cx, 0]];
	if (mode === "horizontal") return [[1, 0, 0, 1, 0, 0], [1, 0, 0, -1, 0, 2 * cy]];
	if (mode === "quad") {
		return [
			[1, 0, 0, 1, 0, 0],
			[-1, 0, 0, 1, 2 * cx, 0],
			[1, 0, 0, -1, 0, 2 * cy],
			[-1, 0, 0, -1, 2 * cx, 2 * cy]
		];
	}
	if (mode === "radial") {
		var folds = parseInt(symmetry.folds, 10);
		if (!isFinite(folds)) folds = 6;
		folds = Math.max(2, Math.min(12, folds));
		var out = [];
		for (var k = 0; k < folds; k++) {
			if (k === 0) {
				out.push([1, 0, 0, 1, 0, 0]);
				continue;
			}
			var angle = Math.PI * 2 * k / folds, cos = Math.cos(angle), sin = Math.sin(angle);
			out.push([cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]);
		}
		return out;
	}
	return [[1, 0, 0, 1, 0, 0]];
}

function transformSymmetryPoint(m, x, y) {
	return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function getSymmetryDrawingCopies(drawing) {
	if (!drawing || !drawing.symmetry) return [drawing];
	var matrices = getSymmetryMatrices(drawing.symmetry);
	if (matrices.length <= 1) return [drawing];
	var copies = [];
	for (var k = 0; k < matrices.length; k++) {
		var m = matrices[k], copy = {};
		for (var key in drawing) {
			if (!Object.prototype.hasOwnProperty.call(drawing, key)) continue;
			if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
			copy[key] = drawing[key];
		}
		copy.symmetry = null;
		if (k === 0) {
			copies.push(copy);
			continue;
		}
		if (drawing.type === "line") {
			var p1 = transformSymmetryPoint(m, drawing.x, drawing.y);
			var p2 = transformSymmetryPoint(m, drawing.x1, drawing.y1);
			copy.x = p1[0]; copy.y = p1[1]; copy.x1 = p2[0]; copy.y1 = p2[1];
		} else if (drawing.type === "shape" && Array.isArray(drawing.points)) {
			copy.points = drawing.points.map(function (point) {
				return transformSymmetryPoint(m, point[0], point[1]);
			});
		} else if (drawing.type === "gradient" && drawing.bounds) {
			var g1 = transformSymmetryPoint(m, drawing.x1, drawing.y1);
			var g2 = transformSymmetryPoint(m, drawing.x2, drawing.y2);
			copy.x1 = g1[0]; copy.y1 = g1[1]; copy.x2 = g2[0]; copy.y2 = g2[1];
			var c1 = transformSymmetryPoint(m, drawing.bounds.x, drawing.bounds.y);
			var c2 = transformSymmetryPoint(m, drawing.bounds.x + drawing.bounds.width, drawing.bounds.y + drawing.bounds.height);
			copy.bounds = {
				x: Math.min(c1[0], c2[0]),
				y: Math.min(c1[1], c2[1]),
				width: Math.abs(c2[0] - c1[0]),
				height: Math.abs(c2[1] - c1[1])
			};
		} else if (drawing.type === "text") {
			var tp = transformSymmetryPoint(m, drawing.x, drawing.y);
			copy.x = tp[0]; copy.y = tp[1];
		} else if (drawing.type === "path" && Array.isArray(drawing.points)) {
			copy.points = drawing.points.map(function (point) {
				var transformed = transformSymmetryPoint(m, point[0], point[1]);
				if (point.length > 2) transformed.push(point[2]);
				return transformed;
			});
		} else {
			continue;
		}
		copies.push(copy);
	}
	return copies;
}

function addDrawingChunks(drawing, set, limit) {
	var ok = false;
	switch (drawing.type) {
		case "brush":
			ok = addCircle(set, drawing.x, drawing.y, drawing.size, limit);
			break;
		case "block":
			ok = addRect(set, drawing.x, drawing.y, drawing.size, drawing.size, limit);
			break;
		case "line":
			ok = addSegment(set, drawing.x, drawing.y, drawing.x1, drawing.y1, drawing.size, limit);
			break;
		case "text": {
			if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 ||
				typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
				!isFinite(drawing.x) || !isFinite(drawing.y)) return false;
			var textWidth;
			if (typeof drawing.x1 === "number" && isFinite(drawing.x1) && drawing.x1 >= drawing.x) {
				textWidth = drawing.x1 - drawing.x;
			} else if (typeof drawing.text === "string") {
				textWidth = Math.max(1, drawing.text.length) * drawing.size * 1.5 + drawing.size * 2;
			} else {
				return false;
			}
			var halfHeight = drawing.size * 2;
			var rotation = typeof drawing.rotation === "number" && isFinite(drawing.rotation) ? drawing.rotation : 0;
			var radians = rotation * Math.PI / 180;
			var cos = Math.cos(radians);
			var sin = Math.sin(radians);
			var corners = [
				[0, -halfHeight], [textWidth, -halfHeight],
				[textWidth, halfHeight], [0, halfHeight]
			];
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			for (var c = 0; c < corners.length; c++) {
				var px = drawing.x + corners[c][0] * cos - corners[c][1] * sin;
				var py = drawing.y + corners[c][0] * sin + corners[c][1] * cos;
				minX = Math.min(minX, px); maxX = Math.max(maxX, px);
				minY = Math.min(minY, py); maxY = Math.max(maxY, py);
			}
			var textPad = drawing.size;
			ok = addRect(set, minX - textPad, minY - textPad,
				(maxX - minX) + textPad * 2 + CHUNK_EPSILON,
				(maxY - minY) + textPad * 2 + CHUNK_EPSILON, limit);
			break;
		}
		case "fill":
			if (!Array.isArray(drawing.rects) || !drawing.rects.length) return false;
			ok = true;
			for (var r = 0; r < drawing.rects.length; r++) {
				var rect = drawing.rects[r];
				if (!Array.isArray(rect) || rect.length < 4) { ok = false; break; }
				if (!addRect(set, rect[0], rect[1], rect[2], rect[3], limit)) { ok = false; break; }
			}
			break;
		case "gradient": {
			var bounds = drawing.bounds;
			if (!bounds || typeof bounds !== "object" || Array.isArray(bounds)) return false;
			ok = addRect(set, bounds.x, bounds.y, bounds.width, bounds.height, limit);
			break;
		}
		case "shape": {
			if (!Array.isArray(drawing.points) || !drawing.points.length) return false;
			var minShapeX = Infinity, minShapeY = Infinity, maxShapeX = -Infinity, maxShapeY = -Infinity;
			for (var p = 0; p < drawing.points.length; p++) {
				var point = drawing.points[p];
				if (!Array.isArray(point) || point.length < 2 ||
					typeof point[0] !== "number" || typeof point[1] !== "number" ||
					!isFinite(point[0]) || !isFinite(point[1])) return false;
				minShapeX = Math.min(minShapeX, point[0]); maxShapeX = Math.max(maxShapeX, point[0]);
				minShapeY = Math.min(minShapeY, point[1]); maxShapeY = Math.max(maxShapeY, point[1]);
			}
			var strokePad = (drawing.mode === "stroke" || drawing.mode === "both") ? drawing.size : 0;
			ok = addRect(set, minShapeX - strokePad, minShapeY - strokePad,
				(maxShapeX - minShapeX) + strokePad * 2 + CHUNK_EPSILON,
				(maxShapeY - minShapeY) + strokePad * 2 + CHUNK_EPSILON, limit);
			break;
		}
		case "move":
			ok = addRect(set, drawing.x, drawing.y, drawing.width, drawing.height, limit);
			if (ok && drawing.mode === "move") {
				ok = addRect(set, drawing.cutX, drawing.cutY, drawing.cutWidth, drawing.cutHeight, limit);
			}
			break;
		case "image":
			ok = addRect(set, drawing.x, drawing.y, drawing.width, drawing.height, limit);
			break;
		case "blend":
		case "spray":
			if (!Array.isArray(drawing.dabs) || !drawing.dabs.length) return false;
			ok = true;
			for (var d = 0; d < drawing.dabs.length; d++) {
				var dab = drawing.dabs[d];
				if (!Array.isArray(dab) || dab.length < 3) { ok = false; break; }
				var dabX = Number(dab[0]), dabY = Number(dab[1]), dabR = Number(dab[2]);
				if (!isFinite(dabX) || !isFinite(dabY) || !isFinite(dabR) || dabR <= 0) { ok = false; break; }
				if (!addCircle(set, dabX, dabY, dabR, limit)) { ok = false; break; }
			}
			break;
		case "stamp": {
			if (typeof drawing.size !== "number" || !isFinite(drawing.size)) return false;
			var stampRadius = Math.max(8, drawing.size * 4) * 0.6;
			ok = addCircle(set, drawing.x, drawing.y, stampRadius, limit);
			break;
		}
		case "path": {
			if (!Array.isArray(drawing.points) || !drawing.points.length) return false;
			var pathSize = typeof drawing.size === "number" && isFinite(drawing.size) && drawing.size > 0 ? drawing.size : 1;
			if (drawing.points.length === 1) {
				ok = addCircle(set, drawing.points[0][0], drawing.points[0][1], pathSize, limit);
			} else {
				ok = true;
				for (var pi = 1; pi < drawing.points.length; pi++) {
					var prev = drawing.points[pi - 1];
					var current = drawing.points[pi];
					if (!Array.isArray(prev) || !Array.isArray(current)) { ok = false; break; }
					if (!addSegment(set, prev[0], prev[1], current[0], current[1], pathSize, limit)) { ok = false; break; }
				}
			}
			break;
		}
		default:
			return false;
	}
	return ok;
}

function collectDrawingChunks(drawing, limit) {
	limit = limit > 0 ? limit : MAX_CHUNKS_PER_DRAWING;
	if (!drawing || typeof drawing !== "object") return null;
	var copies = getSymmetryDrawingCopies(drawing);
	var set = new Set();
	for (var c = 0; c < copies.length; c++) {
		if (!addDrawingChunks(copies[c], set, limit)) return null;
	}
	return set;
}

module.exports = {
	CHUNK_SIZE: CHUNK_SIZE,
	MAX_CHUNKS_PER_DRAWING: MAX_CHUNKS_PER_DRAWING,
	MAX_CHUNKS_PER_RENDER_BATCH: MAX_CHUNKS_PER_RENDER_BATCH,
	chunkKey: chunkKey,
	addRect: addRect,
	addSegment: addSegment,
	addCircle: addCircle,
	collectDrawingChunks: collectDrawingChunks,
	getSymmetryMatrices: getSymmetryMatrices,
	transformSymmetryPoint: transformSymmetryPoint
};
