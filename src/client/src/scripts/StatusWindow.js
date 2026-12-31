/*
	Read-only "Status & About" window for issue #269.

	Shows a sanitized snapshot of client/build state, connection/account state,
	paint/layer state, local tile cache state and the server room save buffer.
	It never exposes session keys, JWTs, email addresses, passwords or keys.
*/

DrawTogether.prototype.PROJECT_URL = "https://github.com/Squarific/Anondraw";
DrawTogether.prototype.LICENSE_URL = "https://github.com/Squarific/Anondraw/blob/main/LICENSE.md";
DrawTogether.prototype.ACKNOWLEDGEMENTS_URL = "https://github.com/Squarific/Anondraw/blob/main/ACKNOWLEDGEMENTS.md";

DrawTogether.prototype.isStatusWindowOpen = function isStatusWindowOpen() {
	return !!(this.statusWindow && this.statusWindow.style.display === "block");
};

DrawTogether.prototype.createStatusWindow = function createStatusWindow() {
	var self = this;
	var statusWindow = this.container.appendChild(document.createElement("div"));
	statusWindow.className = "drawtogether-window drawtogether-statuswindow";
	statusWindow.setAttribute("role", "dialog");
	statusWindow.setAttribute("aria-modal", "true");
	statusWindow.setAttribute("aria-labelledby", "drawtogether-status-title");
	statusWindow.tabIndex = -1;
	this.statusWindow = statusWindow;

	var container = statusWindow.appendChild(document.createElement("div"));
	container.className = "drawtogether-status-container";
	var closeButton = this.createDialogCloseButton(container, "status & about", this.closeStatusWindow.bind(this));
	this.statusCloseButton = closeButton;

	var header = container.appendChild(document.createElement("div"));
	header.className = "drawtogether-status-header";
	var title = header.appendChild(document.createElement("h1"));
	title.id = "drawtogether-status-title";
	title.textContent = "Status & About";
	var subtitle = header.appendChild(document.createElement("p"));
	subtitle.className = "drawtogether-status-subtitle";
	subtitle.textContent = "A read-only view of your client, session, paint cache and room save queue. No account keys, email addresses or passwords are shown.";

	var toolbar = container.appendChild(document.createElement("div"));
	toolbar.className = "drawtogether-status-toolbar";

	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button drawtogether-status-action";
	refreshButton.textContent = "Refresh now";
	refreshButton.addEventListener("click", function () {
		this.refreshStatusWindow(true);
	}.bind(this));

	var copyButton = toolbar.appendChild(document.createElement("button"));
	copyButton.type = "button";
	copyButton.className = "drawtogether-button drawtogether-status-action";
	copyButton.textContent = "Copy summary";
	copyButton.title = "Copy a sanitized, read-only status summary for bug reports";
	copyButton.addEventListener("click", function () {
		this.copyStatusSummary();
	}.bind(this));

	var updated = container.appendChild(document.createElement("div"));
	updated.className = "drawtogether-status-updated";
	updated.setAttribute("aria-live", "off");
	this.statusUpdated = updated;

	var feedback = container.appendChild(document.createElement("div"));
	feedback.className = "drawtogether-status-feedback";
	feedback.setAttribute("role", "status");
	feedback.setAttribute("aria-live", "polite");
	this.statusFeedback = feedback;

	var sections = container.appendChild(document.createElement("div"));
	sections.className = "drawtogether-status-sections";
	this.statusSections = sections;

	statusWindow.addEventListener("keydown", function (event) {
		var key = event.keyCode || event.which;
		if (key === 27) {
			event.preventDefault();
			event.stopPropagation();
			this.closeStatusWindow();
			return;
		}
		if (key === 9) {
			var focusable = statusWindow.querySelectorAll("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])");
			if (!focusable.length) return;
			var first = focusable[0];
			var last = focusable[focusable.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}.bind(this));

	document.addEventListener("visibilitychange", function () {
		if (!this.isStatusWindowOpen()) return;
		if (document.hidden) {
			this.stopStatusPolling();
			this.clearStatusRequest();
		} else {
			this.startStatusPolling();
			this.refreshStatusWindow(true);
		}
	}.bind(this));
};

DrawTogether.prototype.openStatusWindow = function openStatusWindow() {
	if (!this.statusWindow) return;

	this.statusPreviousFocus = document.activeElement;
	this.statusWindow.style.display = "block";
	if (this.paint) this.paint.shortcutsDisabled = true;
	this.setStatusFeedback("");
	this.renderStatusWindow();
	this.refreshStatusWindow(true);
	this.startStatusPolling();
	if (this.statusCloseButton && typeof this.statusCloseButton.focus === "function") {
		this.statusCloseButton.focus();
	}
	ga("send", "event", "openwindow", "status");
};

DrawTogether.prototype.closeStatusWindow = function closeStatusWindow() {
	if (!this.isStatusWindowOpen()) return;

	this.stopStatusPolling();
	this.clearStatusRequest();
	this.statusWindow.style.display = "";
	if (this.statusFeedback) this.statusFeedback.textContent = "";
	if (this.paint && !(this.keybindingsWindow && this.keybindingsWindow.style.display === "block")) {
		this.paint.shortcutsDisabled = false;
	}
	var previousFocus = this.statusPreviousFocus;
	this.statusPreviousFocus = null;
	if (previousFocus && previousFocus.focus && document.body.contains(previousFocus)) {
		try { previousFocus.focus(); } catch (e) {}
	}
};

DrawTogether.prototype.startStatusPolling = function startStatusPolling() {
	this.stopStatusPolling();
	this.statusPollTimer = setInterval(function () {
		if (!this.isStatusWindowOpen() || document.hidden) return;
		this.refreshStatusWindow(false);
	}.bind(this), 1000);
};

DrawTogether.prototype.stopStatusPolling = function stopStatusPolling() {
	if (this.statusPollTimer) {
		clearInterval(this.statusPollTimer);
		this.statusPollTimer = null;
	}
};

DrawTogether.prototype.clearStatusRequest = function clearStatusRequest() {
	this.statusRequestId = (this.statusRequestId || 0) + 1;
	this.statusRoomStatusPending = false;
	if (this.statusRequestTimeout) {
		clearTimeout(this.statusRequestTimeout);
		this.statusRequestTimeout = null;
	}
};

DrawTogether.prototype.setStatusFeedback = function setStatusFeedback(message, isError) {
	if (!this.statusFeedback) return;
	if (this.statusFeedbackTimeout) {
		clearTimeout(this.statusFeedbackTimeout);
		this.statusFeedbackTimeout = null;
	}
	this.statusFeedback.textContent = message || "";
	this.statusFeedback.classList.toggle("drawtogether-status-feedback-error", !!isError);
	if (message) {
		this.statusFeedbackTimeout = setTimeout(function () {
			this.statusFeedbackTimeout = null;
			if (this.statusFeedback) {
				this.statusFeedback.textContent = "";
				this.statusFeedback.classList.remove("drawtogether-status-feedback-error");
			}
		}.bind(this), 5000);
	}
};

DrawTogether.prototype.refreshStatusWindow = function refreshStatusWindow(forceServerRequest) {
	if (!this.isStatusWindowOpen()) return;

	this.renderStatusWindow();
	this.requestRoomStatus(forceServerRequest);
};

DrawTogether.prototype.requestRoomStatus = function requestRoomStatus(forceServerRequest) {
	if (!this.isStatusWindowOpen() || document.hidden) return;

	var self = this;
	var socket = this.network && this.network.socket ? this.network.socket : null;

	if (!socket || !socket.connected) {
		this.clearStatusRequest();
		this.statusRoomStatus = null;
		this.statusRoomStatusError = this.current_room
			? "Not connected to the realtime server."
			: "Not connected to a room yet.";
		this.renderStatusWindow();
		return;
	}

	if (!this.current_room) {
		this.clearStatusRequest();
		this.statusRoomStatus = null;
		this.statusRoomStatusError = "Not in a room yet.";
		this.renderStatusWindow();
		return;
	}

	if (this.statusRoomStatusPending && !forceServerRequest) return;
	if (this.statusRoomStatusPending) this.clearStatusRequest();

	var requestId = ++this.statusRequestId;
	this.statusRoomStatusPending = true;
	this.statusRequestTimeout = setTimeout(function () {
		if (self.statusRequestId !== requestId) return;
		self.statusRoomStatusPending = false;
		self.statusRequestTimeout = null;
		self.statusRoomStatus = null;
		self.statusRoomStatusError = "Timed out waiting for room status from the server.";
		self.renderStatusWindow();
	}.bind(this), 3000);

	socket.emit("roomstatus", function (data) {
		if (self.statusRequestId !== requestId) return;
		self.statusRoomStatusPending = false;
		if (self.statusRequestTimeout) {
			clearTimeout(self.statusRequestTimeout);
			self.statusRequestTimeout = null;
		}
		if (!data || data.error) {
			self.statusRoomStatus = null;
			self.statusRoomStatusError = (data && data.error) ? String(data.error) : "Server returned no room status.";
		} else {
			self.statusRoomStatus = data;
			self.statusRoomStatusReceivedAt = Date.now();
			self.statusRoomStatusError = null;
		}
		self.renderStatusWindow();
	});
};

DrawTogether.prototype.getStatusSnapshot = function getStatusSnapshot() {
	var now = Date.now();
	var build = typeof this.getClientVersionInfo === "function"
		? this.getClientVersionInfo()
		: {
			version: "",
			commit: "",
			builtAt: "",
			clientVersion: this.CLIENT_VERSION
		};

	var socket = this.network && this.network.socket ? this.network.socket : null;
	var connected = !!(socket && socket.connected);
	var connectionState = "Not connected";
	if (connected) {
		connectionState = "Connected";
	} else if (socket) {
		if (socket.io && socket.io._reconnecting) {
			connectionState = "Reconnecting";
		} else if (socket.io && socket.io._readyState === "opening") {
			connectionState = "Connecting";
		} else {
			connectionState = "Disconnected";
		}
	}
	var transport = "";
	if (socket && socket.io && socket.io.engine && socket.io.engine.transport) {
		transport = socket.io.engine.transport.name || "";
	}

	var loggedIn = !!(this.account && this.account.uKey);
	var accountId = loggedIn && this.account.id ? String(this.account.id) : "";
	var displayName = "";
	if (loggedIn && accountId && typeof this.playerFromUserId === "function") {
		var selfPlayer = this.playerFromUserId(this.account.id);
		if (selfPlayer && selfPlayer.name) displayName = selfPlayer.name;
	}
	if (!displayName && this.controls && this.controls.byName && this.controls.byName.name && this.controls.byName.name.input) {
		displayName = this.controls.byName.name.input.value || "";
	}
	if (!displayName) displayName = localStorage.getItem("drawtogether-name") || "";

	var paint = this.paint || {};
	var layerOrder = Array.isArray(paint.layerOrder) ? paint.layerOrder : [];
	var layers = [];
	var totalLoadedChunks = 0;
	var hiddenLayerCount = 0;
	var maxLoadedChunks = null;
	for (var k = 0; k < layerOrder.length; k++) {
		var layerId = layerOrder[k];
		var layerState = paint.layerStates ? paint.layerStates[layerId] : null;
		if (!layerState) continue;
		var background = layerState.background || null;
		var loadedChunks = background && typeof background.chunkCount === "function" ? background.chunkCount() : 0;
		if (background && background.settings && typeof background.settings.maxLoadedChunks === "number") {
			if (maxLoadedChunks === null) maxLoadedChunks = background.settings.maxLoadedChunks;
		}
		var layerVisible = true;
		if (typeof paint.isLayerVisible === "function") layerVisible = !!paint.isLayerVisible(layerId);
		else if (paint.hiddenLayers) layerVisible = !paint.hiddenLayers[layerId];
		if (!layerVisible) hiddenLayerCount++;
		totalLoadedChunks += loadedChunks;
		layers.push({
			id: layerId,
			name: layerState.name || ("Layer " + (Number(layerId) + 1)),
			active: layerId === paint.activeLayerId,
			visible: layerVisible,
			loadedChunks: loadedChunks
		});
	}
	if (maxLoadedChunks === null && paint.public && paint.public.settings && typeof paint.public.settings.maxLoadedChunks === "number") {
		maxLoadedChunks = paint.public.settings.maxLoadedChunks;
	}
	if (maxLoadedChunks === null) maxLoadedChunks = 0;

	var activeLayerState = typeof paint.getActiveLayerState === "function" ? paint.getActiveLayerState() : null;
	var activeLayerName = "";
	if (activeLayerState) activeLayerName = activeLayerState.name || "";
	else if (paint.layerStates && paint.layerStates[paint.activeLayerId]) activeLayerName = paint.layerStates[paint.activeLayerId].name || "";

	var view = paint.public || null;
	var center = null;
	if (typeof this.getCurrentLocation === "function") {
		try { center = this.getCurrentLocation(); } catch (e) { center = null; }
	}

	var publicDrawings = Array.isArray(paint.publicdrawings) ? paint.publicdrawings.length : 0;
	var activeRemotePaths = paint.paths && typeof paint.paths === "object" ? Object.keys(paint.paths).length : 0;
	var activeLocalPaths = Array.isArray(paint.localUserPaths) ? paint.localUserPaths.length : 0;
	var localDrawings = Array.isArray(paint.localDrawings) ? paint.localDrawings.length : 0;
	var eraserPreviews = Array.isArray(paint.eraserPreviews) ? paint.eraserPreviews.length : 0;
	var tool = paint.current_tool || "unknown";
	var cursorTool = typeof paint.getCursorTool === "function" ? paint.getCursorTool() : tool;

	var server = null;
	if (this.statusRoomStatusError) {
		server = { available: false, error: this.statusRoomStatusError };
	} else if (this.statusRoomStatus) {
		var raw = this.statusRoomStatus;
		var receivedAt = this.statusRoomStatusReceivedAt || now;
		var elapsed = Math.max(0, now - receivedAt);
		var thresholds = raw.thresholds || {};
		var cacheLength = typeof thresholds.cacheLength === "number" ? thresholds.cacheLength : 4000;
		var partsPerDrawing = typeof thresholds.partsPerDrawing === "number" ? thresholds.partsPerDrawing : 10;
		var cacheIgnore = typeof thresholds.cacheIgnore === "number" ? thresholds.cacheIgnore : 200;
		var retryWaitMs = typeof thresholds.retryWaitMs === "number" ? thresholds.retryWaitMs : 20000;
		var pendingDrawings = typeof raw.pendingDrawings === "number" ? raw.pendingDrawings : 0;
		var currentParts = typeof raw.currentParts === "number" ? raw.currentParts : 0;
		var ignoreCache = !!raw.ignoreCache;
		var sending = !!raw.sending;
		var isGameRoom = !!raw.isGameRoom;
		var partsOk = !!raw.partsOk;
		var countOk = !!raw.countOk;
		var cooldownRemainingMs = typeof raw.cooldownRemainingMs === "number"
			? Math.max(0, raw.cooldownRemainingMs - elapsed)
			: 0;
		var thresholdsOk = (partsOk || ignoreCache) && (countOk || ignoreCache);
		server = {
			available: true,
			room: raw.room ? String(raw.room) : (this.current_room || ""),
			at: typeof raw.at === "number" ? raw.at : receivedAt,
			receivedAt: receivedAt,
			pendingDrawings: pendingDrawings,
			currentParts: currentParts,
			livePaths: typeof raw.livePaths === "number" ? raw.livePaths : 0,
			sending: sending,
			sendLength: typeof raw.sendLength === "number" ? raw.sendLength : 0,
			ignoreCache: ignoreCache,
			lastSendAt: typeof raw.lastSendAt === "number" ? raw.lastSendAt : null,
			isGameRoom: isGameRoom,
			partsOk: partsOk,
			countOk: countOk,
			cooldownOk: cooldownRemainingMs <= 0,
			cooldownRemainingMs: cooldownRemainingMs,
			remainingParts: typeof raw.remainingParts === "number" ? raw.remainingParts : Math.max(0, cacheLength + 1 - currentParts),
			remainingDrawings: typeof raw.remainingDrawings === "number" ? raw.remainingDrawings : Math.max(0, cacheIgnore + 1 - pendingDrawings),
			canSaveNow: !isGameRoom && !sending && thresholdsOk && cooldownRemainingMs <= 0,
			thresholds: {
				cacheLength: cacheLength,
				partsPerDrawing: partsPerDrawing,
				cacheIgnore: cacheIgnore,
				retryWaitMs: retryWaitMs
			}
		};
	} else {
		server = { available: false, error: "Waiting for server room status..." };
	}

	var lastFinalize = this.lastFinalize ? {
		time: this.lastFinalize.time,
		amountToKeep: this.lastFinalize.amountToKeep
	} : null;

	var players = [];
	if (Array.isArray(this.playerList)) {
		for (var pIndex = 0; pIndex < this.playerList.length; pIndex++) {
			var listedPlayer = this.playerList[pIndex];
			if (!listedPlayer) continue;
			var listedName = typeof this.getDisplayName === "function"
				? this.getDisplayName(listedPlayer)
				: (listedPlayer.name || "Unknown");
			var listedVersion = typeof this.formatClientVersion === "function"
				? this.formatClientVersion(listedPlayer.clientversion, true)
				: "Not reported";
			players.push({
				id: listedPlayer.id ? String(listedPlayer.id) : "",
				name: listedName || "Unknown",
				isSelf: !!(socket && listedPlayer.id && socket.id && String(listedPlayer.id) === String(socket.id)),
				version: listedVersion
			});
		}
	}

	return {
		generatedAt: now,
		build: build,
		connection: {
			state: connectionState,
			connected: connected,
			socketId: socket && (socket.id || (socket.io && socket.io.engine && socket.io.engine.id))
				? String(socket.id || (socket.io && socket.io.engine && socket.io.engine.id))
				: "",
			serverUrl: socket && socket.io && socket.io.uri ? String(socket.io.uri) : "",
			transport: transport,
			room: this.current_room ? String(this.current_room) : "",
			onlinePlayers: Array.isArray(this.playerList) ? this.playerList.length : 0,
			players: players
		},
		account: {
			loggedIn: loggedIn,
			id: accountId,
			displayName: displayName,
			reputation: typeof this.reputation === "number" ? this.reputation : 0,
			memberLevel: typeof this.memberlevel === "number" ? this.memberlevel : 0,
			ink: typeof this.ink === "number" ? Math.floor(this.ink) : 0
		},
		paint: {
			tool: tool,
			cursorTool: cursorTool,
			size: typeof paint.current_size === "number" ? paint.current_size : 0,
			activeLayerId: paint.activeLayerId,
			activeLayerName: activeLayerName,
			layerCount: layers.length,
			hiddenLayerCount: hiddenLayerCount,
			cameraTopLeftX: view && typeof view.leftTopX === "number" ? view.leftTopX : 0,
			cameraTopLeftY: view && typeof view.leftTopY === "number" ? view.leftTopY : 0,
			cameraCenterX: center && typeof center[0] === "number" ? center[0] : null,
			cameraCenterY: center && typeof center[1] === "number" ? center[1] : null,
			zoom: view && typeof view.zoom === "number" ? view.zoom : 1,
			isDrawing: !!this.isDrawing,
			isAfk: !!this.isAfk,
			movePlacementActive: !!paint.movePlacement,
			imagePlacementActive: !!paint.imagePlacement
		},
		cache: {
			publicDrawings: publicDrawings,
			activeRemotePaths: activeRemotePaths,
			activeLocalPaths: activeLocalPaths,
			localDrawings: localDrawings,
			eraserPreviews: eraserPreviews,
			totalLoadedChunks: totalLoadedChunks,
			maxLoadedChunks: maxLoadedChunks,
			layers: layers,
			lastFinalize: lastFinalize
		},
		server: server
	};
};

DrawTogether.prototype.describeRoomStatus = function describeRoomStatus(server) {
	if (!server || !server.available) {
		return {
			summary: server && server.error ? server.error : "Waiting for server room status...",
			blockers: [],
			thresholdsText: "",
			lastSendText: "Unavailable"
		};
	}

	var thresholdsText = "Save checks require more than " + server.thresholds.cacheLength +
		" parts and more than " + server.thresholds.cacheIgnore +
		" drawings, with at least " + Math.round(server.thresholds.retryWaitMs / 1000) +
		"s between saves. Game rooms are not saved by this buffer.";
	var lastSendText = server.lastSendAt
		? statusFormatDateTime(server.lastSendAt) + " (" + statusFormatRelativeTime(server.lastSendAt, Date.now()) + ")"
		: "None since server started";
	var blockers = [];

	if (server.isGameRoom) {
		blockers.push("Game rooms are not persisted by the room save buffer.");
		return {
			summary: "Game room: not saved through the room cache.",
			blockers: blockers,
			thresholdsText: thresholdsText,
			lastSendText: lastSendText
		};
	}

	if (server.sending) {
		var sendingText = server.sendLength > 0
			? "Saving now: " + statusFormatCount(server.sendLength) + " drawing(s) are being sent to the image server."
			: "Saving now: a save is in progress.";
		return {
			summary: sendingText,
			blockers: blockers,
			thresholdsText: thresholdsText,
			lastSendText: lastSendText
		};
	}

	var ignoreNote = "";
	if (server.ignoreCache) {
		ignoreNote = "Forced sync is requested and bypasses the part and drawing thresholds.";
	} else {
		if (!server.partsOk) {
			blockers.push(server.remainingParts + " more part(s) needed (currently " + server.currentParts + ", must exceed " + server.thresholds.cacheLength + ").");
		}
		if (!server.countOk) {
			blockers.push(server.remainingDrawings + " more drawing(s) needed (currently " + server.pendingDrawings + ", must exceed " + server.thresholds.cacheIgnore + ").");
		}
	}
	if (server.cooldownRemainingMs > 0) {
		blockers.push(Math.ceil(server.cooldownRemainingMs / 1000) + "s cooldown remaining after the last server save.");
	}

	if (server.canSaveNow) {
		return {
			summary: "Eligible now: the next added drawing can start a save.",
			blockers: blockers,
			thresholdsText: thresholdsText,
			lastSendText: lastSendText,
			note: ignoreNote
		};
	}

	var summary = "Not saving yet — the remaining checks are listed below.";
	if (ignoreNote) summary += " " + ignoreNote;

	return {
		summary: summary,
		blockers: blockers,
		thresholdsText: thresholdsText,
		lastSendText: lastSendText,
		note: ignoreNote
	};
};

function statusFormatCount(value) {
	if (typeof value !== "number" || !isFinite(value)) return String(value);
	return value.toLocaleString();
}

function statusFormatClock(timestamp) {
	var date = new Date(timestamp);
	if (isNaN(date.getTime())) return "Unknown";
	return date.toLocaleTimeString();
}

function statusFormatDateTime(timestamp) {
	var date = new Date(timestamp);
	if (isNaN(date.getTime())) return "Unknown";
	return date.toLocaleString();
}

function statusFormatRelativeTime(timestamp, now) {
	var diff = Math.max(0, now - timestamp);
	if (diff < 1000) return "just now";
	var seconds = Math.floor(diff / 1000);
	if (seconds < 60) return seconds + "s ago";
	var minutes = Math.floor(seconds / 60);
	if (minutes < 60) return minutes + "m ago";
	var hours = Math.floor(minutes / 60);
	if (hours < 24) return hours + "h ago";
	return Math.floor(hours / 24) + "d ago";
}

DrawTogether.prototype.addStatusSection = function addStatusSection(parent, title) {
	var section = parent.appendChild(document.createElement("section"));
	section.className = "drawtogether-status-section";
	var heading = section.appendChild(document.createElement("h2"));
	heading.textContent = title;
	return section;
};

DrawTogether.prototype.addStatusSubheading = function addStatusSubheading(section, title) {
	var heading = section.appendChild(document.createElement("h3"));
	heading.className = "drawtogether-status-subheading";
	heading.textContent = title;
	return heading;
};

DrawTogether.prototype.addStatusRows = function addStatusRows(section, rows) {
	var list = section.appendChild(document.createElement("dl"));
	list.className = "drawtogether-status-grid";
	for (var k = 0; k < rows.length; k++) {
		var row = rows[k];
		var label = list.appendChild(document.createElement("dt"));
		label.textContent = row.label;
		var value = list.appendChild(document.createElement("dd"));
		if (row.value && typeof row.value === "object" && row.value.nodeType) {
			value.appendChild(row.value);
		} else {
			value.textContent = row.value === undefined || row.value === null || row.value === "" ? "—" : String(row.value);
		}
	}
	return list;
};

DrawTogether.prototype.addStatusNote = function addStatusNote(section, text, extraClass) {
	var note = section.appendChild(document.createElement("p"));
	note.className = "drawtogether-status-note" + (extraClass ? " " + extraClass : "");
	note.textContent = text;
	return note;
};

DrawTogether.prototype.createStatusLink = function createStatusLink(href, text) {
	var link = document.createElement("a");
	link.href = href;
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.textContent = text;
	return link;
};

DrawTogether.prototype.renderStatusWindow = function renderStatusWindow() {
	if (!this.statusWindow || !this.statusSections) return;

	var snapshot = this.getStatusSnapshot();
	if (this.statusUpdated) {
		this.statusUpdated.textContent = "Refreshes every second while this window is open · last updated " + statusFormatClock(snapshot.generatedAt);
	}

	var sections = this.statusSections;
	while (sections.firstChild) sections.removeChild(sections.firstChild);

	// Build, connection and room
	var clientSection = this.addStatusSection(sections, "Client & connection");
	var build = snapshot.build;
	var builtAtText = build.builtAt && !isNaN(new Date(build.builtAt).getTime())
		? statusFormatDateTime(Date.parse(build.builtAt))
		: "Unavailable";
	var connection = snapshot.connection;
	var connectionText = connection.state;
	if (connection.socketId) connectionText += " · socket " + connection.socketId;
	this.addStatusRows(clientSection, [
		{ label: "Build version", value: build.version || "Unavailable" },
		{ label: "Build time", value: builtAtText },
		{ label: "Source commit", value: build.commit || "Unavailable in this build" },
		{ label: "Client feature version", value: build.clientVersion },
		{ label: "Connection", value: connectionText },
		{ label: "Realtime server", value: connection.serverUrl || "Not connected" },
		{ label: "Transport", value: connection.transport || "—" },
		{ label: "Room", value: connection.room || "Not in a room" },
		{ label: "Online players", value: statusFormatCount(connection.onlinePlayers) }
	]);

	var playersSection = this.addStatusSection(sections, "Players in room");
	if (!connection.players.length) {
		this.addStatusNote(playersSection, "No players are listed in this room.");
	} else {
		var playerRows = [];
		for (var pIndex = 0; pIndex < connection.players.length; pIndex++) {
			var listedPlayer = connection.players[pIndex];
			playerRows.push({
				label: listedPlayer.name + (listedPlayer.isSelf ? " (you)" : ""),
				value: listedPlayer.version
			});
		}
		this.addStatusRows(playersSection, playerRows);
	}

	// Session/account and player status
	var sessionSection = this.addStatusSection(sections, "Session & player");
	var account = snapshot.account;
	var memberText = account.memberLevel > 0
		? account.memberLevel + " (Premium)"
		: "0 (Standard)";
	this.addStatusRows(sessionSection, [
		{ label: "Session", value: account.loggedIn ? "Logged in" : "Guest" },
		{ label: "Account ID", value: account.loggedIn ? (account.id || "Loading…") : "Not applicable" },
		{ label: "Display name", value: account.displayName || "—" },
		{ label: "Reputation", value: statusFormatCount(account.reputation) },
		{ label: "Member level", value: memberText },
		{ label: "Ink balance", value: statusFormatCount(account.ink) + " / 200,000" },
		{ label: "Drawing status", value: snapshot.paint.isDrawing ? "Drawing" : "Idle" },
		{ label: "AFK", value: snapshot.paint.isAfk ? "Yes" : "No" }
	]);

	// Paint/layer/view state
	var paintSection = this.addStatusSection(sections, "Paint & layers");
	var paint = snapshot.paint;
	var toolText = paint.tool;
	if (paint.cursorTool && paint.cursorTool !== paint.tool) toolText += " (placement cursor: " + paint.cursorTool + ")";
	var activeLayerText = paint.activeLayerName
		? paint.activeLayerName + " (id " + paint.activeLayerId + ")"
		: "id " + paint.activeLayerId;
	var cameraText = statusFormatCount(paint.cameraTopLeftX) + ", " + statusFormatCount(paint.cameraTopLeftY);
	var centerText = paint.cameraCenterX !== null && paint.cameraCenterY !== null
		? statusFormatCount(paint.cameraCenterX) + ", " + statusFormatCount(paint.cameraCenterY)
		: "—";
	var placements = [];
	if (paint.movePlacementActive) placements.push("move/copy placement");
	if (paint.imagePlacementActive) placements.push("image import placement");
	this.addStatusRows(paintSection, [
		{ label: "Current tool", value: toolText },
		{ label: "Brush size", value: statusFormatCount(paint.size) },
		{ label: "Active layer", value: activeLayerText },
		{ label: "Layers", value: statusFormatCount(paint.layerCount) + " total · " + statusFormatCount(paint.hiddenLayerCount) + " hidden" },
		{ label: "Camera top-left", value: cameraText },
		{ label: "View center", value: centerText },
		{ label: "Zoom", value: numberToFixed(paint.zoom, 2) + "x" },
		{ label: "Pending placements", value: placements.length ? placements.join(", ") : "None" }
	]);

	// Drawing cache and server persistence
	var cacheSection = this.addStatusSection(sections, "Drawing cache & server persistence");
	var cache = snapshot.cache;
	var finalizeText = "No finalize received this session";
	if (cache.lastFinalize) {
		finalizeText = statusFormatClock(cache.lastFinalize.time) + " — kept " +
			statusFormatCount(cache.lastFinalize.amountToKeep) + " drawing(s) after finalize";
	}
	this.addStatusRows(cacheSection, [
		{ label: "Unfinalized drawings", value: statusFormatCount(cache.publicDrawings) + " (confirmed by server, not yet baked into background tiles)" },
		{ label: "Active remote paths", value: statusFormatCount(cache.activeRemotePaths) },
		{ label: "Active local paths", value: statusFormatCount(cache.activeLocalPaths) },
		{ label: "Drawings awaiting ack", value: statusFormatCount(cache.localDrawings) },
		{ label: "Eraser preview states", value: statusFormatCount(cache.eraserPreviews) },
		{ label: "Loaded background chunks", value: statusFormatCount(cache.totalLoadedChunks) + " across " + statusFormatCount(cache.layers.length) + " layer(s)" },
		{ label: "Loaded chunks setting", value: statusFormatCount(cache.maxLoadedChunks) + " per tile surface" },
		{ label: "Last finalize receipt", value: finalizeText }
	]);
	this.addStatusNote(cacheSection, "Loaded background chunks are cached image tiles for each layer; unfinalized drawings and live paths are separate in-memory drawing objects.", "drawtogether-status-hint");

	if (cache.layers.length) {
		var layerList = cacheSection.appendChild(document.createElement("ul"));
		layerList.className = "drawtogether-status-layer-list";
		for (var layerIndex = 0; layerIndex < cache.layers.length; layerIndex++) {
			var layer = cache.layers[layerIndex];
			var layerItem = layerList.appendChild(document.createElement("li"));
			var tags = [];
			if (layer.active) tags.push("active");
			tags.push(layer.visible ? "visible" : "hidden");
			layerItem.textContent = layer.name + " (id " + layer.id + ", " + tags.join(", ") + "): " +
				statusFormatCount(layer.loadedChunks) + " loaded background chunk(s)";
		}
	}

	var server = snapshot.server;
	var serverDescription = this.describeRoomStatus(server);
	this.addStatusSubheading(cacheSection, "Server persistence for this room");

	if (!server || !server.available) {
		this.addStatusRows(cacheSection, [
			{ label: "Server room status", value: server && server.error ? server.error : "Unavailable" }
		]);
	} else {
		var lastSendText = serverDescription.lastSendText;
		var saveProgressText = server.sending
			? "Yes — " + statusFormatCount(server.sendLength) + " drawing(s) being sent"
			: "No";
		this.addStatusRows(cacheSection, [
			{ label: "Server room", value: server.room || "—" },
			{ label: "Pending buffer", value: statusFormatCount(server.pendingDrawings) + " drawing(s) · " + statusFormatCount(server.currentParts) + " part(s)" },
			{ label: "Live paths on server", value: statusFormatCount(server.livePaths) },
			{ label: "Save in progress", value: saveProgressText },
			{ label: "Last server save attempt", value: lastSendText },
			{ label: "Forced sync requested", value: server.ignoreCache ? "Yes (bypasses part and drawing thresholds)" : "No" },
			{ label: "Save rules", value: serverDescription.thresholdsText }
		]);
		this.addStatusNote(cacheSection, serverDescription.summary, "drawtogether-status-save-state" + (server.canSaveNow ? " is-ready" : ""));
		if (serverDescription.blockers && serverDescription.blockers.length && !server.isGameRoom && !server.sending && !server.canSaveNow) {
			var blockerList = cacheSection.appendChild(document.createElement("ul"));
			blockerList.className = "drawtogether-status-blockers";
			for (var blockerIndex = 0; blockerIndex < serverDescription.blockers.length; blockerIndex++) {
				var blockerItem = blockerList.appendChild(document.createElement("li"));
				blockerItem.textContent = serverDescription.blockers[blockerIndex];
			}
		}
		if (serverDescription.note) {
			this.addStatusNote(cacheSection, serverDescription.note, "drawtogether-status-hint");
		}
		this.addStatusNote(cacheSection, "The server checks these rules when a drawing is added. This panel is read-only and never forces a save.", "drawtogether-status-hint");
	}

	// About / acknowledgements
	var aboutSection = this.addStatusSection(sections, "About & acknowledgements");
	this.addStatusRows(aboutSection, [
		{ label: "Project source", value: this.createStatusLink(this.PROJECT_URL, "github.com/Squarific/Anondraw") },
		{ label: "Project license", value: this.createStatusLink(this.LICENSE_URL, "CC BY-NC-SA 4.0 (LICENSE.md)") },
		{ label: "Third-party notices", value: this.createStatusLink(this.ACKNOWLEDGEMENTS_URL, "ACKNOWLEDGEMENTS.md") }
	]);
	this.addStatusNote(
		aboutSection,
		"Anondraw is built with open-source libraries and assets, including Paint, Socket.IO, jQuery, Navigo, CryptoJS, Intro.js, Spectrum, TinyColor, QuickSettings, CCapture.js, Font Awesome 4.7 and Noto Sans. Full license links and notices are in ACKNOWLEDGEMENTS.md.",
		"drawtogether-status-credits"
	);
	this.addStatusNote(
		aboutSection,
		"This window shows read-only diagnostics only. It never displays session keys, JWTs, emails, passwords or private keys.",
		"drawtogether-status-hint"
	);
};

function numberToFixed(value, digits) {
	if (typeof value !== "number" || !isFinite(value)) return "0";
	return value.toFixed(digits);
}

DrawTogether.prototype.copyStatusSummary = function copyStatusSummary() {
	var snapshot = this.getStatusSnapshot();
	var text = this.buildStatusSummaryText(snapshot);
	this.copyTextToClipboard(text, function (err) {
		if (err) this.setStatusFeedback("Could not copy summary: " + err, true);
		else this.setStatusFeedback("Copied sanitized status summary to clipboard.", false);
	}.bind(this));
};

DrawTogether.prototype.copyTextToClipboard = function copyTextToClipboard(text, callback) {
	function fallbackCopy() {
		var textArea = document.createElement("textarea");
		textArea.value = text;
		textArea.setAttribute("readonly", "");
		textArea.style.position = "fixed";
		textArea.style.top = "-1000px";
		textArea.style.opacity = "0";
		document.body.appendChild(textArea);
		textArea.select();
		var copied = false;
		try { copied = document.execCommand("copy"); } catch (e) { copied = false; }
		document.body.removeChild(textArea);
		callback(copied ? null : "Clipboard is unavailable in this browser.");
	}

	if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
		navigator.clipboard.writeText(text).then(function () {
			callback(null);
		}, function () {
			fallbackCopy();
		});
	} else {
		fallbackCopy();
	}
};

DrawTogether.prototype.buildStatusSummaryText = function buildStatusSummaryText(snapshot) {
	var lines = [];
	var connection = snapshot.connection;
	var account = snapshot.account;
	var paint = snapshot.paint;
	var cache = snapshot.cache;
	var build = snapshot.build;
	var server = snapshot.server;
	var serverDescription = this.describeRoomStatus(server);

	lines.push("Anondraw status summary (sanitized, read-only)");
	lines.push("Generated: " + statusFormatDateTime(snapshot.generatedAt));
	lines.push("Build: version " + (build.version || "Unavailable") +
		" | commit " + (build.commit || "unavailable") +
		" | built " + (build.builtAt || "unavailable") +
		" | client feature version " + build.clientVersion);
	lines.push("Connection: " + connection.state +
		" | socket " + (connection.socketId || "none") +
		" | server " + (connection.serverUrl || "none") +
		" | transport " + (connection.transport || "unknown"));
	lines.push("Room: " + (connection.room || "none") +
		" | online players " + connection.onlinePlayers);
	if (connection.players.length) {
		var playerDescriptions = [];
		for (var pIndex = 0; pIndex < connection.players.length; pIndex++) {
			var listedPlayer = connection.players[pIndex];
			playerDescriptions.push(listedPlayer.name + (listedPlayer.isSelf ? " (you)" : "") + " = " + listedPlayer.version);
		}
		lines.push("Players: " + playerDescriptions.join("; "));
	}
	lines.push("Session: " + (account.loggedIn ? "logged in" : "guest") +
		" | account id " + (account.loggedIn ? (account.id || "loading") : "n/a") +
		" | display name " + (account.displayName || "-") +
		" | reputation " + account.reputation +
		" | member level " + account.memberLevel +
		" | ink " + account.ink + "/200000");
	lines.push("Tool: " + paint.tool + (paint.cursorTool !== paint.tool ? " (cursor " + paint.cursorTool + ")" : "") +
		" | size " + paint.size +
		" | active layer " + (paint.activeLayerName || "id " + paint.activeLayerId) +
		" | layers " + paint.layerCount + " (hidden " + paint.hiddenLayerCount + ")");
	lines.push("Camera: top-left " + paint.cameraTopLeftX + "," + paint.cameraTopLeftY +
		" | center " + (paint.cameraCenterX !== null ? paint.cameraCenterX + "," + paint.cameraCenterY : "-") +
		" | zoom " + numberToFixed(paint.zoom, 2) + "x");
	lines.push("Client status: " + (paint.isDrawing ? "drawing" : "idle") +
		" | AFK " + (paint.isAfk ? "yes" : "no") +
		" | placements move=" + (paint.movePlacementActive ? "yes" : "no") +
		" image=" + (paint.imagePlacementActive ? "yes" : "no"));
	lines.push("Cache: unfinalized drawings " + cache.publicDrawings +
		" | active remote paths " + cache.activeRemotePaths +
		" | active local paths " + cache.activeLocalPaths +
		" | drawings awaiting ack " + cache.localDrawings +
		" | eraser previews " + cache.eraserPreviews);
	lines.push("Loaded background chunks: " + cache.totalLoadedChunks +
		" across " + cache.layers.length + " layer(s); limit " + cache.maxLoadedChunks + " per tile surface");
	for (var k = 0; k < cache.layers.length; k++) {
		var layer = cache.layers[k];
		lines.push("  Layer " + layer.name + " (id " + layer.id + ", " +
			(layer.active ? "active, " : "") +
			(layer.visible ? "visible" : "hidden") + "): " +
			layer.loadedChunks + " loaded background chunk(s)");
	}
	lines.push("Last finalize receipt: " + (cache.lastFinalize
		? statusFormatDateTime(cache.lastFinalize.time) + " (kept " + cache.lastFinalize.amountToKeep + " drawing(s))"
		: "none this session"));
	if (!server || !server.available) {
		lines.push("Server persistence: " + (server && server.error ? server.error : "unavailable"));
	} else {
		lines.push("Server persistence: room " + (server.room || "-") +
			" | pending " + server.pendingDrawings + " drawing(s), " + server.currentParts + " part(s)" +
			" | live paths " + server.livePaths +
			" | sending " + (server.sending ? "yes (" + server.sendLength + ")" : "no") +
			" | ignoreCache " + (server.ignoreCache ? "yes" : "no"));
		lines.push("  Save rules: " + serverDescription.thresholdsText);
		lines.push("  Last server save attempt: " + serverDescription.lastSendText);
		lines.push("  Summary: " + serverDescription.summary);
		if (serverDescription.blockers && serverDescription.blockers.length && !server.isGameRoom && !server.sending && !server.canSaveNow) {
			for (var b = 0; b < serverDescription.blockers.length; b++) {
				lines.push("  Blocker: " + serverDescription.blockers[b]);
			}
		}
	}
	lines.push("About: source " + this.PROJECT_URL + " | license " + this.LICENSE_URL + " | acknowledgements " + this.ACKNOWLEDGEMENTS_URL);
	return lines.join("\n");
};
