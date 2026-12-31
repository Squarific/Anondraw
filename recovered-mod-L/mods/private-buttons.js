AnonMods.registerMod({
	id: "private-buttons",
	name: "Private Canvas Buttons",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!collab) return;

		var STORAGE_KEY = "anondraw.modPrivateButtons.v1";
		var LEGACY_KEY = "privatebuttons";
		var listeners = [];
		var unloading = false;

		function clampNumber(value, fallback) {
			var num = Number(value);
			return isFinite(num) ? num : fallback;
		}

		function normalizeButton(raw, fallbackId) {
			if (!raw || typeof raw !== "object") return null;
			var x = clampNumber(raw.x, NaN);
			var y = clampNumber(raw.y, NaN);
			var width = clampNumber(raw.width, NaN);
			var height = clampNumber(raw.height, NaN);
			if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height)) return null;
			if (width <= 0 || height <= 0) return null;
			var id = Number(raw.id);
			if (!isFinite(id) || id <= 0) id = fallbackId;
			return {
				id: id,
				owner: raw.owner !== undefined && raw.owner !== null ? raw.owner : (collab.account && collab.account.id),
				x: Math.round(x),
				y: Math.round(y),
				width: Math.max(1, Math.round(width)),
				height: Math.max(1, Math.round(height)),
				url: String(raw.url || "").trim(),
				room: typeof raw.room === "string" ? raw.room : "",
				private: 1,
				subtitle: typeof raw.subtitle === "string" ? raw.subtitle : "",
				label: typeof raw.label === "string" ? raw.label : "",
				tag: typeof raw.tag === "string" ? raw.tag : "",
				createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now()
			};
		}

		function loadButtons() {
			var parsed = null;
			try { parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (err) {}
			if (!Array.isArray(parsed)) {
				try { parsed = JSON.parse(localStorage.getItem(LEGACY_KEY) || "null"); } catch (err2) {}
			}
			if (!Array.isArray(parsed)) return [];
			var nextId = 1;
			var result = [];
			parsed.forEach(function (raw) {
				var item = normalizeButton(raw, nextId);
				if (!item) return;
				if (item.id >= nextId) nextId = item.id + 1;
				result.push(item);
			});
			return result;
		}

		var buttons = loadButtons();

		function save() {
			try { localStorage.setItem(STORAGE_KEY, JSON.stringify(buttons)); } catch (err) {}
		}

		function nextId() {
			var max = 0;
			buttons.forEach(function (button) { if (button.id > max) max = button.id; });
			var serverAreas = collab.clickableAreas || [];
			serverAreas.forEach(function (area) {
				if (area && area.__anonmodPrivate) return;
				var id = Number(area && area.id);
				if (isFinite(id) && id > max) max = id;
			});
			return max + 1;
		}

		function cloneButton(button) {
			return Object.assign({}, button);
		}

		function emitChange() {
			var snapshot = buttons.map(cloneButton);
			listeners.slice().forEach(function (fn) {
				try { fn(snapshot); } catch (err) {}
			});
		}

		function currentRoomMatches(button) {
			if (!button.room) return true;
			if (!collab.current_room) return true;
			return button.room === collab.current_room;
		}

		function injectIntoCollab(target) {
			var ownerCollab = target || collab;
			if (!Array.isArray(ownerCollab.clickableAreas)) ownerCollab.clickableAreas = [];
			var fresh = ownerCollab.clickableAreas.filter(function (area) {
				return !(area && area.__anonmodPrivate);
			});
			if (unloading) {
				ownerCollab.clickableAreas = fresh;
				return;
			}
			buttons.forEach(function (button) {
				if (!currentRoomMatches(button)) return;
				var copy = cloneButton(button);
				copy.private = 1;
				copy.__anonmodPrivate = true;
				copy.owner = copy.owner !== undefined && copy.owner !== null ? copy.owner : (ownerCollab.account && ownerCollab.account.id);
				fresh.push(copy);
			});
			ownerCollab.clickableAreas = fresh;
		}

		function decorateClickableAreas() {
			var areas = collab.clickableAreas || [];
			areas.forEach(function (area) {
				if (!area || !area.__anonmodPrivate || !area.element) return;
				area.element.classList.add("anonmod-private-area");
				var labelText = area.subtitle || area.label || "Private";
				area.element.title = labelText + (area.url ? " · " + area.url : "") + " (Shift+click to delete)";
				area.element.setAttribute("data-private-button", "1");
				if (!area.element.querySelector(".anonmod-private-area-label")) {
					var label = document.createElement("span");
					label.className = "anonmod-private-area-label";
					label.textContent = labelText;
					area.element.appendChild(label);
				}
			});
		}

		function refresh() {
			if (!collab || typeof collab.setupClickableAreas !== "function") return;
			try {
				collab.setupClickableAreas();
			} catch (err) {
				api.log("Could not refresh clickable areas", err);
			}
		}

		api.wrapMethod(collab, "setupClickableAreas", function (next, thisArg, args) {
			injectIntoCollab(thisArg);
			var result = next();
			decorateClickableAreas();
			return result;
		});

		function navigateArea(area) {
			var url = String(area.url || "").trim();
			if (!url) return;
			var coords = url.split(",");
			if (coords.length === 2) {
				var tx = parseInt(coords[0].trim(), 10);
				var ty = parseInt(coords[1].trim(), 10);
				if (isFinite(tx) && isFinite(ty)) {
					if (typeof collab.handleGotoAndCenter === "function") collab.handleGotoAndCenter(tx, ty);
					return;
				}
			}
			var target = url;
			if (!/^[a-z][a-z0-9+.-]*:/i.test(target) && /^[\w.-]+\.[a-z]{2,}/i.test(target)) target = "https://" + target;
			if (/^https?:\/\//i.test(target)) {
				window.open(target, "_blank", "noopener,noreferrer");
			}
		}

		api.wrapMethod(collab, "clickClickableArea", function (next, thisArg, args) {
			var index = args[0];
			var event = args[1];
			var area = thisArg.clickableAreas && thisArg.clickableAreas[index];
			if (!area || !area.__anonmodPrivate) return next();
			if (event) {
				event.preventDefault();
				event.stopPropagation();
			}
			if (event && event.shiftKey) {
				var label = area.subtitle || area.label || "this private button";
				if (confirm("Delete private button \"" + label + "\"?")) {
					service.removeButton(area.id);
				}
				return;
			}
			navigateArea(area);
		});

		api.addStyle(
			".anonmod-private-area{outline:1px dashed rgba(255,210,74,.7);outline-offset:-1px;box-sizing:border-box;min-width:12px;min-height:12px;}" +
			".anonmod-private-area:hover{outline:2px solid #ffd24a;background:rgba(255,210,74,.12) !important;}" +
			".anonmod-private-area-label{position:absolute;left:2px;top:2px;max-width:calc(100% - 4px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" +
			"background:rgba(12,22,38,.78);color:#ffe7a3;border-radius:2px;padding:0 3px;font:10px/1.4 'Noto Sans',sans-serif;pointer-events:none;}" +
			".anonmod-private-pick-box{position:absolute;border:2px dashed #ffd24a;background:rgba(255,210,74,.16);pointer-events:none;z-index:35;display:none;box-sizing:border-box;}" +
			".private-buttons-window .private-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.45em;margin-top:.5em;}" +
			".private-buttons-window .private-grid label{display:flex;flex-direction:column;gap:.15em;font-size:.83em;font-weight:600;color:#34495e;}" +
			".private-buttons-window input[type=number],.private-buttons-window input[type=text]{width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.32em .4em;}" +
			".private-buttons-window .private-actions{display:flex;gap:.4em;flex-wrap:wrap;align-items:center;margin-top:.55em;}" +
			".private-buttons-window .private-status{font-size:.84em;color:#456789;min-height:1.2em;margin-top:.4em;}" +
			".private-buttons-window .private-list{display:flex;flex-direction:column;gap:.35em;margin-top:.55em;max-height:15em;overflow:auto;}" +
			".private-buttons-window .private-row{display:flex;align-items:center;gap:.45em;background:#fff;border:1px solid #c7d3dd;border-radius:.35em;padding:.35em .5em;}" +
			".private-buttons-window .private-row-main{flex:1;min-width:0;}" +
			".private-buttons-window .private-row-title{font-weight:600;color:#233445;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
			".private-buttons-window .private-row-meta{font-size:.78em;color:#667585;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
			"anonmod-private-buttons-style"
		);

		var pickBox = null;
		if (paint && paint.container) {
			pickBox = document.createElement("div");
			pickBox.className = "anonmod-private-pick-box";
			paint.container.appendChild(pickBox);
		}

		var picking = false;
		var pickStart = null;
		var pickCurrent = null;
		var existingWindow = null;
		var ui = null;

		function eventWorldPoint(event) {
			if (!paint) return null;
			var coords = paint.getCoords ? paint.getCoords(event) : [event.clientX, event.clientY];
			var scaled = paint.scaledCoords ? paint.scaledCoords(coords, event) : coords;
			return [
				paint.local.leftTopX + scaled[0] / paint.local.zoom,
				paint.local.leftTopY + scaled[1] / paint.local.zoom
			];
		}

		function screenPoint(event) {
			if (!paint || !paint.container) return { x: 0, y: 0 };
			var rect = paint.container.getBoundingClientRect();
			return { x: event.clientX - rect.left, y: event.clientY - rect.top };
		}

		function updatePickBox() {
			if (!pickBox || !picking || !pickStart || !pickCurrent) {
				if (pickBox) pickBox.style.display = "none";
				return;
			}
			var left = Math.min(pickStart.screenX, pickCurrent.screenX);
			var top = Math.min(pickStart.screenY, pickCurrent.screenY);
			var width = Math.abs(pickCurrent.screenX - pickStart.screenX);
			var height = Math.abs(pickCurrent.screenY - pickStart.screenY);
			pickBox.style.left = left + "px";
			pickBox.style.top = top + "px";
			pickBox.style.width = Math.max(1, width) + "px";
			pickBox.style.height = Math.max(1, height) + "px";
			pickBox.style.display = "block";
		}

		function stopPicking() {
			picking = false;
			pickStart = null;
			pickCurrent = null;
			if (pickBox) pickBox.style.display = "none";
			if (ui && ui.pickButton) ui.pickButton.textContent = "Pick area on canvas";
		}

		if (paint && paint.effectsCanvas) {
			api.on(paint.effectsCanvas, "mousedown", function (event) {
				if (!picking || event.button !== 0) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				var world = eventWorldPoint(event);
				var screen = screenPoint(event);
				if (!world) return;
				pickStart = { worldX: world[0], worldY: world[1], screenX: screen.x, screenY: screen.y };
				pickCurrent = { screenX: screen.x, screenY: screen.y };
				updatePickBox();
			}, true);
			api.on(paint.effectsCanvas, "mousemove", function (event) {
				if (!picking || !pickStart) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				var screen = screenPoint(event);
				pickCurrent = { screenX: screen.x, screenY: screen.y };
				updatePickBox();
			}, true);
			function finishPick(event) {
				if (!picking || !pickStart) return;
				if (event) {
					event.preventDefault();
					event.stopImmediatePropagation();
				}
				var world = event ? eventWorldPoint(event) : null;
				var end = world || [pickStart.worldX, pickStart.worldY];
				var x = Math.min(pickStart.worldX, end[0]);
				var y = Math.min(pickStart.worldY, end[1]);
				var w = Math.abs(end[0] - pickStart.worldX);
				var h = Math.abs(end[1] - pickStart.worldY);
				if (w < 2 || h < 2) {
					stopPicking();
					if (ui) ui.status.textContent = "Selection too small; try again.";
					return;
				}
				if (ui) {
					ui.x.value = String(Math.round(x));
					ui.y.value = String(Math.round(y));
					ui.w.value = String(Math.round(w));
					ui.h.value = String(Math.round(h));
					ui.status.textContent = "Captured area at " + Math.round(x) + ", " + Math.round(y) + " (" + Math.round(w) + "×" + Math.round(h) + ").";
				}
				stopPicking();
			}
			api.on(paint.effectsCanvas, "mouseup", finishPick, true);
			api.on(paint.effectsCanvas, "mouseleave", function (event) {
				if (picking && pickStart) finishPick(event);
			}, true);
		}

		api.on(document, "keydown", function (event) {
			if (event.key === "Escape" && picking) stopPicking();
		});

		function readForm() {
			if (!ui) return null;
			var x = Math.round(Number(ui.x.value));
			var y = Math.round(Number(ui.y.value));
			var w = Math.round(Number(ui.w.value));
			var h = Math.round(Number(ui.h.value));
			var url = ui.target.value.trim();
			if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) {
				ui.status.textContent = "Enter a valid area (x, y, width, height).";
				return null;
			}
			if (!url) {
				ui.status.textContent = "Enter a target URL or canvas coordinates like 123,456.";
				return null;
			}
			return {
				x: x, y: y, width: w, height: h,
				url: url,
				subtitle: ui.subtitle.value.trim(),
				room: collab.current_room || "",
				owner: collab.account && collab.account.id
			};
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Private Canvas Buttons", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store private-buttons-window";

			var heading = document.createElement("h2");
			heading.textContent = "Private Canvas Buttons";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Local-only clickable regions that navigate to canvas coordinates or open links. They are never uploaded to the server.";
			content.appendChild(subtitle);

			var grid = document.createElement("div");
			grid.className = "private-grid";
			content.appendChild(grid);

			function field(labelText, key, value) {
				var label = document.createElement("label");
				label.textContent = labelText;
				var input = document.createElement("input");
				input.type = "number";
				input.step = "1";
				input.value = String(value);
				label.appendChild(input);
				grid.appendChild(label);
				return input;
			}
			var viewX = paint ? Math.round(paint.local.leftTopX) : 0;
			var viewY = paint ? Math.round(paint.local.leftTopY) : 0;
			var xInput = field("X (world)", "x", viewX + 100);
			var yInput = field("Y (world)", "y", viewY + 100);
			var wInput = field("Width", "w", 160);
			var hInput = field("Height", "h", 60);

			var targetLabel = document.createElement("label");
			targetLabel.style.marginTop = "0.5em";
			targetLabel.textContent = "Target (https://… or x,y)";
			var targetInput = document.createElement("input");
			targetInput.type = "text";
			targetInput.placeholder = "https://example.com or 1200,800";
			targetLabel.appendChild(targetInput);
			content.appendChild(targetLabel);

			var subtitleLabel = document.createElement("label");
			subtitleLabel.style.marginTop = "0.45em";
			subtitleLabel.textContent = "Button label (optional)";
			var subtitleInput = document.createElement("input");
			subtitleInput.type = "text";
			subtitleInput.placeholder = "e.g. GIF, SHARE, Next";
			subtitleLabel.appendChild(subtitleInput);
			content.appendChild(subtitleLabel);

			var actions = document.createElement("div");
			actions.className = "private-actions";
			content.appendChild(actions);

			var pickButton = document.createElement("button");
			pickButton.type = "button";
			pickButton.className = "plugin-small-button";
			pickButton.textContent = "Pick area on canvas";
			pickButton.addEventListener("click", function () {
				if (picking) { stopPicking(); return; }
				picking = true;
				pickButton.textContent = "Cancel picking";
				status.textContent = "Click and drag on the canvas to capture the button area.";
			});
			actions.appendChild(pickButton);

			var selectionButton = document.createElement("button");
			selectionButton.type = "button";
			selectionButton.className = "plugin-small-button";
			selectionButton.textContent = "Use current selection";
			selectionButton.addEventListener("click", function () {
				var state = paint && paint.getSelectionState ? paint.getSelectionState() : null;
				if (!state || !state.ready || state.width <= 0 || state.height <= 0) {
					status.textContent = "No active canvas selection.";
					return;
				}
				xInput.value = String(state.x);
				yInput.value = String(state.y);
				wInput.value = String(state.width);
				hInput.value = String(state.height);
				status.textContent = "Filled from selection.";
			});
			actions.appendChild(selectionButton);

			var addButton = document.createElement("button");
			addButton.type = "button";
			addButton.className = "pluginstore-button";
			addButton.textContent = "Add private button";
			actions.appendChild(addButton);

			var status = document.createElement("div");
			status.className = "private-status";
			content.appendChild(status);

			var list = document.createElement("div");
			list.className = "private-list";
			content.appendChild(list);

			ui = {
				x: xInput, y: yInput, w: wInput, h: hInput,
				target: targetInput, subtitle: subtitleInput,
				pickButton: pickButton, status: status, list: list
			};

			function renderList() {
				while (list.firstChild) list.removeChild(list.firstChild);
				if (!buttons.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No private buttons yet.";
					list.appendChild(empty);
					return;
				}
				buttons.slice().reverse().forEach(function (button) {
					var row = document.createElement("div");
					row.className = "private-row";
					var main = document.createElement("div");
					main.className = "private-row-main";
					var title = document.createElement("div");
					title.className = "private-row-title";
					title.textContent = (button.subtitle || button.label || "Private button") + " · " + button.url;
					main.appendChild(title);
					var meta = document.createElement("div");
					meta.className = "private-row-meta";
					meta.textContent = button.x + "," + button.y + " · " + button.width + "×" + button.height + (button.room ? " · " + button.room : " · all rooms") + (button.tag ? " · " + button.tag : "");
					main.appendChild(meta);
					row.appendChild(main);

					var go = document.createElement("button");
					go.type = "button";
					go.className = "plugin-small-button";
					go.textContent = "Go";
					go.addEventListener("click", function () { navigateArea(button); });
					row.appendChild(go);

					var del = document.createElement("button");
					del.type = "button";
					del.className = "plugin-small-button plugin-danger-button";
					del.textContent = "Delete";
					del.addEventListener("click", function () {
						service.removeButton(button.id);
						status.textContent = "Deleted private button.";
					});
					row.appendChild(del);
					list.appendChild(row);
				});
			}

			addButton.addEventListener("click", function () {
				var def = readForm();
				if (!def) return;
				var created = service.addButton(def);
				status.textContent = "Added button at " + created.x + "," + created.y + ".";
				targetInput.value = "";
				subtitleInput.value = "";
				renderList();
			});

			api.on(closeButtonFor(windowDom), "click", function () {
				stopPicking();
				existingWindow = null;
				ui = null;
			});

			renderList();
			ui.renderList = renderList;
		}

		function closeButtonFor(windowDom) {
			return windowDom.querySelector(".titlecontainer .close");
		}

		var unsubscribe = service_onChange(function () {
			if (ui && ui.renderList) ui.renderList();
		});
		function service_onChange(fn) {
			listeners.push(fn);
			return function () {
				var index = listeners.indexOf(fn);
				if (index !== -1) listeners.splice(index, 1);
			};
		}

		var service = {
			getButtons: function (room) {
				if (room === undefined) return buttons.map(cloneButton);
				return buttons.filter(function (button) { return !button.room || button.room === room; }).map(cloneButton);
			},
			addButton: function (def) {
				if (!def || typeof def !== "object") return null;
				var candidate = cloneButton(def);
				if (!candidate.id) candidate.id = nextId();
				while (buttons.some(function (b) { return b.id === candidate.id; })) candidate.id = nextId() + 1;
				var item = normalizeButton(candidate, candidate.id);
				if (!item) return null;
				item.id = candidate.id;
				item.tag = candidate.tag || "";
				buttons.push(item);
				save();
				refresh();
				emitChange();
				return cloneButton(item);
			},
			updateButton: function (id, patch) {
				for (var i = 0; i < buttons.length; i++) {
					if (buttons[i].id !== id) continue;
					var merged = Object.assign({}, buttons[i], patch || {}, { id: id });
					var normalized = normalizeButton(merged, id);
					if (!normalized) return null;
					buttons[i] = normalized;
					save();
					refresh();
					emitChange();
					return cloneButton(normalized);
				}
				return null;
			},
			removeButton: function (id) {
				var before = buttons.length;
				buttons = buttons.filter(function (button) { return button.id !== id; });
				if (buttons.length === before) return false;
				save();
				refresh();
				emitChange();
				return true;
			},
			removeByTag: function (tag) {
				if (!tag) return 0;
				var before = buttons.length;
				buttons = buttons.filter(function (button) { return button.tag !== tag; });
				var removed = before - buttons.length;
				if (!removed) return 0;
				save();
				refresh();
				emitChange();
				return removed;
			},
			clearRoom: function (room) {
				var before = buttons.length;
				buttons = buttons.filter(function (button) {
					if (!button.tag) return button.room !== room;
					return button.room !== room;
				});
				var removed = before - buttons.length;
				if (!removed) return 0;
				save();
				refresh();
				emitChange();
				return removed;
			},
			refresh: refresh,
			navigateArea: navigateArea,
			onChange: function (fn) {
				if (typeof fn !== "function") return function () {};
				listeners.push(fn);
				return function () {
					var index = listeners.indexOf(fn);
					if (index !== -1) listeners.splice(index, 1);
				};
			}
		};

		window.AnonModPrivateButtons = service;
		refresh();
		emitChange();

		api.addToolbarButton({
			id: "private-buttons-button",
			label: "Private Btn",
			title: "Add/edit local private canvas buttons",
			onClick: openWindow
		});

		api.onUnload(function () {
			unloading = true;
			stopPicking();
			var collapsed = false;
			if (Array.isArray(collab.clickableAreas)) {
				var before = collab.clickableAreas.length;
				collab.clickableAreas = collab.clickableAreas.filter(function (area) {
					return !(area && area.__anonmodPrivate);
				});
				collapsed = collab.clickableAreas.length !== before;
			}
			if (collapsed && typeof collab.setupClickableAreas === "function") {
				try { collab.setupClickableAreas(); } catch (err) {}
			}
			if (pickBox && pickBox.parentNode) pickBox.parentNode.removeChild(pickBox);
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			if (window.AnonModPrivateButtons === service) delete window.AnonModPrivateButtons;
		});
	}
});
