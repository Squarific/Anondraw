AnonMods.registerMod({
	id: "chat-links-embeds",
	name: "Chat Links & Embeds",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat || typeof chat.createUrl !== "function") return;

		api.addStyle(
			".chat-embed-window iframe{width:min(520px, 78vw);height:320px;border:0;border-radius:.25em;display:block;background:#000;}" +
			".chat-embed-window .chat-embed-link{font-size:.8em;color:#456789;margin-top:.4em;display:block;}",
			"anonmod-chat-links-embeds-style"
		);

		function normalizeUrl(url) {
			return url.indexOf("://") === -1 ? "https://" + url : url;
		}

		function getEmbedInfo(rawUrl) {
			var url = normalizeUrl(rawUrl);
			try {
				var parsed = new URL(url);
				var host = parsed.hostname.replace(/^www\./, "");
				if (host === "youtu.be") {
					var id = parsed.pathname.slice(1);
					if (id) return { kind: "YouTube", embed: "https://www.youtube.com/embed/" + id };
				}
				if (host === "youtube.com" || host === "m.youtube.com") {
					var video = parsed.searchParams.get("v");
					if (video) return { kind: "YouTube", embed: "https://www.youtube.com/embed/" + video };
					var list = parsed.searchParams.get("list");
					if (list) return { kind: "YouTube playlist", embed: "https://www.youtube.com/embed/videoseries?list=" + encodeURIComponent(list) };
				}
				if (host === "open.spotify.com") {
					var path = parsed.pathname.replace(/^\//, "");
					if (path) return { kind: "Spotify", embed: "https://open.spotify.com/embed/" + path };
				}
				if (host === "spotify.com") {
					var m = /(track|album|playlist|artist|episode|show)[/:]([A-Za-z0-9]+)/.exec(parsed.pathname + parsed.search);
					if (m) return { kind: "Spotify", embed: "https://open.spotify.com/embed/" + m[1] + "/" + m[2] };
				}
			} catch (err) {}
			return null;
		}

		function openEmbed(rawUrl, info) {
			var windowDom = api.gui.createWindow({ title: info.kind + " Player", close: true });
			windowDom.classList.add("plugin-store-window");
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store chat-embed-window";
			var iframe = document.createElement("iframe");
			iframe.src = info.embed;
			iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
			iframe.allowFullscreen = true;
			iframe.title = info.kind + " embed";
			content.appendChild(iframe);
			var link = document.createElement("a");
			link.className = "chat-embed-link";
			link.href = normalizeUrl(rawUrl);
			link.target = "_blank";
			link.textContent = "Open externally";
			content.appendChild(link);
		}

		api.wrapMethod(chat, "createUrl", function (next, thisArg, args) {
			var rawUrl = args[0];
			var info = getEmbedInfo(rawUrl);
			var anchor = next();
			if (!info) return anchor;
			anchor.title = "Click to open " + info.kind + " embed (right-click to open externally)";
			anchor.addEventListener("click", function (event) {
				event.preventDefault();
				openEmbed(rawUrl, info);
			});
			return anchor;
		});
	}
});
