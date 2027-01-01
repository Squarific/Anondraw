// Responsive hero and feature image markup shared by the client-rendered
// home page, the prerendered home shell and the LCP image preload.
var ResponsiveImages = {
	HERO: {
		src: "images/header.png",
		base: "images/header",
		alt: "A collage of colourful drawings created by the Anondraw community",
		width: 3000,
		height: 500,
		widths: [480, 720, 960, 1200, 1600, 2000],
		sizes: "(max-width: 750px) calc(100vw - 2rem), (max-width: 1230px) calc(100vw - 3rem), 1120px"
	},
	FEATURES: {
		widths: [256, 384, 512],
		sizes: "(max-width: 900px) calc(100vw - 3rem), 330px",
		width: 512,
		height: 512
	},

	buildSrcset: function buildSrcset (base, widths, format) {
		var items = [];
		for (var i = 0; i < widths.length; i++) {
			items.push(base + "-" + widths[i] + "." + format + " " + widths[i] + "w");
		}
		return items.join(", ");
	},

	featureConfig: function featureConfig (feature) {
		var src = feature && feature.image ? String(feature.image) : "";
		return {
			src: src,
			base: src.replace(/\.png$/i, ""),
			alt: feature && feature.alt ? String(feature.alt) : "",
			width: this.FEATURES.width,
			height: this.FEATURES.height,
			widths: this.FEATURES.widths,
			sizes: this.FEATURES.sizes
		};
	},

	appendPicture: function appendPicture (doc, parent, config, loading, fetchPriority) {
		var picture = doc.createElement("picture");
		var formats = [
			{ ext: "avif", type: "image/avif" },
			{ ext: "webp", type: "image/webp" }
		];
		for (var i = 0; i < formats.length; i++) {
			var source = doc.createElement("source");
			source.setAttribute("type", formats[i].type);
			source.setAttribute("srcset", this.buildSrcset(config.base, config.widths, formats[i].ext));
			source.setAttribute("sizes", config.sizes);
			picture.appendChild(source);
		}
		var img = doc.createElement("img");
		img.setAttribute("src", config.src);
		img.setAttribute("alt", config.alt);
		img.setAttribute("width", String(config.width));
		img.setAttribute("height", String(config.height));
		img.setAttribute("decoding", "async");
		if (loading) img.setAttribute("loading", loading);
		if (fetchPriority) img.setAttribute("fetchpriority", fetchPriority);
		picture.appendChild(img);
		parent.appendChild(picture);
		return picture;
	},

	appendHero: function appendHero (doc, parent) {
		return this.appendPicture(doc, parent, this.HERO, "eager", "high");
	},

	appendFeature: function appendFeature (doc, parent, feature) {
		return this.appendPicture(doc, parent, this.featureConfig(feature), "lazy", "");
	},

	renderPictureHtml: function renderPictureHtml (config, loading, fetchPriority) {
		var escape = function (value) {
			return String(value === undefined || value === null ? "" : value)
				.replace(/&/g, "&amp;")
				.replace(/</g, "&lt;")
				.replace(/>/g, "&gt;")
				.replace(/"/g, "&quot;")
				.replace(/'/g, "&#39;");
		};
		var formats = [
			{ ext: "avif", type: "image/avif" },
			{ ext: "webp", type: "image/webp" }
		];
		var html = ["<picture>"];
		for (var i = 0; i < formats.length; i++) {
			html.push('<source type="' + formats[i].type + '" srcset="' + escape(this.buildSrcset(config.base, config.widths, formats[i].ext)) + '" sizes="' + escape(config.sizes) + '">');
		}
		html.push('<img src="' + escape(config.src) + '" alt="' + escape(config.alt) + '" width="' + config.width + '" height="' + config.height + '" decoding="async"');
		if (loading) html.push(' loading="' + loading + '"');
		if (fetchPriority) html.push(' fetchpriority="' + fetchPriority + '"');
		html.push(">");
		html.push("</picture>");
		return html.join("");
	},

	renderHeroHtml: function renderHeroHtml () {
		return this.renderPictureHtml(this.HERO, "eager", "high");
	},

	renderFeatureHtml: function renderFeatureHtml (feature) {
		return this.renderPictureHtml(this.featureConfig(feature), "lazy", "");
	},

	renderHomePreload: function renderHomePreload () {
		var hero = this.HERO;
		return '<link rel="preload" as="image" type="image/avif" href="' + hero.base + '-1200.avif" imagesrcset="' + this.buildSrcset(hero.base, hero.widths, "avif") + '" imagesizes="' + hero.sizes + '" fetchpriority="high">';
	}
};
