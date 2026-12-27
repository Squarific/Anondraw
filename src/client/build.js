const _ = require("lodash");
const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");
const minify = require("@node-minify/core");
const uglifyES = require("@node-minify/uglify-es");
const cleanCSS = require("@node-minify/clean-css");
const mustache = require("mustache");
const environment = require("./environment.js")
// const chokidar = require('chokidar');

function readCommit () {
	if (process.env.ANONDRAW_COMMIT) return String(process.env.ANONDRAW_COMMIT).trim();
	try {
		return childProcess.execFileSync("git", ["rev-parse", "--short", "HEAD"], {
			cwd: path.resolve(__dirname, "../.."),
			stdio: ["ignore", "pipe", "ignore"]
		}).toString().trim();
	} catch (e) {
		return "";
	}
}

function createBuildInfo () {
	const commit = readCommit();
	const builtAt = new Date();
	const version = (commit || "dev") + "-" + builtAt.getTime().toString(36);
	const buildInfo = {
		version: version,
		commit: commit,
		builtAt: builtAt.toISOString()
	};
	buildInfo.json = JSON.stringify(buildInfo).replace(/</g, "\\u003c");
	return buildInfo;
}

var imagefolder = './dist/images/emotes';

let emojiList = [];

var emojifiles = fs.readdirSync(imagefolder);

emojifiles.forEach(function (filename) {
	var filePath = path.join(imagefolder, filename);
	var stats = fs.statSync(filePath);
	if (stats.isFile()) {
		emojiList.push({ "name": filename.slice(0, -4), "path": 'images/emotes/' + filename });
		//console.log('Name:', filename.slice(0, -4), 'directory:', 'images/emotes/' + filename);
	}
});
if (emojiList.length > 0)
	emojiList[emojiList.length - 1].last = 1;

console.log("Read emojis");

let baseConfig = _.merge(
	require("./info.json"),
	require(environment.config),
	{
		"emojiList": emojiList,
		"emojiName": function () {
			return this.name;
		},
		"emojiPath": function () {
			return this.path;
		}
	}
);

// Rebuild the Paint.js bundle from the upstream submodule in vendor/paintjs.
// Editing the generated Paint.min.js by hand is never required.
function buildVendoredPaint () {
	var vendorDir = path.join(__dirname, "vendor", "paintjs");
	var paintSource = path.join(vendorDir, "Paint.js");
	if (!fs.existsSync(paintSource)) {
		throw new Error("Missing Paint.js submodule at " + vendorDir + ". Run git submodule update --init --recursive first.");
	}
	var dependsOrder = [
		"Controls.js",
		"GradientCreator.js",
		"intro.js",
		"quicksettings.js",
		"spectrum.js",
		"TiledCanvas.js"
	];
	var output = "";
	for (var k = 0; k < dependsOrder.length; k++) {
		var dependsPath = path.join(vendorDir, "depends", dependsOrder[k]);
		if (!fs.existsSync(dependsPath)) {
			throw new Error("Missing vendored Paint.js dependency: " + dependsPath);
		}
		output += fs.readFileSync(dependsPath, { encoding: "utf8" });
	}
	output += fs.readFileSync(paintSource, { encoding: "utf8" });
	output = output.replace(/\s+$/, "") + "\n";
	var bundlePath = path.join(__dirname, "src", "scripts", "libraries", "Paint.min.js");
	fs.writeFileSync(bundlePath, output, { encoding: "utf8" });
	console.log("Generated Paint.min.js from Paint.js submodule source.");
}

var lastBuild = Date.now();
var building = 0;
if (process.argv[2] == "repeat") {
	setInterval(function () {
		if (Date.now() - lastBuild > 2000) {
			build();
		}
	}, 10000);

}

build();

function build() {
	lastBuild = Date.now();
	if (building !== 0) return console.log("ALREADY BUILDING", building);
	buildVendoredPaint();

	console.log("=== Starting a build ===");
	building = 3;

	const buildInfo = createBuildInfo();
	const config = _.merge({}, baseConfig, {
		version: buildInfo.version,
		buildInfo: buildInfo,
		buildJson: buildInfo.json
	});
	console.log("Build version:", buildInfo.version, buildInfo.commit ? "(commit " + buildInfo.commit + ")" : "(no git commit available)");

	minify({
		compressor: uglifyES,
		input: "src/scripts/**/*.js",
		output: "dist/anondraw.min.js",
		options: {
			warnings: true, // pass true to display compressor warnings.
			mangle: true, // pass false to skip mangling names.
			compress: true // pass false to skip compressing entirely. Pass an object to specify custom compressor options.
		},
		callback: function (err, min) {
			if (err) {
				console.log("[ERROR] Rebuilding scripts failed", err);
				return;
			}
			console.log("Scripts rebuilt.");
			building--;
		}
	});

	console.log("Submitted script rebuilding job");

	minify({
		compressor: cleanCSS,
		input: "src/css/*.css",
		output: "dist/anondraw.min.css",
		callback: function (err, min) {
			if (err) {
				console.log("[ERROR] Rebuilding styles failed", err);
				return;
			}
			console.log("Styles rebuilt.");
			building--;
		}
	});

	console.log("Submitted style rebuilding job");

	fs.readdir("src", function (err, files) {
		if (err) {
			console.log("[ERROR] Reading directory", err)
			return
		}

		for (let i = 0; i < files.length; i++) {
			let file = path.join("src", files[i]);
			if (fs.statSync(file).isFile()) {
				let content = fs.readFileSync(file, { encoding: "utf8" });
				fs.writeFileSync(
					path.join("dist", files[i]),
					mustache.render(content, config));
			}
		}

		console.log("Templates rebuilt.");
		building--;
	});

	console.log("Submitted templates rebuilding job");
}
