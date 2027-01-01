"use strict";

var PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
var PNG_DATA_URL_PREFIX = "data:image/png;base64,";
var PNG_HEADER_BYTES = 24;
var PNG_HEADER_BASE64_CHARS = 32;

function parsePngDimensions(buffer) {
	if (!Buffer.isBuffer(buffer) || buffer.length < PNG_HEADER_BYTES) return null;
	for (var i = 0; i < PNG_SIGNATURE.length; i++) {
		if (buffer[i] !== PNG_SIGNATURE[i]) return null;
	}
	if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
	var width = buffer.readUInt32BE(16);
	var height = buffer.readUInt32BE(20);
	if (!width || !height) return null;
	return { width: width, height: height };
}

function checkDimensions(dimensions, options) {
	if (!dimensions) return null;
	options = options || {};
	var maxDimension = Number(options.maxDimension) > 0 ? Math.floor(Number(options.maxDimension)) : 0;
	var maxPixels = Number(options.maxPixels) > 0 ? Math.floor(Number(options.maxPixels)) : 0;
	if (maxDimension && (dimensions.width > maxDimension || dimensions.height > maxDimension)) return null;
	if (maxPixels && dimensions.width * dimensions.height > maxPixels) return null;
	return dimensions;
}

function validatePngBuffer(buffer, options) {
	return checkDimensions(parsePngDimensions(buffer), options);
}

function validatePngDataUrl(dataUrl, options) {
	if (typeof dataUrl !== "string" || dataUrl.indexOf(PNG_DATA_URL_PREFIX) !== 0) return null;
	var start = PNG_DATA_URL_PREFIX.length;
	var headerBase64 = dataUrl.slice(start, start + PNG_HEADER_BASE64_CHARS);
	if (headerBase64.length < PNG_HEADER_BASE64_CHARS) return null;
	var header = Buffer.from(headerBase64, "base64");
	if (header.length < PNG_HEADER_BYTES) return null;
	return checkDimensions(parsePngDimensions(header), options);
}

module.exports = {
	PNG_SIGNATURE: PNG_SIGNATURE,
	PNG_DATA_URL_PREFIX: PNG_DATA_URL_PREFIX,
	PNG_HEADER_BYTES: PNG_HEADER_BYTES,
	parsePngDimensions: parsePngDimensions,
	validatePngBuffer: validatePngBuffer,
	validatePngDataUrl: validatePngDataUrl
};
