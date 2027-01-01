"use strict";

const fs = require("fs");
const path = require("path");

// The editor bundle is loaded on demand when /collab is opened. Keep its
// files out of the main bundle so public/SEO pages stay lightweight.
const EDITOR_SCRIPTS = Object.freeze([
	"libraries/Paint.min.js",
	"libraries/Brightfox.min.js",
	"libraries/socket.io.js",
	"AnonMods.js",
	"Chat.js",
	"Network.js",
	"RecentDrawings.js",
	"PrivateChats.js",
	"RoomTileCanvas.js",
	"OverviewMap.js",
	"DrawTogether.js",
	"StatusWindow.js",
	"UndoHistory.js"
]);

// Video capture is only needed when an animation is exported.
const CAPTURE_SCRIPTS = Object.freeze([
	"libraries/CCapture.all.min.js"
]);

function listScriptFiles(scriptsDir) {
	var results = [];
	function walk(dir, base) {
		var entries = fs.readdirSync(dir, { withFileTypes: true });
		for (var i = 0; i < entries.length; i++) {
			var entry = entries[i];
			var relativePath = base ? base + "/" + entry.name : entry.name;
			if (entry.isDirectory()) {
				walk(path.join(dir, entry.name), relativePath);
			} else if (entry.isFile() && entry.name.slice(-3) === ".js") {
				results.push(relativePath);
			}
		}
	}
	walk(scriptsDir, "");
	return results.sort();
}

function getScriptBundles(scriptsDir) {
	var allFiles = listScriptFiles(scriptsDir);
	var known = Object.create(null);
	for (var i = 0; i < allFiles.length; i++) known[allFiles[i]] = true;

	var editorFiles = Array.from(EDITOR_SCRIPTS);
	var captureFiles = Array.from(CAPTURE_SCRIPTS);
	var assigned = Object.create(null);
	for (i = 0; i < editorFiles.length; i++) {
		if (!known[editorFiles[i]]) throw new Error("Missing editor script: " + editorFiles[i]);
		if (assigned[editorFiles[i]]) throw new Error("Duplicate bundled script: " + editorFiles[i]);
		assigned[editorFiles[i]] = true;
	}
	for (i = 0; i < captureFiles.length; i++) {
		if (!known[captureFiles[i]]) throw new Error("Missing capture script: " + captureFiles[i]);
		if (assigned[captureFiles[i]]) throw new Error("Duplicate bundled script: " + captureFiles[i]);
		assigned[captureFiles[i]] = true;
	}

	var mainFiles = allFiles.filter(function (file) {
		return !assigned[file];
	});

	return [
		{ name: "anondraw.min.js", files: mainFiles },
		{ name: "anondraw-editor.min.js", files: editorFiles },
		{ name: "anondraw-capture.min.js", files: captureFiles }
	];
}

module.exports = {
	EDITOR_SCRIPTS: EDITOR_SCRIPTS,
	CAPTURE_SCRIPTS: CAPTURE_SCRIPTS,
	listScriptFiles: listScriptFiles,
	getScriptBundles: getScriptBundles
};
