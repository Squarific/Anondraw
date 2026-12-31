AnonMods.registerMod({
	id: "profile-tools",
	name: "Profile Tools",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		if (!collab) return;

		api.addStyle(
			".profile-tools-window .profile-head{display:flex;gap:.8em;align-items:center;}" +
			".profile-tools-window .profile-avatar{width:5em;height:5em;object-fit:cover;border-radius:.4em;border:2px solid #2c4257;background:#fff;}" +
			".profile-tools-window .profile-name{font-weight:700;font-size:1.15em;color:#233445;}" +
			".profile-tools-window .profile-meta{font-size:.82em;color:#667585;margin-top:.2em;}" +
			".profile-tools-window .profile-bio{white-space:pre-wrap;line-height:1.4;margin-top:.7em;background:#fff;border:1px solid #d3dde5;border-radius:.35em;padding:.6em .75em;word-break:break-word;}" +
			".profile-tools-window .profile-actions{display:flex;gap:.35em;flex-wrap:wrap;margin-top:.6em;}" +
			".profile-tools-window .profile-action-button{border:1px solid #b8c6d3;background:#fff;color:#34516d;border-radius:.3em;padding:.3em .55em;cursor:pointer;font:inherit;font-size:.85em;}" +
			".profile-tools-window .profile-action-button:hover{background:#eaf1f7;}",
			"anonmod-profile-tools-style"
		);

		function linkify(text, container) {
			var parts = String(text || "").split(/(\s+)/);
			parts.forEach(function (part) {
				if (/^https?:\/\//i.test(part)) {
					var a = document.createElement("a");
					a.href = part; a.target = "_blank"; a.rel = "noopener noreferrer";
					a.textContent = part;
					container.appendChild(a);
				} else if (/^-?\d+\s*,\s*-?\d+$/.test(part)) {
					var m = /^(-?\d+)\s*,\s*(-?\d+)$/.exec(part);
					var link = document.createElement("a");
					link.href = "javascript:void(0)";
					link.textContent = part;
					link.addEventListener("click", function () {
						if (typeof collab.handleGotoAndCenter === "function") collab.handleGotoAndCenter(Number(m[1]), Number(m[2]));
					});
					container.appendChild(link);
				} else {
					container.appendChild(document.createTextNode(part));
				}
			});
		}

		function sendAction(verb, targetName) {
			var text = "/me " + verb + " " + targetName;
			if (typeof collab.sendMessage === "function") collab.sendMessage(text);
			else if (collab.chat && typeof collab.chat.onMessage === "function") collab.chat.onMessage(text);
		}

		function openProfileWindow(userid, fallbackName) {
			var windowDom = api.gui.createWindow({ title: "Profile: " + (fallbackName || userid), close: true });
			windowDom.classList.add("plugin-store-window");
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store profile-tools-window";
			var loading = document.createElement("div");
			loading.textContent = "Loading profile...";
			content.appendChild(loading);
			if (!collab.account || typeof collab.account.getProfileData !== "function") {
				loading.textContent = "Profile API unavailable.";
				return;
			}
			collab.account.getProfileData(userid, function (err, data) {
				content.removeChild(loading);
				if (err || !data || data.error || !data.profile) {
					content.appendChild(document.createTextNode("Could not load profile: " + (err && err.message ? err.message : (data && data.error) || "unknown error")));
					return;
				}
				var profile = data.profile;
				var head = document.createElement("div");
				head.className = "profile-head";
				var img = document.createElement("img");
				img.className = "profile-avatar";
				img.alt = profile.last_username || "";
				img.src = profile.profileImage && typeof window.anondraw.getUserImageUrl === "function"
					? window.anondraw.getUserImageUrl(profile.profileImage)
					: (profile.profileImage ? "userimages/" + profile.profileImage + ".png" : "images/profile/profile.png");
				img.onerror = function () { img.src = "images/profile/profile.png"; };
				head.appendChild(img);
				var meta = document.createElement("div");
				meta.appendChild(document.createElement("div")).className = "profile-name";
				meta.firstChild.textContent = profile.last_username || fallbackName || ("User " + userid);
				var sub = document.createElement("div");
				sub.className = "profile-meta";
				sub.textContent = "ID " + userid + (profile.registered ? " · member since " + new Date(profile.registered).toLocaleDateString() : "");
				meta.appendChild(sub);
				head.appendChild(meta);
				content.appendChild(head);

				var bio = document.createElement("div");
				bio.className = "profile-bio";
				if (profile.bio) linkify(profile.bio, bio); else bio.textContent = "No bio.";
				content.appendChild(bio);

				var actions = document.createElement("div");
				actions.className = "profile-actions";
				function act(label, fn) {
					var b = document.createElement("button");
					b.type = "button"; b.className = "profile-action-button"; b.textContent = label;
					b.addEventListener("click", fn);
					actions.appendChild(b);
				}
				act("Copy ID", function () {
					if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(userid)).catch(function () {});
				});
				[["Bye", "says bye to"], ["Clap", "claps at"], ["Hi", "greets"], ["Hug", "hugs "], ["Lol", "laughs at"], ["Slap", "slaps "]].forEach(function (entry) {
					act(entry[0], function () { sendAction(entry[1], profile.last_username || fallbackName || "someone"); });
				});
				content.appendChild(actions);
			});
		}

		api.wrapMethod(collab, "createPlayerDom", function (next, thisArg, args) {
			var dom = next();
			var player = args[0];
			if (!dom || !player || !player.userid) return dom;
			var button = document.createElement("span");
			button.className = "drawtogether-player-button fa fa-user";
			button.title = "View profile card";
			button.textContent = "👤";
			button.style.cursor = "pointer";
			button.addEventListener("click", function (event) {
				event.stopPropagation();
				openProfileWindow(player.userid, player.name);
			});
			var nameEl = dom.querySelector(".drawtogether-player-name");
			if (nameEl) dom.insertBefore(button, nameEl);
			else dom.appendChild(button);
			return dom;
		});

		api.addToolbarButton({
			id: "profile-tools-button",
			label: "Profile",
			title: "Open your profile card",
			onClick: function () {
				var id = collab.account && collab.account.id;
				if (!id) {
					if (collab.chat) collab.chat.addMessage("Profile", "Log in to view your full profile card.");
					return;
				}
				openProfileWindow(id, collab.controls && collab.controls.byName && collab.controls.byName.name ? collab.controls.byName.name.input.value : "Me");
			}
		});
	}
});
