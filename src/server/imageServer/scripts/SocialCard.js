"use strict";

var fs = require("fs");
var path = require("path");

var CARD_WIDTH = 1200;
var CARD_HEIGHT = 630;
var MAX_TITLE_LENGTH = 64;
var MAX_SUBTITLE_LENGTH = 120;
var CACHE_LIMIT = 100;
var CACHE_TTL_MS = 24 * 60 * 60 * 1000;
var cache = new Map();

function textValue(value, maxLength) {
	if (Array.isArray(value)) value = value[0];
	if (value === undefined || value === null) return "";
	return String(value)
		.replace(/[\u0000-\u001f\u007f]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, maxLength);
}

function normalizeParams(query) {
	query = query || {};
	var title = textValue(query.title, MAX_TITLE_LENGTH) || "AnonDraw";
	var subtitle = textValue(query.subtitle, MAX_SUBTITLE_LENGTH) || "Draw online with friends on an infinite canvas";
	var avatar = "";
	if (typeof query.avatar === "string" && /^[a-z0-9]{48}$/.test(query.avatar)) avatar = query.avatar;
	var kind = (query.kind === "room" || query.kind === "invite") ? "room" : "profile";
	return {
		kind: kind,
		title: title,
		subtitle: subtitle,
		avatar: avatar
	};
}

function cacheKey(params) {
	return params.kind + "\n" + params.title + "\n" + params.subtitle + "\n" + params.avatar;
}

function truncateWord(ctx, word, maxWidth) {
	if (ctx.measureText(word).width <= maxWidth) return word;
	var ellipsis = "...";
	var low = 0;
	var high = word.length;
	while (low < high) {
		var mid = Math.ceil((low + high) / 2);
		if (ctx.measureText(word.slice(0, mid) + ellipsis).width <= maxWidth) low = mid;
		else high = mid - 1;
	}
	return low > 0 ? word.slice(0, low) + ellipsis : ellipsis;
}

function layoutLines(ctx, text, maxWidth, maxLines) {
	var words = String(text || "").split(/\s+/).filter(Boolean);
	var lines = [];
	var truncated = false;
	var current = "";
	for (var k = 0; k < words.length; k++) {
		var word = truncateWord(ctx, words[k], maxWidth);
		if (word !== words[k]) truncated = true;
		var candidate = current ? current + " " + word : word;
		if (ctx.measureText(candidate).width <= maxWidth) {
			current = candidate;
			continue;
		}
		if (current) {
			lines.push(current);
			current = word;
		} else {
			lines.push(word);
			current = "";
		}
		if (lines.length === maxLines) {
			if (current || k < words.length - 1) {
				truncated = true;
				var last = lines[maxLines - 1];
				while (last.length > 1 && ctx.measureText(last + "...").width > maxWidth) {
					last = last.slice(0, -1);
				}
				lines[maxLines - 1] = last.replace(/[\s,.;:!?-]+$/, "") + "...";
				current = "";
				break;
			}
		}
	}
	if (current) {
		if (lines.length < maxLines) lines.push(current);
		else {
			truncated = true;
			var lastLine = lines[maxLines - 1];
			while (lastLine.length > 1 && ctx.measureText(lastLine + "...").width > maxWidth) {
				lastLine = lastLine.slice(0, -1);
			}
			lines[maxLines - 1] = lastLine.replace(/[\s,.;:!?-]+$/, "") + "...";
		}
	}
	if (!lines.length) lines.push("");
	return { lines: lines, truncated: truncated };
}

function chooseTitleLayout(ctx, title, maxWidth) {
	var sizes = [80, 72, 64, 58, 52, 46, 40, 34];
	var fallback = null;
	for (var k = 0; k < sizes.length; k++) {
		var size = sizes[k];
		ctx.font = "bold " + size + "px sans-serif";
		var layout = layoutLines(ctx, title, maxWidth, 2);
		var result = {
			size: size,
			lines: layout.lines,
			lineHeight: Math.round(size * 1.08)
		};
		if (!layout.truncated) return result;
		fallback = result;
	}
	return fallback || { size: 34, lines: [title], lineHeight: 37 };
}

function findAvatarPath(avatar) {
	if (!avatar || !/^[a-z0-9]{48}$/.test(avatar)) return null;
	var candidates = [
		path.resolve(__dirname, "../../playerServer/images", avatar + ".png"),
		path.resolve(process.cwd(), "../playerServer/images", avatar + ".png")
	];
	for (var k = 0; k < candidates.length; k++) {
		try {
			if (fs.existsSync(candidates[k])) return candidates[k];
		} catch (e) {}
	}
	return null;
}

function drawCircle(ctx, x, y, radius, fill) {
	ctx.beginPath();
	ctx.arc(x, y, radius, 0, Math.PI * 2);
	ctx.fillStyle = fill;
	ctx.fill();
}

function drawCard(ctx, params, Canvas) {
	var gradient = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
	gradient.addColorStop(0, "#1b2733");
	gradient.addColorStop(0.52, "#2b3a48");
	gradient.addColorStop(1, "#456789");
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

	drawCircle(ctx, 1120, 80, 270, "rgba(137, 181, 154, 0.16)");
	drawCircle(ctx, 980, 500, 190, "rgba(255, 255, 255, 0.08)");
	drawCircle(ctx, 60, 40, 170, "rgba(158, 211, 181, 0.10)");

	var centerX = 210;
	var centerY = 315;
	var radius = 126;
	drawCircle(ctx, centerX, centerY, radius, "rgba(255, 255, 255, 0.12)");

	var avatarDrawn = false;
	var avatarPath = findAvatarPath(params.avatar);
	if (avatarPath && Canvas && typeof Canvas.Image === "function") {
		try {
			var image = new Canvas.Image();
			image.src = fs.readFileSync(avatarPath);
			ctx.save();
			ctx.beginPath();
			ctx.arc(centerX, centerY, radius - 4, 0, Math.PI * 2);
			ctx.clip();
			ctx.drawImage(image, centerX - radius + 4, centerY - radius + 4, (radius - 4) * 2, (radius - 4) * 2);
			ctx.restore();
			avatarDrawn = true;
		} catch (e) {
			avatarDrawn = false;
		}
	}
	if (!avatarDrawn) {
		ctx.save();
		ctx.font = "bold 120px sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillStyle = "#ffffff";
		ctx.fillText(String(params.title || "A").charAt(0).toUpperCase(), centerX, centerY + 6);
		ctx.restore();
	}
	ctx.save();
	ctx.beginPath();
	ctx.arc(centerX, centerY, radius - 2, 0, Math.PI * 2);
	ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
	ctx.lineWidth = 4;
	ctx.stroke();
	ctx.restore();

	var textX = 400;
	var maxWidth = 740;
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";

	ctx.font = "bold 22px sans-serif";
	ctx.fillStyle = "#c4e3d1";
	ctx.fillText(params.kind === "room" ? "ANONDRAW ROOM INVITE" : "ANONDRAW ARTIST PROFILE", textX, 132);

	var titleLayout = chooseTitleLayout(ctx, params.title, maxWidth);
	ctx.font = "bold " + titleLayout.size + "px sans-serif";
	ctx.fillStyle = "#ffffff";
	var titleBaselines;
	if (titleLayout.lines.length === 1) {
		titleBaselines = [255];
	} else {
		titleBaselines = [210, 210 + titleLayout.lineHeight];
	}
	for (var t = 0; t < titleLayout.lines.length; t++) {
		ctx.fillText(titleLayout.lines[t], textX, titleBaselines[t]);
	}

	ctx.font = "30px sans-serif";
	ctx.fillStyle = "#d5e0eb";
	var subtitleLayout = layoutLines(ctx, params.subtitle, maxWidth, 2);
	var subtitleStart = titleLayout.lines.length === 1 ? 340 : 345;
	for (var s = 0; s < subtitleLayout.lines.length; s++) {
		ctx.fillText(subtitleLayout.lines[s], textX, subtitleStart + s * 42);
	}

	var dividerY = subtitleStart + (subtitleLayout.lines.length - 1) * 42 + 52;
	ctx.beginPath();
	ctx.moveTo(textX, dividerY);
	ctx.lineTo(textX + 400, dividerY);
	ctx.strokeStyle = "rgba(158, 211, 181, 0.75)";
	ctx.lineWidth = 2;
	ctx.stroke();

	ctx.font = "24px sans-serif";
	ctx.fillStyle = "#c4e3d1";
	ctx.fillText("Free multiplayer drawing  ·  Public and private rooms", textX, dividerY + 56);

	ctx.font = "bold 28px sans-serif";
	ctx.fillStyle = "#9ed3b5";
	ctx.fillText("www.anondraw.com", textX, dividerY + 120);
}

function getCardBuffer(query, Canvas, now) {
	var params = normalizeParams(query);
	var key = cacheKey(params);
	var nowMs = typeof now === "number" ? now : Date.now();
	var cached = cache.get(key);
	if (cached && nowMs - cached.at < CACHE_TTL_MS) {
		cache.delete(key);
		cache.set(key, cached);
		return cached.buffer;
	}
	if (!Canvas || typeof Canvas.createCanvas !== "function") {
		throw new Error("Canvas is required to render social cards.");
	}
	var canvas = Canvas.createCanvas(CARD_WIDTH, CARD_HEIGHT);
	var ctx = canvas.getContext("2d");
	drawCard(ctx, params, Canvas);
	var buffer = canvas.toBuffer("image/png");
	cache.set(key, { buffer: buffer, at: nowMs });
	while (cache.size > CACHE_LIMIT) {
		var oldest = cache.keys().next();
		if (oldest.done) break;
		cache.delete(oldest.value);
	}
	return buffer;
}

function clearCache() {
	cache.clear();
}

module.exports = {
	CARD_WIDTH: CARD_WIDTH,
	CARD_HEIGHT: CARD_HEIGHT,
	MAX_TITLE_LENGTH: MAX_TITLE_LENGTH,
	MAX_SUBTITLE_LENGTH: MAX_SUBTITLE_LENGTH,
	normalizeParams: normalizeParams,
	cacheKey: cacheKey,
	layoutLines: layoutLines,
	drawCard: drawCard,
	getCardBuffer: getCardBuffer,
	clearCache: clearCache
};
