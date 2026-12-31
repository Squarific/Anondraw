AnonMods.registerMod({
	id: "player-pip",
	name: "Player PiP Viewport",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!collab || !paint || !paint.container) return;
		var container = paint.container;

		var settings = Object.assign({
			visible: false,
			pinned: false,
			targetId: null,
			targetName: "",
			size: 184,
			span: 1024,
			opacity: 0.94
		}, api.getSetting("playerpip", {}));
		settings.size = Math.max(120, Math.min(360, Number(settings.size) || 184));
		settings.span = Math.max(384, Math.min(4096, Number(settings.span) || 1024));
		settings.opacity = Math.max(0.35, Math.min(1, Number(settings.opacity) || 0.94));

		var lastAuto = null;
		var renderCenter = null;
		var requested = {};
		var renderQueued = false;
		var optionsSignature = "";
		var panel = null;
		var canvas = null;
		var ctx = null;
		var nameEl = null;
		var coordsEl = null;
		var pinBtn = null;
		var selectEl = null;
		var statusEl = null;
		var timer = null;
		var existingWindow = null;

		function isSelf(player) {
			if (!player) return false;
			if (player.currentPlayer) return true;
			return !!(collab.account && player.userid !== undefined && player.userid === collab.account.id);
		}

		function playerPosition(player) {
			if (!player || !player.lastPosition || !player.lastPosition.pos) return null;
			var pos = player.lastPosition.pos;
			if (typeof pos[0] !== "number" || typeof pos[1] !== "number" || !isFinite(pos[0]) || !isFinite(pos[1])) return null;
			return pos;
		}

		function candidatePlayers() {
			return (collab.playerList || []).filter(function (player) {
				return player && !isSelf(player) && !!playerPosition(player);
			});
		}

		function findPinnedPlayer() {
			var players = collab.playerList || [];
			if (settings.targetId !== null && settings.targetId !== undefined) {
				for (var i = 0; i < players.length; i++) {
					if (players[i] && String(players[i].id) === String(settings.targetId)) return players[i];
				}
			}
			if (settings.targetName) {
				for (var j = 0; j < players.length; j++) {
					if (players[j] && players[j].name === settings.targetName) return players[j];
				}
			}
			return null;
		}

		function activeTarget() {
			if (settings.pinned) {
				var pinned = findPinnedPlayer();
				if (pinned && playerPosition(pinned)) return pinned;
			}
			if (lastAuto && lastAuto.id !== null) {
				var players = collab.playerList || [];
				for (var i = 0; i < players.length; i++) {
					if (players[i] && String(players[i].id) === String(lastAuto.id) && playerPosition(players[i])) return players[i];
				}
			}
			var candidates = candidatePlayers();
			return candidates.length ? candidates[0] : null;
		}

		function save() {
			api.setSetting("playerpip", settings);
		}

		api.addStyle(
			".anonmod-pip-panel{position:absolute;left:.7rem;bottom:.7rem;z-index:34;color:#eaf3ff;background:rgba(12,22,38,.94);" +
			"border:1px solid rgba(147,183,219,.5);border-radius:.5em;box-shadow:0 6px 20px rgba(0,0,0,.45);overflow:hidden;" +
			"font:12px/1.3 'Noto Sans',sans-serif;user-select:none;}" +
			".anonmod-pip-panel .pip-header{display:flex;align-items:center;gap:.3em;padding:.3em .45em;background:rgba(69,103,137,.55);}" +
			".anonmod-pip-panel .pip-name{flex:1;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
			".anonmod-pip-panel .pip-coords{font-size:.82em;color:#b9d1ea;white-space:nowrap;}" +
			".anonmod-pip-panel .pip-icon-button{border:1px solid rgba(180,208,235,.45);background:rgba(20,35,55,.55);color:#fff;border-radius:.3em;" +
			"padding:.15em .35em;cursor:pointer;font:inherit;line-height:1.1;}" +
			".anonmod-pip-panel .pip-icon-button:hover{background:rgba(69,103,137,.9);}" +
			".anonmod-pip-panel .pip-icon-button.active{background:#c7951b;border-color:#f0d27a;color:#1b1402;}" +
			".anonmod-pip-panel .pip-canvas{display:block;background:#0a1220;cursor:pointer;}" +
			".anonmod-pip-panel .pip-footer{display:flex;align-items:center;gap:.35em;padding:.3em .4em;background:rgba(22,40,64,.88);}" +
			".anonmod-pip-panel select{flex:1;min-width:0;font:inherit;font-size:.88em;background:#13233a;color:#eaf3ff;border:1px solid rgba(147,183,219,.4);" +
			"border-radius:.3em;padding:.18em .25em;}" +
			".anonmod-pip-panel .pip-status{font-size:.8em;color:#a8c4df;padding:0 .45em .3em;min-height:1em;}" +
			".player-pip-button.activated{background:hsl(205,45%,32%) !important;color:#fff !important;}" +
			".player-pip-window .pip-row{display:flex;align-items:center;justify-content:space-between;gap:.6em;margin-top:.55em;font-size:.88em;}" +
			".player-pip-window input[type=range]{flex:1;max-width:10em;}",
			"anonmod-player-pip-style"
		);

		function buildPanel() {
			panel = document.createElement("div");
			panel.className = "anonmod-pip-panel";
			panel.style.display = settings.visible ? "block" : "none";
			panel.style.opacity = String(settings.opacity);

			var header = document.createElement("div");
			header.className = "pip-header";
			panel.appendChild(header);

			nameEl = document.createElement("span");
			nameEl.className = "pip-name";
			nameEl.textContent = "Player PiP";
			header.appendChild(nameEl);

			coordsEl = document.createElement("span");
			coordsEl.className = "pip-coords";
			header.appendChild(coordsEl);

			pinBtn = document.createElement("button");
			pinBtn.type = "button";
			pinBtn.className = "pip-icon-button" + (settings.pinned ? " active" : "");
			pinBtn.textContent = settings.pinned ? "PIN" : "AUTO";
			pinBtn.title = "Toggle pinning to the selected player";
			pinBtn.addEventListener("click", function (event) {
				event.stopPropagation();
				settings.pinned = !settings.pinned;
				if (settings.pinned) {
					var target = activeTarget();
					if (target) {
						settings.targetId = target.id;
						settings.targetName = target.name;
					}
				}
				pinBtn.classList.toggle("active", settings.pinned);
				pinBtn.textContent = settings.pinned ? "PIN" : "AUTO";
				save();
				scheduleRender();
			});
			header.appendChild(pinBtn);

			var jumpBtn = document.createElement("button");
			jumpBtn.type = "button";
			jumpBtn.className = "pip-icon-button";
			jumpBtn.textContent = "GO";
			jumpBtn.title = "Move the main view to the selected player";
			jumpBtn.addEventListener("click", function (event) {
				event.stopPropagation();
				jumpToTarget();
			});
			header.appendChild(jumpBtn);

			var closeBtn = document.createElement("button");
			closeBtn.type = "button";
			closeBtn.className = "pip-icon-button";
			closeBtn.textContent = "×";
			closeBtn.title = "Hide Player PiP";
			closeBtn.addEventListener("click", function (event) {
				event.stopPropagation();
				setVisible(false);
			});
			header.appendChild(closeBtn);

			canvas = document.createElement("canvas");
			canvas.className = "pip-canvas";
			canvas.title = "Click to go to this player's position";
			canvas.addEventListener("click", jumpToTarget);
			panel.appendChild(canvas);
			ctx = canvas.getContext("2d");

			var footer = document.createElement("div");
			footer.className = "pip-footer";
			panel.appendChild(footer);
			selectEl = document.createElement("select");
			selectEl.title = "Choose a player to preview";
			selectEl.addEventListener("change", function () {
				settings.targetId = selectEl.value || null;
				var players = collab.playerList || [];
				settings.targetName = "";
				for (var i = 0; i < players.length; i++) {
					if (players[i] && String(players[i].id) === String(settings.targetId)) {
						settings.targetName = players[i].name || "";
						break;
					}
				}
				if (settings.targetId) settings.pinned = true;
				if (pinBtn) {
					pinBtn.classList.toggle("active", settings.pinned);
					pinBtn.textContent = settings.pinned ? "PIN" : "AUTO";
				}
				renderCenter = null;
				save();
				scheduleRender();
			});
			footer.appendChild(selectEl);

			statusEl = document.createElement("div");
			statusEl.className = "pip-status";
			statusEl.textContent = "Waiting for player movement…";
			panel.appendChild(statusEl);

			container.appendChild(panel);
			applySize();
		}

		function applySize() {
			if (!panel || !canvas) return;
			panel.style.width = settings.size + "px";
			panel.style.opacity = String(settings.opacity);
			var ratio = Math.min(2, window.devicePixelRatio || 1);
			canvas.width = Math.round(settings.size * ratio);
			canvas.height = Math.round(settings.size * ratio);
			canvas.style.width = settings.size + "px";
			canvas.style.height = settings.size + "px";
			ctx = canvas.getContext("2d");
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			scheduleRender();
		}

		function collectWorldPlayers() {
			var list = [];
			(collab.playerList || []).forEach(function (player) {
				var pos = playerPosition(player);
				if (!pos) return;
				list.push({ player: player, x: pos[0], y: pos[1], self: isSelf(player) });
			});
			return list;
		}

		function render() {
			renderQueued = false;
			if (!settings.visible || !panel || !canvas) return;
			var size = settings.size;
			ctx.clearRect(0, 0, size, size);

			var target = activeTarget();
			var pos = target ? playerPosition(target) : null;

			// Keep the player select options in sync.
			var candidates = candidatePlayers();
			var signature = candidates.map(function (p) { return p.id + ":" + p.name; }).join("|");
			if (signature !== optionsSignature && selectEl) {
				optionsSignature = signature;
				while (selectEl.firstChild) selectEl.removeChild(selectEl.firstChild);
				if (!candidates.length) {
					var emptyOpt = document.createElement("option");
					emptyOpt.value = "";
					emptyOpt.textContent = "No other players nearby";
					selectEl.appendChild(emptyOpt);
				} else {
					candidates.forEach(function (player) {
						var opt = document.createElement("option");
						opt.value = String(player.id);
						opt.textContent = player.name || ("Player " + player.id);
						selectEl.appendChild(opt);
					});
				}
				if (settings.pinned && settings.targetId !== null) selectEl.value = String(settings.targetId);
			}
			if (selectEl) {
				if (settings.pinned && settings.targetId !== null) selectEl.value = String(settings.targetId);
				else if (target) selectEl.value = String(target.id);
			}

			if (!target || !pos) {
				nameEl.textContent = "Player PiP";
				coordsEl.textContent = "";
				statusEl.textContent = "Waiting for another player to move…";
				var bg = ctx.createLinearGradient(0, 0, 0, size);
				bg.addColorStop(0, "#091221");
				bg.addColorStop(1, "#132742");
				ctx.fillStyle = bg;
				ctx.fillRect(0, 0, size, size);
				ctx.fillStyle = "#9db9d5";
				ctx.font = "12px 'Noto Sans', sans-serif";
				ctx.textAlign = "center";
				ctx.fillText("Player PiP", size / 2, size / 2 - 6);
				ctx.font = "11px 'Noto Sans', sans-serif";
				ctx.fillStyle = "#7793af";
				ctx.fillText("Waiting for player movement…", size / 2, size / 2 + 12);
				ctx.textAlign = "start";
				return;
			}

			if (!renderCenter) renderCenter = [pos[0], pos[1]];
			var lerp = 0.22;
			renderCenter[0] += (pos[0] - renderCenter[0]) * lerp;
			renderCenter[1] += (pos[1] - renderCenter[1]) * lerp;
			var cxWorld = renderCenter[0];
			var cyWorld = renderCenter[1];
			var span = settings.span;

			nameEl.textContent = target.name || ("Player " + target.id);
			coordsEl.textContent = Math.round(pos[0]) + ", " + Math.round(pos[1]);
			statusEl.textContent = settings.pinned ? "Pinned · click preview to jump" : "Auto-follow · click preview to jump";

			var bg = ctx.createLinearGradient(0, 0, 0, size);
			bg.addColorStop(0, "#08111e");
			bg.addColorStop(1, "#142a46");
			ctx.fillStyle = bg;
			ctx.fillRect(0, 0, size, size);

			var left = cxWorld - span / 2;
			var top = cyWorld - span / 2;
			var layers = [];
			if (Array.isArray(paint.layerOrder)) {
				paint.layerOrder.forEach(function (layerId) {
					var state = paint.layerStates && paint.layerStates[layerId];
					if (!state) return;
					if (typeof paint.isLayerVisible === "function" && !paint.isLayerVisible(layerId)) return;
					layers.push(state);
				});
			}
			if (!layers.length) {
				var fallback = paint.getActiveLayerState ? paint.getActiveLayerState() : null;
				if (fallback) layers.push(fallback);
			}

			var needsChunk = false;
			layers.forEach(function (state) {
				["background", "public"].forEach(function (layerKey) {
					var tiled = state[layerKey];
					if (!tiled) return;
					var cs = (tiled.settings && tiled.settings.chunkSize) || 1024;
					var startCX = Math.floor(left / cs);
					var endCX = Math.floor((left + span - 1) / cs);
					var startCY = Math.floor(top / cs);
					var endCY = Math.floor((top + span - 1) / cs);
					for (var chunkX = startCX; chunkX <= endCX; chunkX++) {
						for (var chunkY = startCY; chunkY <= endCY; chunkY++) {
							var chunksX = tiled.chunks && tiled.chunks[chunkX];
							var chunk = chunksX && chunksX[chunkY];
							if (chunk === "empty") continue;
							if (!chunk) {
								var reqKey = layerKey + ":" + chunkX + ":" + chunkY;
								var now = Date.now();
								if (!requested[reqKey] || now - requested[reqKey] > 3500) {
									requested[reqKey] = now;
									if (typeof tiled.requestChunk === "function") {
										try {
											tiled.requestChunk(chunkX, chunkY, function () { scheduleRender(); });
											needsChunk = true;
										} catch (err) {}
									}
								}
								continue;
							}
							if (!chunk.canvas) continue;
							var dx = (chunkX * cs - left) / span * size;
							var dy = (chunkY * cs - top) / span * size;
							var dw = cs / span * size;
							try {
								ctx.drawImage(chunk.canvas, dx, dy, dw, dw);
							} catch (err) {}
						}
					}
				});
			});

			// Other players in the preview window.
			collectWorldPlayers().forEach(function (entry) {
				if (entry.player.id === target.id) return;
				var sx = (entry.x - left) / span * size;
				var sy = (entry.y - top) / span * size;
				if (sx < -4 || sy < -4 || sx > size + 4 || sy > size + 4) return;
				ctx.beginPath();
				ctx.arc(sx, sy, entry.self ? 4 : 3, 0, Math.PI * 2);
				ctx.fillStyle = entry.self ? "#6ee7a8" : "#ffd24a";
				ctx.fill();
				ctx.strokeStyle = "rgba(8,16,30,.8)";
				ctx.lineWidth = 1;
				ctx.stroke();
			});

			// Center crosshair and selected player marker.
			ctx.strokeStyle = "rgba(255,255,255,.35)";
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(size / 2 - 7, size / 2); ctx.lineTo(size / 2 + 7, size / 2);
			ctx.moveTo(size / 2, size / 2 - 7); ctx.lineTo(size / 2, size / 2 + 7);
			ctx.stroke();
			ctx.beginPath();
			ctx.arc(size / 2, size / 2, 5, 0, Math.PI * 2);
			ctx.fillStyle = "#ff6b7d";
			ctx.fill();
			ctx.strokeStyle = "#fff";
			ctx.lineWidth = 1.4;
			ctx.stroke();

			// Frame border.
			ctx.strokeStyle = "rgba(147,183,219,.4)";
			ctx.lineWidth = 1;
			ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

			if (needsChunk) scheduleRender();
		}

		function scheduleRender() {
			if (renderQueued) return;
			renderQueued = true;
			requestAnimationFrame(render);
		}

		function jumpToTarget() {
			var target = activeTarget();
			var pos = target ? playerPosition(target) : null;
			if (!target || !pos) return;
			if (typeof collab.handleGotoAndCenter === "function") {
				collab.handleGotoAndCenter(Math.round(pos[0]), Math.round(pos[1]));
				if (statusEl) statusEl.textContent = "Jumped to " + (target.name || "player") + ".";
			}
		}

		function updateButtonState() {
			if (!button) return;
			button.classList.toggle("activated", settings.visible);
		}

		function setVisible(value) {
			settings.visible = !!value;
			if (panel) panel.style.display = settings.visible ? "block" : "none";
			save();
			updateButtonState();
			if (settings.visible) {
				if (!timer) timer = setInterval(function () {
					if (settings.visible) scheduleRender();
				}, 150);
				scheduleRender();
			} else if (timer) {
				clearInterval(timer);
				timer = null;
			}
		}

		api.wrapMethod(collab, "setPlayerPosition", function (next, thisArg, args) {
			var result = next();
			try {
				var id = args[0];
				var position = args[1];
				if (position && isFinite(position[0]) && isFinite(position[1])) {
					var players = thisArg.playerList || [];
					for (var i = 0; i < players.length; i++) {
						var player = players[i];
						if (!player) continue;
						if (String(player.id) === String(id)) {
							if (!isSelf(player)) {
								lastAuto = { id: player.id, time: Date.now() };
								if (settings.pinned && settings.targetName && player.name === settings.targetName) settings.targetId = player.id;
							}
							break;
						}
					}
				}
				if (settings.visible) scheduleRender();
			} catch (err) {}
			return result;
		});

		var existingWindow = null;
		function openSettingsWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Player PiP Settings", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store player-pip-window";
			var heading = document.createElement("h2");
			heading.textContent = "Player PiP Viewport";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Picture-in-picture preview around another player's cursor. Pin to follow one player or leave on Auto to follow recent movement.";
			content.appendChild(subtitle);

			function slider(labelText, key, min, max, step, suffix, format) {
				var row = document.createElement("label");
				row.className = "pip-row";
				row.appendChild(document.createTextNode(labelText));
				var input = document.createElement("input");
				input.type = "range";
				input.min = String(min); input.max = String(max); input.step = String(step);
				input.value = String(settings[key]);
				var value = document.createElement("span");
				value.style.minWidth = "3.4em";
				value.style.textAlign = "right";
				var fmt = format || function (v) { return v + (suffix || ""); };
				value.textContent = fmt(Number(settings[key]));
				input.addEventListener("input", function () {
					settings[key] = Number(input.value);
					value.textContent = fmt(settings[key]);
					save();
					applySize();
				});
				row.appendChild(input);
				row.appendChild(value);
				content.appendChild(row);
			}
			slider("Preview size", "size", 128, 320, 4, " px");
			slider("World span", "span", 512, 2048, 128, " px");
			slider("Opacity", "opacity", 0.35, 1, 0.05, "", function (v) { return Math.round(v * 100) + "%"; });

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", function () { existingWindow = null; });
		}

		buildPanel();

		var button = api.addToolbarButton({
			id: "player-pip-button",
			className: "player-pip-button",
			label: "PiP",
			title: "Toggle Player PiP viewport (Shift+click for settings)",
			onClick: function (event) {
				if (event && event.shiftKey) { openSettingsWindow(); return; }
				setVisible(!settings.visible);
			}
		});
		if (settings.visible) setVisible(true);

		var service = {
			setVisible: setVisible,
			isVisible: function () { return settings.visible; },
			getTarget: function () {
				var target = activeTarget();
				return target ? { id: target.id, name: target.name, position: playerPosition(target) } : null;
			},
			jumpToTarget: jumpToTarget
		};
		window.AnonModPlayerPiP = service;
		api.onUnload(function () {
			if (timer) clearInterval(timer);
			if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			if (window.AnonModPlayerPiP === service) delete window.AnonModPlayerPiP;
		});
	}
});
