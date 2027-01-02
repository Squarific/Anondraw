var names = require("./names.js");
var GameRoom = require("./GameRoom.js");
var Canvas = require("canvas");
var SpamGuard = require("../../../common/spamGuard.js");
var PngValidation = require("../../../common/PngValidation.js");
var RoomValidation = require("../../../common/RoomValidation.js");
var SafeUrl = require("../../../common/SafeUrl.js");
var CanvasChunkBounds = require("../../../common/CanvasChunkBounds.js");
var CustomBrush = require("../../../common/CustomBrush.js");
var RegionRules = require("../../../common/RegionRules.js");
var runtimeSettings = require("../../../common/runtimeSettings.js");
var DEFAULT_RUNTIME_SETTINGS = runtimeSettings.toRuntime(runtimeSettings.normalize({}));

// rbush 4 is ESM-only; load it lazily from this CommonJS module.
var RBushPromise = import("rbush").then(function (module) {
	return module.default;
});
var SAT = require('sat');

var room_regex = RoomValidation.ROOM_NAME_REGEX;
var shadowbanned = [];

// User settings
// The 40-user hard cap applies to every room type. Public game matchmaking
// targets smaller games in the load balancer, while explicit game-room joins
// use the same 25/40/capacityBypass rules as other rooms.
var MAX_USERS_IN_ROOM = 40;

// Moderation settings
var MAX_BAN_MINUTES = 10 * 365 * 24 * 60; // Maximum ban duration (10 years)
var PUBLIC_URL = "https://www.anondraw.com";

var IGNORE_INK_REP = 50;
var BIG_BRUSH_MIN_REP = 5;
var MEMBER_MIN_REP = 15;
var UPVOTE_MIN_REP = 7;                  // Has to be changed in the playerserver too
var SHARE_IP_MIN_REP = MEMBER_MIN_REP;
var SPAWN_MIN_REP = 25;

var REGION_MIN_REP = RegionRules.MIN_REP;
var MODERATE_REGION_MIN_REP = 100;

var DRAWING_TYPES = ["brush", "line", "block", "path", "text", "fill", "gradient", "move", "image", "blend", "spray", "stamp", "shape"];
var DRAWING_FIELD_ALLOWLISTS = Object.create(null);
function defineDrawingFields(type, fields) {
	DRAWING_FIELD_ALLOWLISTS[type] = fields;
}
defineDrawingFields("brush", ["type", "layer", "color", "size", "x", "y", "captype", "clip"]);
defineDrawingFields("block", ["type", "layer", "color", "size", "x", "y", "captype", "clip"]);
defineDrawingFields("line", ["type", "layer", "color", "size", "x", "y", "x1", "y1", "captype", "clip", "symmetry"]);
defineDrawingFields("text", ["type", "layer", "color", "size", "x", "y", "x1", "text", "rotation", "fontFamily", "bold", "italic", "clip", "symmetry"]);
defineDrawingFields("fill", ["type", "layer", "color", "rects", "behind", "x", "y", "x1", "y1", "pixelCount", "size", "clip"]);
defineDrawingFields("gradient", ["type", "layer", "gradient", "x1", "y1", "x2", "y2", "bounds", "stops", "clip", "symmetry"]);
defineDrawingFields("shape", ["type", "layer", "shape", "mode", "size", "color", "points", "captype", "clip", "symmetry"]);
defineDrawingFields("move", ["type", "layer", "mode", "x", "y", "width", "height", "cutX", "cutY", "cutWidth", "cutHeight", "image", "x1", "y1", "pixelCount", "size", "clip"]);
defineDrawingFields("image", ["type", "layer", "x", "y", "width", "height", "image", "x1", "y1", "pixelCount", "size", "clip"]);
defineDrawingFields("blend", ["type", "layer", "size", "color", "x", "y", "dabs", "clip"]);
defineDrawingFields("spray", ["type", "layer", "size", "color", "x", "y", "dabs", "clip"]);
defineDrawingFields("stamp", ["type", "layer", "stamp", "x", "y", "size", "color", "clip"]);

function sanitizeDrawingFields(drawing) {
	if (!drawing || typeof drawing !== "object") return null;
	var fields = DRAWING_FIELD_ALLOWLISTS[drawing.type];
	if (!fields) return null;
	var clean = {};
	for (var k = 0; k < fields.length; k++) {
		var field = fields[k];
		if (!Object.prototype.hasOwnProperty.call(drawing, field)) continue;
		if (typeof drawing[field] === "undefined") continue;
		clean[field] = drawing[field];
	}
	return clean;
}

// Ink settings
var MAX_INK = 200000;
var MAX_GUEST_INK = 5000;
var MAX_SIZE = 100;
var MAX_DISTANCE_FROM_LINE_START = 5000;
var MAX_FILL_PIXELS = 500000;
var MAX_FILL_RECTS = 20000;
var MAX_MOVE_PIXELS = 500000;
var MAX_MOVE_IMAGE_CHARS = 4000000;
var MAX_BLEND_DABS = 500;
var MAX_SPRAY_DABS = 800;
var MAX_SHAPE_POINTS = 2000;
var MAX_SHAPE_PIXELS = 4000000;
var MAX_GRADIENT_STOPS = 8;
var MAX_GRADIENT_PIXELS = 4000000;
var IMAGE_IMPORT_MIN_REP = 25;
var CURSOR_TOOLS = ["brush", "pressure", "eraser", "blend", "spray", "fill", "gradient", "line", "shape", "curve", "block", "text", "picker", "zoom", "grab", "select", "move", "copy", "importimage", "stamp_ok", "stamp_up", "stamp_down", "stamp_smile"];

// Chat anti-spam settings
var CHAT_MAX_LENGTH = 1024;
var CHAT_HISTORY_LIMIT = 100;
var CHAT_HISTORY_DEFAULT_PAGE_SIZE = 50;
var MAX_CHAT_ANIMATION_LENGTH = 8192;
var CHAT_SPAM_WARNING_INTERVAL = 2000;
var CHAT_SPAM_RULES = {
	socket: {
		minIntervalMs: 600,
		shortWindowMs: 10 * 1000, shortMax: 5,
		longWindowMs: 60 * 1000, longMax: 18,
		duplicateWindowMs: 30 * 1000,
		violationWindowMs: 10 * 1000, violationMax: 5, penaltyMs: 30 * 1000
	},
	account: {
		minIntervalMs: 400,
		shortWindowMs: 10 * 1000, shortMax: 8,
		longWindowMs: 60 * 1000, longMax: 25,
		duplicateWindowMs: 30 * 1000,
		violationWindowMs: 10 * 1000, violationMax: 6, penaltyMs: 30 * 1000
	},
	ip: {
		minIntervalMs: 0,
		shortWindowMs: 10 * 1000, shortMax: 15,
		longWindowMs: 60 * 1000, longMax: 45,
		duplicateWindowMs: 0,
		violationWindowMs: 10 * 1000, violationMax: 20, penaltyMs: 30 * 1000
	}
};

function normalizeClientVersion (value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	function cleanString (field, maxLength) {
		if (typeof field !== "string" || field.length > maxLength * 4) return "";
		return field
			.replace(/[\u0000-\u001F\u007F]/g, "")
			.replace(/[^A-Za-z0-9._+-]/g, "")
			.slice(0, maxLength);
	}
	var version = cleanString(value.version, 80);
	var commit = cleanString(value.commit, 64);
	var builtAt = "";
	if (typeof value.builtAt === "string" && value.builtAt.length <= 64) {
		var parsedBuiltAt = Date.parse(value.builtAt);
		if (!isNaN(parsedBuiltAt)) builtAt = new Date(parsedBuiltAt).toISOString();
	}
	var clientVersion = "";
	if (typeof value.clientVersion === "number" && isFinite(value.clientVersion)) {
		clientVersion = String(Math.trunc(value.clientVersion));
	} else if (typeof value.clientVersion === "string") {
		clientVersion = cleanString(value.clientVersion, 32);
	}
	if (!version && !commit && !builtAt && !clientVersion) return null;
	return {
		version: version,
		commit: commit,
		builtAt: builtAt,
		clientVersion: clientVersion
	};
}

function normalizeChatMessage (value, maxLength) {
	if (typeof value !== "string") return { error: "invalid" };
	if (value.length > maxLength * 4) return { error: "too_long" };

	var text = value
		.replace(/[\u0000-\u001F\u007F]/g, " ")
		.replace(/[\u200B-\u200D\uFEFF]/g, "")
		.replace(/\s+/g, " ")
		.trim();

	if (!text) return { error: "empty" };
	if (text.length > maxLength) return { error: "too_long" };
	return { text: text };
}

function isChatCommand (message, command) {
	return message === command || message.indexOf(command + " ") === 0;
}

function isInvalidSessionResponse (err, data) {
	var message = (data && (data.error || data.err)) || err;
	return message === "No such session" ||
		message === "User not logged in!" ||
		message === "You are not logged in!";
}

function reportAuthFailure (socket, uKey, label, err, data) {
	if (isInvalidSessionResponse(err, data)) {
		if (socket.invalidSessionNotifiedFor === uKey) return;
		socket.invalidSessionNotifiedFor = uKey;
		console.log("[AUTH] Session expired or missing for", socket.id, socket.name || "");
		socket.emit("invalidsession");
		return;
	}
	console.log(label, err, data);
}

function settleEntitlementWaiters (socket) {
	socket.authPending = false;
	var waiters = socket.entitlementWaiters;
	socket.entitlementWaiters = [];
	if (!waiters || !waiters.length) return;
	for (var k = 0; k < waiters.length; k++) {
		try {
			waiters[k]();
		} catch (e) {
			console.log("[ENTITLEMENTS][WAITER ERROR]", e && e.message ? e.message : e);
		}
	}
}

function whenEntitlementsReady (socket, callback) {
	if (!socket.uKey || !socket.authPending) {
		callback();
		return;
	}
	if (!socket.entitlementWaiters) socket.entitlementWaiters = [];
	socket.entitlementWaiters.push(callback);
}

function socketCanBypassRoomCapacity (socket) {
	return !!(socket && socket.capacityBypass === true);
}

var CHAT_PUBLIC_COMMANDS = [
	"/help - Show this help",
	"/me [text] - Emote",
	"/shortcuts - Show the shortcuts"
];
var CHAT_ADMIN_COMMANDS = [
	"/forcesync - Mark non-sending rooms for sync",
	"/shutdown - Save all rooms and restart the server"
];

function isChatAdmin (socket) {
	return !!socket && socket.role === "admin";
}

function getChatHelpMessages (socket) {
	var helpText = ["The following commands are available:"].concat(CHAT_PUBLIC_COMMANDS);
	if (isChatAdmin(socket)) {
		helpText.push("Admin commands:");
		helpText = helpText.concat(CHAT_ADMIN_COMMANDS);
	}
	return helpText;
}

function validChatAnimation (anim) {
	function finiteNumber (value) {
		return typeof value === "number" && isFinite(value);
	}

	if (!anim || typeof anim !== "object" || Array.isArray(anim)) return false;
	if (!finiteNumber(anim.fps) || anim.fps <= 0 || anim.fps > 240) return false;
	if (!Array.isArray(anim.leftTop) || anim.leftTop.length !== 2) return false;
	if (!finiteNumber(anim.leftTop[0]) || !finiteNumber(anim.leftTop[1])) return false;
	if (Math.abs(anim.leftTop[0]) > 1000000000 || Math.abs(anim.leftTop[1]) > 1000000000) return false;

	if (!isIntegerNumber(anim.squares) || anim.squares < 1 || anim.squares > 1000) return false;
	if (!finiteNumber(anim.sqwidth) || anim.sqwidth <= 0 || anim.sqwidth > 1000000) return false;
	if (!finiteNumber(anim.sqheight) || anim.sqheight <= 0 || anim.sqheight > 1000000) return false;
	if (!finiteNumber(anim.gutter) || anim.gutter < 0 || anim.gutter > 1000000) return false;

	if (!anim.bufferFrames || typeof anim.bufferFrames !== "object" || Array.isArray(anim.bufferFrames)) return false;
	var frameKeys = Object.keys(anim.bufferFrames);
	if (frameKeys.length > 1000) return false;
	for (var k = 0; k < frameKeys.length; k++) {
		var frameValue = anim.bufferFrames[frameKeys[k]];
		if (!finiteNumber(frameValue) || frameValue < 0 || frameValue > 10000) return false;
	}

	return true;
}

function parseChatAnimation (value) {
	if (typeof value !== "string" || value.length > MAX_CHAT_ANIMATION_LENGTH) return null;
	try {
		var anim = JSON.parse(value);
		if (!validChatAnimation(anim)) return null;
		return JSON.stringify(anim);
	} catch (e) {
		return null;
	}
}

function isIntegerNumber (value) {
	return typeof value === "number" && isFinite(value) && Math.floor(value) === value;
}

function getMoveInfo (drawing) {
	if (!drawing || (drawing.mode !== "move" && drawing.mode !== "copy")) return { error: "invalid" };
	if (!isIntegerNumber(drawing.x) || !isIntegerNumber(drawing.y) ||
	    !isIntegerNumber(drawing.width) || !isIntegerNumber(drawing.height)) return { error: "invalid" };
	if (Math.abs(drawing.x) > 1000000000 || Math.abs(drawing.y) > 1000000000) return { error: "invalid" };
	if (drawing.width <= 0 || drawing.height <= 0) return { error: "invalid" };
	if (drawing.width > MAX_MOVE_PIXELS || drawing.height > MAX_MOVE_PIXELS) return { error: "too_large" };
	if (drawing.width * drawing.height > MAX_MOVE_PIXELS) return { error: "too_large" };
	if (typeof drawing.image !== "string" || drawing.image.indexOf("data:image/png;base64,") !== 0) return { error: "invalid" };
	if (drawing.image.length > MAX_MOVE_IMAGE_CHARS) return { error: "too_large" };
	var movePngDimensions = PngValidation.validatePngDataUrl(drawing.image, {});
	if (!movePngDimensions) return { error: "invalid" };
	if (movePngDimensions.width > MAX_MOVE_PIXELS || movePngDimensions.height > MAX_MOVE_PIXELS ||
	    movePngDimensions.width * movePngDimensions.height > MAX_MOVE_PIXELS) return { error: "too_large" };

	if (drawing.mode === "move") {
		if (!isIntegerNumber(drawing.cutX) || !isIntegerNumber(drawing.cutY)) return { error: "invalid" };
		if (Math.abs(drawing.cutX) > 1000000000 || Math.abs(drawing.cutY) > 1000000000) return { error: "invalid" };
		if (!isIntegerNumber(drawing.cutWidth) || !isIntegerNumber(drawing.cutHeight)) return { error: "invalid" };
		if (drawing.cutWidth <= 0 || drawing.cutHeight <= 0) return { error: "invalid" };
		if (drawing.cutWidth > MAX_MOVE_PIXELS || drawing.cutHeight > MAX_MOVE_PIXELS ||
		    drawing.cutWidth * drawing.cutHeight > MAX_MOVE_PIXELS) return { error: "too_large" };
	}

	return { error: null };
}

function isColorString (value) {
	return typeof value === "string" && /^[#(),.%a-zA-Z0-9\s-]{1,64}$/.test(value);
}

var TEXT_FONT_FAMILIES = ["sans-serif", "serif", "monospace"];
var TEXT_FONT_STACKS = {
	"sans-serif": "Verdana, Geneva, sans-serif",
	"serif": "serif",
	"monospace": "monospace"
};

function normalizeTextRotation (value) {
	if (typeof value !== "number" || !isFinite(value)) return 0;
	value = value % 360;
	if (value > 180) value -= 360;
	if (value <= -180) value += 360;
	return value;
}

function buildTextFont (size, fontFamily, bold, italic) {
	var stack = TEXT_FONT_STACKS[fontFamily] || TEXT_FONT_STACKS["sans-serif"];
	var font = "";
	if (italic) font += "italic ";
	if (bold) font += "bold ";
	return font + size + "px " + stack;
}

function getDabDrawingInfo (drawing, mode) {
	if (!drawing || !Array.isArray(drawing.dabs)) return { error: "invalid" };
	var maxDabs = mode === "blend" ? MAX_BLEND_DABS : MAX_SPRAY_DABS;
	if (drawing.dabs.length < 1 || drawing.dabs.length > maxDabs) return { error: "too_complex" };
	if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
	if (mode === "spray" && !isColorString(drawing.color)) return { error: "invalid" };
	if (typeof drawing.x !== "undefined" && !isFiniteCoordinate(drawing.x)) return { error: "invalid" };
	if (typeof drawing.y !== "undefined" && !isFiniteCoordinate(drawing.y)) return { error: "invalid" };

	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < drawing.dabs.length; k++) {
		var dab = drawing.dabs[k];
		if (!Array.isArray(dab)) return { error: "invalid" };
		if (mode === "blend" ? dab.length < 5 : dab.length < 3) return { error: "invalid" };
		var x = dab[0], y = dab[1], radius = dab[2];
		if (typeof x !== "number" || typeof y !== "number" || typeof radius !== "number" ||
		    !isFinite(x) || !isFinite(y) || !isFinite(radius)) return { error: "invalid" };
		if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) return { error: "invalid" };
		if (radius <= 0 || radius > 1000) return { error: "invalid" };
		if (mode === "blend") {
			if (!isColorString(dab[3])) return { error: "invalid" };
			var alpha = dab[4];
			if (typeof alpha !== "number" || !isFinite(alpha) || alpha < 0 || alpha > 1) return { error: "invalid" };
		}
		minX = Math.min(minX, x - radius);
		minY = Math.min(minY, y - radius);
		maxX = Math.max(maxX, x + radius);
		maxY = Math.max(maxY, y + radius);
	}
	if (!isFinite(minX)) return { error: "invalid" };
	return { error: null, minX: minX, minY: minY, maxX: maxX, maxY: maxY };
}

function getSymmetryInfo (drawing) {
	if (!drawing || drawing.symmetry === undefined || drawing.symmetry === null) return { error: null, symmetry: null };
	var symmetry = drawing.symmetry;
	if (typeof symmetry !== "object" || Array.isArray(symmetry)) return { error: "invalid" };
	if (symmetry.mode !== "vertical" && symmetry.mode !== "horizontal" && symmetry.mode !== "quad" && symmetry.mode !== "radial") {
		return { error: "invalid" };
	}
	if (!isFiniteCoordinate(symmetry.x) || !isFiniteCoordinate(symmetry.y)) return { error: "invalid" };
	var folds = symmetry.folds === undefined ? 6 : parseInt(symmetry.folds, 10);
	if (!isIntegerNumber(folds) || folds < 2 || folds > 12) return { error: "invalid" };
	return {
		error: null,
		symmetry: { mode: symmetry.mode, folds: folds, x: symmetry.x, y: symmetry.y }
	};
}

function getSymmetryCopyRegionObjects (protocol, drawing) {
	if (!drawing || !drawing.symmetry) return [];
	if (drawing.type !== "line" && drawing.type !== "shape" && drawing.type !== "gradient" && drawing.type !== "text") return [];
	var matrices = CanvasChunkBounds.getSymmetryMatrices(drawing.symmetry);
	if (!matrices || matrices.length <= 1) return [];
	var objects = [];
	for (var m = 1; m < matrices.length; m++) {
		var matrix = matrices[m];
		if (drawing.type === "line") {
			var p1 = CanvasChunkBounds.transformSymmetryPoint(matrix, drawing.x, drawing.y);
			var p2 = CanvasChunkBounds.transformSymmetryPoint(matrix, drawing.x1, drawing.y1);
			objects = objects.concat(protocol.satObjectsFromBrush(p1, p2, drawing.size));
		} else if (drawing.type === "shape" && Array.isArray(drawing.points) && drawing.points.length) {
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			for (var p = 0; p < drawing.points.length; p++) {
				var shapePoint = CanvasChunkBounds.transformSymmetryPoint(matrix, drawing.points[p][0], drawing.points[p][1]);
				minX = Math.min(minX, shapePoint[0]);
				minY = Math.min(minY, shapePoint[1]);
				maxX = Math.max(maxX, shapePoint[0]);
				maxY = Math.max(maxY, shapePoint[1]);
			}
			var pad = (drawing.mode === "stroke" || drawing.mode === "both") ? drawing.size / 2 : 0;
			objects.push(protocol.satObjectFromRect(
				minX - pad, minY - pad,
				Math.max(1, maxX - minX + pad * 2 + 1),
				Math.max(1, maxY - minY + pad * 2 + 1)
			));
		} else if (drawing.type === "gradient" && drawing.bounds) {
			var bounds = drawing.bounds;
			var corners = [
				[bounds.x, bounds.y],
				[bounds.x + bounds.width, bounds.y],
				[bounds.x + bounds.width, bounds.y + bounds.height],
				[bounds.x, bounds.y + bounds.height]
			];
			var gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
			for (var c = 0; c < corners.length; c++) {
				var gradientCorner = CanvasChunkBounds.transformSymmetryPoint(matrix, corners[c][0], corners[c][1]);
				gMinX = Math.min(gMinX, gradientCorner[0]);
				gMinY = Math.min(gMinY, gradientCorner[1]);
				gMaxX = Math.max(gMaxX, gradientCorner[0]);
				gMaxY = Math.max(gMaxY, gradientCorner[1]);
			}
			objects.push(protocol.satObjectFromRect(
				gMinX, gMinY,
				Math.max(1, gMaxX - gMinX + 1),
				Math.max(1, gMaxY - gMinY + 1)
			));
		} else if (drawing.type === "text") {
			var textWidth = (typeof drawing.x1 === "number" && isFinite(drawing.x1)) ? drawing.x1 - drawing.x : 0;
			if (!(textWidth > 0) && typeof drawing.text === "string") {
				textWidth = Math.max(1, drawing.text.length) * drawing.size * 0.6;
			}
			var anchor = CanvasChunkBounds.transformSymmetryPoint(matrix, drawing.x, drawing.y);
			var textCorners = [
				[0, -drawing.size],
				[textWidth, -drawing.size],
				[textWidth, drawing.size * 0.4],
				[0, drawing.size * 0.4]
			];
			var angle = normalizeTextRotation(drawing.rotation) * Math.PI / 180;
			var cos = Math.cos(angle), sin = Math.sin(angle);
			var tMinX = Infinity, tMinY = Infinity, tMaxX = -Infinity, tMaxY = -Infinity;
			for (var t = 0; t < textCorners.length; t++) {
				var cornerX = anchor[0] + textCorners[t][0] * cos - textCorners[t][1] * sin;
				var cornerY = anchor[1] + textCorners[t][0] * sin + textCorners[t][1] * cos;
				tMinX = Math.min(tMinX, cornerX);
				tMinY = Math.min(tMinY, cornerY);
				tMaxX = Math.max(tMaxX, cornerX);
				tMaxY = Math.max(tMaxY, cornerY);
			}
			objects.push(protocol.satObjectFromRect(
				tMinX, tMinY,
				Math.max(1, tMaxX - tMinX),
				Math.max(1, tMaxY - tMinY)
			));
		}
	}
	return objects;
}

function getGradientInfo (drawing) {
	if (!drawing || drawing.type !== "gradient") return { error: "invalid" };
	if (drawing.gradient !== "linear" && drawing.gradient !== "radial") return { error: "invalid" };
	if (!isFiniteCoordinate(drawing.x1) || !isFiniteCoordinate(drawing.y1) ||
	    !isFiniteCoordinate(drawing.x2) || !isFiniteCoordinate(drawing.y2)) return { error: "invalid" };
	if (drawing.x1 === drawing.x2 && drawing.y1 === drawing.y2) return { error: "invalid" };

	var bounds = drawing.bounds;
	if (!bounds || typeof bounds !== "object" || Array.isArray(bounds)) return { error: "invalid" };
	if (!isFiniteCoordinate(bounds.x) || !isFiniteCoordinate(bounds.y)) return { error: "invalid" };
	if (typeof bounds.width !== "number" || typeof bounds.height !== "number" ||
	    !isFinite(bounds.width) || !isFinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0) return { error: "invalid" };
	if (Math.abs(bounds.x + bounds.width) > 1000000000 || Math.abs(bounds.y + bounds.height) > 1000000000) return { error: "invalid" };
	if (bounds.width > MAX_GRADIENT_PIXELS || bounds.height > MAX_GRADIENT_PIXELS ||
	    bounds.width * bounds.height > MAX_GRADIENT_PIXELS) return { error: "too_large" };

	if (!Array.isArray(drawing.stops) || drawing.stops.length < 2 || drawing.stops.length > MAX_GRADIENT_STOPS) {
		return { error: "invalid" };
	}
	var stops = [];
	for (var k = 0; k < drawing.stops.length; k++) {
		var stop = drawing.stops[k];
		if (!Array.isArray(stop) || stop.length !== 2) return { error: "invalid" };
		var offset = stop[0], color = stop[1];
		if (typeof offset !== "number" || !isFinite(offset) || offset < 0 || offset > 1) return { error: "invalid" };
		if (!isColorString(color)) return { error: "invalid" };
		stops.push([offset, color]);
	}
	stops.sort(function (a, b) { return a[0] - b[0]; });
	return {
		error: null,
		gradient: drawing.gradient,
		x1: drawing.x1,
		y1: drawing.y1,
		x2: drawing.x2,
		y2: drawing.y2,
		bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
		stops: stops,
		minX: bounds.x,
		minY: bounds.y,
		maxX: bounds.x + bounds.width,
		maxY: bounds.y + bounds.height
	};
}

function getShapeInfo (drawing) {
	if (!drawing || drawing.type !== "shape") return { error: "invalid" };
	if (drawing.shape !== "rectangle" && drawing.shape !== "ellipse" && drawing.shape !== "polygon") return { error: "invalid" };
	if (drawing.mode !== "fill" && drawing.mode !== "stroke" && drawing.mode !== "both") return { error: "invalid" };
	if (!Array.isArray(drawing.points)) return { error: "invalid" };
	if (drawing.shape === "polygon") {
		if (drawing.points.length > MAX_SHAPE_POINTS) return { error: "too_complex" };
		if (drawing.points.length < 3) return { error: "invalid" };
	} else if (drawing.points.length !== 2) {
		return { error: "invalid" };
	}

	var points = [];
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < drawing.points.length; k++) {
		var point = drawing.points[k];
		if (!Array.isArray(point) || point.length !== 2) return { error: "invalid" };
		if (!isFiniteCoordinate(point[0]) || !isFiniteCoordinate(point[1])) return { error: "invalid" };
		var cleanPoint = [point[0], point[1]];
		points.push(cleanPoint);
		minX = Math.min(minX, cleanPoint[0]);
		minY = Math.min(minY, cleanPoint[1]);
		maxX = Math.max(maxX, cleanPoint[0]);
		maxY = Math.max(maxY, cleanPoint[1]);
	}
	var width = maxX - minX;
	var height = maxY - minY;
	if (!(width > 0) || !(height > 0)) return { error: "invalid" };
	if (width > MAX_SHAPE_PIXELS || height > MAX_SHAPE_PIXELS || width * height > MAX_SHAPE_PIXELS) {
		return { error: "too_large" };
	}
	var pad = (drawing.mode === "stroke" || drawing.mode === "both") ? (drawing.size / 2) : 0;
	return {
		error: null,
		shape: drawing.shape,
		mode: drawing.mode,
		points: points,
		minX: minX - pad,
		minY: minY - pad,
		maxX: maxX + pad,
		maxY: maxY + pad
	};
}

function getStampInfo (drawing) {
	if (!drawing || ["ok", "up", "down", "smile"].indexOf(drawing.stamp) === -1) return { error: "invalid" };
	if (!isIntegerNumber(drawing.x) || !isIntegerNumber(drawing.y)) return { error: "invalid" };
	if (Math.abs(drawing.x) > 1000000000 || Math.abs(drawing.y) > 1000000000) return { error: "invalid" };
	if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
	if (!isColorString(drawing.color)) return { error: "invalid" };
	var radius = Math.max(8, drawing.size * 4) * 0.6;
	return {
		error: null,
		minX: drawing.x - radius,
		minY: drawing.y - radius,
		maxX: drawing.x + radius,
		maxY: drawing.y + radius
	};
}

function getClipInfo (drawing) {
	if (!drawing || drawing.clip === undefined || drawing.clip === null) return { error: null, clip: null };
	var clip = drawing.clip;
	if (typeof clip !== "object" || Array.isArray(clip)) return { error: "invalid" };
	if (!isIntegerNumber(clip.x) || !isIntegerNumber(clip.y) ||
	    !isIntegerNumber(clip.width) || !isIntegerNumber(clip.height)) return { error: "invalid" };
	if (Math.abs(clip.x) > 1000000000 || Math.abs(clip.y) > 1000000000) return { error: "invalid" };
	if (clip.width <= 0 || clip.height <= 0 || clip.width > 1000000000 || clip.height > 1000000000) return { error: "invalid" };
	return { error: null, clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height } };
}

function isFiniteCoordinate (value) {
	return typeof value === "number" && isFinite(value) && Math.abs(value) <= 1000000000;
}

function consumeDrawingBudget (socket, cost, now) {
	if (!socket || typeof socket !== "object") return true;
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();
	cost = Math.max(1, Math.floor(Number(cost) || 1));
	var state = socket.drawingBudget;
	if (!state) state = socket.drawingBudget = { windowStart: now, used: 0 };
	if (now < state.windowStart || now - state.windowStart >= DRAWING_EVENT_WINDOW_MS) {
		state.windowStart = now;
		state.used = 0;
	}
	if (state.used + cost > DRAWING_EVENT_BUDGET) return false;
	state.used += cost;
	return true;
}

function drawingEventCost (drawing) {
	if (!drawing) return 1;
	if (drawing.type === "fill" && Array.isArray(drawing.rects)) {
		return 1 + Math.min(100, Math.ceil(drawing.rects.length / 200));
	}
	if (drawing.type === "move" || drawing.type === "image") return 3;
	if (drawing.type === "shape" && Array.isArray(drawing.points)) {
		return 1 + Math.min(50, Math.ceil(drawing.points.length / 100));
	}
	if ((drawing.type === "blend" || drawing.type === "spray") && Array.isArray(drawing.dabs)) {
		return 1 + Math.min(50, Math.ceil(drawing.dabs.length / 10));
	}
	if (drawing.type === "gradient") return 4;
	return 1;
}

function getBasicDrawingInfo (drawing) {
	if (drawing.type === "brush" || drawing.type === "block") {
		if (!isFiniteCoordinate(drawing.x) || !isFiniteCoordinate(drawing.y)) return { error: "invalid" };
		if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
		if (!isColorString(drawing.color)) return { error: "invalid" };
	} else if (drawing.type === "line") {
		if (!isFiniteCoordinate(drawing.x) || !isFiniteCoordinate(drawing.y) ||
		    !isFiniteCoordinate(drawing.x1) || !isFiniteCoordinate(drawing.y1)) return { error: "invalid" };
		if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
		if (!isColorString(drawing.color)) return { error: "invalid" };
	} else if (drawing.type === "fill" || drawing.type === "text") {
		if (!isColorString(drawing.color)) return { error: "invalid" };
	} else if (drawing.type === "shape") {
		if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
		if (!isColorString(drawing.color)) return { error: "invalid" };
	} else if (drawing.type === "path") {
		if (!isColorString(drawing.color)) return { error: "invalid" };
		if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) return { error: "invalid" };
		if (!Array.isArray(drawing.points) || drawing.points.length < 1 || drawing.points.length > 100000) return { error: "invalid" };
		var first = drawing.points[0];
		if (!Array.isArray(first) || first.length < 2 || !isFiniteCoordinate(first[0]) || !isFiniteCoordinate(first[1])) return { error: "invalid" };
	}
	return { error: null };
}

function getFillInfo (rects) {
	if (!Array.isArray(rects) || rects.length === 0) return { error: "invalid" };
	if (rects.length > MAX_FILL_RECTS) return { error: "too_complex" };

	var pixelCount = 0;
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

	for (var k = 0; k < rects.length; k++) {
		var rect = rects[k];
		if (!Array.isArray(rect) || rect.length !== 4) return { error: "invalid" };

		var x = rect[0], y = rect[1], width = rect[2], height = rect[3];
		if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") return { error: "invalid" };
		if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height)) return { error: "invalid" };
		if (Math.floor(x) !== x || Math.floor(y) !== y || Math.floor(width) !== width || Math.floor(height) !== height) return { error: "invalid" };
		if (width <= 0 || height <= 0) return { error: "invalid" };
		if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) return { error: "invalid" };
		if (width > MAX_FILL_PIXELS || height > MAX_FILL_PIXELS) return { error: "too_large" };

		var area = width * height;
		if (area > MAX_FILL_PIXELS - pixelCount) return { error: "too_large" };
		pixelCount += area;

		minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x + width - 1);
		maxY = Math.max(maxY, y + height - 1);
	}

	return {
		error: null,
		pixelCount: pixelCount,
		minX: minX,
		minY: minY,
		maxX: maxX,
		maxY: maxY
	};
}

function getImageInfo (drawing) {
	if (!drawing) return { error: "invalid" };
	if (!isIntegerNumber(drawing.x) || !isIntegerNumber(drawing.y) ||
	    !isIntegerNumber(drawing.width) || !isIntegerNumber(drawing.height)) return { error: "invalid" };
	if (Math.abs(drawing.x) > 1000000000 || Math.abs(drawing.y) > 1000000000) return { error: "invalid" };
	if (drawing.width <= 0 || drawing.height <= 0) return { error: "invalid" };
	if (drawing.width > MAX_MOVE_PIXELS || drawing.height > MAX_MOVE_PIXELS ||
	    drawing.width * drawing.height > MAX_MOVE_PIXELS) return { error: "too_large" };
	if (typeof drawing.image !== "string" || drawing.image.indexOf("data:image/png;base64,") !== 0) return { error: "invalid" };
	if (drawing.image.length > MAX_MOVE_IMAGE_CHARS) return { error: "too_large" };
	var imagePngDimensions = PngValidation.validatePngDataUrl(drawing.image, {});
	if (!imagePngDimensions) return { error: "invalid" };
	if (imagePngDimensions.width > MAX_MOVE_PIXELS || imagePngDimensions.height > MAX_MOVE_PIXELS ||
	    imagePngDimensions.width * imagePngDimensions.height > MAX_MOVE_PIXELS) return { error: "too_large" };
	return { error: null };
}

var BASE_GEN = 300;
var PER_REP_GEN = 1500;

// When do we forget the sockets that left
var FORGET_SOCKET_AFTER = 18 * 60 * 1000;

// A drawing session stays alive while the room keeps receiving drawing updates
// at least this often. Used only for coarse activity telemetry, not gameplay.
var DRAWING_SESSION_GAP_MS = 30 * 1000;
var DRAWING_ACTIVITY_REPORT_INTERVAL_MS = 15 * 1000;
var PP_BATCH_INTERVAL_MS = 33;
var DRAWING_EVENT_WINDOW_MS = 10 * 1000;
var DRAWING_EVENT_BUDGET = 900;
var MIN_CLIENT_VERSION = 15;
var OVERLOAD_LAG_THRESHOLD_MS = 150;
var OVERLOAD_LAG_CONSECUTIVE_SAMPLES = 2;
var OVERLOAD_MEMORY_LIMIT_MB = 1024;
var OVERLOAD_COOLDOWN_MS = 30 * 1000;
var OVERLOAD_ROOM_LIMIT = 15;
var SERVER_BUSY_RETRY_AFTER_MS = 5000;
// Idle rooms keep their caches for a short grace period, then unsaved drawings
// are flushed and room-scoped caches are released.
var ROOM_IDLE_CLEANUP_MS = 60 * 1000;
var ROOM_IDLE_CLEANUP_RETRY_MS = 30 * 1000;

var INFORM_CLIENT_TIME_BETWEEN_MESSAGE = 1000;

var SAME_IP_INK_MESSAGE = "You will get less ink because someone else on your ip has already gotten some. If you get an account with more than " + SHARE_IP_MIN_REP + " reputation you will get full ink.";

var PERMISSIONS = {
	DRAWING: 1,
	KICKBAN: 2,
	CHANGE_PERMISSIONS: 4
};

var MAX_DISTANCE_BETWEEN_PATH_POINTS = 1000;
var MAX_REDO_STACK = 50;

function deepCopyWithoutFunctions (target, alreadyDone) {
	var newObject = {};
	if (!alreadyDone) alreadyDone = [];

	if (typeof target !== "object" || target == null) return target;

	if (target.length) {
		newObject = [];
		for (var k = 0; k < target.length; k++) {
			newObject[k] = target[k];
		}
	}

	for (var key in target) {
		if (typeof target[key] == "function"){
			newObject[key] = function () {};
		// } else if (typeof target[key] == "object") {
		// 	if (alreadyDone.indexOf(target[key]) !== -1) continue;
		// 	alreadyDone.push(target[key]);
		// 	newObject[key] = deepCopyWithoutFunctions(target[key], alreadyDone)
		} else {
			newObject[key] = target[key]
		}
	}

	return newObject;
}

function Protocol (io, drawtogether, imgur, players, register, saveAndShutdown) {
	this.io = io;
	this.drawTogether = drawtogether;
	this.imgur = imgur;
	this.players = players;
	this.register = register;
	this.protectedRegions = Object.create(null);
	this.clickableAreas = Object.create(null);
	this.bindIO();
	this.saveAndShutdown = saveAndShutdown;

	this.drawTogether.onFinalize = function (room, amountToKeep) {
		this.io.to(room).emit("finalize", amountToKeep);
		console.log(room + " has been finalized. And we send it.");
	}.bind(this);

	this.gameRooms = Object.create(null);
	this.chatGuard = new SpamGuard({ rules: CHAT_SPAM_RULES });
	this.leftSocketIpAndId = Object.create(null);  // socketid: {ip: "", uKey: "", rep: rep, time: Date.now()}
	this.drawingActivity = Object.create(null);
	this.roomCleanupTimers = Object.create(null);
	this.roomCleanupInProgress = Object.create(null);
	this.ppBatches = Object.create(null);
	this.ppBatchTimers = Object.create(null);
	this.activityReportTimer = null;
	this.lastActivityReportAt = 0;
	this.metrics = {
		startedAt: Date.now(),
		connectionsTotal: 0,
		disconnectionsTotal: 0,
		outdatedClientsCurrent: 0,
		outdatedClientReports: 0,
		pathPointsAccepted: 0,
		ppBatchFlushes: 0,
		ppBatchPoints: 0,
		ppBatchLastPoints: 0,
		ppBatchMaxPoints: 0,
		ppBatchLastEntries: 0,
		ppBatchMaxEntries: 0,
		roomCleanups: 0,
		roomCleanupErrors: 0,
		protectedRegionLoads: 0,
		protectedRegionSuccesses: 0,
		protectedRegionFailures: 0,
		protectedRegionRetries: 0,
		entitlementChecks: 0,
		entitlementSuccesses: 0,
		entitlementFailures: 0,
		entitlementInvalidSessions: 0,
		entitlementStale: 0,
		entitlementWaits: 0,
		capacityBypassGrants: 0,
		capacityBypassJoinAllows: 0,
		overloadActivations: 0,
		overloadRejectedJoins: 0,
		eventLoopLagLastMs: 0,
		eventLoopLagMaxMs: 0,
		eventLoopLagTotalMs: 0,
		eventLoopLagSamples: 0,
		eventLoopLagHighSamples: 0
	};
	this.overload = {
		active: false,
		until: 0,
		reason: "",
		activations: 0,
		rejectedJoins: 0
	};
	setInterval(this.inkTick.bind(this), 5 * 1000);
	setInterval(this.clearLeftTick.bind(this, 180 * 1000));
	this.startEventLoopMonitor();
}

Protocol.prototype.getRuntimeSettings = function getRuntimeSettings () {
	if (this.runtimeSettingsClient && typeof this.runtimeSettingsClient.get === "function") {
		return this.runtimeSettingsClient.get();
	}
	return DEFAULT_RUNTIME_SETTINGS;
};

Protocol.prototype.recordEventLoopSample = function recordEventLoopSample (now) {
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();
	var last = this.lastEventLoopSampleAt;
	this.lastEventLoopSampleAt = now;
	if (typeof last !== "number" || !isFinite(last)) return 0;
	var elapsed = Math.max(0, now - last);
	// Measure each interval independently so a single startup pause cannot
	// leave a permanent synthetic lag offset that never recovers.
	var lag = Math.max(0, elapsed - 1000);
	if (!this.metrics) return lag;
	var settings = this.getRuntimeSettings();
	this.metrics.eventLoopLagLastMs = lag;
	if (lag > this.metrics.eventLoopLagMaxMs) this.metrics.eventLoopLagMaxMs = lag;
	this.metrics.eventLoopLagTotalMs += lag;
	this.metrics.eventLoopLagSamples++;
	if (lag >= settings.overloadLagThresholdMs) {
		this.metrics.eventLoopLagHighSamples++;
		if (this.metrics.eventLoopLagHighSamples >= OVERLOAD_LAG_CONSECUTIVE_SAMPLES) {
			this.activateOverload("event_loop_lag", now);
		}
	} else {
		this.metrics.eventLoopLagHighSamples = 0;
	}
	if (typeof process !== "undefined" && typeof process.memoryUsage === "function") {
		var rss = process.memoryUsage().rss;
		if (rss > settings.overloadMemoryLimitMb * 1024 * 1024) {
			this.activateOverload("memory", now);
		}
	}
	// Check cooldown expiry from the monitor tick as well as during joins so
	// the load balancer learns about recovery even when traffic is quiet.
	if (this.overload && this.overload.active) this.isOverloaded(now);
	return lag;
};

Protocol.prototype.startEventLoopMonitor = function startEventLoopMonitor () {
	var self = this;
	this.lastEventLoopSampleAt = Date.now();
	var timer = setInterval(function () {
		self.recordEventLoopSample(Date.now());
	}, 1000);
	if (timer && typeof timer.unref === "function") timer.unref();
	this.eventLoopMonitor = timer;
};

Protocol.prototype.notifyLoadBalancerOverloadState = function notifyLoadBalancerOverloadState () {
	if (!this.register || typeof this.register.updatePlayerCount !== "function") return;
	this.register.updatePlayerCount();
};

Protocol.prototype.activateOverload = function activateOverload (reason, now) {
	if (!this.overload) {
		this.overload = { active: false, until: 0, reason: "", activations: 0, rejectedJoins: 0 };
	}
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();
	var settings = this.getRuntimeSettings();
	var wasActive = this.overload.active && now < this.overload.until;
	this.overload.active = true;
	this.overload.until = now + settings.overloadCooldownMs;
	this.overload.reason = reason || "load";
	if (!wasActive) {
		this.overload.activations++;
		if (this.metrics) this.metrics.overloadActivations = (this.metrics.overloadActivations || 0) + 1;
		console.log("[OVERLOAD] Entering load-shedding mode:", this.overload.reason, "roomLimit=" + settings.overloadRoomLimit);
		this.notifyLoadBalancerOverloadState();
	}
};

Protocol.prototype.isOverloaded = function isOverloaded (now) {
	if (!this.overload || !this.overload.active) return false;
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();
	if (now >= this.overload.until) {
		this.overload.active = false;
		this.overload.reason = "";
		console.log("[OVERLOAD] Recovered; restoring normal room limits");
		this.notifyLoadBalancerOverloadState();
		return false;
	}
	return true;
};

Protocol.prototype.getEffectiveMaxUsersInRoom = function getEffectiveMaxUsersInRoom (now) {
	var settings = this.getRuntimeSettings();
	var hardCap = settings.roomHardCap;
	return this.isOverloaded(now) ? Math.min(hardCap, settings.overloadRoomLimit) : hardCap;
};

Protocol.prototype.getConnectionSnapshot = function getConnectionSnapshot () {
	var activeSockets = 0;
	var activeRoomSet = Object.create(null);
	var capacityBypassCurrent = 0;
	var uniqueIps = Object.create(null);
	var uniqueAccounts = Object.create(null);
	var guestSockets = 0;
	var authenticatedSockets = 0;
	var ipMap = Object.create(null);
	var roomMap = Object.create(null);
	var accountNames = Object.create(null);

	function cleanText (value, maxLength) {
		if (typeof value !== "string") return "";
		return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, maxLength);
	}

	function cleanIp (value) {
		if (typeof value !== "string") return "unknown";
		var cleaned = value.replace(/[^0-9a-fA-F:.\-]/g, "").slice(0, 64);
		return cleaned || "unknown";
	}

	if (this.io && this.io.sockets && this.io.sockets.sockets) {
		this.io.sockets.sockets.forEach(function (socket) {
			activeSockets++;
			if (socket.room) activeRoomSet[socket.room] = true;
			if (socket.capacityBypass === true) capacityBypassCurrent++;

			var ip = cleanIp(socket.ip);
			var userId = socket.userid !== undefined && socket.userid !== null ? String(socket.userid).slice(0, 64) : "";
			var name = cleanText(socket.name, 64);
			var room = cleanText(socket.room, 128);
			uniqueIps[ip] = true;
			if (userId) {
				uniqueAccounts[userId] = true;
				authenticatedSockets++;
				if (name && !accountNames[userId]) accountNames[userId] = name;
			} else {
				guestSockets++;
			}

			var ipEntry = ipMap[ip];
			if (!ipEntry) {
				ipEntry = ipMap[ip] = {
					ip: ip,
					connections: 0,
					authenticated: 0,
					guests: 0,
					accounts: Object.create(null),
					rooms: Object.create(null),
					earliestConnectedAt: 0
				};
			}
			ipEntry.connections++;
			if (userId) {
				ipEntry.authenticated++;
				ipEntry.accounts[userId] = true;
			} else {
				ipEntry.guests++;
			}
			if (room) ipEntry.rooms[room] = (ipEntry.rooms[room] || 0) + 1;
			if (typeof socket.connectedAt === "number" && socket.connectedAt > 0 &&
				(!ipEntry.earliestConnectedAt || socket.connectedAt < ipEntry.earliestConnectedAt)) {
				ipEntry.earliestConnectedAt = socket.connectedAt;
			}

			if (room) {
				var roomEntry = roomMap[room];
				if (!roomEntry) {
					roomEntry = roomMap[room] = {
						room: room,
						sockets: 0,
						accounts: Object.create(null),
						guests: 0,
						ips: Object.create(null)
					};
				}
				roomEntry.sockets++;
				if (userId) roomEntry.accounts[userId] = true;
				else roomEntry.guests++;
				roomEntry.ips[ip] = true;
			}
		});
	}

	var accounts = Object.keys(uniqueAccounts).map(function (id) {
		return { id: id, name: accountNames[id] || "" };
	});
	var ips = Object.keys(ipMap).map(function (ip) {
		var entry = ipMap[ip];
		return {
			ip: entry.ip,
			connections: entry.connections,
			authenticated: entry.authenticated,
			guests: entry.guests,
			accounts: Object.keys(entry.accounts).map(function (id) {
				return { id: id, name: accountNames[id] || "" };
			}),
			rooms: Object.keys(entry.rooms).map(function (room) {
				return { room: room, connections: entry.rooms[room] };
			}),
			earliestConnectedAt: entry.earliestConnectedAt
		};
	}).sort(function (a, b) {
		return b.connections - a.connections || a.ip.localeCompare(b.ip);
	});
	var rooms = Object.keys(roomMap).map(function (room) {
		var entry = roomMap[room];
		return {
			room: entry.room,
			sockets: entry.sockets,
			accounts: Object.keys(entry.accounts).length,
			guests: entry.guests,
			uniqueIps: Object.keys(entry.ips).length
		};
	}).sort(function (a, b) {
		return b.sockets - a.sockets || a.room.localeCompare(b.room);
	});

	return {
		activeSockets: activeSockets,
		activeRooms: Object.keys(activeRoomSet).length,
		capacityBypassCurrent: capacityBypassCurrent,
		uniqueIps: Object.keys(uniqueIps).length,
		uniqueAccounts: Object.keys(uniqueAccounts).length,
		guestSockets: guestSockets,
		authenticatedSockets: authenticatedSockets,
		accounts: accounts.slice(0, 100),
		ips: ips.slice(0, 200),
		ipsTruncated: ips.length > 200,
		rooms: rooms.slice(0, 100),
		roomsTruncated: rooms.length > 100
	};
};

Protocol.prototype.getRuntimeMetrics = function getRuntimeMetrics () {
	var metrics = this.metrics || {};
	var pendingRooms = 0;
	var pendingPoints = 0;
	if (this.ppBatches) {
		for (var room in this.ppBatches) {
			pendingRooms++;
			var roomBatch = this.ppBatches[room];
			for (var socketId in roomBatch) {
				if (roomBatch[socketId]) pendingPoints += roomBatch[socketId].length;
			}
		}
	}

	var connectionSnapshot = this.getConnectionSnapshot();
	var activeSockets = connectionSnapshot.activeSockets;
	var capacityBypassCurrent = connectionSnapshot.capacityBypassCurrent;

	var memory = { rss: 0, heapUsed: 0, heapTotal: 0, external: 0, arrayBuffers: 0 };
	if (typeof process !== "undefined" && typeof process.memoryUsage === "function") {
		memory = process.memoryUsage();
	}
	var lagSamples = metrics.eventLoopLagSamples || 0;
	var toMB = function (bytes) { return Number((bytes / 1024 / 1024).toFixed(2)); };

	return {
		at: Date.now(),
		uptimeMs: Date.now() - (metrics.startedAt || Date.now()),
		minClientVersion: MIN_CLIENT_VERSION,
		activeSockets: activeSockets,
		activeRooms: connectionSnapshot.activeRooms,
		activeConnections: connectionSnapshot,
		connectionsTotal: metrics.connectionsTotal || 0,
		disconnectionsTotal: metrics.disconnectionsTotal || 0,
		outdatedClients: {
			current: metrics.outdatedClientsCurrent || 0,
			reports: metrics.outdatedClientReports || 0
		},
		pathPointsAccepted: metrics.pathPointsAccepted || 0,
		ppb: {
			flushes: metrics.ppBatchFlushes || 0,
			pointsBatched: metrics.ppBatchPoints || 0,
			lastBatchPoints: metrics.ppBatchLastPoints || 0,
			maxBatchPoints: metrics.ppBatchMaxPoints || 0,
			lastBatchEntries: metrics.ppBatchLastEntries || 0,
			maxBatchEntries: metrics.ppBatchMaxEntries || 0,
			pendingRooms: pendingRooms,
			pendingPoints: pendingPoints
		},
		roomCleanup: {
			unloaded: metrics.roomCleanups || 0,
			errors: metrics.roomCleanupErrors || 0
		},
		roomProtection: {
			loads: metrics.protectedRegionLoads || 0,
			successes: metrics.protectedRegionSuccesses || 0,
			failures: metrics.protectedRegionFailures || 0,
			retries: metrics.protectedRegionRetries || 0,
			pendingRetries: Object.keys(this.protectedRegionRetryTimers || {}).length
		},
		entitlements: {
			checks: metrics.entitlementChecks || 0,
			successes: metrics.entitlementSuccesses || 0,
			failures: metrics.entitlementFailures || 0,
			invalidSessions: metrics.entitlementInvalidSessions || 0,
			stale: metrics.entitlementStale || 0,
			waits: metrics.entitlementWaits || 0,
			capacityBypassGrants: metrics.capacityBypassGrants || 0,
			capacityBypassJoinAllows: metrics.capacityBypassJoinAllows || 0,
			capacityBypassCurrent: capacityBypassCurrent
		},
		overload: {
			active: this.isOverloaded(),
			reason: this.overload ? this.overload.reason : "",
			until: this.overload && this.overload.until ? this.overload.until : 0,
			activations: metrics.overloadActivations || 0,
			rejectedJoins: metrics.overloadRejectedJoins || 0,
			roomLimit: this.getEffectiveMaxUsersInRoom(),
			normalRoomLimit: this.getRuntimeSettings().roomHardCap,
			lagThresholdMs: this.getRuntimeSettings().overloadLagThresholdMs,
			memoryLimitMB: this.getRuntimeSettings().overloadMemoryLimitMb,
			cooldownMs: this.getRuntimeSettings().overloadCooldownMs
		},
		runtimeSettings: (this.runtimeSettingsClient && typeof this.runtimeSettingsClient.getMetrics === "function")
			? this.runtimeSettingsClient.getMetrics()
			: {},
		eventLoopLagMs: {
			last: metrics.eventLoopLagLastMs || 0,
			avg: lagSamples ? Number(((metrics.eventLoopLagTotalMs || 0) / lagSamples).toFixed(2)) : 0,
			max: metrics.eventLoopLagMaxMs || 0
		},
		memoryMB: {
			rss: toMB(memory.rss),
			heapUsed: toMB(memory.heapUsed),
			heapTotal: toMB(memory.heapTotal),
			external: toMB(memory.external),
			arrayBuffers: toMB(memory.arrayBuffers || 0)
		}
	};
};

// Record accepted drawing input for coarse "someone is actually drawing"
// telemetry. The load balancer reports these timestamps to the player server,
// which decides whether an active drawing session has lasted long enough.
Protocol.prototype.noteRoomDrawingActivity = function noteRoomDrawingActivity (room, now) {
	if (!room) return;
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();

	var activity = this.drawingActivity[room];
	if (!activity || now < activity.lastDrawingAt || now - activity.lastDrawingAt > DRAWING_SESSION_GAP_MS) {
		activity = this.drawingActivity[room] = {
			drawingSince: now,
			lastDrawingAt: now
		};
	} else {
		activity.lastDrawingAt = now;
	}

	this.scheduleActivityReport(now);
};

Protocol.prototype.scheduleActivityReport = function scheduleActivityReport (now) {
	if (!this.register || typeof this.register.updatePlayerCount !== "function") return;
	if (this.activityReportTimer) return;

	var self = this;
	var elapsed = now - (this.lastActivityReportAt || 0);
	var delay = elapsed >= 0 ? Math.max(0, DRAWING_ACTIVITY_REPORT_INTERVAL_MS - elapsed) : 0;
	this.activityReportTimer = setTimeout(function () {
		self.activityReportTimer = null;
		self.lastActivityReportAt = Date.now();
		if (self.register && typeof self.register.updatePlayerCount === "function") {
			self.register.updatePlayerCount();
		}
	}, delay);
	if (this.activityReportTimer.unref) this.activityReportTimer.unref();
};

Protocol.prototype.getDrawingActivity = function getDrawingActivity (now) {
	now = (typeof now === "number" && isFinite(now)) ? now : Date.now();
	var result = {};

	for (var room in this.drawingActivity) {
		var activity = this.drawingActivity[room];
		if (!activity) continue;
		if (now < activity.lastDrawingAt || now - activity.lastDrawingAt > DRAWING_SESSION_GAP_MS) {
			delete this.drawingActivity[room];
			continue;
		}
		result[room] = {
			drawingSince: activity.drawingSince,
			lastDrawingAt: activity.lastDrawingAt
		};
	}

	return result;
};

Protocol.prototype.clearRoomDrawingActivity = function clearRoomDrawingActivity (room) {
	if (room) delete this.drawingActivity[room];
};

Protocol.prototype.queuePpBroadcast = function queuePpBroadcast (room, socketId, point) {
	if (!room || !socketId || !Array.isArray(point)) return;
	if (!this.ppBatches) this.ppBatches = Object.create(null);
	if (!this.ppBatchTimers) this.ppBatchTimers = Object.create(null);
	var roomBatch = this.ppBatches[room];
	if (!roomBatch) roomBatch = this.ppBatches[room] = Object.create(null);
	var points = roomBatch[socketId];
	if (!points) points = roomBatch[socketId] = [];
	points.push(point);
	if (!this.ppBatchTimers[room]) {
		var self = this;
		var timer = setTimeout(function () {
			self.flushPpBatch(room);
		}, PP_BATCH_INTERVAL_MS);
		if (timer && typeof timer.unref === "function") timer.unref();
		this.ppBatchTimers[room] = timer;
	}
};

Protocol.prototype.flushPpBatch = function flushPpBatch (room) {
	if (!room) return;
	if (this.ppBatchTimers && this.ppBatchTimers[room]) {
		clearTimeout(this.ppBatchTimers[room]);
		delete this.ppBatchTimers[room];
	}
	if (!this.ppBatches || !this.ppBatches[room]) return;
	var roomBatch = this.ppBatches[room];
	delete this.ppBatches[room];
	var payload = [];
	for (var socketId in roomBatch) {
		if (roomBatch[socketId] && roomBatch[socketId].length) payload.push([socketId, roomBatch[socketId]]);
	}
	if (payload.length) {
		var pointCount = 0;
		for (var entryIndex = 0; entryIndex < payload.length; entryIndex++) {
			pointCount += payload[entryIndex][1].length;
		}
		if (this.metrics) {
			this.metrics.ppBatchFlushes++;
			this.metrics.ppBatchPoints += pointCount;
			this.metrics.ppBatchLastPoints = pointCount;
			if (pointCount > this.metrics.ppBatchMaxPoints) this.metrics.ppBatchMaxPoints = pointCount;
			this.metrics.ppBatchLastEntries = payload.length;
			if (payload.length > this.metrics.ppBatchMaxEntries) this.metrics.ppBatchMaxEntries = payload.length;
		}
		this.io.to(room).emit("ppb", payload);
	}
};

Protocol.prototype.clearPpBatch = function clearPpBatch (room) {
	if (!room) return;
	if (this.ppBatchTimers && this.ppBatchTimers[room]) {
		clearTimeout(this.ppBatchTimers[room]);
		delete this.ppBatchTimers[room];
	}
	if (this.ppBatches) delete this.ppBatches[room];
};

Protocol.prototype.cancelRoomCleanup = function cancelRoomCleanup (room) {
	if (!room || !this.roomCleanupTimers) return;
	var timer = this.roomCleanupTimers[room];
	if (timer) {
		clearTimeout(timer);
		delete this.roomCleanupTimers[room];
	}
};

Protocol.prototype.scheduleRoomCleanup = function scheduleRoomCleanup (room, delay) {
	if (!room) return;
	if (!this.roomCleanupTimers) this.roomCleanupTimers = Object.create(null);
	if (this.roomCleanupTimers[room]) return;

	var wait = (typeof delay === "number" && delay >= 0) ? delay : ROOM_IDLE_CLEANUP_MS;
	var self = this;
	var timer = setTimeout(function () {
		delete self.roomCleanupTimers[room];
		self.cleanupIdleRoom(room);
	}, wait);
	if (timer && typeof timer.unref === "function") timer.unref();
	this.roomCleanupTimers[room] = timer;
};

Protocol.prototype.cleanupIdleRoom = function cleanupIdleRoom (room) {
	if (!room || this.getUserCount(room) > 0) return;
	if (!this.roomCleanupInProgress) this.roomCleanupInProgress = Object.create(null);
	if (this.roomCleanupInProgress[room]) return;
	this.roomCleanupInProgress[room] = true;

	var self = this;
	var drawTogether = this.drawTogether;
	function finish(err) {
		delete self.roomCleanupInProgress[room];
		if (err) {
			if (self.metrics) self.metrics.roomCleanupErrors++;
			console.log("[ROOMCLEANUP][ERROR]", room, err);
			if (!self.roomCleanupTimers[room]) self.scheduleRoomCleanup(room, ROOM_IDLE_CLEANUP_RETRY_MS);
			return;
		}
		// A client may have joined while the final flush was in progress.
		if (self.getUserCount(room) > 0) return;
		if (self.metrics) self.metrics.roomCleanups++;
		if (typeof self.clearProtectedRegionRetry === "function") self.clearProtectedRegionRetry(room);
		delete self.protectedRegions[room];
		delete self.clickableAreas[room];
		delete self.gameRooms[room];
		if (typeof self.clearPpBatch === "function") self.clearPpBatch(room);
		if (typeof self.clearRoomDrawingActivity === "function") self.clearRoomDrawingActivity(room);
		if (drawTogether && typeof drawTogether.unloadRoom === "function") drawTogether.unloadRoom(room);
	}

	if (drawTogether && typeof drawTogether.flushRoom === "function") {
		drawTogether.flushRoom(room, finish);
	} else {
		finish(null);
	}
};

Protocol.prototype.updateClickableAreas = function updateClickableAreas (room) {
	this.players.request("getclickableareas", {
		room: room
	}, function (err, data) {
		if (err) {
			console.log("Could not get clickable areas");
			return;
		}
		
		this.clickableAreas[room] = data.areas;
		this.io.to(room).emit("clickableareas", data.areas);
	}.bind(this));
};

Protocol.prototype.getPublicProtectedRegions = function getPublicProtectedRegions (room) {
	if (!this.protectedRegions[room]) return [];

	var regions = this.protectedRegions[room].all();
	var publicRegions = [];
	for (var k = 0; k < regions.length; k++) {
		var region = regions[k];
		publicRegions.push({
			id: region.id,
			name: region.name || "",
			owner: region.owner,
			ownerName: region.last_username || "",
			minRepAllowed: region.minRepAllowed,
			created: region.created,
			modified: region.modified,
			modifiedBy: region.modified_by,
			modifiedByName: region.modified_by_name || "",
			permissionCount: region.permissionCount || 0,
			minX: region.minX,
			minY: region.minY,
			maxX: region.maxX,
			maxY: region.maxY
		});
	}

	return publicRegions;
};

Protocol.prototype.clearProtectedRegionRetry = function clearProtectedRegionRetry (room) {
	if (!room) return;
	if (this.protectedRegionRetryTimers && this.protectedRegionRetryTimers[room]) {
		clearTimeout(this.protectedRegionRetryTimers[room]);
		delete this.protectedRegionRetryTimers[room];
	}
	if (this.protectedRegionRetryDelays) delete this.protectedRegionRetryDelays[room];
};

Protocol.prototype.scheduleProtectedRegionRetry = function scheduleProtectedRegionRetry (room) {
	if (!room) return;
	if (!this.protectedRegionRetryTimers) this.protectedRegionRetryTimers = Object.create(null);
	if (!this.protectedRegionRetryDelays) this.protectedRegionRetryDelays = Object.create(null);
	if (this.protectedRegionRetryTimers[room]) return;
	var delay = this.protectedRegionRetryDelays[room] || 2000;
	this.protectedRegionRetryDelays[room] = Math.min(30000, delay * 2);
	if (this.metrics) this.metrics.protectedRegionRetries = (this.metrics.protectedRegionRetries || 0) + 1;
	var self = this;
	var timer = setTimeout(function () {
		delete self.protectedRegionRetryTimers[room];
		self.updateProtectedRegions(room);
	}, delay);
	if (timer && typeof timer.unref === "function") timer.unref();
	this.protectedRegionRetryTimers[room] = timer;
};

Protocol.prototype.updateProtectedRegions = function updateProtectedRegions (room, callback) {
	var hasCallback = typeof callback === "function";
	callback = hasCallback ? callback : function () {};
	var self = this;
	if (this.metrics) this.metrics.protectedRegionLoads = (this.metrics.protectedRegionLoads || 0) + 1;
	function fail(message, err) {
		if (self.metrics) self.metrics.protectedRegionFailures = (self.metrics.protectedRegionFailures || 0) + 1;
		var detail = err && err.message ? err.message : (err ? String(err) : "");
		console.log("[PROTECTED REGIONS][ERROR]", room, message + (detail ? ": " + detail : ""));
		if (!hasCallback) self.scheduleProtectedRegionRetry(room);
		callback(message);
	}
	return RBushPromise.then(function (RBush) {
		self.players.request('getProtectedRegionsAndPermissions', {
			room: room
		}, function (err, data) {
			if (err) {
				fail("Could not load protected regions", err);
				return;
			}
			if (!data || typeof data !== "object" || !Array.isArray(data.permissions) || !Array.isArray(data.regions)) {
				fail("Invalid protected region data");
				return;
			}
			try {
				var permissions = data.permissions;
				var regions = data.regions;
				var tree = new RBush();
				var maxRegionId = 0;
				if (permissions.length > 0)
					maxRegionId = permissions[permissions.length - 1];
				var minRegionId = 0;

				tree.isEmpty = regions.length === 0;
				for (var k = 0; k < regions.length; k++) {
					var region = regions[k];
					if (!region || typeof region !== "object" ||
						!isFinite(region.minX) || !isFinite(region.minY) ||
						!isFinite(region.maxX) || !isFinite(region.maxY)) {
						fail("Invalid protected region data");
						return;
					}
					region.satBox = new SAT.Polygon(new SAT.Vector(), [
						new SAT.Vector(region.minX, region.minY),
						new SAT.Vector(region.maxX, region.minY),
						new SAT.Vector(region.maxX, region.maxY),
						new SAT.Vector(region.minX, region.maxY),
					]);
					for (var f = minRegionId; f < permissions.length; f++) {
						if (permissions[f].regionId == region.id) {
							region.permissions = region.permissions || [];
							region.permissions.push({ id: permissions[f].userId, oldName: permissions[f].last_username });
							minRegionId = f;
						}
					}
					tree.insert(region);
				}

				self.protectedRegions[room] = tree;
				self.clearProtectedRegionRetry(room);
				if (self.metrics) self.metrics.protectedRegionSuccesses = (self.metrics.protectedRegionSuccesses || 0) + 1;
				if (self.io && typeof self.io.to === "function") {
					self.io.to(room).emit("protectedregions", self.getPublicProtectedRegions(room));
				}
				callback(null);
			} catch (buildError) {
				fail("Could not build protected regions", buildError);
			}
		});
	}, function (err) {
		fail("Could not load region module", err);
	});
};

Protocol.prototype.satObjectsFromBrush = function satObjectsFromBrush (point1, point2, size) {
	var satObjects = [];

	satObjects.push(
		new SAT.Circle(
			new SAT.Vector(point1[0], point1[1]),
			size
		)
	);

	satObjects.push(
		new SAT.Circle(
			new SAT.Vector(point2[0], point2[1]),
			size
		)
	);

	// Move the points such that point1 is at 0, 0
	var newPoint2 = new SAT.Vector(point2[0] - point1[0],
	                               point2[1] - point1[1]);

	// Rotate such that the line is on the x axis
	var angle = Math.atan2(newPoint2.y, newPoint2.x);
	newPoint2.rotate(-angle);

	// Calculate the 4 points
	var points = [
		new SAT.Vector(0, -size / 2),
		new SAT.Vector(0, size / 2),
		new SAT.Vector(newPoint2.x, size / 2),
		new SAT.Vector(newPoint2.x, -size / 2)
	];

	// Rotate back and move to the original location
	var point1Sat = new SAT.Vector(point1[0], point1[1]);
	for (var k = 0; k < points.length; k++) {
		points[k].rotate(angle);
		points[k].add(point1Sat);
	}

	satObjects.push(
		new SAT.Polygon(
			new SAT.Vector(),
			points
		)
	);

	return satObjects;
};

Protocol.prototype.satObjectFromRect = function satObjectFromRect (x, y, width, height) {
	return new SAT.Polygon(new SAT.Vector(), [
		new SAT.Vector(x, y),
		new SAT.Vector(x + width, y),
		new SAT.Vector(x + width, y + height),
		new SAT.Vector(x, y + height)
	]);
};

Protocol.prototype.getRegionSearchFromSat = function getRegionSearchFromSat (satObject) {
	if (satObject.r) {
		return {
			minX: satObject.pos.x - satObject.r,
			minY: satObject.pos.y - satObject.r,
			maxX: satObject.pos.x + satObject.r,
			maxY: satObject.pos.y + satObject.r,
		};
	} else {
		var minX = Infinity,
		    maxX = -Infinity,
		    minY = Infinity,
		    maxY = -Infinity;

		for (var k = 0; k < satObject.calcPoints.length; k++) {
			minX = Math.min(minX, satObject.calcPoints[k].x);
			maxX = Math.max(maxX, satObject.calcPoints[k].x);
			minY = Math.min(minY, satObject.calcPoints[k].y);
			maxY = Math.max(maxY, satObject.calcPoints[k].y);
		}

		return {
			minX: minX,
			maxX: maxX,
			minY: minY,
			maxY: maxY
		};
	}
};

Protocol.prototype.getProtectedRegionsOwnedBy = function getProtectedRegionsOwnedBy (user, room) {
	if (!this.protectedRegions[room]) return false;

	var p = [];
	var protectedRegionsArr = this.protectedRegions[room].all();

	if(protectedRegionsArr.length == 0) return false;

	for (var i = protectedRegionsArr.length - 1; i >= 0; i--) {
		if( protectedRegionsArr[i].owner == user){
			p.push({ 
				regionId: protectedRegionsArr[i].id,
				owner: protectedRegionsArr[i].owner, 
				name: protectedRegionsArr[i].name || "",
				permissions: protectedRegionsArr[i].permissions || [],
				created: protectedRegionsArr[i].created,
				modified: protectedRegionsArr[i].modified,
				modifiedBy: protectedRegionsArr[i].modified_by,
				modifiedByName: protectedRegionsArr[i].modified_by_name || "",
				permissionCount: protectedRegionsArr[i].permissionCount || 0,
				minX: protectedRegionsArr[i].minX,
				minY: protectedRegionsArr[i].minY,
				maxX: protectedRegionsArr[i].maxX,
				maxY: protectedRegionsArr[i].maxY,
				minRepAllowed: protectedRegionsArr[i].minRepAllowed
			});
		}
	}
	return p;
};

// One spawn is 3840 wide and 2160 high
// The base spawn is [311111, 338360], this is the center of the first spawn
// The base time is 1508155169891

// Every two weeks, the spawn moves 3840 right
// There is a 10000 pixel border around all spawns which is the spawn area
// The first 260 spawns (10 years) are considered spawn area

//  var minX = 311111 - 10000 - (3840 / 2);
//  var minY = 338360 - 10000 - (2160 / 2);
//  var maxX = 311111 + 10000 + (3840 / 2) + 260 * 3840;
//  var maxY = 338360 + 10000 + (2160 / 2);

Protocol.prototype.getSpawnSatBox = function getSpawnSatBox (key, minX, minY, maxX, maxY) {
	this._spawnSatBoxes = this._spawnSatBoxes || {};
	var satBox = this._spawnSatBoxes[key];
	if (!satBox) {
		satBox = new SAT.Polygon(new SAT.Vector(), [
			new SAT.Vector(minX, minY),
			new SAT.Vector(maxX, minY),
			new SAT.Vector(maxX, maxY),
			new SAT.Vector(minX, maxY),
		]);
		this._spawnSatBoxes[key] = satBox;
	}
	return satBox;
};

Protocol.prototype.testSatAgainstBox = function testSatAgainstBox (satObject, bounds, key, minX, minY, maxX, maxY) {
	if (!bounds) bounds = this.getRegionSearchFromSat(satObject);
	if (bounds.maxX < minX || bounds.minX > maxX ||
	    bounds.maxY < minY || bounds.minY > maxY) return false;
	var satBox = this.getSpawnSatBox(key, minX, minY, maxX, maxY);
	if (satObject.r) {
		return SAT.testPolygonCircle(satBox, satObject);
	} else {
		return SAT.testPolygonPolygon(satBox, satObject);
	}
};

Protocol.prototype.isInsideSpawnArea = function isInsideSpawnArea (satObject, bounds) {
	var minX = 299191;
	var minY = 327280;
	var maxX = 1321431;
	var maxY = 349440;
	return this.testSatAgainstBox(satObject, bounds, "area", minX, minY, maxX, maxY);
};

//  var minX = 311111 - (3840 / 2);
//  var minY = 338360 - (2160 / 2);
//  var maxX = 311111 + (3840 / 2) + (weeks - 1) * 3840;
//  var maxY = 338360 + (2160 / 2);

Protocol.prototype.isInsideOldSpawn = function isInsideOldSpawn (satObject, bounds) {
	var weeks = Math.floor((Date.now() - 1508155169891) / (2 * 7 * 24 * 60 * 60 * 1000));
	if (weeks == 0) return false;
	
	var minX = 309191;
	var minY = 337280;
	var maxX = minX + weeks * 3840;
	var maxY = 339440;
	return this.testSatAgainstBox(satObject, bounds, "old:" + weeks, minX, minY, maxX, maxY);
};

Protocol.prototype.isInsideNextSpawn = function isInsideOldSpawn (satObject, bounds) {
	var weeks = Math.floor((Date.now() - 1508155169891) / (2 * 7 * 24 * 60 * 60 * 1000));
	
	var minX = 309191 + (weeks + 1) * 3840;
	var minY = 337280;
	var maxX = 1321431;
	var maxY = 339440;
	return this.testSatAgainstBox(satObject, bounds, "next:" + weeks, minX, minY, maxX, maxY);
};

Protocol.prototype.isInsideCurrentSpawn = function isInsideCurrentSpawn (satObject, bounds) {
	var weeks = Math.floor((Date.now() - 1508155169891) / (2 * 7 * 24 * 60 * 60 * 1000));
	
	var minX = 309191 + weeks * 3840;
	var minY = 337280;
	var maxX = minX + 3840;
	var maxY = 339440;
	return this.testSatAgainstBox(satObject, bounds, "current:" + weeks, minX, minY, maxX, maxY);
};

Protocol.prototype.isInSpawnRegion = function isInSpawnRegion (satObjects) {
	var spawnInfo = {
		inSpawnArea: false,			// Should become true if at least one object is inside spawn area
		oldSpawn: false,			// Should become true if at least one object is inside the old spawn
		currentSpawn: false,		// Should only be true if all objects are inside the current spawn
		inNextSpawn: false          // Should become true if at least one object is inside the next spawn
	};

	for (var k = 0; k < satObjects.length; k++) {
		var bounds = this.getRegionSearchFromSat(satObjects[k]);
		spawnInfo.inSpawnArea = spawnInfo.inSpawnArea || this.isInsideSpawnArea(satObjects[k], bounds);
		if (!spawnInfo.inSpawnArea) continue;
		spawnInfo.oldSpawn = spawnInfo.oldSpawn || this.isInsideOldSpawn(satObjects[k], bounds);
		spawnInfo.currentSpawn = (k == 0 || spawnInfo.currentSpawn) && this.isInsideCurrentSpawn(satObjects[k], bounds);
		spawnInfo.inNextSpawn = spawnInfo.inNextSpawn || this.isInsideNextSpawn(satObjects[k], bounds);
	}
	
	return spawnInfo;
};

/*
	Returns {
		isAllowed: bool,
		minRepAllowed: Number,
		regionid: NUMBER,
		ownerid: NUMBER,
		name: NUMBER,
		inSpawnArea: BOOL,		// Close to spawn
		oldSpawn: BOOL,			// In an old spawn
		currentSpawn: BOOL		// In the current spawn
	}
*/
Protocol.prototype.roomNeedsRegionCheck = function roomNeedsRegionCheck (room) {
	if (!room) return false;
	if (room.indexOf("main") === 0) return true;
	var regions = this.protectedRegions[room];
	return !!(regions && !regions.isEmpty);
};

// Fast path for the per-point brush check: reject brushes far from the spawn
// areas and protected-region bounds using cheap bounding boxes before
// allocating SAT circles/polygons. Overlapping/nearby brushes still run the
// exact existing SAT checks.
Protocol.prototype.isBrushInsideProtectedRegion = function isBrushInsideProtectedRegion (reputation, user, point1, point2, size, room, symmetry) {
	var regionTree = this.protectedRegions[room];
	if (!regionTree) return {isAllowed: true};

	var x1 = point1[0];
	var y1 = point1[1];
	var x2 = (point2 && typeof point2[0] === "number") ? point2[0] : x1;
	var y2 = (point2 && typeof point2[1] === "number") ? point2[1] : y1;
	var radius = (typeof size === "number" && isFinite(size)) ? size : 0;

	var symmetrySegments = null;
	if (symmetry) {
		var matrices = CanvasChunkBounds.getSymmetryMatrices(symmetry);
		if (matrices && matrices.length > 1) {
			symmetrySegments = [];
			for (var m = 0; m < matrices.length; m++) {
				symmetrySegments.push({
					point1: CanvasChunkBounds.transformSymmetryPoint(matrices[m], x1, y1),
					point2: CanvasChunkBounds.transformSymmetryPoint(matrices[m], x2, y2)
				});
			}
		}
	}

	function getSegmentBounds (segment) {
		return {
			minX: Math.min(segment.point1[0], segment.point2[0]) - radius,
			maxX: Math.max(segment.point1[0], segment.point2[0]) + radius,
			minY: Math.min(segment.point1[1], segment.point2[1]) - radius,
			maxY: Math.max(segment.point1[1], segment.point2[1]) + radius
		};
	}

	var unionBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	if (symmetrySegments) {
		for (var s = 0; s < symmetrySegments.length; s++) {
			var segmentBounds = getSegmentBounds(symmetrySegments[s]);
			unionBounds.minX = Math.min(unionBounds.minX, segmentBounds.minX);
			unionBounds.minY = Math.min(unionBounds.minY, segmentBounds.minY);
			unionBounds.maxX = Math.max(unionBounds.maxX, segmentBounds.maxX);
			unionBounds.maxY = Math.max(unionBounds.maxY, segmentBounds.maxY);
		}
	} else {
		unionBounds = {
			minX: Math.min(x1, x2) - radius,
			maxX: Math.max(x1, x2) + radius,
			minY: Math.min(y1, y2) - radius,
			maxY: Math.max(y1, y2) + radius
		};
	}

	var self = this;
	function buildBrushObjects () {
		if (!symmetrySegments) return self.satObjectsFromBrush(point1, point2 || point1, size);
		var brushObjects = [];
		for (var k = 0; k < symmetrySegments.length; k++) {
			brushObjects = brushObjects.concat(self.satObjectsFromBrush(
				symmetrySegments[k].point1,
				symmetrySegments[k].point2,
				size
			));
		}
		return brushObjects;
	}

	if (room.indexOf("main") === 0) {
		// This box covers the spawn area and every old/current/next spawn.
		var intersectsSpawnArea = unionBounds.maxX >= 299191 && unionBounds.minX <= 1321431 &&
			unionBounds.maxY >= 327280 && unionBounds.minY <= 349440;
		if (intersectsSpawnArea) {
			return this.isInsideProtectedRegion(reputation, user, buildBrushObjects(), room);
		}
	}

	if (regionTree.isEmpty === true) return {isAllowed: true};
	var relevantRegions = [];
	if (symmetrySegments) {
		for (var b = 0; b < symmetrySegments.length; b++) {
			var nearbyRegions = regionTree.search(getSegmentBounds(symmetrySegments[b]));
			if (nearbyRegions && nearbyRegions.length) {
				relevantRegions = nearbyRegions;
				break;
			}
		}
	} else {
		relevantRegions = regionTree.search(unionBounds);
	}
	if (!relevantRegions || relevantRegions.length === 0) return {isAllowed: true};

	return this.isInsideProtectedRegion(reputation, user, buildBrushObjects(), room);
};

Protocol.prototype.isInsideProtectedRegion = function isInsideProtectedRegion (reputation, user, satObjects, room) {
	if (!this.protectedRegions[room]) return {isAllowed: true};
	
	if (room.indexOf("main") == 0) {
		var spawnInfo = this.isInSpawnRegion(satObjects);
		if (spawnInfo.inSpawnArea) {
			return spawnInfo;
		}
	}

	for (var k = 0; k < satObjects.length; k++) {
		var searchRegion = this.getRegionSearchFromSat(satObjects[k]);

		var relevantRegions = this.protectedRegions[room].search(searchRegion);

		for (var i = 0; i < relevantRegions.length; i++) {
			if (relevantRegions[i].owner === user) continue;

			if(relevantRegions[i].minRepAllowed <= reputation) continue;

			if (typeof relevantRegions[i].permissions !== "undefined"){
				var hasPermission = false;
				for(var f = 0; f < relevantRegions[i].permissions.length; f++){
					if (relevantRegions[i].permissions[f].id === user) {
						hasPermission = true;
						break;
					}
				}
				if(hasPermission) continue;
			}

			if (satObjects[k].r) {
				if (SAT.testPolygonCircle(relevantRegions[i].satBox, satObjects[k])) {
					return {
						isAllowed: false,
						minRepAllowed:relevantRegions[i].minRepAllowed,
						regionid: relevantRegions[i].id,
						ownerid: relevantRegions[i].owner,
						name: relevantRegions[i].last_username,
						minX: relevantRegions[i].minX,
						minY: relevantRegions[i].minY,
						maxX: relevantRegions[i].maxX,
						maxY: relevantRegions[i].maxY
						};
				}
			} else {
				if (SAT.testPolygonPolygon(relevantRegions[i].satBox, satObjects[k])) {
					return {
						isAllowed: false,
						minRepAllowed:relevantRegions[i].minRepAllowed,
						regionid: relevantRegions[i].id,
						ownerid: relevantRegions[i].owner,
						name: relevantRegions[i].last_username,
						minX: relevantRegions[i].minX,
						minY: relevantRegions[i].minY,
						maxX: relevantRegions[i].maxX,
						maxY: relevantRegions[i].maxY
						};
				}
			}
		}
	}

	return {isAllowed: true};
};

Protocol.prototype.clearLeftTick = function clearLeftTick () {
	for (var socketId in this.leftSocketIpAndId) {
		if (Date.now() - this.leftSocketIpAndId[socketId].time > FORGET_SOCKET_AFTER) {
			delete this.leftSocketIpAndId[socketId];
		}
	}
};

Protocol.prototype.inkTick = function inkTick () {
	var ipCounts = Object.create(null);
	var now = Date.now();

	this.io.sockets.sockets.forEach(function (socket) {
		var reputation = socket.reputation || 0;
		var lowRep = reputation < SHARE_IP_MIN_REP;
		var sharedIpCount = (lowRep && socket.ip) ? (ipCounts[socket.ip] || 0) : 0;
		var divide = 1;

		if (lowRep && sharedIpCount > 0) {
			if (now - socket.lastIpInkMessage > 60000) {
				this.informClient(socket, SAME_IP_INK_MESSAGE);
				socket.lastIpInkMessage = now;
			}

			// We divide the ink we get by 2 for every shared ip.
			divide = Math.pow(2, sharedIpCount);
		}

		// If ink is NaN/non-finite we need to reset it
		if (typeof socket.ink !== "number" || !isFinite(socket.ink)) socket.ink = 0;

		var extra = (BASE_GEN + PER_REP_GEN * reputation) / divide;
		var maxInk = socket.uKey ? MAX_INK : MAX_GUEST_INK;
		var nextInk = Math.min(socket.ink + extra, maxInk);

		// Avoid sending a redundant setink packet every tick once a socket is full.
		if (nextInk !== socket.ink) {
			socket.ink = nextInk;
			socket.emit("setink", socket.ink);
		}

		if (lowRep && socket.ip) ipCounts[socket.ip] = sharedIpCount + 1;
	}.bind(this));
};

Protocol.prototype.sendAnimationMessage = function sendAnimationMessage (room, data) {
	console.log("[ANIMATIONMESSAGE][" + room + "] " + data.user);
	this.io.to(room).emit("chatanimation", data);
};

Protocol.prototype.recordChatMessage = function recordChatMessage (room, entry) {
	if (!room || !entry || typeof entry.message !== "string") return;
	if (this.players && typeof this.players.saveRoomChatMessage === "function") {
		this.players.saveRoomChatMessage(room, entry, function (err) {
			if (err) console.log("[CHATHISTORY][SAVE ERROR]", room, err);
		});
	}
};

Protocol.prototype.sendChatMessage = function sendChatMessage (room, data) {
	data = data || {};
	if (typeof data.timestamp !== "number" || !isFinite(data.timestamp)) {
		data.timestamp = Date.now();
	}
	this.recordChatMessage(room, {
		type: "chat",
		user: data.user,
		message: data.message,
		userid: data.userid,
		id: data.id,
		timestamp: data.timestamp
	});
	this.io.to(room).emit("chatmessage", data);
};

Protocol.prototype.sendEmote = function sendEmote (room, data) {
	data = data || {};
	if (typeof data.timestamp !== "number" || !isFinite(data.timestamp)) {
		data.timestamp = Date.now();
	}
	this.recordChatMessage(room, {
		type: "emote",
		user: data.user,
		message: data.message,
		timestamp: data.timestamp
	});
	this.io.to(room).emit("emote", data);
};

Protocol.prototype.sendDrawing = function sendDrawing (room, socketid, drawing) {
	this.io.to(room).emit("drawing", {socketid: socketid, drawing: drawing});
};

// Room owners (for user_ rooms) and moderator-level users may add layers.
Protocol.prototype.canManageLayers = function canManageLayers (socket) {
	if (!socket || !socket.room) return false;

	if (socket.room.indexOf("user_") === 0) {
		var ownerId = parseInt(socket.room.slice(5), 10);
		if (!isNaN(ownerId)) {
			if (socket.userid && parseInt(socket.userid, 10) === ownerId) return true;
			if (socket.permissions && socket.permissions[ownerId] === Number.MAX_SAFE_INTEGER) return true;
		}
	}

	return typeof socket.reputation === "number" && socket.reputation >= MODERATE_REGION_MIN_REP;
};

Protocol.prototype.getUserCount = function getUserCount (room) {
	var roomSockets = this.io.sockets.adapter.rooms.get(room);
	return roomSockets ? roomSockets.size : 0;
};

// Read-only snapshot of the current room's in-memory save buffer. Does not
// mutate room state, trigger a save, or expose account/session secrets.
Protocol.prototype.getRoomStatus = function getRoomStatus (room) {
	var cacheLength = this.drawTogether.CACHE_LENGTH;
	var partsPerDrawing = this.drawTogether.PARTS_PER_DRAWING;
	var cacheIgnore = this.drawTogether.CACHE_IGNORE;
	var waitBeforeSyncRetry = this.drawTogether.WAIT_BEFORE_SYNC_RETRY;
	var drawings = this.drawTogether.drawings[room];
	var pendingDrawings = Array.isArray(drawings) ? drawings.length : 0;
	var currentParts = (drawings && typeof drawings.currentParts === "number") ? drawings.currentParts : 0;
	var sending = !!(drawings && drawings.sending);
	var sendLength = sending && typeof drawings.sendLength === "number" ? drawings.sendLength : 0;
	var ignoreCache = !!(drawings && drawings.ignoreCache);
	var lastSendAt = (drawings && drawings.last_send_to_img_server instanceof Date) ? drawings.last_send_to_img_server.getTime() : null;
	var now = Date.now();
	var isGameRoom = room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0;
	var timeSinceLastSend = lastSendAt === null ? null : now - lastSendAt;
	var cooldownRemainingMs = timeSinceLastSend === null ? 0 : Math.max(0, waitBeforeSyncRetry - timeSinceLastSend);
	var partsOk = currentParts > cacheLength;
	var countOk = pendingDrawings > cacheIgnore;
	var cooldownOk = timeSinceLastSend === null || timeSinceLastSend > waitBeforeSyncRetry;
	var thresholdsOk = (partsOk || ignoreCache) && (countOk || ignoreCache);
	var livePaths = this.drawTogether.paths[room] ? Object.keys(this.drawTogether.paths[room]).length : 0;

	return {
		room: room,
		at: now,
		pendingDrawings: pendingDrawings,
		currentParts: currentParts,
		livePaths: livePaths,
		sending: sending,
		sendLength: sendLength,
		ignoreCache: ignoreCache,
		lastSendAt: lastSendAt,
		isGameRoom: isGameRoom,
		partsOk: partsOk,
		countOk: countOk,
		cooldownOk: cooldownOk,
		cooldownRemainingMs: cooldownRemainingMs,
		remainingParts: Math.max(0, cacheLength + 1 - currentParts),
		remainingDrawings: Math.max(0, cacheIgnore + 1 - pendingDrawings),
		canSaveNow: !isGameRoom && !sending && thresholdsOk && cooldownOk,
		thresholds: {
			cacheLength: cacheLength,
			partsPerDrawing: partsPerDrawing,
			cacheIgnore: cacheIgnore,
			retryWaitMs: waitBeforeSyncRetry
		}
	};
};

Protocol.prototype.informClient = function informClient (socket, message, extraPayload, minInterval) {
	var interval = typeof minInterval === "number" ? minInterval : INFORM_CLIENT_TIME_BETWEEN_MESSAGE;
	if (socket.messages[message] &&
	    Date.now() - socket.messages[message] < interval) {
		return;
	}

	socket.emit("chatmessage", {
		user: "SERVER",
		message: message,
		extraPayload: extraPayload
	});

	socket.messages[message] = Date.now();
};

Protocol.prototype.getChatGuardKeys = function getChatGuardKeys (socket) {
	var keys = [];
	if (socket.id) keys.push({ type: "socket", id: socket.id });
	if (socket.userid) {
		// Verified logged-in sessions are limited by account across sockets/tabs,
		// not by IP, so shared IPs/NAT do not penalise unrelated logged-in users.
		keys.push({ type: "account", id: socket.userid });
	} else if (socket.ip) {
		// Guests (and sockets still awaiting verification) use the IP bucket to
		// make reconnect/new-socket flooding less useful.
		keys.push({ type: "ip", id: socket.ip });
	}
	return keys;
};

Protocol.prototype.checkChatSpam = function checkChatSpam (socket, signature, now) {
	return this.chatGuard.check(this.getChatGuardKeys(socket), signature, now);
};

Protocol.prototype.informChatSpam = function informChatSpam (socket, result) {
	var message;
	if (result.reason === "muted") {
		message = "You are temporarily muted for spamming chat.";
	} else if (result.reason === "duplicate") {
		message = "You just sent that message. Please avoid repeating yourself.";
	} else {
		message = "You are chatting too fast. Please wait a moment before sending another message.";
	}
	this.informClient(socket, message, undefined, CHAT_SPAM_WARNING_INTERVAL);
};

Protocol.prototype.getUserList = function getUserList (room) {
	// Returns [{
	//     id: socketid,
	//     name: name,
	//     reputation: accountrep //optional
	//     gamescore: score //Only in gamerooms
	// }, ...]
	var sroom = this.io.sockets.adapter.rooms.get(room);
	if (!sroom) {
		console.log("Room", room, "does not exist");
		return [];
	}
	var users = [];

	sroom.forEach(function (id) {
		var socket = this.socketFromId(id);

		if (!socket) return;
		users.push({
			id: socket.id,
			userid: socket.userid,
			name: socket.name,
			reputation: socket.reputation,
			memberlevel: socket.memberlevel,
			drawing: !!socket.isDrawing,
			afk: !!socket.afk,
			gamescore: socket.gamescore,
			clientversion: socket.clientversion || null,
			cursor: socket.cursor || null
		});
	}.bind(this));

	return users;
};

Protocol.prototype.socketFromId = function socketFromId (id) {
	return this.io.sockets.sockets.get(id) || this.leftSocketIpAndId[id];
};

Protocol.prototype.clearRedoStacks = function clearRedoStacks (room) {
	var roomData = this.io.sockets.adapter.rooms.get(room);
	if (!roomData) return;

	roomData.forEach(function (id) {
		var roomSocket = this.socketFromId(id);
		if (roomSocket) roomSocket.redoStack = [];
	}.bind(this));
};

Protocol.prototype.setPermission = function setPermission (fromsocket, socketid, level) {
	function informFromSocket(message) {
		fromsocket.emit("chatmessage", {
			user: "SERVER",
			message: message
		});
	}

	if (!fromsocket || !fromsocket.uKey) {
		informFromSocket("You need to be logged in to change permissions.");
		return;
	}
	if (!fromsocket.room || fromsocket.room.indexOf("user_") !== 0) {
		informFromSocket("Permissions can only be changed in a user room.");
		return;
	}

	var roomOwnerId = parseInt(fromsocket.room.slice(5), 10);
	if (!roomOwnerId) {
		informFromSocket("Invalid user room.");
		return;
	}

	var fromPermission = fromsocket.permissions && fromsocket.permissions[roomOwnerId];
	var isOwner = fromsocket.userid && parseInt(fromsocket.userid, 10) === roomOwnerId;
	var canChangePermissions = isOwner ||
		fromPermission === Number.MAX_SAFE_INTEGER ||
		(fromPermission && (fromPermission & PERMISSIONS.CHANGE_PERMISSIONS));
	if (!canChangePermissions) {
		informFromSocket("You don't have permission to change permissions in this room.");
		return;
	}

	var targetSocket = this.socketFromId(socketid);
	if (!targetSocket) {
		informFromSocket("Could not set permission. Player was not online.");
		return;
	}
	if (targetSocket === fromsocket) {
		informFromSocket("You cannot change your own permissions.");
		return;
	}
	if (!targetSocket.uKey || !targetSocket.userid) {
		informFromSocket("You can only set the permission for logged in users. Ask the other person to create an account first.");
		return;
	}

	var cleanLevel = parseInt(level, 10);
	if (isNaN(cleanLevel) || cleanLevel < 0 || cleanLevel > 7) {
		informFromSocket("Invalid permission level.");
		return;
	}

	var protocol = this;
	this.players.request("setpermission", {
		uKey: fromsocket.uKey,
		roomid: roomOwnerId,
		userid: targetSocket.userid,
		level: cleanLevel
	}, function (err, data) {
		if (err || (data && (data.err || data.error))) {
			informFromSocket(err || (data && (data.err || data.error)) || "Could not set permission.");
			return;
		}

		targetSocket.permissions = targetSocket.permissions || {};
		targetSocket.permissions[roomOwnerId] = cleanLevel;
		informFromSocket("Updated permissions for " + targetSocket.name + ".");
	});
};

Protocol.prototype.bindIO = function bindIO () {
	var protocol = this;

	this.io.on("connection", function (socket) {
		socket.ink = 50;
		socket.emit("setink", socket.ink);
		if (protocol.metrics) protocol.metrics.connectionsTotal++;
		socket.isDrawing = false;
		socket.afk = false;
		
		socket.lastIpInkMessage = Date.now();

		socket.permissions = Object.create(null); //{someid: true/false}
		socket.messages = Object.create(null);
		socket.capacityBypass = false;
		socket.authPending = false;
		socket.entitlementWaiters = [];
		socket.ip = socket.handshake.address;
		socket.connectedAt = Date.now();
		socket.drawingBudget = { windowStart: Date.now(), used: 0 };

		if (!socket.ip) {
			socket.emit("chatmessage", {
				user: "SERVER",
				message: "No ip found!"
			});
			socket.disconnect();
			return;
		}

		socket.banCheckDone = false;
		socket.banCheckQueue = [];
		if (typeof socket.use === "function") {
			socket.use(function (packet, next) {
				if (socket.banCheckDone) {
					next();
					return;
				}
				if (socket.banCheckQueue.length >= 200) {
					socket.disconnect();
					return;
				}
				socket.banCheckQueue.push(next);
			});
		}
		function finishBanCheck() {
			if (socket.banCheckDone) return;
			socket.banCheckDone = true;
			var queued = socket.banCheckQueue || [];
			socket.banCheckQueue = [];
			for (var q = 0; q < queued.length; q++) {
				try { queued[q](); } catch (e) {}
			}
		}

		protocol.players.isBanned(socket.ip, function (err, data) {
			if (err) {
				console.error("Error checking if banned on connect", err);
				socket.disconnect();
				return;
			}

			if (data && data.banned) {
				if (!data.info || typeof data.info !== "object") {
					console.log("ERROR: No info object in ban data", data);
					socket.disconnect();
					return;
				}
				var banAppealMessage = data.info.appealToken
					? " Appeal this ban: " + PUBLIC_URL + "/appeal?token=" + encodeURIComponent(data.info.appealToken)
					: " Unjustified? Email: banned@anondraw.com include your enddate + time!";
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You have been banned till " + new Date(data.info.enddate) + ". Reason: " + data.info.reason + "." + banAppealMessage,
					extraPayload: {type: "ban", arg1: new Date(data.info.enddate), arg2: socket.ip}
				});
				console.log("[BANNED] " + socket.ip + " tried to join.");
				socket.disconnect();
				return;
			}
			finishBanCheck();
		});

		socket.name = names[Math.floor(Math.random() * names.length)] + " " + names[Math.floor(Math.random() * names.length)];
		socket.emit("initname", socket.name);
		socket.emit("minclientversion", MIN_CLIENT_VERSION);

		console.log("[CONNECTION] " + socket.ip + " id: " + socket.id);

		socket.on("isMyOldIpBanned", function (oldIp, callback) {
			if (typeof oldIp !== "string" || oldIp.length > 64 || !/^[0-9a-fA-F:.]+$/.test(oldIp)) return;
			if (oldIp === socket.ip) return;
			var now = Date.now();
			if (socket.lastOldIpBanCheck && now - socket.lastOldIpBanCheck < 10000) return;
			socket.lastOldIpBanCheck = now;
			protocol.players.isBanned(oldIp, function (err, data) {
				if (err) {
					console.error("Error checking if banned on isMyOldIpBanned", err);
					return;
				}

				if (data.banned) {
					if (typeof data.info !== "object") {
						console.log("ERROR: No info object in ban data", data);
						return;
					}
					//shadowban this ass.
					console.log("Shadow Banned:", socket.name, socket.ip, oldIp);
					if (shadowbanned.indexOf(socket.ip) === -1 && shadowbanned.length < 500) {
						shadowbanned.push(socket.ip);
					}
					return;
				}
			});
		});
		socket.on("chatanimation", function (animation) {
			if (!socket.room) {
				protocol.informClient(socket, "You can't chat when not in room.", undefined, CHAT_SPAM_WARNING_INTERVAL);
				return;
			}

			var safeAnimation = parseChatAnimation(animation);
			if (!safeAnimation) {
				protocol.informClient(socket, "Invalid chat animation.", undefined, CHAT_SPAM_WARNING_INTERVAL);
				return;
			}

			var spam = protocol.checkChatSpam(socket, "animation:" + safeAnimation, Date.now());
			if (!spam.allowed) {
				protocol.informChatSpam(socket, spam);
				return;
			}

			socket.lastMessage = Date.now();

			protocol.sendAnimationMessage(socket.room, {
				user: socket.name,
				animation: safeAnimation,
				userid: socket.userid,
				id: socket.id
			});
		});
		socket.on("chatmessage", function (message) {
			// User is trying to send a message, if he is in a room
			// send the message to all other users, otherwise show an error

			if (!socket.room) {
				protocol.informClient(socket, "You can't chat when not in room.", undefined, CHAT_SPAM_WARNING_INTERVAL);
				return;
			}

			var parsed = normalizeChatMessage(message, CHAT_MAX_LENGTH);
			if (parsed.error) {
				if (parsed.error === "too_long") {
					protocol.informClient(socket, "Chat messages are limited to " + CHAT_MAX_LENGTH + " characters.", undefined, CHAT_SPAM_WARNING_INTERVAL);
				}
				return;
			}

			var chatText = parsed.text;
			var spam = protocol.checkChatSpam(socket, chatText.toLowerCase(), Date.now());
			if (!spam.allowed) {
				protocol.informChatSpam(socket, spam);
				return;
			}

			socket.lastMessage = Date.now();

			if (chatText[0] == "/") {
				if (isChatCommand(chatText, "/me")) {
					var partial = chatText.slice(3).trim();
					if (!partial) {
						protocol.informClient(socket, "Use /me followed by an action.", undefined, CHAT_SPAM_WARNING_INTERVAL);
						return;
					}

					protocol.sendEmote(socket.room, {
						user: socket.name,
						message: partial
					});
				} else if (isChatCommand(chatText, "/help")) {
					var helpText = getChatHelpMessages(socket);
					for (var k = 0; k < helpText.length; k++) {
						socket.emit("chatmessage", {
							user: "SERVER",
							message: helpText[k]
						});
					}
				} else if (isChatCommand(chatText, "/shortcuts")) {
					var helpText = [
						"The following default shortcuts are available (customize them in Settings -> Customize keybindings):",
						"0-9: Change transparency",
						"[ and ]: Change brushsize",
						"b: brush, t: text, l: line, p (or v): picker, g: grab, z: zoom",
						"c: color selector, m: horizontal mirror, k: vertical mirror, a: advanced options",
						"Hold space: grab, hold alt: picker, hold ctrl+space: zoom",
						"Ctrl+z: undo, Ctrl+y / Ctrl+shift+z: redo"
					];
					for (var k = 0; k < helpText.length; k++) {
						socket.emit("chatmessage", {
							user: "SERVER",
							message: helpText[k]
						});
					}
				} else if (isChatCommand(chatText, "/forcesync")) {
					if (isChatAdmin(socket)) {
						protocol.drawTogether.forceSend(function(syncMessage){
							socket.emit("chatmessage", {
								user: "SERVER",
								message: syncMessage
							});
						});
					}
				} else if (isChatCommand(chatText, "/shutdown")) {
					if (isChatAdmin(socket)) {
						protocol.saveAndShutdown();
					}
				} else {
					protocol.informClient(socket, "Command not found!", undefined, CHAT_SPAM_WARNING_INTERVAL);
				}

				// If the message started with a '/' don't send it to the other clients 
				return;
			}

			if (protocol.gameRooms[socket.room]) {
				if (protocol.gameRooms[socket.room].chatmessage(socket, chatText)) {
					// Word was found, don't send the rest
					// We should update the playerlist
					protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));
					return;
				}
			}

			protocol.sendChatMessage(socket.room ,{
				user: socket.name,
				message: chatText,
				userid: socket.userid,
				id: socket.id
			});
		});

		socket.on("getchathistory", function (options, callback) {
			callback = (typeof callback === "function") ? callback : function () {};
			if (!socket.room) {
				callback("You are not in a room.");
				return;
			}

			options = options || {};
			var room = socket.room;
			var limit = parseInt(options.limit, 10);
			if (!isFinite(limit) || limit < 1) limit = CHAT_HISTORY_DEFAULT_PAGE_SIZE;
			if (limit > CHAT_HISTORY_LIMIT) limit = CHAT_HISTORY_LIMIT;
			var before = parseInt(options.before, 10);
			if (!isFinite(before) || before < 1) before = 0;

			if (!protocol.players || typeof protocol.players.getRoomChatHistory !== "function") {
				callback("Chat history is unavailable.");
				return;
			}

			protocol.players.getRoomChatHistory(room, limit, before, function (err, data) {
				if (err || !data || data.error) {
					callback(err || (data && data.error) || "Could not load room chat history.");
					return;
				}
				callback(null, {
					messages: Array.isArray(data.messages) ? data.messages : [],
					hasMore: !!data.hasMore
				});
			});
		});

		socket.on("uploadimage", function (base64, toAlbum, callback) {
			callback = (typeof callback == "function") ? callback : function () {};
			var banAlbum = false;
			var album;

			if (!socket.uKey || !socket.userid) {
				callback({ error: "You must be logged in to upload images." });
				return;
			}

			if (typeof base64 !== "string" || !base64 || base64.length > 4 * 1024 * 1024) {
				callback({ error: "No image supplied or image is too large." });
				return;
			}

			if (toAlbum == "main") {
				album = "L3ntm";
			} else if (toAlbum == "ban") {
				album = "oG8bJ";
				banAlbum = true;
			} else {
				callback({ error: "Unknown upload album." });
				return;
			}

			if (banAlbum && socket.role !== "admin") {
				callback({ error: "Admin only." });
				return;
			}

			if (!banAlbum) {
				protocol.imgurUploads = protocol.imgurUploads || Object.create(null);
				var uploadKey = "user:" + socket.userid;
				var now = Date.now();
				if (protocol.imgurUploads[uploadKey] && now - protocol.imgurUploads[uploadKey] < 10000) {
					callback({ error: "You are uploading too quickly! Wait a few seconds."});
					return;
				}
				protocol.imgurUploads[uploadKey] = now;
			}

			console.log("Imgur upload request from " + socket.ip + " to album:" + toAlbum);

			protocol.imgur.upload({
				image: base64,
				type: "base64",
				album: album
			})
			.then(function (json) {
				var link = json && json.data && json.data.link;
				if (!SafeUrl.isSafeHttpUrl(link)) throw new Error("Imgur returned an invalid image URL");
				console.log("[" + (banAlbum ? "BAN " : "") + "IMAGE UPLOAD] id:" + socket.userid + " ip:" + socket.ip + " " + link);
				callback({
					url: link
				});
			})
			.catch(function (err) {
				console.error("[IMAGE UPLOAD][ERROR] " + socket.ip + " " + err.message);
				callback({
					error: "Something went wrong while trying to upload the file to imgur."
				});
			});
		});

		socket.on("uKey", function (uKey, nameIsAutomatic) {
			var previousUKey = socket.uKey;
			if (uKey && previousUKey === uKey && (socket.userid || socket.authPending)) return;

			delete socket.userid;
			delete socket.memberlevel;
			socket.capacityBypass = false;
			socket.authPending = false;
			socket.uKey = undefined;
			socket.invalidSessionNotifiedFor = undefined;
			socket.reputation = 0;
			socket.role = "user";
			socket.permissions = Object.create(null);

			if (!uKey) {
				delete socket.uKey;
				settleEntitlementWaiters(socket);
				socket.emit("setreputation", 0);
				socket.emit("setmemberlevel", 0);
				if (socket.room) protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));
				return;
			}

			socket.uKey = uKey;
			socket.authPending = true;

			protocol.players.getReputationFromUKey(uKey, function (err, data) {
				if (socket.uKey !== uKey) return;
				if (err || !data || data.err || data.error) {
					reportAuthFailure(socket, uKey, "GET REP ERROR:", err, data);
					return;
				}

				console.log("[REPUTATION] ", socket.name, " has ", data.rep);
				socket.reputation = data.rep;

				socket.emit("setreputation", socket.reputation);
				if (socket.room) {
					protocol.io.to(socket.room).emit("reputation", {
						id: socket.id,
						reputation: data.rep
					});
				}
			});

			if (protocol.metrics) protocol.metrics.entitlementChecks++;
			protocol.players.request("getmemberlevel", {
				uKey: uKey
			}, function (err, data) {
				if (socket.uKey !== uKey) {
					if (protocol.metrics) protocol.metrics.entitlementStale++;
					return;
				}
				if (err || !data || data.err || data.error) {
					if (protocol.metrics) {
						protocol.metrics.entitlementFailures++;
						if (isInvalidSessionResponse(err, data)) protocol.metrics.entitlementInvalidSessions++;
					}
					reportAuthFailure(socket, uKey, "Error getting member level", err, data);
					delete socket.memberlevel;
					socket.capacityBypass = false;
					settleEntitlementWaiters(socket);
					return;
				}

				var accountName = typeof data.last_username === "string" ? data.last_username.trim() : "";
				if (nameIsAutomatic === true && accountName && accountName !== socket.name) {
					var previousName = socket.name;
					socket.name = accountName;
					if (socket.room) {
						protocol.io.to(socket.room).emit("playernamechange", {
							id: socket.id,
							oldname: previousName,
							newname: socket.name
						});
						protocol.sendChatMessage(socket.room, {
							user: "SERVER",
							message: previousName + " changed name to " + socket.name
						});
					}
				}
				socket.emit("accountname", socket.name);
				protocol.players.setName(socket.uKey, socket.name);

				socket.memberlevel = data.memberlevel;
				socket.userid = data.userid;
				socket.role = data.role || "user";
				socket.capacityBypass = data.capacityBypass === true || Number(data.capacityBypass) === 1;
				if (protocol.metrics) {
					protocol.metrics.entitlementSuccesses++;
					if (socket.capacityBypass) protocol.metrics.capacityBypassGrants++;
				}
				settleEntitlementWaiters(socket);
				socket.emit("setmemberlevel", socket.memberlevel);
				if (socket.room) protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));

				if (socket.room && socket.room.indexOf("user_") === 0) {
					var currentOwnerId = parseInt(socket.room.slice(5), 10);
					if (socket.userid && parseInt(socket.userid, 10) === currentOwnerId) {
						socket.permissions[currentOwnerId] = Number.MAX_SAFE_INTEGER;
					} else {
						var currentRoom = socket.room;
						protocol.players.request("getpermission", {
							roomid: currentOwnerId,
							uKey: socket.uKey
						}, function (permErr, permData) {
							if (socket.uKey !== uKey || socket.room !== currentRoom) return;
							socket.permissions[currentOwnerId] = parseInt((permData && permData.level) || 0, 10) || 0;
						});
					}
				}
			});
		});

		socket.on("upvote", function (socketid, rawAmount) {
			if (!socket.room) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You need to be in a room to give reputation."
				});
				return;
			}
			var room = socket.room;
			var targetSocket = protocol.socketFromId(socketid);

			if (!targetSocket || targetSocket.room !== room) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "No user logged in with this socket id in your room."
				});
				return;
			}

			if (!socket.uKey) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You can only give someone positive reputation when you are logged in!"
				});
				return;
			}

			if (!targetSocket.uKey) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "Ugh, " + targetSocket.name + " isn't logged in!"
				});

				targetSocket.emit("chatmessage", {
					user: "SERVER",
					message: socket.name + " tried giving you positive reputation but you aren't logged in :( #sadlife"
				});

				return;
			}

			if (socket.uKey == targetSocket.uKey) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "Hey don't try cheating, you can't give yourself reputation!"
				});
				return;
			}

			var amount = (typeof rawAmount === "undefined" || rawAmount === null) ? 1 : parseInt(rawAmount, 10);
			if (isNaN(amount) || amount < 1) amount = 1;
			if (amount > 5) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You can give at most 5 reputation at a time."
				});
				return;
			}
			if (amount > 1 && !socket.memberlevel) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "Only Premium members can give more than 1 reputation at a time."
				});
				return;
			}

			if (!socket.memberlevel && (typeof socket.reputation !== "number" || socket.reputation < UPVOTE_MIN_REP)) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You need at least " + UPVOTE_MIN_REP + "R yourself before you can give others!"
				});
				return;
			}

			protocol.players.giveReputation(socket.uKey, targetSocket.uKey, amount, function (err) {
				if (err) {
					socket.emit("chatmessage", {
						user: "SERVER",
						message: err
					});
					return;
				}

				protocol.sendChatMessage(room, {
					user: "SERVER",
					message: socket.name + " gave " + targetSocket.name + " " + (amount > 1 ? amount + " " : "") + "positive reputation! :D"
				});
	
				protocol.players.getReputationFromUKey(targetSocket.uKey, function (err, data) {
					if (err || !data) {
						console.error("[VOTE][GETREPUTATION]", err, data);
						return;
					}

					protocol.io.to(targetSocket.room || room).emit("reputation", {
						id: targetSocket.id,
						reputation: data.rep
					});
					targetSocket.reputation = data.rep;
					targetSocket.emit("setreputation", targetSocket.reputation);
				});
			});
		});

		socket.on("changename", function (name, callback) {
			callback = (typeof callback == "function") ? callback : function () {};

			if (typeof name !== "string") {
				callback("Invalid name.");
				return;
			}

			// Remove all non-ASCII and control characters
			name = name.replace(/[^\x20-\x7E]/g, "").trim();

			if (!name) {
				callback("Name cannot be empty.");
				return;
			}

			if (name.length > 32)
				name = name.substr(0, 32);

			if (name.toLowerCase() == "server") {
				callback("Don't steal my name!");
				return;
			}

			if (Date.now() - socket.lastNameChange < 1000) {
				callback("You are changing your name too quickly!");
				return;
			}

			if (socket.name == name) {
				callback("That is already your name!");
				return;
			}

			console.log("[NAME CHANGE] " + socket.name + " to " + name);
			if (typeof socket.room !== "undefined") {
				protocol.sendChatMessage(socket.room, {
					user: "SERVER",
					message: socket.name + " changed name to " + name
				});
			}

			protocol.io.to(socket.room).emit("playernamechange", {
				id: socket.id,
				oldname: socket.name,
				newname: name
			});

			socket.name = name;
			socket.lastNameChange = Date.now();
			callback(null, name);

			if (socket.uKey)
				protocol.players.setName(socket.uKey, socket.name);
		});

		socket.on("setafk", function (afk) {
			afk = !!afk;
			if (!!socket.afk === afk) return;
			socket.afk = afk;
			if (socket.room) {
				protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));
			}
		});

		socket.on("clientversion", function (data) {
			socket.emit("minclientversion", MIN_CLIENT_VERSION);
			var version = normalizeClientVersion(data);
			if (!version) return;
			var numericVersion = parseInt(version.clientVersion, 10);
			var outdated = isFinite(numericVersion) && numericVersion > 0 && numericVersion < MIN_CLIENT_VERSION;
			if (protocol.metrics) {
				if (outdated) protocol.metrics.outdatedClientReports++;
				if (outdated && !socket.outdatedClientVersion) {
					socket.outdatedClientVersion = true;
					protocol.metrics.outdatedClientsCurrent++;
				} else if (!outdated && socket.outdatedClientVersion) {
					socket.outdatedClientVersion = false;
					protocol.metrics.outdatedClientsCurrent = Math.max(0, protocol.metrics.outdatedClientsCurrent - 1);
				}
			}
			if (JSON.stringify(socket.clientversion || null) === JSON.stringify(version)) return;
			socket.clientversion = version;
			if (socket.room) {
				protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));
			}
		});

		socket.on("drawing", function (drawing, callback) {
			// The client drew something and wants to add it to the room
			// If a valid drawing put it in the database and send it to
			// the rest of the people in the room

			callback = (typeof callback == "function") ? callback : function () {};

			if (!socket.room) {
				callback();
				protocol.informClient(socket, "You can't draw when not in a room!");
				return;
			}

			if (!drawing || typeof drawing !== "object" || Array.isArray(drawing)) {
				callback();
				return;
			}

			if (socket.room.indexOf("member_") == 0 && (!socket.reputation || socket.reputation < MEMBER_MIN_REP)) {
				callback();
				if (!socket.lastMemberOnlyWarning || Date.now() - socket.lastMemberOnlyWarning > 5000) {
					protocol.informClient(socket, "This is a member only room, you need at least " + MEMBER_MIN_REP + " rep!")
					socket.lastMemberOnlyWarning = Date.now();
				}
				return;
			}

			var permission = socket.permissions[parseInt(socket.room.slice(5))];
			// If this is a user room and we don't have a permission set or we aren't allowed to draw
			// Notify the client
			if (socket.room.indexOf("user_") == 0 && (!permission || !(permission & PERMISSIONS.DRAWING) )) {
				if (!socket.lastNoUserPermissionWarning || Date.now() - socket.lastNoUserPermissionWarning > 5000) {
					protocol.informClient(socket, "You don't have permission for this room. Ask the owner to grant it to you.");
					socket.lastNoUserPermissionWarning = Date.now();
				}
				callback();
				return;
			}

			if (DRAWING_TYPES.indexOf(drawing.type) == -1 || drawing.type === "path") {
				callback();
				return;
			}

			if (!consumeDrawingBudget(socket, drawingEventCost(drawing))) {
				protocol.informClient(socket, "You are drawing too quickly. Please slow down.", undefined, 5000);
				callback(false);
				return;
			}

			var basicInfo = getBasicDrawingInfo(drawing);
			if (basicInfo.error) {
				callback();
				return;
			}

			var drawingLayerId = protocol.drawTogether.resolveLayerId(socket.room, drawing.layer);
			if (drawingLayerId === null) {
				protocol.informClient(socket, "That layer does not exist.");
				callback();
				return;
			}
			drawing.layer = drawingLayerId;

			if (protocol.gameRooms[socket.room] && protocol.gameRooms[socket.room].currentPlayer !== socket &&
			    (Date.now() - socket.lastTurnMessage > 5000 || !socket.lastTurnMessage)) {
				callback();
				protocol.informClient(socket, "Not your turn!");
				socket.lastTurnMessage = Date.now();
				return;
			}

			var clipInfo = getClipInfo(drawing);
			if (clipInfo.error) {
				callback();
				return;
			}
			if (clipInfo.clip) drawing.clip = clipInfo.clip;
			else delete drawing.clip;

			var symmetryInfo = getSymmetryInfo(drawing);
			if (symmetryInfo.error) {
				callback();
				return;
			}
			if (symmetryInfo.symmetry) drawing.symmetry = symmetryInfo.symmetry;
			else delete drawing.symmetry;

			if (drawing.type === 'fill') {
				var fillInfo = getFillInfo(drawing.rects);
				if (fillInfo.error) {
					if (fillInfo.error === "too_large") protocol.informClient(socket, "This fill is too large.");
					else if (fillInfo.error === "too_complex") protocol.informClient(socket, "This fill is too complex.");
					callback();
					return;
				}
				drawing.behind = !!drawing.behind;
				drawing.x = fillInfo.minX;
				drawing.y = fillInfo.minY;
				drawing.x1 = fillInfo.maxX;
				drawing.y1 = fillInfo.maxY;
				drawing.pixelCount = fillInfo.pixelCount;
			}

			if (drawing.type === 'move') {
				var moveInfo = getMoveInfo(drawing);
				if (moveInfo.error) {
					if (moveInfo.error === "too_large") protocol.informClient(socket, "This move/copy selection is too large.");
					callback();
					return;
				}
				if (drawing.mode === "copy" && !socket.memberlevel) {
					protocol.informClient(socket, "Copy selection is a Premium feature.");
					callback();
					return;
				}
				drawing.x1 = drawing.x + drawing.width - 1;
				drawing.y1 = drawing.y + drawing.height - 1;
				drawing.pixelCount = drawing.width * drawing.height;
				drawing.size = 0;
				if (drawing.mode === "copy") {
					delete drawing.cutX;
					delete drawing.cutY;
					delete drawing.cutWidth;
					delete drawing.cutHeight;
				}
			}

			if (drawing.type === 'image') {
				if (!socket.memberlevel && (socket.reputation || 0) < IMAGE_IMPORT_MIN_REP) {
					protocol.informClient(socket, "Importing images requires at least " + IMAGE_IMPORT_MIN_REP + " reputation, or Premium.");
					callback();
					return;
				}
				var imageInfo = getImageInfo(drawing);
				if (imageInfo.error) {
					if (imageInfo.error === "too_large") protocol.informClient(socket, "This image is too large to import.");
					callback();
					return;
				}
				drawing.x1 = drawing.x + drawing.width - 1;
				drawing.y1 = drawing.y + drawing.height - 1;
				drawing.pixelCount = drawing.width * drawing.height;
				drawing.size = 0;
			}

			var drawingBounds = null;
			if (drawing.type === 'blend' || drawing.type === 'spray') {
				var dabInfo = getDabDrawingInfo(drawing, drawing.type);
				if (dabInfo.error) {
					if (dabInfo.error === "too_complex") protocol.informClient(socket, "This drawing is too complex.");
					callback();
					return;
				}
				drawingBounds = dabInfo;
			}

			if (drawing.type === 'stamp') {
				var stampInfo = getStampInfo(drawing);
				if (stampInfo.error) {
					callback();
					return;
				}
				drawingBounds = stampInfo;
			}

			if (drawing.type === 'shape') {
				var shapeInfo = getShapeInfo(drawing);
				if (shapeInfo.error) {
					if (shapeInfo.error === "too_large") protocol.informClient(socket, "This shape is too large.");
					else if (shapeInfo.error === "too_complex") protocol.informClient(socket, "This shape has too many points.");
					callback();
					return;
				}
				drawing.shape = shapeInfo.shape;
				drawing.mode = shapeInfo.mode;
				drawing.points = shapeInfo.points;
				drawingBounds = shapeInfo;
			}

			if (drawing.type === 'gradient') {
				var gradientInfo = getGradientInfo(drawing);
				if (gradientInfo.error) {
					if (gradientInfo.error === "too_large") protocol.informClient(socket, "This gradient is too large.");
					callback();
					return;
				}
				drawing.gradient = gradientInfo.gradient;
				drawing.x1 = gradientInfo.x1;
				drawing.y1 = gradientInfo.y1;
				drawing.x2 = gradientInfo.x2;
				drawing.y2 = gradientInfo.y2;
				drawing.bounds = gradientInfo.bounds;
				drawing.stops = gradientInfo.stops;
				drawingBounds = {
					minX: gradientInfo.minX,
					minY: gradientInfo.minY,
					maxX: gradientInfo.maxX,
					maxY: gradientInfo.maxY
				};
			}

			if (drawing.type === 'text') { // TextTool
				if (typeof drawing.text !== "string") {
					callback();
					return;
				}
				if (drawing.text.length > 256) drawing.text = drawing.text.slice(0, 256);
				drawing.rotation = normalizeTextRotation(drawing.rotation);
				if (typeof drawing.fontFamily !== "undefined" &&
				    (typeof drawing.fontFamily !== "string" || TEXT_FONT_FAMILIES.indexOf(drawing.fontFamily) === -1)) {
					callback();
					return;
				}
				if (typeof drawing.bold !== "undefined" && typeof drawing.bold !== "boolean") {
					callback();
					return;
				}
				if (typeof drawing.italic !== "undefined" && typeof drawing.italic !== "boolean") {
					callback();
					return;
				}
				if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0 || drawing.size > MAX_SIZE) {
					callback();
					return;
				}
				if (typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
				    !isFinite(drawing.x) || !isFinite(drawing.y) ||
				    Math.abs(drawing.x) > 1000000000 || Math.abs(drawing.y) > 1000000000) {
					callback();
					return;
				}
				var canvas = Canvas.createCanvas();
				var hiddenContext = canvas.getContext('2d');
				hiddenContext.font = buildTextFont(drawing.size, drawing.fontFamily, drawing.bold, drawing.italic);
				var textWidth = hiddenContext.measureText(drawing.text).width;
				drawing.x1 = drawing.x + textWidth;
				if (drawing.rotation) {
					var angle = drawing.rotation * Math.PI / 180;
					var cos = Math.cos(angle);
					var sin = Math.sin(angle);
					var corners = [
						[0, -drawing.size],
						[textWidth, -drawing.size],
						[textWidth, drawing.size * 0.4],
						[0, drawing.size * 0.4]
					];
					var textMinX = Infinity, textMinY = Infinity, textMaxX = -Infinity, textMaxY = -Infinity;
					for (var tc = 0; tc < corners.length; tc++) {
						var cornerX = drawing.x + corners[tc][0] * cos - corners[tc][1] * sin;
						var cornerY = drawing.y + corners[tc][0] * sin + corners[tc][1] * cos;
						textMinX = Math.min(textMinX, cornerX);
						textMinY = Math.min(textMinY, cornerY);
						textMaxX = Math.max(textMaxX, cornerX);
						textMaxY = Math.max(textMaxY, cornerY);
					}
					drawingBounds = { minX: textMinX, minY: textMinY, maxX: textMaxX, maxY: textMaxY };
				}
			}
			if (!CanvasChunkBounds.collectDrawingChunks(drawing, CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING)) {
				protocol.informClient(socket, "This drawing covers too many canvas chunks.", undefined, 5000);
				callback(false);
				return;
			}
			var needsRegionCheck = protocol.roomNeedsRegionCheck(socket.room);
			var objects = null;
			if (needsRegionCheck) {
				if (drawing.type === 'fill') {
					objects = [protocol.satObjectFromRect(drawing.x, drawing.y, drawing.x1 - drawing.x + 1, drawing.y1 - drawing.y + 1)];
				} else if (drawing.type === 'move') {
					objects = [protocol.satObjectFromRect(drawing.x, drawing.y, drawing.width, drawing.height)];
					if (drawing.mode === 'move') {
						objects.push(protocol.satObjectFromRect(drawing.cutX, drawing.cutY, drawing.cutWidth, drawing.cutHeight));
					}
				} else if (drawing.type === 'image') {
					objects = [protocol.satObjectFromRect(drawing.x, drawing.y, drawing.width, drawing.height)];
				} else if (drawingBounds) {
					objects = [protocol.satObjectFromRect(drawingBounds.minX, drawingBounds.minY,
						Math.max(1, drawingBounds.maxX - drawingBounds.minX + 1),
						Math.max(1, drawingBounds.maxY - drawingBounds.minY + 1))];
				} else {
					objects = protocol.satObjectsFromBrush(
						[drawing.x, drawing.y],
						[drawing.x1 || drawing.x, drawing.y1 || drawing.y],
						drawing.size
					);
				}
				if (drawing.symmetry) {
					var symmetryObjects = getSymmetryCopyRegionObjects(protocol, drawing);
					if (symmetryObjects.length) objects = objects.concat(symmetryObjects);
				}
			}

			var regionData = needsRegionCheck
				? protocol.isInsideProtectedRegion(socket.reputation, socket.userid, objects, socket.room)
				: {isAllowed: true};
			
			if (regionData.inSpawnArea) {
				if (regionData.oldSpawn) {
					protocol.informClient(socket, "This spawn has been saved and will remain like this for all eternity, go right for the new spawn.");
					callback(regionData);
					return;
				} else if (regionData.currentSpawn) {
					if ((!socket.reputation || socket.reputation < SPAWN_MIN_REP)) {
						protocol.informClient(socket, "The spawn area requires at least " + SPAWN_MIN_REP + " reputation to draw in it. Use the random jump button to find an empty spot!");
						callback(regionData);
						return;
					}
				} else if (regionData.inNextSpawn) {
					protocol.informClient(socket, "This area will become the spawn area in the future.");
					callback(regionData);
					return;
				} else {
					protocol.informClient(socket, "Too close to the spawns, use the random jump button to find an empty spot.");
					callback(regionData);
					return;
				}
			} else if (!regionData.isAllowed) {
				protocol.informClient(socket, "This region is protected!");
				callback(regionData);
				return;
			}

			// If we aren't in a private room, check our ink
			if (socket.room.indexOf("private_") !== 0 && socket.room.indexOf("game_") !== 0 
				&& (socket.reputation || 0) < IGNORE_INK_REP && !socket.memberlevel) {
				var usage = protocol.drawTogether.inkUsageFromDrawing(drawing);

				if (socket.ink < usage) {
					protocol.informClient(socket, "Not enough ink!");
					callback();
					return;
				}

				socket.ink -= usage;
			}

			drawing = sanitizeDrawingFields(drawing);
			if (!drawing) {
				callback();
				return;
			}
			protocol.noteRoomDrawingActivity(socket.room);
			drawing.socketid = socket.id;
			protocol.drawTogether.addDrawing(socket.room, drawing, function (accepted) {
				if (accepted === false) {
					protocol.informClient(socket, "This room has too many pending changes. Please wait a moment and try again.", undefined, 5000);
					callback(false);
					return;
				}
				socket.redoStack = [];
				protocol.sendDrawing(socket.room, socket.id, drawing);
				callback();
			});
		});
	
		// Startpath, endpath and pathpoint handlers
        socket.on("sp", function (color, size, captype, erase, clip, symmetry, brush) {
            if (typeof size !== "number" || !isFinite(size) || size <= 0 || size > MAX_SIZE) return;
            if (!isColorString(color)) return;
            if (!socket.room) return;

            var customBrush = null;
            if (typeof brush !== "undefined" && brush !== null && brush !== "") {
                customBrush = CustomBrush.normalizePattern(brush);
                if (!customBrush) return;
                if (!socket.memberlevel) {
                    protocol.informClient(socket, "Custom brushes are a Premium feature.");
                    return;
                }
            }

            if (socket.room.indexOf("member_") == 0 && (!socket.reputation || socket.reputation < MEMBER_MIN_REP)) {
                protocol.informClient(socket, "This is a member only room, you need at least " + MEMBER_MIN_REP + " rep!");
                return;
            }
            if (socket.room.indexOf("user_") == 0) {
                var spPermission = socket.permissions[parseInt(socket.room.slice(5), 10)];
                if (!spPermission || !(spPermission & PERMISSIONS.DRAWING)) {
                    protocol.informClient(socket, "You don't have permission for this room. Ask the owner to grant it to you.");
                    return;
                }
            }
            if (protocol.gameRooms[socket.room] && protocol.gameRooms[socket.room].currentPlayer !== socket) {
                protocol.informClient(socket, "Not your turn!");
                return;
            }
            if (!consumeDrawingBudget(socket, 1)) {
                protocol.informClient(socket, "You are drawing too quickly. Please slow down.", undefined, 5000);
                return;
            }

            var clipInfo = getClipInfo({ clip: clip });
            if (clipInfo.error) return;
            erase = !!erase;
            socket.redoStack = [];
            var pathLayerId = protocol.drawTogether.resolveLayerId(socket.room, socket.activeLayer);
            if (pathLayerId === null) pathLayerId = protocol.drawTogether.resolveLayerId(socket.room, undefined);
            var pathProps = {socketid: socket.id, type: "path", color: color, size: size, captype: captype, layer: pathLayerId, erase: erase};
            var broadcastProps = {id: socket.id, color: color, size: size, captype: captype, layer: pathLayerId, erase: erase};
            if (clipInfo.clip) {
                pathProps.clip = clipInfo.clip;
                broadcastProps.clip = clipInfo.clip;
            }
            var pathSymmetryInfo = getSymmetryInfo({ symmetry: symmetry });
            if (pathSymmetryInfo.error) return;
            if (pathSymmetryInfo.symmetry) {
                pathProps.symmetry = pathSymmetryInfo.symmetry;
                broadcastProps.symmetry = pathSymmetryInfo.symmetry;
            }
            if (customBrush) {
                pathProps.brush = customBrush;
                broadcastProps.brush = customBrush;
            }
            protocol.noteRoomDrawingActivity(socket.room);
            protocol.drawTogether.addPath(socket.room, socket.id, pathProps);
            socket.lastPathSize = size;
            delete socket.lastPathPoint;
            delete socket.firstPathPoint;
            protocol.flushPpBatch(socket.room);
            socket.broadcast.to(socket.room).emit("sp", broadcastProps);
        });

		socket.on("ep", function (callback) {
			callback = (typeof callback === "function") ? callback : function () {};
			if (!socket.room) {
				callback(socket.id, false);
				return;
			}
			protocol.flushPpBatch(socket.room);
			var pathAccepted = true;
			protocol.drawTogether.finalizePath(socket.room, socket.id, function (accepted) {
				if (accepted === false) pathAccepted = false;
				callback(socket.id, accepted);
			});
			if (pathAccepted) {
				socket.broadcast.to(socket.room).emit("ep", socket.id);
			}
		});

		socket.on("cp", function () {
			if (!socket.room) return;
			protocol.flushPpBatch(socket.room);
			protocol.drawTogether.removePath(socket.room, socket.id);
			delete socket.lastPathPoint;
			delete socket.firstPathPoint;
			socket.broadcast.to(socket.room).emit("cp", socket.id);
		});

		socket.on("pp", function (point, callback) {
			if (typeof callback !== "function")
				callback = function () {};

			if (!socket.room) {
				callback(false);
				protocol.informClient(socket, "You can't draw when not in a room!");
				return;
			}

			if (!protocol.drawTogether.paths[socket.room] || !protocol.drawTogether.paths[socket.room][socket.id]) {
				callback(false);
				return;
			}

			// Shadow bans
			if (shadowbanned.indexOf(socket.ip) != -1) {
				callback(true);
				return;
			}

			if (!consumeDrawingBudget(socket, 1)) {
				protocol.informClient(socket, "You are drawing too quickly. Please slow down.", undefined, 5000);
				callback(false);
				return;
			}

			if (socket.room.indexOf("member_") == 0 && (!socket.reputation || socket.reputation < MEMBER_MIN_REP)) {
				callback(false);
				if (!socket.lastMemberOnlyWarning || Date.now() - socket.lastMemberOnlyWarning > 5000) {
					protocol.informClient(socket, "This is a member only room, you need at least " + MEMBER_MIN_REP + " rep!")
					socket.lastMemberOnlyWarning = Date.now();
				}
				return;
			}

			if (socket.room.indexOf("user_") == 0) {
				var permission = socket.permissions[parseInt(socket.room.slice(5), 10)];
				if (!permission || !(permission & PERMISSIONS.DRAWING)) {
					if (!socket.lastNoUserPermissionWarning || Date.now() - socket.lastNoUserPermissionWarning > 5000) {
						protocol.informClient(socket, "You don't have permission for this room. Ask the owner to grant it to you.");
						socket.lastNoUserPermissionWarning = Date.now();
					}
					callback(false);
					return;
				}
			}

			if (!Array.isArray(point) || (point.length !== 2 && point.length !== 3)) {
				callback(false);
				return;
			}
			if (typeof point[0] !== "number" || typeof point[1] !== "number" ||
			    !isFinite(point[0]) || !isFinite(point[1]) ||
			    Math.abs(point[0]) > 1000000000 || Math.abs(point[1]) > 1000000000) {
				callback(false);
				return;
			}

			var cleanPoint = [point[0], point[1]];
			if (point.length === 3) {
				if (typeof point[2] !== "number" || !isFinite(point[2])) {
					callback(false);
					return;
				}
				cleanPoint.push(Math.max(0, Math.min(1, point[2])));
			}

			if (protocol.gameRooms[socket.room] && protocol.gameRooms[socket.room].currentPlayer !== socket) {
				callback(false);
				protocol.informClient(socket, "Not your turn!");
				return;
			}
			
			if (!socket.firstPathPoint) {
				socket.firstPathPoint = cleanPoint;
			} else {
				if (protocol.utils.distance(cleanPoint[0], cleanPoint[1], socket.firstPathPoint[0], socket.firstPathPoint[1]) > MAX_DISTANCE_FROM_LINE_START) {
					callback(false);
					protocol.informClient(socket, "PATH TOO FAR FROM STARTPOINT");
					return;
				}
			}

			var regionData = {isAllowed: true};
			if (protocol.roomNeedsRegionCheck(socket.room)) {
				var livePath = protocol.drawTogether.paths && protocol.drawTogether.paths[socket.room] &&
					protocol.drawTogether.paths[socket.room][socket.id];
				regionData = protocol.isBrushInsideProtectedRegion(
					socket.reputation,
					socket.userid,
					cleanPoint,
					socket.lastPathPoint || cleanPoint,
					socket.lastPathSize,
					socket.room,
					livePath && livePath.symmetry
				);
			}

			if (regionData.inSpawnArea) {
				if (regionData.oldSpawn) {
					protocol.informClient(socket, "This spawn has been saved and will remain like this for all eternity, go right for the new spawn.");
					callback(regionData);
					return;
				} else if (regionData.currentSpawn) {
					if ((!socket.reputation || socket.reputation < SPAWN_MIN_REP)) {
						protocol.informClient(socket, "The spawn area requires at least " + SPAWN_MIN_REP + " reputation to draw in it. Use the random jump button to find an empty spot!");
						callback(regionData);
						return;
					}
				} else if (regionData.inNextSpawn) {
					protocol.informClient(socket, "This area will become the spawn area in the future.");
					callback(regionData);
					return;
				} else {
					protocol.informClient(socket, "Too close to the spawns, use the random jump button to find an empty spot.");
					callback(regionData);
					return;
				}
			} else if (!regionData.isAllowed) {
				protocol.informClient(socket, "This region is protected!");
				callback(regionData);
				return;
			}

			// If we aren't in a private room, check our ink
			if (socket.room.indexOf("private_") !== 0 && socket.room.indexOf("game_") !== 0 
				&& (socket.reputation || 0) < IGNORE_INK_REP && !socket.memberlevel) {
				var usage = protocol.drawTogether.inkUsageFromPath(cleanPoint, socket.lastPathPoint, socket.lastPathSize);

				if (socket.ink < usage) {
					protocol.informClient(socket, "Not enough ink!");
					callback(false);
					return;
				}

				socket.ink -= usage;
			}
			
			// Yeah we need to take into account negative rep for the special snowflakes that are willing to pay for it
			var rep = socket.reputation < 0 ? 100 : (socket.reputation || 1);
			if (socket.lastPathPoint && protocol.utils.distance(cleanPoint[0], cleanPoint[1], socket.lastPathPoint[0], socket.lastPathPoint[1]) > MAX_DISTANCE_BETWEEN_PATH_POINTS * rep) {
				protocol.informClient(socket, "Something went wrong. (#PPTF)");
				callback(false);
				return;
			}

			socket.lastPathPoint = cleanPoint;
			var addedPoint = protocol.drawTogether.addPathPoint(socket.room, socket.id, cleanPoint);
			callback(addedPoint);
			if (addedPoint) {
				protocol.noteRoomDrawingActivity(socket.room);
				if (protocol.metrics) protocol.metrics.pathPointsAccepted++;
				protocol.queuePpBroadcast(socket.room, socket.id, cleanPoint);
			}
		});

		socket.on("layerid", function (layerId, callback) {
			callback = (typeof callback == "function") ? callback : function () {};
			if (!socket.room) {
				callback(false);
				return;
			}
			var id = protocol.drawTogether.resolveLayerId(socket.room, layerId);
			if (id === null) {
				callback(false);
				return;
			}
			socket.activeLayer = id;
			callback(true, id);
		});

		socket.on("roomstatus", function (callback) {
			if (typeof callback !== "function") return;
			if (!socket.room) {
				callback({ error: "You are not in a room." });
				return;
			}
			callback(protocol.getRoomStatus(socket.room));
		});

		socket.on("addlayer", function (position, callback) {
			callback = (typeof callback == "function") ? callback : function () {};
			if (!socket.room) {
				callback("You can't add layers when not in a room!");
				return;
			}
			if (!protocol.canManageLayers(socket)) {
				callback("Only room owners, admins and moderators can add layers.");
				return;
			}
			var pos = position === "bottom" ? "bottom" : "top";
			var result = protocol.drawTogether.addLayer(socket.room, pos);
			if (result.error) {
				callback(result.error);
				return;
			}
			protocol.drawTogether.saveLayers(socket.room, function (err) {
				if (err) console.log("[LAYERS][ERROR] Could not save layers for " + socket.room + ":", err);
				protocol.io.to(socket.room).emit("layers", result.layers);
				console.log("[LAYER] " + socket.name + " added " + result.layer.name + " on " + pos + " in " + socket.room);
				callback(null, result.layer);
			});
		});

		socket.on("changeroom", function (room, callback) {
			// User wants to change hes room, subscribe the socket to the
			// given room, tell the user he is subscribed and send the drawing.
			// Callback (err, drawings)
			callback = (typeof callback == "function") ? callback : function () {};
			var changeToken = socket._roomChangeToken = (socket._roomChangeToken || 0) + 1;
			var authKeyAtStart = socket.uKey;
			function roomPermissionsStillValid() {
				return socket._roomChangeToken === changeToken &&
					socket.uKey === authKeyAtStart;
			}
			function roomChangeStillValid() {
				if (socket._roomChangeToken !== changeToken) return false;
				if (socket.uKey === authKeyAtStart) return true;
				// Clearing auth while waiting degrades to a guest join; switching
				// to a different account must cancel the stale join.
				return !socket.uKey && !!authKeyAtStart;
			}

			if (!RoomValidation.isValidRoomName(room)) {
				callback("The room can only exist of lowercase letters, numbers and _");
				return;
			}

			if (room == socket.room) {
				callback("You are already in " + socket.room);
				return;
			}

			if (socket.uKey && socket.authPending && protocol.metrics) {
				protocol.metrics.entitlementWaits++;
			}
			whenEntitlementsReady(socket, function () {
				if (!roomChangeStillValid()) {
					callback("Room change was cancelled.");
					return;
				}

				var joinRuntimeSettings = protocol.getRuntimeSettings();
				var roomUserCount = protocol.getUserCount(room);
				var overloaded = protocol.isOverloaded();
				var roomUserLimit = protocol.getEffectiveMaxUsersInRoom();
				var allowByCapacityBypass = socketCanBypassRoomCapacity(socket);
				if (allowByCapacityBypass && roomUserCount >= roomUserLimit && protocol.metrics) {
					protocol.metrics.capacityBypassJoinAllows++;
				}
				if (!allowByCapacityBypass && roomUserCount >= roomUserLimit) {
					if (overloaded && roomUserLimit < joinRuntimeSettings.roomHardCap) {
						if (protocol.metrics) {
							protocol.metrics.overloadRejectedJoins = (protocol.metrics.overloadRejectedJoins || 0) + 1;
						}
						if (protocol.overload) protocol.overload.rejectedJoins = (protocol.overload.rejectedJoins || 0) + 1;
						callback({
							message: "The server is busy right now. Please try again shortly.",
							code: "server_unavailable",
							retryAfterMs: joinRuntimeSettings.serverBusyRetryAfterMs
						});
					} else {
						callback("Too many users");
					}
					return;
				}

				if (room.indexOf("user_") == 0) {
					var roomOwnerId = parseInt(room.slice(5), 10);
					if (socket.userid && parseInt(socket.userid, 10) === roomOwnerId) {
						socket.permissions[roomOwnerId] = Number.MAX_SAFE_INTEGER;
						handleRoom();
						return;
					}

					protocol.players.request("getpermission", {
						roomid: parseInt(room.slice(5)),
						uKey: socket.uKey
					}, function (err, data) {
						if (!roomPermissionsStillValid() || !roomChangeStillValid()) {
							callback("Room change was cancelled.");
							return;
						}
						if (err || (data && data.err)) {
							console.log("Get permission error", err || (data && data.err));
						}

						socket.permissions[parseInt(room.slice(5), 10)] =
							parseInt((data && data.level) || 0, 10) || 0;

						handleRoom();
					});
				} else {
					handleRoom();
				}
			});

			function handleRoom () {
				if (!roomChangeStillValid()) {
					callback("Room change was cancelled.");
					return;
				}
				// Check if this room should be on this server
				protocol.register.isOurs(room, function (err, ours) {
					if (!roomChangeStillValid()) {
						callback("Room change was cancelled.");
						return;
					}
					if (err) {
						callback("Unknown error, try again later. (Error asking the loadbalancer if we are on the right server)");
						console.log("[JOIN][ERROR]", err);
						return;
					}

					if (!ours) {
						callback("Wrong server");
						console.log("[JOIN] Someone tried joining a room that wasn't ours", room)
						return;
					}

					// Make sure the persisted layer metadata for the room is loaded before joining.
					protocol.drawTogether.ensureLayers(room, function () {
					if (!roomChangeStillValid()) {
						callback("Room change was cancelled.");
						return;
					}

					function finishJoin () {
					if (!roomChangeStillValid()) {
						callback("Room change was cancelled.");
						return;
					}
					if (!socketCanBypassRoomCapacity(socket) &&
						protocol.getUserCount(room) >= protocol.getEffectiveMaxUsersInRoom()) {
						if (protocol.isOverloaded()) {
							var retrySettings = protocol.getRuntimeSettings();
							callback({
								message: "The server is busy right now. Please try again shortly.",
								code: "server_unavailable",
								retryAfterMs: retrySettings.serverBusyRetryAfterMs
							});
						} else {
							callback("Too many users");
						}
						return;
					}
					// Leave our current room
					socket.redoStack = [];
					socket.isDrawing = false;
					socket.cursor = null;
					if (socket.room) {
						var previousRoom = socket.room;
						socket.broadcast.to(previousRoom).emit("leave", { id: socket.id });
						protocol.flushPpBatch(previousRoom);
						protocol.drawTogether.finalizePath(previousRoom, socket.id);
						socket.broadcast.to(previousRoom).emit("ep", socket.id);
						socket.leave(previousRoom);
						protocol.scheduleRoomCleanup(previousRoom);
					}

					// If this is a GameRoom, create one for it
					// or register our socket if it exists, we should also
					// leave the previous one
					if (protocol.gameRooms[socket.room]) {
						protocol.gameRooms[socket.room].leave(socket);

						if (protocol.gameRooms[socket.room].players.length == 0) {
							delete protocol.gameRooms[socket.room];
						}
					}

					// Update the rooms clickable areas
					if (!protocol.clickableAreas[room])
						protocol.updateClickableAreas(room);

					// Join this room
					protocol.cancelRoomCleanup(room);
					socket.join(room);
					socket.room = room;
					socket.activeLayer = protocol.drawTogether.resolveLayerId(room, undefined);
					socket.emit("protectedregions", protocol.getPublicProtectedRegions(room));

					console.log("[CHANGEROOM] " + socket.name + " changed room to " + room);

					socket.broadcast.to(room).emit("join", {
						id: socket.id,
						userid: socket.userid,
						name: socket.name,
						reputation: socket.reputation,
						memberlevel: socket.memberlevel,
						drawing: !!socket.isDrawing,
						afk: !!socket.afk,
						gamescore: socket.gamescore,
						clientversion: socket.clientversion || null,
						cursor: socket.cursor || null
					});

					protocol.register.updatePlayerCount();
					protocol.io.to(socket.room).emit("playerlist", protocol.getUserList(socket.room));

					socket.emit("layers", protocol.drawTogether.getLayers(room));

					if (protocol.gameRooms[room])
						protocol.gameRooms[room].join(socket);
					else if (room.indexOf("game_") == 0 || room.indexOf("private_game_") == 0) {
						protocol.gameRooms[room] = new GameRoom(room, protocol.io);
						protocol.gameRooms[room].addEventListener("newgame", function (event) {
							protocol.drawTogether.clear(room);
							protocol.clearRedoStacks(room);
							protocol.io.to(room).emit("clear");
						});
						protocol.gameRooms[room].join(socket);
					}

					protocol.drawTogether.getDrawings(room, function (err, drawings) {
						callback(null, drawings, protocol.clickableAreas[room]);
						protocol.drawTogether.getPaths(room, function (err, paths) {
							socket.emit("paths", paths);
						});
					});
					}

					if (!protocol.protectedRegions[room]) {
						protocol.updateProtectedRegions(room, function (regionErr) {
							if (!roomChangeStillValid()) {
								callback("Room change was cancelled.");
								return;
							}
							if (regionErr) {
								callback({
									message: "Room is temporarily unavailable. Please try again shortly.",
									code: "server_unavailable",
									retryAfterMs: protocol.getRuntimeSettings().roomUnavailableRetryAfterMs
								});
								return;
							}
							finishJoin();
						});
						return;
					}
					finishJoin();
					});
				});
			}
		});

		socket.on("playerfromsocketid", function (socketid, callback) {
			callback = (typeof callback === "function") ? callback : function () {};
			if(!socketid){
				callback({error: "socketid undefined"});
				return;
			}
			var targetSocket = protocol.socketFromId(socketid);
			if(!targetSocket) {
				callback({error: "No socket found with that id"});
				return;
			}
			callback({id: socketid, name: targetSocket.name, reputation: targetSocket.reputation, gamescore: targetSocket.gamescore, afk: !!targetSocket.afk});
		});

		socket.on("undo", function () {
			if (!socket.room) return;
			protocol.flushPpBatch(socket.room);
			var undone = protocol.drawTogether.undoDrawings(socket.room, socket.id);
			if (undone) {
				socket.redoStack = socket.redoStack || [];
				if (socket.redoStack.length >= MAX_REDO_STACK) socket.redoStack.shift();
				socket.redoStack.push({ room: socket.room, drawing: undone });
			}
			protocol.io.to(socket.room).emit("undodrawings", socket.id);
		});

		socket.on("drawingstatus", function (isDrawing) {
			if (!socket.room) return;

			isDrawing = !!isDrawing;
			if (socket.isDrawing === isDrawing) return;

			socket.isDrawing = isDrawing;
			protocol.io.to(socket.room).emit("drawingstatus", { id: socket.id, drawing: isDrawing });
		});

		socket.on("cursor", function (data) {
			if (!socket.room) return;

			if (!data || typeof data !== "object") {
				socket.cursor = null;
				socket.broadcast.to(socket.room).emit("cursor", { id: socket.id, cursor: null });
				return;
			}

			var x = data.x, y = data.y;
			if (typeof x !== "number" || typeof y !== "number" || !isFinite(x) || !isFinite(y)) return;
			if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) return;

			var now = Date.now();
			if (socket.lastCursorTime && now - socket.lastCursorTime < 25) return;
			socket.lastCursorTime = now;

			var tool = CURSOR_TOOLS.indexOf(data.tool) !== -1 ? data.tool : "brush";
			var size = Number(data.size);
			if (!isFinite(size) || size <= 0) size = 1;
			if (size > 1000) size = 1000;
			var color = typeof data.color === "string" && /^[#(),.%a-zA-Z0-9\s-]{1,64}$/.test(data.color) ? data.color : "#000000";

			socket.cursor = { x: x, y: y, tool: tool, size: size, color: color };
			socket.broadcast.to(socket.room).emit("cursor", { id: socket.id, cursor: socket.cursor });
		});

		socket.on("redo", function () {
			if (!socket.room || !socket.redoStack || !socket.redoStack.length) return;
			if (!socket.memberlevel) {
				protocol.informClient(socket, "Redo is a Premium feature.");
				return;
			}

			var entry = socket.redoStack.pop();
			if (!entry || entry.room !== socket.room) return;

			protocol.drawTogether.redoDrawing(socket.room, entry.drawing, function (success) {
				if (success) {
					protocol.io.to(socket.room).emit("redodrawings", socket.id, entry.drawing);
				}
			});
		});

		socket.on("kickban", function (options, callback) {
			// Options = [socketid, minutes, bantype, reason]
			callback = (typeof callback == "function") ? callback : function () {};

			if (socket.role !== "admin") {
				callback({error: "Only admins can ban players."});
				return;
			}

			if (!Array.isArray(options)) {
				callback({error: "Invalid ban request."});
				return;
			}

			var targetSocket = protocol.socketFromId(options[0]);

			if (!targetSocket) {
				callback({error: "No user online with this socketid"});
				return;
			}

			if (targetSocket === socket) {
				callback({error: "You cannot ban yourself."});
				return;
			}

			if (!socket.uKey) {
				callback({error: "You can only ban someone if you are logged in!"});
				return;
			}

			var minutes = parseInt(options[1], 10);
			if (!isFinite(minutes) || minutes <= 0 || minutes > MAX_BAN_MINUTES) {
				callback({error: "Invalid ban duration."});
				return;
			}

			var banType = options[2];
			if (banType !== "account" && banType !== "ip" && banType !== "both") {
				callback({error: "Invalid ban type."});
				return;
			}

			var reason = (typeof options[3] === "string" ? options[3].trim() : "").slice(0, 500);
			if (!reason) reason = "No reason given";

			var usersWithSameIp = [targetSocket];

			var sroom = targetSocket.room ? protocol.io.sockets.adapter.rooms.get(targetSocket.room) : null;
			if (sroom) {
				sroom.forEach(function (id) {
					var tempSocket = protocol.socketFromId(id);

					if (!tempSocket || tempSocket.id === targetSocket.id || tempSocket.id === socket.id) return;
					if (tempSocket.ip === targetSocket.ip)
						usersWithSameIp.push(tempSocket);
				});
			}

			function appealLinks(records) {
				var links = [];
				if (!Array.isArray(records)) return links;
				for (var i = 0; i < records.length; i++) {
					var record = records[i];
					if (!record || !record.appealToken) continue;
					links.push(PUBLIC_URL + "/appeal?token=" + encodeURIComponent(record.appealToken));
				}
				return links;
			}

			function completeBan(records) {
				var endDate = new Date(Date.now() + minutes * 60 * 1000);
				var links = appealLinks(records);
				var extraPayload = {type: "ban", arg1: endDate, arg2: targetSocket.ip};

				if (targetSocket.room) {
					protocol.io.to(targetSocket.room).emit("banmessage", {
						moderator: socket.name,
						target: targetSocket.name,
						minutes: minutes,
						reason: reason,
						endDate: endDate
					});
				}

				for (var k = 0; k < usersWithSameIp.length; k++) {
					var bannedSocket = usersWithSameIp[k];
					var bannedMessage = "You have been kickbanned for " + minutes + " minutes. Reason: " + reason;
					if (links.length) bannedMessage += ". Appeal: " + links.join(" ");
					protocol.informClient(socket, "Banning " + bannedSocket.name);
					protocol.informClient(bannedSocket, bannedMessage, extraPayload);

					protocol.drawTogether.undoDrawings(bannedSocket.room, bannedSocket.id, true);
					if (bannedSocket.room)
						protocol.io.to(bannedSocket.room).emit("undodrawings", bannedSocket.id, true);

					bannedSocket.disconnect();
				}
			}

			var banContext = {
				room: targetSocket.room || "",
				targetName: targetSocket.name || "",
				targetUserId: targetSocket.userid || null
			};
			var records = [];
			var responded = false;
			function respondOnce(data) {
				if (responded) return;
				responded = true;
				callback(data);
			}

			function finish(primaryMessage, partialIpError) {
				var message = primaryMessage + " " + targetSocket.name;
				if (partialIpError) message += " (IP ban failed: " + partialIpError + ")";
				respondOnce({success: message, bans: records});
				completeBan(records);
			}

			function banIp(onComplete) {
				protocol.players.kickbanIp(targetSocket.ip, socket.uKey, minutes, reason, banContext, function (err, data) {
					if (err) {
						protocol.informClient(socket, "Error while trying to kickban ip: " + err);
						onComplete(err, null);
						return;
					}
					if (data && Array.isArray(data.bans)) records = records.concat(data.bans);
					protocol.informClient(socket, "You banned ip " + targetSocket.ip);
					onComplete(null, data);
				});
			}

			if (banType === "ip") {
				banIp(function (err) {
					if (err) {
						respondOnce({error: err});
						return;
					}
					finish("Banned IP of", null);
				});
				return;
			}

			protocol.players.kickbanAccount(targetSocket.uKey, socket.uKey, minutes, reason, banContext, function (err, data) {
				if (err) {
					protocol.informClient(socket, "Error while trying to kickban account: " + err);
					respondOnce({error: err});
					return;
				}
				if (data && Array.isArray(data.bans)) records = records.concat(data.bans);

				if (banType === "both") {
					banIp(function (ipErr) {
						finish("Banned", ipErr || null);
					});
				} else {
					finish("Banned", null);
				}
			});
		});

		socket.on("setpermission", function (socketid, level) {
			protocol.setPermission(socket, socketid, level);
		});
		
		socket.on("createprotectedregion", function (from, to, callback) {
			if (typeof callback !== 'function') return;

			if (!socket.room) {
				callback("You are not in a room.");
				return;
			}

			if (!Array.isArray(from) || from.length !== 2 ||
				typeof from[0] !== "number" || typeof from[1] !== "number" ||
				!isFinite(from[0]) || !isFinite(from[1]) ||
				!Array.isArray(to) || to.length !== 2 ||
				typeof to[0] !== "number" || typeof to[1] !== "number" ||
				!isFinite(to[0]) || !isFinite(to[1])) {
				callback("From or to array was not in the correct format");
				return;
			}

			if (socket.room.indexOf("user_") === 0) {
				var ownerId = parseInt(socket.room.slice(5), 10);
				if (!ownerId) {
					callback("Invalid user room.");
					return;
				}
				if (parseInt(socket.userid, 10) !== ownerId) {
					var userRoomPermission = socket.permissions && socket.permissions[ownerId];
					if (!userRoomPermission || !(userRoomPermission & PERMISSIONS.DRAWING)) {
						callback("You don't have permission to create regions in this room.");
						return;
					}
				}
			}

			var regionValidation = RegionRules.validateCreation(
				from,
				to,
				socket.reputation || 0,
				!!socket.memberlevel
			);
			if (regionValidation.error) {
				callback(regionValidation.error);
				return;
			}

			console.log("[REGIONS] Adding protected region for", socket.name, regionValidation.bounds);
			protocol.players.request('createprotectedregion', {
				uKey: socket.uKey,
				from: regionValidation.bounds.minX + ',' + regionValidation.bounds.minY,
				to: regionValidation.bounds.maxX + ',' + regionValidation.bounds.maxY,
				room: socket.room
			}, function (err, data) {
				callback(err, data);
				protocol.updateProtectedRegions(socket.room);
			});
		});

		socket.on("resetprotectedregions", function (callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.room) {
				callback("You are not in a room.");
				return;
			}

			protocol.players.request('resetprotectedregions', {
				uKey: socket.uKey,
				room: socket.room
			}, function (err, data) {
				callback(err, data);
				protocol.updateProtectedRegions(socket.room);
			});
		});

		socket.on("removeprotectedregion", function (regionId, overrideOwner, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};

			if (!socket.room) {
				callback("You are not in a room.");
				return;
			}

			if (isNaN(regionId)) {
				callback("Region id is undefined.")
				return;
			}

			protocol.players.request('removeprotectedregion', {
				uKey: socket.uKey,
				room: socket.room,
				regionId: regionId,
				overrideOwner: overrideOwner
			}, function (err, data) {
				callback(err, data);
				protocol.updateProtectedRegions(socket.room);
			});
		});

		socket.on("getmyprotectedregions", function (callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.userid || !socket.room) {
				callback();
				return;
			}

			var usersProtectedRegions = protocol.getProtectedRegionsOwnedBy(socket.userid, socket.room);
			if (!usersProtectedRegions) {
				callback();
				return;
			}

			callback(null, usersProtectedRegions);
		});
		
		socket.on("setnameofprotectedregion", function (name, regionId, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.userid) {
				callback("No User");
				return;
			}
			if (!socket.room) {
				callback("No Room");
				return;
			}			

			protocol.players.request('setnameofprotectedregion', {
				uKey: socket.uKey,
				room: socket.room,
				name: name,
				regionId: regionId
			}, function (err, data) {
				protocol.updateProtectedRegions(socket.room);
				callback(err, data);
			});
		});

		socket.on("adduserstomyprotectedregion", function (userIdArr, regionId, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.userid) {
				callback("No User");
				return;
			}
			if (!socket.room) {
				callback("No Room");
				return;
			}
			if (!userIdArr || !userIdArr.length || userIdArr.length === 0) { // checking if it's an array and also worth sending
				callback("No Userids sent");
				return;
			}
			

			protocol.players.request('adduserstomyprotectedregion', {
				uKey: socket.uKey,
				room: socket.room,
				userIdArr: userIdArr,
				regionId: regionId
			}, function (err, data) {
				protocol.updateProtectedRegions(socket.room);
				callback(err, data);
			});
		});

		socket.on("removeUsersFromMyProtectedRegion", function (userIdArr, regionId, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.userid) {
				callback("No User");
				return;
			}
			if (!socket.room) {
				callback("No Room");
				return;
			}
			if (!userIdArr || !userIdArr.length || userIdArr.length === 0) { // checking if it's an array and also worth sending
				callback("No Userids sent");
				return;
			}			

			protocol.players.request('removeUsersFromMyProtectedRegion', {
				uKey: socket.uKey,
				room: socket.room,
				userIdArr: userIdArr,
				regionId: regionId
			}, function (err, data) {
				protocol.updateProtectedRegions(socket.room);
				callback(err, data);
			});
		});

		socket.on("setminimumrepinprotectedregion", function (repAmount, regionId, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			if (!socket.userid) {
				callback("No User");
				return;
			}
			if (!socket.room) {
				callback("No Room");
				return;
			}
			if (isNaN(repAmount) || repAmount < 0) {
				callback("Invalid rep amount");
				return;
			}
			if (isNaN(regionId) || regionId < 0) {
				callback("Invalid region id");
				return;
			}			

			protocol.players.request('setminimumrepinprotectedregion', {
				uKey: socket.uKey,
				room: socket.room,
				repAmount: repAmount,
				regionId: regionId
			}, function (err, data) {
				protocol.updateProtectedRegions(socket.room);
				callback(err, data);
			});
		});

		socket.on("deleteclickablearea", function (index, callback) {
			callback = (typeof callback === 'function') ? callback : function () {};
			var room = socket.room;

			if (!socket.uKey) {
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You are not logged in!"
				});
				callback("You are not logged in!");
				return;
			}
			if (!room || !protocol.clickableAreas[room] ||
				!isIntegerNumber(index) || index < 0 || index >= protocol.clickableAreas[room].length) {
				callback("Clickable area not found.");
				return;
			}
			if(protocol.clickableAreas[room][index].owner !== socket.userid){
				socket.emit("chatmessage", {
					user: "SERVER",
					message: "You are not the owner of that clickable area!"
				});
				callback("You are not the owner of that clickable area!");
				return;
			}

			var areaId = protocol.clickableAreas[room][index].id;

			protocol.players.request('deleteClickableArea', {
				room: room,
				uKey: socket.uKey,
				areaId: areaId
			}, function (err) {
				protocol.updateClickableAreas(room);
				callback(err);
			});
		});

		socket.on("createclickablearea", function (pos, size, url, callback) {
			callback = (typeof callback == "function") ? callback : function () {};

			if (!socket.room) {
				callback("You can't create buttons when not in a room!");
				return;
			}

			if (!Array.isArray(pos) || pos.length !== 2 ||
				typeof pos[0] !== "number" || typeof pos[1] !== "number" ||
				!isFinite(pos[0]) || !isFinite(pos[1]) ||
				!Array.isArray(size) || size.length !== 2 ||
				typeof size[0] !== "number" || typeof size[1] !== "number" ||
				!isFinite(size[0]) || !isFinite(size[1]) ||
				size[0] <= 0 || size[1] <= 0) {
				callback("Invalid button position or size.");
				return;
			}

			if (Math.abs(pos[0]) > 1000000000 || Math.abs(pos[1]) > 1000000000) {
				callback("Invalid button position.");
				return;
			}

			if (size[0] > 500 || size[1] > 500) {
				callback("That is a bit big don't you think?");
				return;
			}

			if (typeof url !== "string") {
				callback("Invalid button target.");
				return;
			}
			url = SafeUrl.normalizeClickableTarget(url);
			if (!url) {
				callback("Invalid button target.");
				return;
			}

			var areaObjects = [protocol.satObjectFromRect(pos[0], pos[1], size[0], size[1])];
			var regionData = protocol.isInsideProtectedRegion(socket.reputation, socket.userid, areaObjects, socket.room);
			var regionError = null;

			if (regionData.inSpawnArea) {
				if (regionData.oldSpawn) {
					regionError = "This spawn has been saved and will remain like this for all eternity, go right for the new spawn.";
				} else if (regionData.currentSpawn) {
					if ((!socket.reputation || socket.reputation < SPAWN_MIN_REP)) {
						regionError = "The spawn area requires at least " + SPAWN_MIN_REP + " reputation to create buttons in it. Use the random jump button to find an empty spot!";
					}
				} else if (regionData.inNextSpawn) {
					regionError = "This area will become the spawn area in the future.";
				} else {
					regionError = "Too close to the spawns, use the random jump button to find an empty spot.";
				}
			} else if (!regionData.isAllowed) {
				regionError = "This region is protected!";
			}

			if (regionError) {
				protocol.informClient(socket, regionError);
				callback(regionError);
				return;
			}

			console.log("Creating clickable area", socket.name, pos, size, url);

			var room = socket.room;
			
			protocol.players.request('createclickablearea', {
				uKey: socket.uKey,
				room: room,
				x: pos[0],
				y: pos[1],
				width: size[0],
				height: size[1],
				url: url
			}, function (err) {
				protocol.updateClickableAreas(room);
				callback(err);
			});
		});

		socket.on("disconnect", function () {
			if (protocol.metrics) {
				protocol.metrics.disconnectionsTotal++;
				if (socket.outdatedClientVersion) {
					socket.outdatedClientVersion = false;
					protocol.metrics.outdatedClientsCurrent = Math.max(0, protocol.metrics.outdatedClientsCurrent - 1);
				}
			}
			if (socket.room)
				socket.broadcast.to(socket.room).emit("leave", { id: socket.id });

			if (socket.room && protocol.gameRooms[socket.room]) {
				protocol.gameRooms[socket.room].leave(socket);
				if (protocol.gameRooms[socket.room].players.length == 0) {
					delete protocol.gameRooms[socket.room];
				}
			}

			var leftSocket = deepCopyWithoutFunctions(socket);
			delete leftSocket.uKey;
			delete leftSocket.permissions;
			delete leftSocket.redoStack;
			delete leftSocket.handshake;
			delete leftSocket.conn;
			delete leftSocket.request;
			delete leftSocket.nsp;
			delete leftSocket.client;
			leftSocket.time = Date.now();
			protocol.leftSocketIpAndId[socket.id] = leftSocket;

			setTimeout(protocol.register.updatePlayerCount.bind(protocol.register), 500);

			if (socket.room) {
				protocol.flushPpBatch(socket.room);
				protocol.drawTogether.finalizePath(socket.room, socket.id);
				socket.broadcast.to(socket.room).emit("ep", socket.id);
				protocol.scheduleRoomCleanup(socket.room);
			}
		});
	}.bind(this));
};

Protocol.prototype.utils = {
	distance: function (x1, y1, x2, y2) {
		// Returns the distance between (x1, y1) and (x2, y2)
		var xDis = x1 - x2,
		    yDis = y1 - y2;
		return Math.sqrt(xDis * xDis + yDis * yDis);
	}
};

Protocol.MIN_CLIENT_VERSION = MIN_CLIENT_VERSION;

module.exports = Protocol;
