"use strict";

const fs = require("fs");
const path = require("path");

// Editor-only styles are loaded with the editor bundle so public pages do not
// download control-panel, pickup/tutorial and plugin-store CSS.
const EDITOR_STYLES = Object.freeze([
	"animationmanager.css",
	"introjs.css",
	"mods.css",
	"paint.css",
	"quicksettings.css",
	"siteplugins.css",
	"spectrum.css"
]);

function listStyleFiles(cssDir) {
	var results = [];
	var entries = fs.readdirSync(cssDir, { withFileTypes: true });
	for (var i = 0; i < entries.length; i++) {
		var entry = entries[i];
		if (entry.isFile() && entry.name.slice(-4) === ".css") results.push(entry.name);
	}
	return results.sort();
}

function getStyleBundles(cssDir) {
	var allFiles = listStyleFiles(cssDir);
	var known = Object.create(null);
	for (var i = 0; i < allFiles.length; i++) known[allFiles[i]] = true;
	var editorFiles = Array.from(EDITOR_STYLES);
	var assigned = Object.create(null);
	for (i = 0; i < editorFiles.length; i++) {
		if (!known[editorFiles[i]]) throw new Error("Missing editor stylesheet: " + editorFiles[i]);
		if (assigned[editorFiles[i]]) throw new Error("Duplicate editor stylesheet: " + editorFiles[i]);
		assigned[editorFiles[i]] = true;
	}
	var mainFiles = allFiles.filter(function (file) {
		return !assigned[file];
	});
	return [
		{ name: "anondraw.min.css", files: mainFiles },
		{ name: "anondraw-editor.min.css", files: editorFiles }
	];
}

module.exports = {
	EDITOR_STYLES: EDITOR_STYLES,
	listStyleFiles: listStyleFiles,
	getStyleBundles: getStyleBundles
};
