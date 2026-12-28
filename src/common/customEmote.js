var BUILTIN_EMOTE_NAMES = require("./builtinEmotes.js");

var RESERVED_NAMES = {};
for (var k = 0; k < BUILTIN_EMOTE_NAMES.length; k++)
	RESERVED_NAMES[String(BUILTIN_EMOTE_NAMES[k]).toLowerCase()] = true;

var EMOTE_NAME_REGEX = /^[A-Za-z0-9_]{2,24}$/;
var LIMITS = {
	maxWidth: 256,
	maxHeight: 256,
	maxBytes: 2 * 1024 * 1024,
	maxFrames: 300,
	maxDurationMs: 15 * 1000
};
var WARN_LIMITS = {
	width: 128,
	height: 128,
	bytes: 512 * 1024,
	frames: 100,
	durationMs: 5 * 1000
};

function validateEmoteName(name) {
	if (typeof name !== "string") return "Enter an emote name.";
	name = name.trim();
	if (!EMOTE_NAME_REGEX.test(name)) {
		return "Emote names must be 2-24 characters using letters, numbers or underscores.";
	}
	if (RESERVED_NAMES[name.toLowerCase()]) {
		return "That name is reserved for a built-in emote.";
	}
	return null;
}

function parsePng(buffer) {
	if (buffer.length < 24 ||
		buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4E || buffer[3] !== 0x47 ||
		buffer[4] !== 0x0D || buffer[5] !== 0x0A || buffer[6] !== 0x1A || buffer[7] !== 0x0A) {
		throw new Error("Invalid PNG image.");
	}

	return {
		mediaType: "image/png",
		extension: "png",
		width: buffer.readUInt32BE(16),
		height: buffer.readUInt32BE(20),
		frameCount: 1,
		loopCount: 0,
		durationMs: 0
	};
}

function parseGif(buffer) {
	if (buffer.length < 13) throw new Error("Invalid GIF image.");
	var signature = buffer.toString("ascii", 0, 6);
	if (signature !== "GIF87a" && signature !== "GIF89a") throw new Error("Invalid GIF image.");

	var width = buffer.readUInt16LE(6);
	var height = buffer.readUInt16LE(8);
	if (!width || !height) throw new Error("Invalid GIF dimensions.");

	var packed = buffer[10];
	var offset = 13;
	if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1));

	function readSubBlocks(position, onBlock) {
		while (position < buffer.length) {
			var size = buffer[position++];
			if (size === 0) return position;
			if (position + size > buffer.length) throw new Error("Invalid GIF image.");
			if (onBlock) onBlock(position, size);
			position += size;
		}
		throw new Error("Invalid GIF image.");
	}

	var frames = 0;
	var totalDelayCs = 0;
	var loopCount = null;
	var pendingDelay = 0;

	while (offset < buffer.length) {
		var introducer = buffer[offset++];
		if (introducer === 0x3B) break;

		if (introducer === 0x21) {
			if (offset >= buffer.length) throw new Error("Invalid GIF image.");
			var label = buffer[offset++];

			if (label === 0xF9) {
				if (offset >= buffer.length) throw new Error("Invalid GIF image.");
				var gceSize = buffer[offset++];
				if (gceSize < 4 || offset + gceSize > buffer.length) throw new Error("Invalid GIF image.");
				pendingDelay = buffer.readUInt16LE(offset + 1);
				offset += gceSize;
				offset = readSubBlocks(offset);
			} else if (label === 0xFF) {
				if (offset >= buffer.length) throw new Error("Invalid GIF image.");
				var appSize = buffer[offset++];
				if (offset + appSize > buffer.length) throw new Error("Invalid GIF image.");
				var appId = appSize >= 11 ? buffer.toString("ascii", offset, offset + 11) : "";
				offset += appSize;
				offset = readSubBlocks(offset, function (blockPos, blockSize) {
					if ((appId === "NETSCAPE2.0" || appId === "ANIMEXTS1.0") &&
						blockSize >= 3 && buffer[blockPos] === 1) {
						loopCount = buffer.readUInt16LE(blockPos + 1);
					}
				});
			} else {
				offset = readSubBlocks(offset);
			}
		} else if (introducer === 0x2C) {
			if (offset + 9 > buffer.length) throw new Error("Invalid GIF image.");
			var imagePacked = buffer[offset + 8];
			offset += 9;
			if (imagePacked & 0x80) offset += 3 * (1 << ((imagePacked & 0x07) + 1));
			if (offset >= buffer.length) throw new Error("Invalid GIF image.");
			offset++;
			offset = readSubBlocks(offset);
			frames++;
			totalDelayCs += pendingDelay > 0 ? pendingDelay : 10;
			pendingDelay = 0;
		} else {
			throw new Error("Invalid GIF image.");
		}
	}

	if (!frames) throw new Error("Invalid GIF image.");
	if (loopCount === null) loopCount = 1;

	return {
		mediaType: "image/gif",
		extension: "gif",
		width: width,
		height: height,
		frameCount: frames,
		loopCount: loopCount,
		durationMs: totalDelayCs * 10
	};
}

function parseEmoteImage(buffer) {
	if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error("Image is empty.");
	if (buffer[0] === 0x89 && buffer[1] === 0x50) return parsePng(buffer);
	if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return parseGif(buffer);
	throw new Error("Only PNG and GIF images are supported.");
}

function getEmoteWarnings(metadata) {
	var metadataWidth = Number(metadata.width) || 0;
	var metadataHeight = Number(metadata.height) || 0;
	var metadataBytes = Number(metadata.fileSize !== undefined ? metadata.fileSize : metadata.bytes) || 0;
	var metadataFrames = Number(metadata.frameCount) || 1;
	var metadataDuration = Number(metadata.durationMs) || 0;
	var metadataLoop = metadata.loopCount === undefined || metadata.loopCount === null ? null : Number(metadata.loopCount);
	var warnings = [];

	if (metadataWidth > WARN_LIMITS.width || metadataHeight > WARN_LIMITS.height) {
		warnings.push("Large dimensions (" + metadataWidth + "x" + metadataHeight + "; recommended max " +
			WARN_LIMITS.width + "x" + WARN_LIMITS.height + ").");
	}
	if (metadataBytes > WARN_LIMITS.bytes) {
		warnings.push("Large file (" + Math.round(metadataBytes / 1024) + " KB; recommended max " +
			Math.round(WARN_LIMITS.bytes / 1024) + " KB).");
	}
	if (metadataFrames > WARN_LIMITS.frames) {
		warnings.push("Many frames (" + metadataFrames + "; recommended max " + WARN_LIMITS.frames + ").");
	}
	if (metadataDuration > WARN_LIMITS.durationMs) {
		warnings.push("Long animation (" + (metadataDuration / 1000).toFixed(1) + "s per loop; recommended max " +
			(WARN_LIMITS.durationMs / 1000) + "s).");
	}
	if (metadataFrames > 1 && metadataLoop === 0) {
		warnings.push("Animation loops infinitely.");
	}

	return warnings;
}

function validateEmoteImage(buffer) {
	if (buffer.length > LIMITS.maxBytes) {
		throw new Error("Emote images must be at most " + Math.round(LIMITS.maxBytes / 1024) + " KB.");
	}

	var metadata = parseEmoteImage(buffer);
	metadata.fileSize = buffer.length;

	if (!metadata.width || !metadata.height) throw new Error("Invalid image dimensions.");
	if (metadata.width > LIMITS.maxWidth || metadata.height > LIMITS.maxHeight) {
		throw new Error("Emote dimensions must be at most " + LIMITS.maxWidth + "x" + LIMITS.maxHeight +
			" pixels (got " + metadata.width + "x" + metadata.height + ").");
	}
	if (metadata.frameCount > LIMITS.maxFrames) {
		throw new Error("Animations must have at most " + LIMITS.maxFrames + " frames (got " + metadata.frameCount + ").");
	}
	if (metadata.durationMs > LIMITS.maxDurationMs) {
		throw new Error("Animations must be at most " + (LIMITS.maxDurationMs / 1000) + " seconds per loop.");
	}

	metadata.warnings = getEmoteWarnings(metadata);
	return metadata;
}

module.exports = {
	BUILTIN_EMOTE_NAMES: BUILTIN_EMOTE_NAMES,
	LIMITS: LIMITS,
	WARN_LIMITS: WARN_LIMITS,
	validateEmoteName: validateEmoteName,
	parseEmoteImage: parseEmoteImage,
	getEmoteWarnings: getEmoteWarnings,
	validateEmoteImage: validateEmoteImage
};
