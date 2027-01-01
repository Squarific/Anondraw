var ShareLinks = {
	SITE_URL: "https://www.anondraw.com",

	absoluteUrl: function (path) {
		path = String(path || "/");
		if (/^https?:\/\//i.test(path)) return path;
		if (path.charAt(0) !== "/") path = "/" + path;
		return this.SITE_URL + path;
	},

	roomUrl: function (room) {
		return this.SITE_URL + "/invite/" + encodeURIComponent(String(room || "main"));
	},

	profileUrl: function (userId) {
		return this.SITE_URL + "/profile/" + encodeURIComponent(String(userId));
	},

	discordMarkdown: function (text, url) {
		var label = String(text || "Draw online with AnonDraw on an infinite multiplayer canvas")
			.replace(/\s+/g, " ")
			.trim()
			.replace(/[\[\]]/g, "");
		if (label.length > 180) label = label.slice(0, 177).replace(/\s+\S*$/, "") + "...";
		return "[" + label + "](" + this.absoluteUrl(url) + ")";
	},

	build: function (url, text) {
		url = this.absoluteUrl(url);
		text = String(text || "Draw online with AnonDraw on an infinite multiplayer canvas");
		var encodedUrl = encodeURIComponent(url);
		var encodedText = encodeURIComponent(text);
		return [{
			id: "x",
			label: "Share on X",
			shortLabel: "X",
			href: "https://twitter.com/intent/tweet?text=" + encodedText + "&url=" + encodedUrl
		}, {
			id: "reddit",
			label: "Share on Reddit",
			shortLabel: "Reddit",
			href: "https://www.reddit.com/submit?title=" + encodedText + "&url=" + encodedUrl
		}, {
			id: "facebook",
			label: "Share on Facebook",
			shortLabel: "Facebook",
			href: "https://www.facebook.com/sharer/sharer.php?u=" + encodedUrl
		}, {
			id: "whatsapp",
			label: "Share on WhatsApp",
			shortLabel: "WhatsApp",
			href: "https://wa.me/?text=" + encodeURIComponent(text + " " + url)
		}, {
			id: "discord",
			label: "Share on Discord",
			shortLabel: "Discord",
			href: "https://discord.com/channels/@me",
			copyText: function () {
				return ShareLinks.discordMarkdown(text, url);
			}
		}];
	},

	copyText: function (text, callback) {
		callback = typeof callback === "function" ? callback : function () {};
		if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
			navigator.clipboard.writeText(text).then(function () {
				callback(null);
			}).catch(function () {
				ShareLinks.copyTextFallback(text, callback);
			});
			return;
		}
		this.copyTextFallback(text, callback);
	},

	copyTextFallback: function (text, callback) {
		try {
			if (typeof document === "undefined" || typeof document.createElement !== "function") {
				callback("Clipboard not available.");
				return;
			}
			var textarea = document.createElement("textarea");
			textarea.value = text;
			textarea.setAttribute("readonly", "readonly");
			textarea.style.position = "fixed";
			textarea.style.left = "-9999px";
			document.body.appendChild(textarea);
			textarea.select();
			var ok = typeof document.execCommand === "function" && document.execCommand("copy");
			document.body.removeChild(textarea);
			callback(ok ? null : "Copy failed.");
		} catch (e) {
			callback("Copy failed.");
		}
	},

	createRow: function (options) {
		options = options || {};
		var url = options.url || (typeof location !== "undefined" ? location.href : this.SITE_URL + "/");
		var text = options.text || "";
		var row = document.createElement("div");
		row.className = "share-row" + (options.className ? " " + options.className : "");

		var label = row.appendChild(document.createElement("span"));
		label.className = "share-label";
		label.textContent = options.label || "Share:";

		var list = row.appendChild(document.createElement("div"));
		list.className = "share-links";

		var shareEvent = options.shareEvent || "link";
		function trackShare() {
			if (typeof ga === "function") ga("send", "event", "share", shareEvent);
			else if (typeof Analytics !== "undefined" && Analytics && typeof Analytics.trackEvent === "function") Analytics.trackEvent("share", shareEvent);
		}

		var entries = this.build(url, text);
		for (var k = 0; k < entries.length; k++) {
			var entry = entries[k];
			var link = list.appendChild(document.createElement("a"));
			link.className = "share-link share-link-" + entry.id;
			link.href = entry.href;
			link.target = "_blank";
			link.rel = "noopener noreferrer";
			link.setAttribute("aria-label", entry.label);
			link.textContent = entry.shortLabel || entry.label;
			link.addEventListener("click", trackShare);
			if (typeof entry.copyText === "function") {
				link.title = "Opens Discord and copies a Discord-formatted link";
				link.addEventListener("click", function (entry) {
					ShareLinks.copyText(entry.copyText(), function () {});
				}.bind(null, entry));
			}
		}

		var button = list.appendChild(document.createElement("button"));
		button.type = "button";
		button.className = "share-link share-copy-button";
		button.setAttribute("aria-label", "Copy link");
		button.textContent = "Copy link";
		button.addEventListener("click", function () {
			trackShare();
			ShareLinks.copyText(url, function (err) {
				button.textContent = err ? "Copy failed" : "Copied!";
				if (typeof setTimeout === "function") {
					setTimeout(function () {
						button.textContent = "Copy link";
					}, 2000);
				}
			});
		});

		return row;
	}
};
