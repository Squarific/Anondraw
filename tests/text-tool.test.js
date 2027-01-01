"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const paintPath = path.join(root, "src", "client", "vendor", "paintjs", "Paint.js");

function plain(value) { return JSON.parse(JSON.stringify(value)); }

function createContext() {
	const calls = [];
	const ctx = {
		calls: calls,
		font: "", textAlign: "", textBaseline: "", fillStyle: "", strokeStyle: "", lineWidth: 1, lineJoin: "",
		save: function () { calls.push(["save"]); },
		restore: function () { calls.push(["restore"]); },
		translate: function (x, y) { calls.push(["translate", x, y]); },
		rotate: function (a) { calls.push(["rotate", a]); },
		measureText: function (text) { return { width: String(text).length * 10 }; },
		fillRect: function (x, y, w, h) { calls.push(["fillRect", x, y, w, h]); },
		fillText: function (text, x, y) { calls.push(["fillText", text, x, y, this.textAlign, this.textBaseline]); },
		strokeText: function (text, x, y) { calls.push(["strokeText", text, x, y]); }
	};
	return ctx;
}

function loadPaint() {
	const sandbox = {
		console: console,
		window: { addEventListener: function () {} },
		document: { body: {}, createElement: function () { return { getContext: function () { return createContext(); } }; } },
		requestAnimationFrame: function () { return 1; },
		cancelAnimationFrame: function () {},
		Path2D: function () {},
		tinycolor: function (value) { return { toRgbString: function () { return String(value || "#000"); }, toRgb: function () { return { r: 0, g: 0, b: 0 }; }, setAlpha: function () { return this; }, toHex8: function () { return "ffff0000"; } }; },
		EventDispatcher: { prototype: { apply: function () {} } },
		TiledCanvas: function () {},
		Math: Math, Date: Date, Number: Number, Array: Array, Object: Object, JSON: JSON, isFinite: isFinite, isNaN: isNaN
	};
	vm.createContext(sandbox);
	vm.runInContext(fs.readFileSync(paintPath, "utf8"), sandbox, { filename: paintPath });
	return sandbox.Paint;
}

function makeTextPaint(Paint) {
	const paint = Object.create(Paint.prototype);
	paint.settings = {};
	paint.textRotation = 0;
	paint.textFontFamily = "sans-serif";
	paint.textBold = false;
	paint.textItalic = false;
	paint.textLineHeight = 1.5;
	paint.textAlign = "left";
	paint.textValign = "baseline";
	paint.textEffect = "none";
	paint.events = [];
	paint.dispatchEvent = function (event) { paint.events.push(event); };
	return paint;
}

test("text formatting controls expose line height, align, anchor and effect options", function () {
	const Paint = loadPaint();
	const paint = makeTextPaint(Paint);
	for (const name of ["text-line-height", "text-align", "text-valign", "text-effect"]) {
		paint[name === "text-line-height" ? "textLineHeight" : name === "text-align" ? "textAlign" : name === "text-valign" ? "textValign" : "textEffect"] =
			name === "text-line-height" ? 1.2 : name === "text-align" ? "left" : name === "text-valign" ? "baseline" : "none";
	}
	paint.shapeKind = "rectangle"; paint.shapeMode = "both"; paint.gradientKind = "linear"; paint.gradientStyle = "fade-out"; paint.fillTolerance = 0; paint.fillContiguous = true;
	const controls = Paint.prototype.createControlArray.call(paint);
	const names = controls.map(function (c) { return c.name; });
	for (const name of ["text-line-height", "text-align", "text-valign", "text-effect"]) assert.ok(names.includes(name));
	const align = controls.find(function (c) { return c.name === "text-align"; });
	assert.deepEqual(plain(align.options.map(function (o) { return o.value; })), ["left", "center", "right"]);
	const valign = controls.find(function (c) { return c.name === "text-valign"; });
	assert.deepEqual(plain(valign.options.map(function (o) { return o.value; })), ["baseline", "top", "middle", "bottom"]);
	const effect = controls.find(function (c) { return c.name === "text-effect"; });
	assert.deepEqual(plain(effect.options.map(function (o) { return o.value; })), ["none", "outline", "background"]);
});

test("multiline text layout and rendering honor alignment, anchor, line height, outline and background", function () {
	const Paint = loadPaint();
	const paint = makeTextPaint(Paint);
	assert.equal(paint.normalizeTextContent("one\r\ntwo\rthree"), "one\ntwo\nthree");
	const measure = createContext();
	const drawing = {
		type: "text", text: "hello\nworld!!", x: 100, y: 200, size: 20,
		color: { toRgbString: function () { return "#112233"; } },
		rotation: 0, fontFamily: "sans-serif", bold: false, italic: false,
		lineHeight: 1.5, align: "center", valign: "middle",
		outlineColor: "#ffffff", backgroundColor: "#000000"
	};
	const layout = paint.getTextRenderLayout(measure, drawing, 1);
	assert.equal(layout.lines.length, 2);
	assert.equal(layout.lineHeightPx, 30);
	assert.equal(layout.textAlign, "center");
	assert.equal(layout.textBaseline, "middle");
	assert.ok(Math.abs(layout.localMinX + 35) < 1e-9);
	assert.ok(Math.abs(layout.localMaxX - 35) < 1e-9);
	assert.ok(Math.abs(layout.localMinY + 30) < 1e-9);
	assert.ok(Math.abs(layout.localMaxY - 30) < 1e-9);

	const ctx = createContext();
	paint.drawTextOnContext(ctx, drawing, 1, 100, 200, layout);
	assert.equal(ctx.calls.filter(function (c) { return c[0] === "fillText"; }).length, 2);
	assert.equal(ctx.calls.filter(function (c) { return c[0] === "strokeText"; }).length, 2);
	assert.equal(ctx.calls.filter(function (c) { return c[0] === "fillRect"; }).length, 2);

	const bounds = paint.getTextWorldBounds(drawing);
	assert.ok(bounds.minX < 100 && bounds.maxX > 100);
	assert.ok(bounds.minY < 200 && bounds.maxY > 200);

	assert.equal(paint.setTextLineHeight(180), 1.8);
	assert.equal(paint.setTextAlign("right"), "right");
	assert.equal(paint.setTextValign("top"), "top");
	assert.equal(paint.setTextEffect("outline"), "outline");
	assert.equal(paint.textAlign, "right");
});

test("realtime validation and image server renderer implement multiline text fields", function () {
	const network = fs.readFileSync(path.join(root, "src", "server", "realTime", "scripts", "Network.js"), "utf8");
	const tiled = fs.readFileSync(path.join(root, "src", "server", "imageServer", "scripts", "TiledCanvas.js"), "utf8");
	const docs = fs.readFileSync(path.join(root, "docs", "protocols.md"), "utf8");
	assert.match(network, /drawing\.text = drawing\.text\.replace/);
	assert.match(network, /drawing\.lineHeight < 0\.5/);
	assert.match(network, /drawing\.align !== "center"/);
	assert.match(network, /drawing\.outlineColor/);
	assert.match(tiled, /function getTextLayout/);
	assert.match(tiled, /ctx\.strokeText/);
	assert.match(tiled, /drawing\.backgroundColor/);
	assert.match(docs, /multiline `text`/);
	assert.match(docs, /outlineColor/);
});
