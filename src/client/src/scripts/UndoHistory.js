/*
	Undo/redo history UI (issue #270).

	Mirrors the existing server-side per-socket undo/redo behavior on the client:
	- undoable edits are the user's own drawings in paint.publicdrawings;
	- the redo stack is updated from existing undodrawings/redodrawings events;
	- no server protocol or persistence behavior is changed.

	The history panel also shows a best-effort guess of when edits are likely to
	be finalized (issue #439) using the read-only roomstatus snapshot and the
	normal save keep window.
*/

function editHistoryFormatCount(value) {
	if (typeof value !== "number" || !isFinite(value)) return "0";
	var rounded = Math.max(0, Math.round(value));
	return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function editHistoryJoinList(items) {
	if (!items || !items.length) return "";
	if (items.length === 1) return items[0];
	if (items.length === 2) return items[0] + " and " + items[1];
	return items.slice(0, -1).join(", ") + ", and " + items[items.length - 1];
}

DrawTogether.prototype.getEditSocketId = function getEditSocketId() {
	var socket = this.network && this.network.socket ? this.network.socket : null;
	if (!socket) return "";
	if (socket.id) return String(socket.id);
	if (socket.io && socket.io.engine && socket.io.engine.id) return String(socket.io.engine.id);
	return "";
};

DrawTogether.prototype.isOwnEditSocketId = function isOwnEditSocketId(id) {
	if (id === undefined || id === null) return false;
	var ownId = this.getEditSocketId();
	return !!ownId && String(id) === ownId;
};

DrawTogether.prototype.isUndoableEdit = function isUndoableEdit(drawing) {
	if (!drawing) return false;
	var ownId = this.getEditSocketId();
	if (!ownId) return false;
	return (drawing.socketid !== undefined && String(drawing.socketid) === ownId) ||
		(drawing.id !== undefined && String(drawing.id) === ownId);
};

DrawTogether.prototype.isEditHistoryConnected = function isEditHistoryConnected() {
	var socket = this.network && this.network.socket ? this.network.socket : null;
	return !!(socket && socket.connected && this.current_room);
};

DrawTogether.prototype.getEditHistoryStatusThresholds = function getEditHistoryStatusThresholds(raw) {
	var serverThresholds = raw && raw.thresholds && typeof raw.thresholds === "object" ? raw.thresholds : {};
	function readThreshold(value, fallback, allowZero) {
		if (typeof value !== "number" || !isFinite(value) || value < 0) return fallback;
		if (!allowZero && value === 0) return fallback;
		return value;
	}
	return {
		cacheLength: readThreshold(serverThresholds.cacheLength, 4000, false),
		partsPerDrawing: readThreshold(serverThresholds.partsPerDrawing, 10, false),
		cacheIgnore: readThreshold(serverThresholds.cacheIgnore, 200, true),
		retryWaitMs: readThreshold(serverThresholds.retryWaitMs, 20000, true)
	};
};

DrawTogether.prototype.clearEditHistoryRoomStatus = function clearEditHistoryRoomStatus() {
	this.editHistoryRoomStatus = null;
	this.editHistoryRoomStatusAt = 0;
	this.editHistoryRoomStatusError = null;
	this.editHistoryRoomStatusPending = false;
	this.editHistoryRoomStatusRequestId = (this.editHistoryRoomStatusRequestId || 0) + 1;
	if (this.editHistoryRoomStatusTimeout) {
		clearTimeout(this.editHistoryRoomStatusTimeout);
		this.editHistoryRoomStatusTimeout = null;
	}
};

DrawTogether.prototype.stopEditHistoryStatusPolling = function stopEditHistoryStatusPolling() {
	if (this.editHistoryStatusPollTimer) {
		clearInterval(this.editHistoryStatusPollTimer);
		this.editHistoryStatusPollTimer = null;
	}
};

DrawTogether.prototype.startEditHistoryStatusPolling = function startEditHistoryStatusPolling() {
	this.stopEditHistoryStatusPolling();
	this.requestEditHistoryRoomStatus(true);
	this.editHistoryStatusPollTimer = setInterval(function () {
		if (!this.editHistoryWindow || !this.editHistoryWindow.classList.contains("show")) return;
		if (typeof document !== "undefined" && document.hidden) return;
		this.requestEditHistoryRoomStatus(true);
	}.bind(this), 2000);
};

DrawTogether.prototype.requestEditHistoryRoomStatus = function requestEditHistoryRoomStatus(force) {
	if (!this.editHistoryWindow || !this.editHistoryWindow.classList.contains("show")) return;
	if (typeof document !== "undefined" && document.hidden) return;

	var socket = this.network && this.network.socket ? this.network.socket : null;
	if (!socket || !socket.connected || !this.current_room) {
		this.clearEditHistoryRoomStatus();
		this.editHistoryRoomStatusError = this.current_room
			? "Not connected to the realtime server."
			: "Not in a room yet.";
		this.updateEditHistoryUI();
		return;
	}

	if (this.editHistoryRoomStatusPending && !force) return;
	if (this.editHistoryRoomStatusPending) this.clearEditHistoryRoomStatus();

	var requestId = (this.editHistoryRoomStatusRequestId || 0) + 1;
	this.editHistoryRoomStatusRequestId = requestId;
	this.editHistoryRoomStatusPending = true;
	var self = this;
	this.editHistoryRoomStatusTimeout = setTimeout(function () {
		if (self.editHistoryRoomStatusRequestId !== requestId) return;
		self.editHistoryRoomStatusPending = false;
		self.editHistoryRoomStatusTimeout = null;
		self.editHistoryRoomStatus = null;
		self.editHistoryRoomStatusError = "Timed out waiting for room status.";
		if (self.editHistoryWindow && self.editHistoryWindow.classList.contains("show")) {
			self.updateEditHistoryUI();
		}
	}, 3000);

	socket.emit("roomstatus", function (data) {
		if (self.editHistoryRoomStatusRequestId !== requestId) return;
		self.editHistoryRoomStatusPending = false;
		if (self.editHistoryRoomStatusTimeout) {
			clearTimeout(self.editHistoryRoomStatusTimeout);
			self.editHistoryRoomStatusTimeout = null;
		}
		if (!data || data.error) {
			self.editHistoryRoomStatus = null;
			self.editHistoryRoomStatusError = (data && data.error)
				? String(data.error)
				: "Server returned no room status.";
		} else {
			self.editHistoryRoomStatus = data;
			self.editHistoryRoomStatusAt = Date.now();
			self.editHistoryRoomStatusError = null;
		}
		if (self.editHistoryWindow && self.editHistoryWindow.classList.contains("show")) {
			self.updateEditHistoryUI();
		}
	});
};

DrawTogether.prototype.getEditHistoryFinalizationGuess = function getEditHistoryFinalizationGuess(undoable) {
	undoable = Array.isArray(undoable) ? undoable : [];
	var raw = this.editHistoryRoomStatus || null;
	var thresholds = this.getEditHistoryStatusThresholds(raw);
	var keep = thresholds.cacheIgnore;
	var publicDrawings = this.paint && Array.isArray(this.paint.publicdrawings) ? this.paint.publicdrawings : [];
	var pending = publicDrawings.length;
	var room = this.current_room || (raw && raw.room) || "";
	var isGameRoom = !!((raw && raw.isGameRoom) ||
		room.indexOf("game_") === 0 || room.indexOf("private_game_") === 0);
	var connected = this.isEditHistoryConnected();
	var now = Date.now();
	var rows = [];
	var atRiskCount = 0;
	var oldestRemaining = null;

	for (var k = 0; k < undoable.length; k++) {
		var drawing = undoable[k];
		var hint = {
			available: false,
			likelyNextSave: false,
			drawingsUntilAtRisk: null,
			text: ""
		};

		if (isGameRoom) {
			hint.available = true;
			hint.text = "Game rooms are not auto-finalized";
		} else if (connected) {
			var drawingIndex = publicDrawings.indexOf(drawing);
			if (drawingIndex !== -1) {
				var newerDrawings = pending - 1 - drawingIndex;
				if (newerDrawings >= keep) {
					hint.available = true;
					hint.likelyNextSave = true;
					hint.drawingsUntilAtRisk = 0;
					hint.text = "Likely finalized on the next room save";
					atRiskCount++;
				} else {
					var remaining = Math.max(1, keep - newerDrawings);
					hint.available = true;
					hint.drawingsUntilAtRisk = remaining;
					hint.text = "Likely undoable for about " + editHistoryFormatCount(remaining) +
						" more room drawing" + (remaining === 1 ? "" : "s");
					if (oldestRemaining === null || remaining < oldestRemaining) oldestRemaining = remaining;
				}
			}
		}

		rows.push(hint);
	}

	var summary = [];
	if (!connected) {
		summary.push(this.editHistoryRoomStatusError
			? "Finalization guess unavailable: " + this.editHistoryRoomStatusError
			: "Connect to a room to guess when edits will stop being undoable.");
	} else if (isGameRoom) {
		summary.push("Game rooms are not saved by the room cache; edits stay undoable until you leave or reconnect.");
	} else if (raw) {
		var elapsed = Math.max(0, now - (this.editHistoryRoomStatusAt || now));
		var cooldown = Math.max(0, (typeof raw.cooldownRemainingMs === "number" && isFinite(raw.cooldownRemainingMs)
			? raw.cooldownRemainingMs
			: 0) - elapsed);
		if (raw.sending) {
			summary.push("A room save is in progress; edits already sent to the image server are no longer undoable.");
		} else if (raw.ignoreCache) {
			summary.push("A forced room sync is pending; it may finalize nearly all pending drawings.");
		} else {
			var partsLeft = typeof raw.remainingParts === "number" && isFinite(raw.remainingParts)
				? Math.max(0, raw.remainingParts)
				: null;
			var partsOk = typeof raw.partsOk === "boolean"
				? raw.partsOk
				: (partsLeft === null ? true : partsLeft <= 0);
			var drawingsLeft = Math.max(0, keep + 1 - pending);
			var countOk = pending > keep;
			if ((partsOk || raw.ignoreCache) && (countOk || raw.ignoreCache) && cooldown <= 0) {
				summary.push("The room can save on the next added drawing.");
			} else {
				var needs = [];
				if (!partsOk && partsLeft !== null) {
					needs.push(editHistoryFormatCount(partsLeft) + " more part" + (partsLeft === 1 ? "" : "s"));
				}
				if (!countOk) {
					needs.push(editHistoryFormatCount(drawingsLeft) + " more room drawing" + (drawingsLeft === 1 ? "" : "s"));
				}
				if (cooldown > 0) {
					needs.push(Math.ceil(cooldown / 1000) + "s cooldown");
				}
				summary.push("Next room save likely after " + editHistoryJoinList(needs) + ".");
			}
		}
	} else if (this.editHistoryRoomStatusError) {
		summary.push("Save timing unavailable: " + this.editHistoryRoomStatusError +
			"; guesses use the newest " + editHistoryFormatCount(keep) + " drawing keep limit.");
	} else {
		summary.push("Checking the room save queue; guesses use the newest " +
			editHistoryFormatCount(keep) + " drawing keep limit.");
	}

	if (connected && !isGameRoom && undoable.length) {
		if (atRiskCount > 0) {
			summary.push("Normal saves: " + editHistoryFormatCount(atRiskCount) + " of your " +
				editHistoryFormatCount(undoable.length) + " undoable edit" +
				(undoable.length === 1 ? "" : "s") + " likely finalize in the next batch.");
		} else if (oldestRemaining !== null) {
			summary.push("Normal saves: none of your edits are in the next finalize batch; oldest is likely safe for about " +
				editHistoryFormatCount(oldestRemaining) + " more room drawing" +
				(oldestRemaining === 1 ? "" : "s") + ".");
		}
	}

	return {
		rows: rows,
		summary: summary,
		thresholds: thresholds,
		pendingDrawings: pending,
		keepDrawings: keep
	};
};

DrawTogether.prototype.getUndoableEdits = function getUndoableEdits() {
	var result = [];
	if (!this.paint || !Array.isArray(this.paint.publicdrawings)) return result;
	for (var k = this.paint.publicdrawings.length - 1; k >= 0; k--) {
		if (this.isUndoableEdit(this.paint.publicdrawings[k])) result.push(this.paint.publicdrawings[k]);
	}
	return result;
};

DrawTogether.prototype.getRedoableEdits = function getRedoableEdits() {
	var result = [];
	if (!Array.isArray(this.editRedoStack)) return result;
	for (var k = this.editRedoStack.length - 1; k >= 0; k--) {
		var entry = this.editRedoStack[k];
		if (entry && entry.drawing) result.push(entry.drawing);
	}
	return result;
};

DrawTogether.prototype.getEditRedoStack = function getEditRedoStack() {
	if (!Array.isArray(this.editRedoStack)) this.editRedoStack = [];
	return this.editRedoStack;
};

DrawTogether.prototype.getEditActionLabel = function getEditActionLabel(drawing) {
	if (!drawing) return "Edit";
	var type = drawing.type || "";
	if (type === "path" || type === "brush") {
		if (drawing.erase) return "Eraser stroke";
		if (drawing.captype === "square" || type === "block") return "Block stroke";
		return "Brush stroke";
	}
	if (type === "line") return "Line";
	if (type === "block") return "Block stroke";
	if (type === "blend") return "Blend stroke";
	if (type === "spray") return "Spray stroke";
	if (type === "stamp") return "Stamp";
	if (type === "text") return "Text";
	if (type === "fill") return drawing.behind ? "Fill behind" : "Fill";
	if (type === "move") return drawing.mode === "copy" ? "Copy selection" : "Move selection";
	if (type === "image") return "Image import";
	if (!type) return "Edit";
	return type.charAt(0).toUpperCase() + type.slice(1);
};

DrawTogether.prototype.getEditLayerLabel = function getEditLayerLabel(drawing) {
	var layerId = drawing ? drawing.layer : undefined;
	if (this.paint && this.paint.layerStates && this.paint.layerStates[layerId]) {
		return this.paint.layerStates[layerId].name || ("Layer " + (parseInt(layerId, 10) + 1));
	}
	if (layerId === undefined || layerId === null || layerId === "") return "Active layer";
	var parsed = parseInt(layerId, 10);
	return isNaN(parsed) ? "Unknown layer" : "Layer " + (parsed + 1);
};

DrawTogether.prototype.getEditColorHex = function getEditColorHex(drawing) {
	if (!drawing || !drawing.color) return "";
	var color = drawing.color;
	if (typeof color === "string") return color;
	if (typeof color.toHexString === "function") return color.toHexString();
	if (Array.isArray(color) && color.length && color[0] && color[0].color && typeof color[0].color.toHexString === "function") {
		return color[0].color.toHexString();
	}
	return "";
};

DrawTogether.prototype.getEditDetails = function getEditDetails(drawing) {
	if (!drawing) return "";
	var parts = [];
	var size = typeof drawing.size === "number" && isFinite(drawing.size) ? Math.round(drawing.size * 100) / 100 : null;
	if (drawing.type === "text") {
		if (drawing.text) {
			var text = String(drawing.text);
			if (text.length > 24) text = text.slice(0, 23) + "…";
			parts.push("\"" + text + "\"");
		}
		if (size !== null) parts.push("size " + size);
		if (drawing.fontFamily && drawing.fontFamily !== "sans-serif") parts.push(drawing.fontFamily);
		if (drawing.bold) parts.push("bold");
		if (drawing.italic) parts.push("italic");
	} else if (drawing.type === "path" || drawing.type === "brush") {
		if (size !== null) parts.push("size " + size);
		if (Array.isArray(drawing.points)) parts.push(drawing.points.length + " pts");
	} else if (drawing.type === "line") {
		if (size !== null) parts.push("size " + size);
	} else if (drawing.type === "fill") {
		if (typeof drawing.pixelCount === "number") parts.push(Math.round(drawing.pixelCount).toLocaleString() + " px");
		else if (Array.isArray(drawing.rects)) parts.push(drawing.rects.length + " runs");
	} else if (drawing.type === "move" || drawing.type === "image") {
		if (typeof drawing.width === "number" && typeof drawing.height === "number") {
			parts.push(Math.round(drawing.width) + "×" + Math.round(drawing.height));
		}
	} else if (size !== null) {
		parts.push("size " + size);
	}

	if ((drawing.type === "text" || drawing.type === "fill" || drawing.type === "move" || drawing.type === "image") &&
		typeof drawing.x === "number" && typeof drawing.y === "number") {
		parts.push("at " + Math.round(drawing.x) + "," + Math.round(drawing.y));
	}
	return parts.join(" · ");
};

DrawTogether.prototype.setupEditHistoryControl = function setupEditHistoryControl(control, name) {
	if (!control || !control.input) return;
	var input = control.input;
	input.classList.add("edit-history-control");
	input.classList.add("edit-history-" + name + "-control");
	var badge = input.appendChild(document.createElement("span"));
	badge.className = "edit-history-count";
	badge.setAttribute("aria-hidden", "true");
	control.editHistoryBadge = badge;
	var img = input.querySelector("img");
	if (img && !img.alt) img.alt = name === "undo" ? "Undo" : "Redo";
};

DrawTogether.prototype.setupEditHistory = function setupEditHistory() {
	if (!this.paint) return;

	var byName = this.paint.controls && this.paint.controls.byName;
	if (byName) {
		this.setupEditHistoryControl(byName.undo, "undo");
		this.setupEditHistoryControl(byName.redo, "redo");
	}

	var button = document.createElement("button");
	button.type = "button";
	button.className = "control-button edit-history-button";
	button.title = "Show undo and redo history";
	button.setAttribute("aria-label", "Show undo and redo history");
	button.setAttribute("aria-controls", "edit-history-panel");
	button.setAttribute("aria-expanded", "false");
	var buttonIcon = button.appendChild(document.createElement("i"));
	buttonIcon.className = "fa fa-history";
	buttonIcon.setAttribute("aria-hidden", "true");
	button.addEventListener("click", this.toggleEditHistoryWindow.bind(this));
	this.editHistoryButton = button;
	this.paint.coordDiv.appendChild(button);

	var panel = this.paint.container.appendChild(document.createElement("div"));
	panel.id = "edit-history-panel";
	panel.className = "coords-window edit-history-window";
	panel.setAttribute("role", "region");
	panel.setAttribute("aria-label", "Undo history");
	this.editHistoryWindow = panel;

	var container = panel.appendChild(document.createElement("div"));
	container.className = "edit-history-container";
	this.editHistoryContainer = container;

	this.updateEditHistoryUI();
};

DrawTogether.prototype.toggleEditHistoryWindow = function toggleEditHistoryWindow(force) {
	if (!this.editHistoryWindow) return;
	var open = typeof force === "boolean" ? force : !this.editHistoryWindow.classList.contains("show");
	if (open) this.openEditHistoryWindow();
	else this.closeEditHistoryWindow();
};

DrawTogether.prototype.openEditHistoryWindow = function openEditHistoryWindow() {
	if (!this.editHistoryWindow) return;
	if (typeof $ === "function") {
		$(".favorites-window, .regions-window, .history-window, .public-list-window").hide();
	}
	if (this.animationsWindow) this.animationsWindow.classList.remove("show");
	if (this.layersWindow) this.layersWindow.classList.remove("show");
	if (this.framesWindow) this.framesWindow.classList.remove("show");
	this.editHistoryWindow.classList.add("show");
	if (this.editHistoryButton) this.editHistoryButton.setAttribute("aria-expanded", "true");
	this.startEditHistoryStatusPolling();
	this.updateEditHistoryUI();
};

DrawTogether.prototype.closeEditHistoryWindow = function closeEditHistoryWindow() {
	if (this.editHistoryWindow) this.editHistoryWindow.classList.remove("show");
	if (this.editHistoryButton) this.editHistoryButton.setAttribute("aria-expanded", "false");
	this.stopEditHistoryStatusPolling();
	this.clearEditHistoryRoomStatus();
};

DrawTogether.prototype.updateEditHistoryUI = function updateEditHistoryUI() {
	if (!this.paint) return;
	var undoable = this.getUndoableEdits();
	var redoable = this.getRedoableEdits();
	this.updateEditHistoryToolbar(undoable, redoable);
	if (this.editHistoryWindow && this.editHistoryWindow.classList.contains("show")) {
		this.renderEditHistoryWindow(undoable, redoable);
	}
};

DrawTogether.prototype.updateEditHistoryToolbar = function updateEditHistoryToolbar(undoable, redoable) {
	var connected = this.isEditHistoryConnected();
	var busy = !!this.editHistoryBusy;
	var byName = this.paint.controls && this.paint.controls.byName;
	if (byName) {
		this.updateEditHistoryControl(byName.undo, "undo", undoable, connected, busy);
		this.updateEditHistoryControl(byName.redo, "redo", redoable, connected, busy);
	}
};

DrawTogether.prototype.updateEditHistoryControl = function updateEditHistoryControl(control, kind, items, connected, busy) {
	if (!control || !control.input) return;
	var input = control.input;
	var count = items.length;
	var badge = control.editHistoryBadge;
	if (badge) {
		badge.textContent = count > 99 ? "99+" : String(count);
		badge.style.display = count > 0 ? "" : "none";
	}
	var disabled = !connected || busy || count === 0;
	input.classList.toggle("edit-history-disabled", disabled);
	input.setAttribute("aria-disabled", disabled ? "true" : "false");

	var title;
	if (busy) {
		title = kind === "undo" ? "Undo in progress..." : "Redo in progress...";
	} else if (!connected) {
		title = "Connect to a room to " + kind;
	} else if (count === 0) {
		title = kind === "undo" ? "Nothing to undo" : "Nothing to redo";
	} else {
		var action = this.getEditActionLabel(items[0]);
		var layer = this.getEditLayerLabel(items[0]);
		title = (kind === "undo" ? "Undo " : "Redo ") +
			action.charAt(0).toLowerCase() + action.slice(1) +
			" on " + layer + " (" + count + (kind === "undo" ? " undoable" : " redoable") + ")" +
			(kind === "redo" && !this.isPremium() ? " - Premium" : "");
	}
	input.title = title;
	input.setAttribute("aria-label", title);
};

DrawTogether.prototype.renderEditHistoryWindow = function renderEditHistoryWindow(undoable, redoable) {
	var container = this.editHistoryContainer;
	if (!container) return;
	var windowWasFocused = this.editHistoryWindow.contains(document.activeElement);
	while (container.firstChild) container.removeChild(container.firstChild);

	var connected = this.isEditHistoryConnected();
	var busy = !!this.editHistoryBusy;

	var header = container.appendChild(document.createElement("div"));
	header.className = "edit-history-header";
	var title = header.appendChild(document.createElement("div"));
	title.className = "edit-history-title";
	title.textContent = "Undo history";
	var closeButton = header.appendChild(document.createElement("button"));
	closeButton.type = "button";
	closeButton.className = "edit-history-close";
	closeButton.textContent = "×";
	closeButton.title = "Close undo history";
	closeButton.setAttribute("aria-label", "Close undo history");
	closeButton.addEventListener("click", this.closeEditHistoryWindow.bind(this));

	var note = container.appendChild(document.createElement("p"));
	note.className = "edit-history-note";
	note.textContent = "Only your own unfinalized edits in this room can be undone. Other players' edits and finalized drawings are unaffected. History resets when you leave the room or reconnect.";

	var forecast = this.getEditHistoryFinalizationGuess(undoable);
	if (forecast && forecast.summary && forecast.summary.length) {
		var forecastBox = container.appendChild(document.createElement("div"));
		forecastBox.className = "edit-history-forecast";
		forecastBox.setAttribute("role", "note");
		var forecastTitle = forecastBox.appendChild(document.createElement("div"));
		forecastTitle.className = "edit-history-forecast-title";
		forecastTitle.textContent = "Finalization guess";
		for (var f = 0; f < forecast.summary.length; f++) {
			var forecastLine = forecastBox.appendChild(document.createElement("div"));
			forecastLine.className = "edit-history-forecast-line";
			forecastLine.textContent = forecast.summary[f];
		}
	}

	var actions = container.appendChild(document.createElement("div"));
	actions.className = "edit-history-actions";
	var undoButton = actions.appendChild(document.createElement("button"));
	undoButton.type = "button";
	undoButton.className = "edit-history-action edit-history-undo-action";
	undoButton.textContent = "Undo (" + undoable.length + ")";
	undoButton.disabled = !connected || busy || undoable.length === 0;
	undoButton.title = undoButton.disabled
		? (busy ? "Undo in progress..." : "Nothing to undo")
		: "Undo latest edit";
	undoButton.addEventListener("click", this.requestUndo.bind(this, 1));
	var redoButton = actions.appendChild(document.createElement("button"));
	redoButton.type = "button";
	redoButton.className = "edit-history-action edit-history-redo-action";
	redoButton.textContent = "Redo (" + redoable.length + ")";
	redoButton.disabled = !connected || busy || redoable.length === 0;
	redoButton.title = redoButton.disabled
		? (busy ? "Redo in progress..." : "Nothing to redo")
		: ("Redo next edit" + (this.isPremium() ? "" : " (Premium)"));
	redoButton.addEventListener("click", this.requestRedo.bind(this, 1));

	var feedback = container.appendChild(document.createElement("div"));
	feedback.className = "edit-history-feedback";
	feedback.setAttribute("role", "status");
	feedback.setAttribute("aria-live", "polite");
	if (busy && this.editHistoryPending) {
		var remaining = this.editHistoryPending.remaining;
		var total = this.editHistoryPending.total;
		var typeLabel = this.editHistoryPending.type === "undo" ? "Undo" : "Redo";
		feedback.textContent = typeLabel + "ing " + remaining + " of " + total + " edit" + (total === 1 ? "" : "s") + "...";
	}

	this.appendEditHistorySection(container, "undo", undoable, connected, busy, forecast);
	this.appendEditHistorySection(container, "redo", redoable, connected, busy, null);

	if (windowWasFocused) {
		var focusTarget = !undoButton.disabled ? undoButton : (!redoButton.disabled ? redoButton : closeButton);
		if (focusTarget && focusTarget.focus) {
			try { focusTarget.focus(); } catch (e) {}
		}
	}
};

DrawTogether.prototype.appendEditHistorySection = function appendEditHistorySection(parent, kind, items, connected, busy, forecast) {
	var section = parent.appendChild(document.createElement("div"));
	section.className = "edit-history-section edit-history-" + kind + "-section";
	var heading = section.appendChild(document.createElement("div"));
	heading.className = "edit-history-section-title";
	heading.textContent = (kind === "undo" ? "Can undo (" + items.length + ")" : "Can redo (" + items.length + ")");

	if (items.length === 0) {
		var empty = section.appendChild(document.createElement("div"));
		empty.className = "edit-history-empty";
		empty.textContent = kind === "undo"
			? "Nothing to undo right now. New edits appear here until they are finalized."
			: "Nothing to redo.";
		return;
	}

	var list = section.appendChild(document.createElement("div"));
	list.className = "edit-history-list";
	for (var k = 0; k < items.length; k++) {
		var forecastHint = kind === "undo" && forecast && forecast.rows ? forecast.rows[k] : null;
		list.appendChild(this.buildEditHistoryRow(kind, items[k], k, connected, busy, forecastHint));
	}
};

DrawTogether.prototype.buildEditHistoryRow = function buildEditHistoryRow(kind, drawing, index, connected, busy, forecastHint) {
	var row = document.createElement("button");
	row.type = "button";
	row.className = "edit-history-row edit-history-" + kind + "-row" + (index === 0 ? " next" : "");
	row.disabled = !connected || busy;

	var action = this.getEditActionLabel(drawing);
	var layer = this.getEditLayerLabel(drawing);
	var details = this.getEditDetails(drawing);
	var color = this.getEditColorHex(drawing);

	if (color) {
		var swatch = row.appendChild(document.createElement("span"));
		swatch.className = "edit-history-swatch";
		swatch.style.backgroundColor = color;
		swatch.setAttribute("aria-hidden", "true");
	}

	var main = row.appendChild(document.createElement("span"));
	main.className = "edit-history-row-main";
	var label = main.appendChild(document.createElement("span"));
	label.className = "edit-history-row-label";
	label.textContent = action;
	var meta = main.appendChild(document.createElement("span"));
	meta.className = "edit-history-row-meta";
	meta.textContent = layer + (details ? " · " + details : "");

	if (forecastHint && forecastHint.text) {
		var forecastLabel = main.appendChild(document.createElement("span"));
		forecastLabel.className = "edit-history-row-forecast" + (forecastHint.likelyNextSave ? " risk" : "");
		forecastLabel.textContent = forecastHint.text;
	}

	if (index === 0) {
		var badge = row.appendChild(document.createElement("span"));
		badge.className = "edit-history-next-badge";
		badge.textContent = "Next";
	}

	var steps = index + 1;
	var accessibleLabel;
	if (kind === "undo") {
		accessibleLabel = index === 0
			? "Undo latest edit: " + action + " on " + layer
			: "Undo " + action + " on " + layer + " and " + index + " newer edit" + (index === 1 ? "" : "s");
	} else {
		accessibleLabel = index === 0
			? "Redo next edit: " + action + " on " + layer
			: "Redo " + action + " on " + layer + " and " + index + " earlier undone edit" + (index === 1 ? "" : "s");
	}
	if (forecastHint && forecastHint.text) {
		accessibleLabel += ". " + forecastHint.text;
	}
	row.title = accessibleLabel;
	row.setAttribute("aria-label", accessibleLabel);
	if (kind === "undo") row.addEventListener("click", this.requestUndo.bind(this, steps));
	else row.addEventListener("click", this.requestRedo.bind(this, steps));
	return row;
};

DrawTogether.prototype.cancelEditHistoryOperation = function cancelEditHistoryOperation() {
	this.editHistoryBusy = false;
	this.editHistoryPending = null;
	if (this.editHistoryTimeout) {
		clearTimeout(this.editHistoryTimeout);
		this.editHistoryTimeout = null;
	}
};

DrawTogether.prototype.beginEditHistoryOperation = function beginEditHistoryOperation(type, steps) {
	this.cancelEditHistoryOperation();
	this.editHistoryBusy = true;
	this.editHistoryPending = { type: type, remaining: steps, total: steps };
	this.editHistoryTimeout = setTimeout(function () {
		if (!this.editHistoryBusy) return;
		this.cancelEditHistoryOperation();
		this.updateEditHistoryUI();
	}.bind(this), Math.max(4000, steps * 250 + 2000));
};

DrawTogether.prototype.finishEditHistoryStep = function finishEditHistoryStep(type) {
	if (!this.editHistoryBusy || !this.editHistoryPending || this.editHistoryPending.type !== type) return;
	this.editHistoryPending.remaining--;
	if (this.editHistoryPending.remaining <= 0) {
		this.cancelEditHistoryOperation();
	}
};

DrawTogether.prototype.requestUndo = function requestUndo(steps) {
	if (!this.isEditHistoryConnected() || this.editHistoryBusy) return;
	var count = this.getUndoableEdits().length;
	steps = Math.min(Number(steps) || 1, count);
	if (steps < 1) return;
	this.beginEditHistoryOperation("undo", steps);
	var socket = this.network.socket;
	for (var k = 0; k < steps; k++) socket.emit("undo");
};

DrawTogether.prototype.requestRedo = function requestRedo(steps) {
	if (!this.isEditHistoryConnected() || this.editHistoryBusy) return;
	if (!this.isPremium()) {
		this.requirePremium("Redo");
		return;
	}
	var count = this.getRedoableEdits().length;
	steps = Math.min(Number(steps) || 1, count);
	if (steps < 1) return;
	this.beginEditHistoryOperation("redo", steps);
	var socket = this.network.socket;
	for (var k = 0; k < steps; k++) socket.emit("redo");
};

DrawTogether.prototype.handleUndoDrawings = function handleUndoDrawings(id, all) {
	var own = this.isOwnEditSocketId(id);
	var removed = null;
	var undoable = this.getUndoableEdits();
	if (own && !all && undoable.length) removed = undoable[0];

	this.paint.undodrawings(id, all);

	if (own) {
		var redoStack = this.getEditRedoStack();
		if (all) {
			this.editRedoStack = [];
			this.cancelEditHistoryOperation();
		} else {
			if (removed) redoStack.push({ drawing: removed, room: this.current_room });
			this.finishEditHistoryStep("undo");
		}
		this.updateEditHistoryUI();
	}
};

DrawTogether.prototype.handleRedoDrawings = function handleRedoDrawings(id, drawing) {
	if (!drawing) return;
	var decoded = this.decodeDrawings([drawing])[0];
	this.paint.redodrawings(id, decoded);
	if (this.isOwnEditSocketId(id)) {
		var redoStack = this.getEditRedoStack();
		if (redoStack.length) redoStack.pop();
		this.finishEditHistoryStep("redo");
		this.updateEditHistoryUI();
	}
};

DrawTogether.prototype.noteOwnEditAdded = function noteOwnEditAdded(socketId) {
	if (this.isOwnEditSocketId(socketId)) {
		this.editRedoStack = [];
		this.updateEditHistoryUI();
	}
};

DrawTogether.prototype.noteOwnPathStarted = function noteOwnPathStarted() {
	this.editRedoStack = [];
	this.updateEditHistoryUI();
};

DrawTogether.prototype.pruneEditRedoStack = function pruneEditRedoStack() {
	var redoStack = this.getEditRedoStack();
	if (!redoStack.length) return;
	var filtered = [];
	for (var k = 0; k < redoStack.length; k++) {
		var entry = redoStack[k];
		var drawing = entry && entry.drawing;
		if (!drawing) continue;
		var layerId = drawing.layer;
		if (layerId === undefined || layerId === null || layerId === "") {
			filtered.push(entry);
			continue;
		}
		var parsed = parseInt(layerId, 10);
		if (!isNaN(parsed) && this.paint.layerStates && this.paint.layerStates[parsed]) {
			filtered.push(entry);
		}
	}
	this.editRedoStack = filtered;
};

DrawTogether.prototype.resetEditHistory = function resetEditHistory() {
	this.cancelEditHistoryOperation();
	this.editRedoStack = [];
	if (typeof this.clearEditHistoryRoomStatus === "function") this.clearEditHistoryRoomStatus();
	this.updateEditHistoryUI();
};
