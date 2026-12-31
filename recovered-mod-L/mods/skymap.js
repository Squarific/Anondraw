AnonMods.registerMod({
	id: "skymap",
	name: "SkyMap Activity Map",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!collab || !paint || !paint.container) return;
		var container = paint.container;

		var STORAGE_KEY = "anondraw.modSkymap.v1";
		var settings = Object.assign({
			showOnline: true,
			showStored: true,
			showFavorites: true,
			showRegions: true,
			maxAgeDays: 7,
			showGrid: true
		}, api.getSetting("skymap", {}));
		var maxAgeDays = Math.max(1, Math.min(90, Number(settings.maxAgeDays) || 7));

		function loadStored() {
			try {
				var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
				return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
			} catch (err) { return {}; }
		}
		var stored = loadStored();
		var saveTimer = null;
		function saveStored() {
			if (saveTimer) return;
			saveTimer = setTimeout(function () {
				saveTimer = null;
				try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stored)); } catch (err) {}
			}, 400);
		}

		function pruneStored() {
			var cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
			var changed = false;
			Object.keys(stored).forEach(function (key) {
				var entry = stored[key];
				if (!entry || typeof entry !== "object" || !isFinite(entry.x) || !isFinite(entry.y) || (entry.time || 0) < cutoff) {
					delete stored[key];
					changed = true;
				}
			});
			if (changed) saveStored();
		}
		pruneStored();

		function validNumber(value) {
			return typeof value === "number" && isFinite(value);
		}

		function hashColor(text, sat, light) {
			var hash = 0;
			text = String(text || "player");
			for (var i = 0; i < text.length; i++) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
			var hue = Math.abs(hash) % 360;
			return "hsl(" + hue + ", " + (sat || 65) + "%, " + (light || 62) + "%)";
		}

		function recordPosition(player, position) {
			if (!player || !position || !validNumber(position[0]) || !validNumber(position[1])) return;
			var key = "u" + (player.userid !== undefined && player.userid !== null ? player.userid : player.id);
			stored[key] = {
				x: Math.round(position[0]),
				y: Math.round(position[1]),
				name: player.name || ("Player " + player.id),
				userid: player.userid,
				rep: player.reputation,
				time: Date.now()
			};
			pruneStored();
			saveStored();
			if (visible) scheduleRender();
		}

		api.wrapMethod(collab, "setPlayerPosition", function (next, thisArg, args) {
			var result = next();
			var id = args[0];
			var position = args[1];
			var players = thisArg.playerList || [];
			for (var i = 0; i < players.length; i++) {
				if (players[i] && players[i].id == id) {
					recordPosition(players[i], position);
					break;
				}
			}
			return result;
		});

		api.addStyle(
			".anonmod-skymap-canvas{position:absolute;inset:0;width:100%;height:100%;z-index:31;cursor:crosshair;display:none;}" +
			".anonmod-skymap-panel{position:absolute;top:.55rem;left:.55rem;z-index:32;display:none;background:rgba(15,25,42,.88);color:#e7f0fb;" +
			"border:1px solid rgba(147,183,219,.45);border-radius:.45em;padding:.5em .65em;font:12px/1.35 'Noto Sans',sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4);max-width:19em;}" +
			".anonmod-skymap-panel strong{display:block;font-size:13px;margin-bottom:.25em;letter-spacing:.02em;}" +
			".anonmod-skymap-panel label{display:inline-flex;align-items:center;gap:3px;margin:2px 7px 2px 0;cursor:pointer;white-space:nowrap;}" +
			".anonmod-skymap-panel .skymap-actions{display:flex;gap:.35em;align-items:center;margin-top:.4em;flex-wrap:wrap;}" +
			".anonmod-skymap-panel button{border:1px solid rgba(147,183,219,.5);background:rgba(69,103,137,.55);color:#fff;border-radius:.3em;padding:.22em .5em;cursor:pointer;font:inherit;}" +
			".anonmod-skymap-panel button:hover{background:rgba(69,103,137,.9);}" +
			".anonmod-skymap-status{font-size:.85em;color:#a9c4df;margin-top:.35em;min-height:1.1em;}" +
			".skymap-button.activated{background:hsl(205,45%,32%) !important;color:#fff !important;}",
			"anonmod-skymap-style"
		);

		var canvas = document.createElement("canvas");
		canvas.className = "anonmod-skymap-canvas";
		canvas.title = "Click a marker to jump there";
		container.appendChild(canvas);
		var ctx = canvas.getContext("2d");

		var panel = document.createElement("div");
		panel.className = "anonmod-skymap-panel";
		container.appendChild(panel);
		var title = document.createElement("strong");
		title.textContent = "SkyMap Activity Map";
		panel.appendChild(title);
		var countLine = document.createElement("div");
		countLine.style.color = "#a9c4df";
		countLine.style.marginBottom = ".3em";
		panel.appendChild(countLine);
		var filters = document.createElement("div");
		panel.appendChild(filters);
		var actions = document.createElement("div");
		actions.className = "skymap-actions";
		panel.appendChild(actions);
		var statusLine = document.createElement("div");
		statusLine.className = "anonmod-skymap-status";
		panel.appendChild(statusLine);

		function addCheckbox(labelText, key, onChange) {
			var label = document.createElement("label");
			var input = document.createElement("input");
			input.type = "checkbox";
			input.checked = !!settings[key];
			input.addEventListener("change", function () {
				settings[key] = input.checked;
				api.setSetting("skymap", settings);
				onChange();
				render();
			});
			label.appendChild(input);
			label.appendChild(document.createTextNode(labelText));
			filters.appendChild(label);
			return input;
		}
		addCheckbox("Online", "showOnline", scheduleRender);
		addCheckbox("Stored", "showStored", scheduleRender);
		addCheckbox("Favorites", "showFavorites", scheduleRender);
		addCheckbox("Regions", "showRegions", scheduleRender);
		addCheckbox("Grid", "showGrid", scheduleRender);

		var clearBtn = document.createElement("button");
		clearBtn.type = "button";
		clearBtn.textContent = "Clear history";
		clearBtn.addEventListener("click", function () {
			if (!confirm("Clear stored player activity history?")) return;
			stored = {};
			saveStored();
			render();
			statusLine.textContent = "Stored activity history cleared.";
		});
		actions.appendChild(clearBtn);

		var points = [];
		var hovered = null;
		var visible = false;
		var renderQueued = false;
		var interval = null;

		function scheduleRender() {
			if (renderQueued) return;
			renderQueued = true;
			requestAnimationFrame(function () {
				renderQueued = false;
				render();
			});
		}

		function collectPoints() {
			var result = [];
			var onlineUserIds = {};
			var onlineSessionIds = {};
			var players = collab.playerList || [];
			players.forEach(function (player) {
				if (!player || !player.lastPosition || !player.lastPosition.pos) return;
				var pos = player.lastPosition.pos;
				if (!validNumber(pos[0]) || !validNumber(pos[1])) return;
				if (player.userid !== undefined && player.userid !== null) onlineUserIds[String(player.userid)] = true;
				onlineSessionIds[String(player.id)] = true;
				var isSelf = !!player.currentPlayer || (collab.account && player.userid === collab.account.id);
				if (!settings.showOnline) return;
				result.push({
					type: isSelf ? "self" : "online",
					x: pos[0],
					y: pos[1],
					name: player.name || ("Player " + player.id),
					rep: player.reputation,
					color: hashColor(player.name, 68, 64),
					label: isSelf ? "You" : "Online"
				});
			});

			if (settings.showStored) {
				var keyById = {};
				players.forEach(function (player) {
					if (player && player.userid !== undefined && player.userid !== null) keyById["u" + player.userid] = true;
				});
				Object.keys(stored).forEach(function (key) {
					if (keyById[key]) return;
					var entry = stored[key];
					if (!entry || !validNumber(entry.x) || !validNumber(entry.y)) return;
					if (entry.userid !== undefined && entry.userid !== null && onlineUserIds[String(entry.userid)]) return;
					result.push({
						type: "stored",
						x: entry.x,
						y: entry.y,
						name: entry.name || key,
						rep: entry.rep,
						time: entry.time,
						color: hashColor(entry.name || key, 25, 76),
						label: "Last seen " + new Date(entry.time || Date.now()).toLocaleString()
					});
				});
			}

			if (settings.showFavorites) {
				(collab.favList || []).forEach(function (fav) {
					if (!fav || !validNumber(fav.x) || !validNumber(fav.y)) return;
					result.push({
						type: "favorite",
						x: fav.x,
						y: fav.y,
						name: fav.name || "Favorite",
						color: "#ffd24a",
						label: "Favorite"
					});
				});
			}

			if (settings.showRegions) {
				(collab.myRegions || []).forEach(function (region) {
					if (!region) return;
					var x = validNumber(region.minX) ? region.minX : region.x;
					var y = validNumber(region.minY) ? region.minY : region.y;
					if (!validNumber(x) || !validNumber(y)) return;
					var w = validNumber(region.maxX) ? region.maxX - x : (region.width || 0);
					var h = validNumber(region.maxY) ? region.maxY - y : (region.height || 0);
					result.push({
						type: "region",
						x: x,
						y: y,
						width: Math.max(0, w),
						height: Math.max(0, h),
						name: region.name || "Protected region",
						color: "#e04f8a",
						label: "Protected region"
					});
				});
			}
			return result;
		}

		function computeBounds(list) {
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			list.forEach(function (point) {
				minX = Math.min(minX, point.x);
				minY = Math.min(minY, point.y);
				maxX = Math.max(maxX, point.x + (point.width || 0));
				maxY = Math.max(maxY, point.y + (point.height || 0));
			});
			if (!isFinite(minX)) {
				minX = -1024; minY = -1024; maxX = 1024; maxY = 1024;
			}
			var spanX = Math.max(1500, maxX - minX);
			var spanY = Math.max(1500, maxY - minY);
			var cx = (minX + maxX) / 2;
			var cy = (minY + maxY) / 2;
			var pad = 1.22;
			return {
				minX: cx - spanX * pad / 2,
				maxX: cx + spanX * pad / 2,
				minY: cy - spanY * pad / 2,
				maxY: cy + spanY * pad / 2
			};
		}

		function resize() {
			canvas.width = Math.max(1, container.clientWidth || 800);
			canvas.height = Math.max(1, container.clientHeight || 600);
			render();
		}

		function project(point, bounds, scale, offsetX, offsetY) {
			return [
				offsetX + (point.x - bounds.minX) * scale,
				offsetY + (point.y - bounds.minY) * scale
			];
		}

		function drawStar(x, y, radius, color) {
			ctx.save();
			ctx.translate(x, y);
			ctx.beginPath();
			for (var i = 0; i < 8; i++) {
				var r = i % 2 === 0 ? radius : radius * 0.45;
				var a = (Math.PI / 4) * i - Math.PI / 2;
				if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
				else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
			}
			ctx.closePath();
			ctx.fillStyle = color;
			ctx.fill();
			ctx.strokeStyle = "rgba(10,18,32,.75)";
			ctx.lineWidth = 1;
			ctx.stroke();
			ctx.restore();
		}

		function render() {
			if (!visible) return;
			canvas.width = Math.max(1, container.clientWidth || 800);
			canvas.height = Math.max(1, container.clientHeight || 600);
			var w = canvas.width, h = canvas.height;
			var gradient = ctx.createLinearGradient(0, 0, 0, h);
			gradient.addColorStop(0, "#050912");
			gradient.addColorStop(0.72, "#0d1a30");
			gradient.addColorStop(1, "#162b4c");
			ctx.fillStyle = gradient;
			ctx.fillRect(0, 0, w, h);

			// Fixed random star field behind the activity markers.
			var seed = 1947;
			function rnd() {
				seed = (seed * 16807) % 2147483647;
				return (seed - 1) / 2147483646;
			}
			for (var s = 0; s < Math.min(520, Math.floor((w * h) / 2200)); s++) {
				var sx = rnd() * w, sy = rnd() * h;
				var alpha = 0.12 + rnd() * 0.48;
				ctx.fillStyle = "rgba(210,228,255," + alpha.toFixed(2) + ")";
				ctx.fillRect(sx, sy, rnd() > 0.9 ? 2 : 1, rnd() > 0.9 ? 2 : 1);
			}

			points = collectPoints();
			var bounds = computeBounds(points);
			var margin = 22;
			var scale = Math.min((w - margin * 2) / (bounds.maxX - bounds.minX), (h - margin * 2) / (bounds.maxY - bounds.minY));
			if (!isFinite(scale) || scale <= 0) scale = 1;
			var mapW = (bounds.maxX - bounds.minX) * scale;
			var mapH = (bounds.maxY - bounds.minY) * scale;
			var offsetX = (w - mapW) / 2;
			var offsetY = (h - mapH) / 2;

			if (settings.showGrid) {
				ctx.save();
				ctx.strokeStyle = "rgba(130,170,220,.12)";
				ctx.lineWidth = 1;
				var stepWorld = 2000;
				while (stepWorld * scale < 55) stepWorld *= 2;
				var gridStartX = Math.floor(bounds.minX / stepWorld) * stepWorld;
				var gridStartY = Math.floor(bounds.minY / stepWorld) * stepWorld;
				for (var gx = gridStartX; gx <= bounds.maxX; gx += stepWorld) {
					var px = offsetX + (gx - bounds.minX) * scale;
					ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
				}
				for (var gy = gridStartY; gy <= bounds.maxY; gy += stepWorld) {
					var py = offsetY + (gy - bounds.minY) * scale;
					ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke();
				}
				ctx.restore();
			}

			// Region footprints first.
			points.forEach(function (point) {
				if (point.type !== "region" || point.width <= 0 || point.height <= 0) return;
				var a = project(point, bounds, scale, offsetX, offsetY);
				ctx.fillStyle = "rgba(224,79,138,.13)";
				ctx.strokeStyle = "rgba(240,124,170,.85)";
				ctx.lineWidth = 1.5;
				ctx.fillRect(a[0], a[1], point.width * scale, point.height * scale);
				ctx.strokeRect(a[0], a[1], point.width * scale, point.height * scale);
			});

			points.forEach(function (point) {
				if (point.type === "region") {
					var rp = project(point, bounds, scale, offsetX, offsetY);
					ctx.fillStyle = point.color;
					ctx.fillRect(rp[0] - 3, rp[1] - 3, 6, 6);
					point.sx = rp[0]; point.sy = rp[1];
					return;
				}
				var screen = project(point, bounds, scale, offsetX, offsetY);
				point.sx = screen[0]; point.sy = screen[1];
				var radius = point.type === "favorite" ? 6 : (point.type === "self" ? 6 : (point.type === "online" ? 5 : 3));
				if (point.type === "favorite") {
					drawStar(screen[0], screen[1], radius, point.color);
				} else if (point.type === "online" || point.type === "self") {
					ctx.beginPath();
					ctx.arc(screen[0], screen[1], radius, 0, Math.PI * 2);
					ctx.fillStyle = point.color;
					ctx.fill();
					ctx.lineWidth = point.type === "self" ? 2.2 : 1.4;
					ctx.strokeStyle = point.type === "self" ? "#8fffd0" : "rgba(255,255,255,.8)";
					ctx.stroke();
					if (point.type === "self") {
						ctx.beginPath();
						ctx.arc(screen[0], screen[1], radius + 4, 0, Math.PI * 2);
						ctx.strokeStyle = "rgba(143,255,208,.45)";
						ctx.lineWidth = 1;
						ctx.stroke();
					}
				} else {
					ctx.beginPath();
					ctx.arc(screen[0], screen[1], radius, 0, Math.PI * 2);
					ctx.fillStyle = point.color || "#b9c8d9";
					ctx.fill();
				}
				if (hovered === point || point.type === "self") {
					ctx.save();
					ctx.strokeStyle = "#ffffff";
					ctx.lineWidth = 1.5;
					ctx.beginPath();
					ctx.arc(screen[0], screen[1], radius + 4, 0, Math.PI * 2);
					ctx.stroke();
					ctx.font = "bold 12px 'Noto Sans', sans-serif";
					var label = point.name + (point.type === "self" ? " (you)" : "");
					var textW = ctx.measureText(label).width;
					var lx = Math.min(w - textW - 14, Math.max(4, screen[0] + radius + 7));
					var ly = Math.min(h - 24, Math.max(4, screen[1] - 10));
					ctx.fillStyle = "rgba(8,16,30,.88)";
					ctx.fillRect(lx - 4, ly - 12, textW + 8, 18);
					ctx.fillStyle = "#ffffff";
					ctx.fillText(label, lx, ly + 1);
					ctx.restore();
				}
			});

			// Origin marker.
			var origin = project({ x: 0, y: 0 }, bounds, scale, offsetX, offsetY);
			if (origin[0] >= 0 && origin[0] <= w && origin[1] >= 0 && origin[1] <= h) {
				ctx.save();
				ctx.strokeStyle = "rgba(255,255,255,.35)";
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.moveTo(origin[0] - 5, origin[1]); ctx.lineTo(origin[0] + 5, origin[1]);
				ctx.moveTo(origin[0], origin[1] - 5); ctx.lineTo(origin[0], origin[1] + 5);
				ctx.stroke();
				ctx.restore();
			}

			var onlineCount = points.filter(function (p) { return p.type === "online" || p.type === "self"; }).length;
			var storedCount = points.filter(function (p) { return p.type === "stored"; }).length;
			var favCount = points.filter(function (p) { return p.type === "favorite"; }).length;
			var regCount = points.filter(function (p) { return p.type === "region"; }).length;
			countLine.textContent = onlineCount + " online · " + storedCount + " last seen · " + favCount + " favorites · " + regCount + " regions";
		}

		function nearestPoint(event) {
			var rect = canvas.getBoundingClientRect();
			var mx = event.clientX - rect.left;
			var my = event.clientY - rect.top;
			var best = null, bestDist = 14;
			points.forEach(function (point) {
				if (point.sx === undefined || point.sy === undefined) return;
				var dx = point.sx - mx, dy = point.sy - my;
				var dist = Math.sqrt(dx * dx + dy * dy);
				if (dist < bestDist) { bestDist = dist; best = point; }
			});
			return best;
		}

		api.on(canvas, "mousemove", function (event) {
			var next = nearestPoint(event);
			if (next !== hovered) {
				hovered = next;
				canvas.style.cursor = next ? "pointer" : "crosshair";
				render();
			}
		});
		api.on(canvas, "mouseleave", function () {
			if (hovered) { hovered = null; render(); }
		});
		api.on(canvas, "click", function (event) {
			var point = nearestPoint(event);
			if (!point) return;
			if (typeof collab.handleGotoAndCenter === "function") {
				collab.handleGotoAndCenter(Math.round(point.x), Math.round(point.y));
				statusLine.textContent = "Jumped to " + point.name + " at " + Math.round(point.x) + ", " + Math.round(point.y) + ".";
			}
		});
		api.on(window, "resize", scheduleRender);
		api.on(document, "keydown", function (event) {
			if (event.key === "Escape" && visible) setVisible(false);
		});

		function setVisible(value) {
			visible = !!value;
			canvas.style.display = visible ? "block" : "none";
			panel.style.display = visible ? "block" : "none";
			if (button) button.classList.toggle("activated", visible);
			if (visible) {
				pruneStored();
				render();
				statusLine.textContent = "Click a marker to jump to its location.";
				if (!interval) interval = setInterval(function () { if (visible) render(); }, 1500);
			} else if (interval) {
				clearInterval(interval);
				interval = null;
			}
		}

		var button = api.addToolbarButton({
			id: "skymap-button",
			className: "skymap-button",
			label: "SkyMap",
			title: "Toggle SkyMap activity map (players, favorites, regions)",
			onClick: function () { setVisible(!visible); }
		});

		var service = {
			refresh: function () { pruneStored(); render(); },
			getPoints: function () { return collectPoints(); },
			setVisible: setVisible,
			isVisible: function () { return visible; },
			clearHistory: function () { stored = {}; saveStored(); render(); }
		};
		window.AnonModSkyMap = service;
		api.onUnload(function () {
			if (interval) clearInterval(interval);
			if (saveTimer) clearTimeout(saveTimer);
			if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
			if (panel.parentNode) panel.parentNode.removeChild(panel);
			if (window.AnonModSkyMap === service) delete window.AnonModSkyMap;
		});
	}
});
