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

// Full application stylesheet order. Keep base.css at its original position
// (the base rules used to live at the top of drawtogether.css).
const MAIN_STYLES = Object.freeze([
	"components.css",
	"base.css",
	"drawtogether.css",
	"feed.css",
	"feedback.css",
	"font-awesome.min.css",
	"fonts.css",
	"gui.css",
	"home.css",
	"icons.css",
	"mainmenu.css",
	"menus.css",
	"profile.css",
	"search.css",
	"seo.css",
	"share.css",
	"ui.css"
]);

// Smaller blocking stylesheet for static marketing/guide/FAQ pages. Their
// relative order matches MAIN_STYLES; app-only CSS (drawtogether, feed, gui,
// menus, profile, search, ...) is loaded when navigating into the live app.
const PUBLIC_STYLES = Object.freeze([
	"components.css",
	"base.css",
	"font-awesome.min.css",
	"fonts.css",
	"home.css",
	"icons.css",
	"mainmenu.css",
	"seo.css",
	"share.css",
	"ui.css"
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

function assertKnownStyles(files, known, label) {
	for (var i = 0; i < files.length; i++) {
		if (!known[files[i]]) throw new Error("Missing " + label + " stylesheet: " + files[i]);
	}
	if (new Set(files).size !== files.length) throw new Error("Duplicate stylesheet in " + label);
}

function getStyleBundles(cssDir) {
	var allFiles = listStyleFiles(cssDir);
	var known = Object.create(null);
	for (var i = 0; i < allFiles.length; i++) known[allFiles[i]] = true;

	assertKnownStyles(EDITOR_STYLES, known, "editor");
	assertKnownStyles(MAIN_STYLES, known, "main");
	assertKnownStyles(PUBLIC_STYLES, known, "public");

	var editorAssigned = Object.create(null);
	for (i = 0; i < EDITOR_STYLES.length; i++) editorAssigned[EDITOR_STYLES[i]] = true;
	var mainAssigned = Object.create(null);
	for (i = 0; i < MAIN_STYLES.length; i++) mainAssigned[MAIN_STYLES[i]] = true;
	for (i = 0; i < EDITOR_STYLES.length; i++) {
		if (mainAssigned[EDITOR_STYLES[i]]) throw new Error("Stylesheet assigned to both main and editor: " + EDITOR_STYLES[i]);
	}
	for (i = 0; i < allFiles.length; i++) {
		if (!mainAssigned[allFiles[i]] && !editorAssigned[allFiles[i]]) {
			throw new Error("Unassigned stylesheet: " + allFiles[i]);
		}
	}
	for (i = 0; i < PUBLIC_STYLES.length; i++) {
		if (!mainAssigned[PUBLIC_STYLES[i]]) {
			throw new Error("Public stylesheet must also be part of the main bundle: " + PUBLIC_STYLES[i]);
		}
	}

	return [
		{ name: "anondraw.min.css", files: Array.from(MAIN_STYLES) },
		{ name: "anondraw-public.min.css", files: Array.from(PUBLIC_STYLES) },
		{ name: "anondraw-editor.min.css", files: Array.from(EDITOR_STYLES) }
	];
}

module.exports = {
	EDITOR_STYLES: EDITOR_STYLES,
	MAIN_STYLES: MAIN_STYLES,
	PUBLIC_STYLES: PUBLIC_STYLES,
	listStyleFiles: listStyleFiles,
	getStyleBundles: getStyleBundles
};
