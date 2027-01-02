function randomPrivateRoomSuffix(length) {
	length = length || 16;
	var alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
	var out = "";
	var cryptoObj = null;
	try {
		if (typeof crypto !== "undefined" && crypto && typeof crypto.getRandomValues === "function") cryptoObj = crypto;
		else if (typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function") cryptoObj = window.crypto;
	} catch (e) {
		cryptoObj = null;
	}
	if (cryptoObj) {
		var bytes = new Uint8Array(length);
		cryptoObj.getRandomValues(bytes);
		for (var i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
		return out;
	}
	for (var k = 0; k < length; k++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
	return out;
}

function encodeCustomBrushRows(rows) {
	var pattern = "";
	for (var row = 0; row < rows.length; row++) {
		var text = String(rows[row] || "");
		var value = 0;
		for (var col = 0; col < 7; col++) {
			value <<= 1;
			if (text.charAt(col) === "1") value |= 1;
		}
		pattern += (value < 16 ? "0" : "") + value.toString(16);
	}
	return pattern;
}

function normalizeCustomBrushPattern(value) {
	if (typeof value !== "string") return null;
	var pattern = value.trim().toLowerCase();
	if (!/^[0-9a-f]{14}$/.test(pattern)) return null;
	var nonEmpty = false;
	for (var k = 0; k < pattern.length; k += 2) {
		if (parseInt(pattern.substr(k, 2), 16) !== 0) {
			nonEmpty = true;
			break;
		}
	}
	return nonEmpty ? pattern : null;
}

function decodeCustomBrushPattern(pattern) {
	var normalized = normalizeCustomBrushPattern(pattern);
	if (!normalized) return null;
	var cells = [];
	for (var row = 0; row < 7; row++) {
		var byte = parseInt(normalized.substr(row * 2, 2), 16);
		for (var col = 0; col < 7; col++) {
			if (byte & (1 << (6 - col))) cells.push([col, row]);
		}
	}
	return cells;
}

function toggleCustomBrushCell(pattern, col, row) {
	var normalized = normalizeCustomBrushPattern(pattern) || "00000000000000";
	var rows = [];
	for (var r = 0; r < 7; r++) rows.push(parseInt(normalized.substr(r * 2, 2), 16));
	rows[row] ^= (1 << (6 - col));
	var out = "";
	for (var k = 0; k < 7; k++) out += (rows[k] < 16 ? "0" : "") + rows[k].toString(16);
	return out;
}

var CUSTOM_BRUSH_PRESETS = [
	{
		id: "preset-star",
		name: "Star",
		pattern: encodeCustomBrushRows([
			"0001000",
			"0001000",
			"1111111",
			"0111110",
			"0011100",
			"0110110",
			"1100011"
		])
	},
	{
		id: "preset-heart",
		name: "Heart",
		pattern: encodeCustomBrushRows([
			"0110110",
			"1111111",
			"1111111",
			"0111110",
			"0011100",
			"0001000",
			"0000000"
		])
	},
	{
		id: "preset-sparkle",
		name: "Sparkle",
		pattern: encodeCustomBrushRows([
			"0010100",
			"0010100",
			"1111111",
			"0010100",
			"0010100",
			"0000000",
			"0000000"
		])
	},
	{
		id: "preset-leaf",
		name: "Leaf",
		pattern: encodeCustomBrushRows([
			"0001100",
			"0011110",
			"0111110",
			"0111100",
			"0011000",
			"0010000",
			"0000000"
		])
	},
	{
		id: "preset-checker",
		name: "Checker",
		pattern: encodeCustomBrushRows([
			"1100110",
			"1100110",
			"0000000",
			"0110011",
			"0110011",
			"0000000",
			"1100110"
		])
	}
];

function DrawTogether(container, settings, emotesHash, account, router, pms) {
	// Normalize settings, set container
	this.container = container;
	this.router = router;
	this.pms = pms;
	this.settings = this.utils.merge(this.utils.copy(settings), this.defaultSettings);

	this.userSettings = QuickSettings.create(0, 0, "settings");
	this.userSettings.setDraggable(false);
	this.userSettings.setCollapsible(false);

	this.videoExportSettings = QuickSettings.create(50, 50, "Video export settings");
	this.videoExportSettings.hide();
	this.addQuickSettingsCloseButton(this.videoExportSettings, "video export settings");

	this.soundSettings = QuickSettings.create(50, 10, "Sound settings");
	this.soundSettings.hide();
	this.addQuickSettingsCloseButton(this.soundSettings, "sound settings");

	// Set default values untill we receive them from the server
	this.playerList = [];
	this.isDrawing = false;
	this.moveQueue = [];
	this.cursorIcons = {};
	this.cursorTextWidthCache = {};
	this.cursorOverlayDirtyRects = [];
	this.lastCursorWorld = null;
	this.localCursorActive = false;
	this.lastCursorSent = 0;
	this.pendingCursorPayload = undefined;
	this.cursorSendTimeout = null;
	this.favList = [];
	this.mobileView = "draw";
	this.mobileTabs = null;
	this.mobileTabDraw = null;
	this.mobileTabChat = null;
	this.publicFavorites = [];
	this.publicFavoritesLoaded = false;
	this.publicFavoritesError = null;
	this.publicListWindow = null;
	this.publicListContainer = null;
	this.myRegions = [];
	this.clickableAreas = []; // [{ id, owner: id, url: "url or x,y", x: INT, y: INT, width: INT, height: INT, room: STRING, element: <HTML Element> }]
	this.myAnimations = this.getAnimationsFromCookie();
	this.ink = 0;
	this.nextTip = 0;
	this.initialTipShown = false;
	this.previousInk = Infinity;

	this.MAX_REP_TO_DISPLAY = 300; // if a pregion's minRepAllowed is higher than this. don't mention it to user.

	this.lastInkWarning = 0;        // Last time we showed that we are out of ink
	this.lastBrushSizeWarning = 0;  // Last time we showed the warning that our brush is too big
	this.lastZoomWarning = 0;       // Last time we showed the zoom warning
	this.deepZoomNotice = null;
	this.deepZoomNoticeText = null;
	this.deepZoomNoticeButton = null;
	this.overviewMap = null;
	this.lastDeepZoomDrawingWarning = 0;
	this.lastViewDeduction = 0;     // Time since we last deducted someones viewscore
	this.lastTimeoutError = 0;      // Last time since a socket timed out

	this.insideProtectedRegionWarningTimeout = null; // a setTimeout for the chat message warning
	this.spawnGuidanceDismissed = false;
	this.spawnGuidanceEligible = false;
	this.spawnGuidanceNotice = null;
	this.chatUnreadCount = 0;
	this.mobileChatBadge = null;

	this.lastScreenMove = Date.now();    // Last time we moved the screen
	this.lastScreenMoveStartPosition;    // Last start position

	this._forceFollow;      // The playerid that should be followed
	this._autoMoveScreen;   // Boolean, should we move the screen automatically?
	this._followingPlayer;  // The player the view is currently following

	this.favoritesContainer = null;
	this.regionsContainer = null;

	this.protectedRegions = [];
	this.regionViewActive = false;
	this.regionViewOverlay = null;
	this.regionViewElements = [];
	this.regionViewLastKey = null;
	this.regionViewButton = null;
	this.regionViewPreviousTool = null;

	this.teleportHistory = [];
	this.teleportBackStack = [];
	this.historyWindow = null;
	this.historyContainer = null;
	this.historyBackButton = null;
	this.historyButton = null;

	this.keybindingsWindow = null;
	this.keybindingsContent = null;
	this.keybindingsStatus = null;
	this.keybindingsListeningAction = null;
	this.keybindingsListeningButton = null;
	this.keybindingsKeyHandler = null;

	this.statusWindow = null;
	this.statusSections = null;
	this.statusFeedback = null;
	this.statusUpdated = null;
	this.statusCloseButton = null;
	this.statusPollTimer = null;
	this.statusRequestTimeout = null;
	this.statusRequestId = 0;
	this.statusRoomStatus = null;
	this.statusRoomStatusReceivedAt = 0;
	this.statusRoomStatusError = null;
	this.statusRoomStatusPending = false;
	this.statusPreviousFocus = null;
	this.lastFinalize = null;

	this.lastClientUpdateCheck = 0;
	this.clientUpdateCheckPending = false;
	this.latestClientVersion = "";
	this.clientUpdateWarningDismissedVersion = "";
	this.minimumClientVersion = 0;
	this.clientVersionWarning = null;
	this.clientVersionWarningText = null;
	this.clientVersionWarningDismiss = null;

	this.editHistoryWindow = null;
	this.editHistoryContainer = null;
	this.editHistoryButton = null;
	this.editHistoryBusy = false;
	this.editHistoryPending = null;
	this.editHistoryTimeout = null;
	this.editRedoStack = [];
	this.playerListUpdateFrame = null;
	this.recentDrawings = new RecentDrawingsStore();
	this.recentDrawingsWindow = null;
	this.recentDrawingsContent = null;
	this.recentDrawingsPanelPlayerId = null;
	this.recentDrawingsClusters = [];
	this.recentDrawingActiveClusterIndex = -1;
	this.recentDrawingsPanelRefreshTimeout = null;
	this.lastRecentDrawingsTick = 0;
	this.boundDrawLoop = this.drawLoop.bind(this);

	this.selectionActionBar = null;
	this.selectionActionButtons = {};
	this.selectionActionStatus = null;
	this.selectionClipOverlay = null;

	this.account = account || new Account(this.settings.accountServer);
	this.network = new Network(this.settings.loadbalancer, this.account);
	this.bindSocketHandlers();
	this.emotesHash = emotesHash;
	this.isAfk = false;
	this.lastUserActivity = Date.now();


	this.gui = new Gui(container);

	this.mods = new Brightfox(this.gui, { url: this.settings.brightfoxServer });
	this.mods.setJWT(this.account.JWT);
	this.account.addEventListener("JWT_CHANGED", function () {
		this.mods.setJWT(this.account.JWT);
	}.bind(this));

	// Initialize the dom elements
	this.initDom();
	this.setupPrivateMessageWarning();
	if (window.AnonMods) {
		window.AnonMods.init(this, { sourceBase: this.settings.brightfoxServer + "/sources/", deferLoad: true });
		this.setupModLoadPrompt();
	}
	this.updateInk();

	// Ask the player what to do or connect to the server
	if (this.settings.mode == "ask") {
		this.openModeSelector();
	} else if (this.settings.mode == "askjoin") {
		this.changeRoom("main");
		this.openModeSelector();
	} else if (this.settings.mode == "join") {
		if (this.settings.room.indexOf("private_") == 0) {
			if (this.settings.room.indexOf("private_game_") == 0) {
				ga("send", "event", "autojoin", "privategame");
			} else {
				ga("send", "event", "autojoin", "private");
			}
		} else if (this.settings.room.indexOf("game_")) {
			ga("send", "event", "autojoin", "game");
		} else {
			ga("send", "event", "autojoin", "public");
		}
		this.changeRoom(this.settings.room,
			undefined,
			this.settings.leftTopX,
			this.settings.leftTopY,
			true,
			undefined,
			undefined,
			this.settings.zoom);
	} else if (this.settings.mode == "private") {
		this.settings.room = "private_" + randomPrivateRoomSuffix(16);
		this.changeRoom(this.settings.room, undefined, 0, 0, true);
	} else if (this.settings.mode == "member") {
		this.changeRoom("member-main");
	} else if (this.settings.mode == "auto") {
		this.changeRoom("main");
	}

	requestAnimationFrame(this.boundDrawLoop);
	this.needsClear = false;

	document.addEventListener("keydown", function (event) {
		if (event.target !== document.body) return;
		// On "esc"
		if (event.keyCode == 27) {
			this.closeAccountWindow();
			this.closeShareWindow();
			this.closeRoomWindow();
			this.closeSettingsWindow();
			this.closeKeybindingsWindow();
			this.closeStatusWindow();
			this.closeRecentDrawingsPanel();
		}
	}.bind(this));

	window.addEventListener("popstate", this.gotoHash.bind(this));

	setInterval(this.displayTip.bind(this), 5 * 60 * 1000);
	setTimeout(this.autoMoveScreen.bind(this), 0);

	var activityEvents = ["mousemove", "mousedown", "wheel", "keydown", "touchstart", "touchmove", "scroll", "input"];
	var recordUserActivity = this.recordUserActivity.bind(this);
	for (var k = 0; k < activityEvents.length; k++) {
		document.addEventListener(activityEvents[k], recordUserActivity, true);
	}
	window.addEventListener("focus", recordUserActivity);
	window.addEventListener("focus", this.checkForClientUpdate.bind(this));
	document.addEventListener("visibilitychange", function () {
		if (!document.hidden) {
			recordUserActivity();
			this.checkForClientUpdate();
		}
	}.bind(this));
	setInterval(this.checkAfk.bind(this), this.AFK_CHECK_INTERVAL);
	this.checkForClientUpdate();
	setInterval(this.checkForClientUpdate.bind(this), this.CLIENT_UPDATE_CHECK_INTERVAL);
}

// Hardcoded values who should probably be refactored to the server
DrawTogether.prototype.REGION_MIN_REP = 30;
DrawTogether.prototype.MODERATE_REGION_MIN_REP = 100;
DrawTogether.prototype.IGNORE_INK_REP = 50;
DrawTogether.prototype.IMAGE_IMPORT_MIN_REP = 25;
DrawTogether.prototype.UPVOTE_MIN_REP = 7;
DrawTogether.prototype.MEMBER_MIN_REP = 15;
DrawTogether.prototype.SPAWN_MIN_REP = 25;
// Keep these bounds in sync with Protocol.isInsideSpawnArea in src/server/realTime/scripts/Network.js.
DrawTogether.prototype.SPAWN_AREA_MIN_X = 299191;
DrawTogether.prototype.SPAWN_AREA_MIN_Y = 327280;
DrawTogether.prototype.SPAWN_AREA_MAX_X = 1321431;
DrawTogether.prototype.SPAWN_AREA_MAX_Y = 349440;
DrawTogether.prototype.CURSOR_SEND_INTERVAL = 50;
DrawTogether.prototype.CURSOR_TIMEOUT = 30000;

// After how much time should we remind moderators of their duty?
DrawTogether.prototype.MODERATORWELCOMEWINDOWOPENAFTER = 2 * 7 * 24 * 60 * 60 * 1000;
DrawTogether.prototype.PREMIUM_WINDOW_EVERY = 2 * 7 * 24 * 60 * 60 * 1000;

DrawTogether.prototype.isPremium = function isPremium() {
	return !!(this.memberlevel && this.memberlevel > 0);
};

DrawTogether.prototype.canBanPlayers = function canBanPlayers() {
	return !!(this.account && typeof this.account.isAdmin === "function" && this.account.isAdmin());
};

DrawTogether.prototype.requirePremium = function requirePremium(featureName) {
	if (this.isPremium()) return true;
	this.displayMessage(featureName + " is a Premium feature.");
	this.openPremiumBuyWindow();
	return false;
};

// Currently only client side enforced
DrawTogether.prototype.BIG_BRUSH_MIN_REP = 5;
DrawTogether.prototype.GRID_MIN_REP = 5;
DrawTogether.prototype.ZOOMED_OUT_MIN_REP = 2;
DrawTogether.prototype.CLIENT_VERSION = 15;
DrawTogether.prototype.CLIENT_UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;
DrawTogether.prototype.CLIENT_UPDATE_MIN_CHECK_INTERVAL = 5 * 60 * 1000;
DrawTogether.prototype.ONBOARDING_STORAGE_KEY = "anondraw-onboarding-version";
DrawTogether.prototype.ONBOARDING_VERSION = 1;
DrawTogether.prototype.CUSTOM_BRUSH_STORAGE_KEY = "anondraw-custom-brushes-v1";
DrawTogether.prototype.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY = "anondraw-custom-brush-active-v1";
DrawTogether.prototype.CUSTOM_BRUSH_MAX_COUNT = 32;
DrawTogether.prototype.CUSTOM_BRUSH_GRID_SIZE = 7;
DrawTogether.prototype.simpleModeHiddenPaintControls = [
	"curve",
	"pressure",
	"blend",
	"spray",
	"stamp_ok",
	"stamp_up",
	"stamp_down",
	"stamp_smile",
	"importimage",
	"select",
	"text-rotation",
	"text-font",
	"text-bold",
	"text-italic",
	"toggle-grid"
];
DrawTogether.prototype.simpleModeHiddenShortcutActions = [
	"curve",
	"blend",
	"spray",
	"horizontalMirror",
	"verticalMirror",
	"toggleAdvancedOptions"
];
DrawTogether.prototype.paintToolbarOrder = [
	"brush",
	"custom-brushes",
	"eraser",
	"fill",
	"fill-tolerance",
	"fill-contiguous",
	"gradient",
	"gradient-kind",
	"gradient-style",
	"line",
	"shape",
	"shape-kind",
	"shape-mode",
	"curve",
	"text",
	"text-rotation",
	"text-font",
	"text-bold",
	"text-italic",
	"picker",
	"tool-color",
	"tool-size",
	"pressure",
	"blend",
	"spray",
	"stamp_ok",
	"stamp_up",
	"stamp_down",
	"stamp_smile",
	"select",
	"importimage",
	"undo",
	"redo",
	"zoom-in",
	"zoom-reset",
	"zoom-out",
	"zoom",
	"grab",
	"toggle-grid"
];
DrawTogether.prototype.paintToolRailOrder = [
	"brush",
	"custom-brushes",
	"eraser",
	"fill",
	"gradient",
	"line",
	"shape",
	"curve",
	"text",
	"picker",
	"pressure",
	"blend",
	"spray",
	"select",
	"zoom",
	"grab"
];
DrawTogether.prototype.paintStampToolNames = [
	"stamp_ok",
	"stamp_up",
	"stamp_down",
	"stamp_smile"
];
DrawTogether.prototype.paintToolDescriptions = {
	brush: "Brush — draw freehand",
	"custom-brushes": "Custom brushes — create and use custom brush tips (Premium)",
	eraser: "Eraser — remove paint",
	fill: "Fill bucket — flood fill with optional tolerance and non-contiguous matching",
	gradient: "Gradient — drag to draw a linear or radial gradient",
	line: "Line — draw a straight line",
	shape: "Shape — rectangle, ellipse or polygon (Shift for square/circle)",
	curve: "Curve — click points to draw a curve",
	text: "Text — add text to the canvas",
	picker: "Color picker — pick a color from the canvas",
	pressure: "Pressure brush — size follows pen pressure",
	blend: "Blend — smudge colors together",
	spray: "Spray — soft airbrush spray",
	select: "Select region — move, copy or delete an area",
	zoom: "Zoom tool — click to zoom in",
	grab: "Hand — drag to pan the canvas"
};

DrawTogether.getReputationBenefitsText = function getReputationBenefitsText () {
	if (typeof ReputationBenefits !== "undefined" && ReputationBenefits && typeof ReputationBenefits.getText === "function") {
		return ReputationBenefits.getText();
	}
	var p = DrawTogether.prototype;
	return [
		"Everyone can draw, chat, and use brush and text sizes up to 20.",
		"At " + p.ZOOMED_OUT_MIN_REP + " reputation, you can draw while zoomed out.",
		"At " + p.BIG_BRUSH_MIN_REP + " reputation, you can use brush and text sizes above 20 and generate larger grids (more than 5 squares, wider than 1000 pixels, or squares larger than 200 pixels).",
		"At " + p.UPVOTE_MIN_REP + " reputation, you can give reputation to other players who have less reputation than you. Premium members can give up to 5 reputation to anyone, regardless of reputation.",
		"At " + p.MEMBER_MIN_REP + " reputation, you can join member-only rooms and share an IP with other players without reduced ink regeneration.",
		"At " + p.SPAWN_MIN_REP + " reputation, you can draw in the active spawn area and import images.",
		"At " + p.REGION_MIN_REP + " reputation, you can create one protected region; larger regions unlock as your reputation grows (premium removes the region limits).",
		"At " + p.IGNORE_INK_REP + " reputation, drawing in public rooms no longer uses ink.",
		"At " + p.MODERATE_REGION_MIN_REP + " reputation, you get protected-region moderator abilities (view region history and remove regions) and can add layers in any room."
	].join("\n");
};

// How many miliseconds does the server have to confirm our drawing
DrawTogether.prototype.SOCKET_TIMEOUT = 10 * 1000;

DrawTogether.prototype.TIME_BETWEEN_TIMEOUT_WARNINGS = 5 * 1000;
DrawTogether.prototype.AFK_TIMEOUT = 5 * 60 * 1000;
DrawTogether.prototype.AFK_CHECK_INTERVAL = 15 * 1000;
DrawTogether.prototype.TELEPORT_HISTORY_LIMIT = 30;
DrawTogether.prototype.ROOM_LOAD_RETRY_BASE_MS = 1000;
DrawTogether.prototype.ROOM_LOAD_FALLBACK_BASE_MS = 250;
DrawTogether.prototype.ROOM_LOAD_FALLBACK_MAX_MS = 2000;
DrawTogether.prototype.ROOM_LOAD_RETRY_MAX_MS = 30000;
DrawTogether.prototype.ROOM_LOAD_RETRY_MAX_SERVER_MS = 120000;

DrawTogether.prototype.defaultSettings = {
	mode: "ask",                           // Mode: public, private, oneonone, join, game, main, ask, defaults to public
	room: "main",                          // Room to join at startup
	leftTopX: 0,
	leftTopY: 0,
	zoom: 1,
	loadbalancer: "https://direct.anondraw.com:3552",
	accountServer: "https://direct.anondraw.com:4552",
	imageServer: "https://direct.anondraw.com:5552"
};

DrawTogether.prototype.createDialogCloseButton = function createDialogCloseButton (parent, label, onClick) {
	var button = parent.appendChild(document.createElement("button"));
	button.type = "button";
	button.className = "dialog-close-button";
	button.textContent = "\u00d7";
	var closeLabel = "Close " + (label || "dialog");
	button.title = closeLabel;
	button.setAttribute("aria-label", closeLabel);
	button.addEventListener("mousedown", function (event) {
		event.stopPropagation();
	});
	button.addEventListener("touchstart", function (event) {
		event.stopPropagation();
	}, { passive: true });
	button.addEventListener("click", onClick);
	return button;
};

DrawTogether.prototype.createDialogActionButton = function createDialogActionButton (text, className) {
	var button = document.createElement("button");
	button.type = "button";
	button.className = className;
	button.appendChild(document.createTextNode(text));
	return button;
};

DrawTogether.prototype.addQuickSettingsCloseButton = function addQuickSettingsCloseButton (qs, label, closeAction) {
	if (!qs || !qs._titleBar) return null;
	var existing = qs._titleBar.querySelector(".dialog-close-button");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
	return this.createDialogCloseButton(qs._titleBar, label, closeAction || function () {
		qs.hide();
	});
};

DrawTogether.prototype.defaultUserSettings = [{
	title: "Show tips",
	type: "boolean",
	value: true
}, {
	title: "Show advanced tools",
	type: "boolean",
	value: false
}, {
	title: "Pro drawing layout",
	type: "boolean",
	value: false
}, {
	title: "Direct teleporting",
	type: "boolean",
	value: false
}, {
	title: "Show join/leave messages",
	type: "boolean",
	value: true
}];

DrawTogether.prototype.defaultVideoExportSettings = [{
	title: "framerate",
	type: "range",
	min: 1,
	max: 144,
	step: 1,
	value: 10
}, {
	title: "format",
	type: "dropdown",
	items: ["gif", "webm"],
	value: 0
}, {
	title: "quality",
	type: "range",
	min: 0,
	max: 100,
	step: 1,
	value: 100
}, {
	title: "motionBlurFrames",
	type: "range",
	min: 1,
	max: 10,
	step: 1,
	value: 1
}, {
	title: "verbose",
	type: "boolean"
}, {
	title: "display",
	type: "boolean"
}, {
	title: "timeLimit",
	type: "range",
	min: 10,
	max: 3600,
	step: 10,
	value: 600
}, {
	title: "autoSaveTime",
	type: "range",
	min: 30,
	max: 1800,
	step: 10,
	value: 600
}, {
	title: "startTime",
	type: "range",
	min: 0,
	max: 3600,
	step: 1,
	value: 0
}];

DrawTogether.prototype.drawingTypes = ["line", "brush", "block"];
DrawTogether.prototype.drawingTypesByName = { "line": 0, "brush": 1, "block": 2 };

DrawTogether.prototype.drawLoop = function drawLoop() {
	// Clear only the areas occupied by the previous frame's cursor overlays.
	if (this.cursorOverlayDirtyRects && this.cursorOverlayDirtyRects.length) {
		var dirtyRects = this.cursorOverlayDirtyRects;
		for (var rectIndex = 0; rectIndex < dirtyRects.length; rectIndex++) {
			var dirtyRect = dirtyRects[rectIndex];
			this.userCtx.clearRect(dirtyRect[0], dirtyRect[1], dirtyRect[2] - dirtyRect[0], dirtyRect[3] - dirtyRect[1]);
		}
		dirtyRects.length = 0;
	}
	if (this.needsClear) {
		this.userCtx.clearRect(0, 0, this.userCtx.canvas.width, this.userCtx.canvas.height);
		this.needsClear = false;
	}

	this.tickRecentDrawings();
	this.drawRecentDrawingHighlights(this.userCtx);

	for (var k = 0; k < this.playerList.length; k++) {
		var player = this.playerList[k];
		if (player.cursor && Date.now() - player.cursor.time < this.CURSOR_TIMEOUT) {
			this.drawPlayerCursor(player, player.cursor);
		} else if (player.lastPosition && Date.now() - player.lastPosition.time < 6000) {
			this.drawPlayerInteraction(this.getDisplayName(player), player.lastPosition.pos);
		}
	}

	this.handleMoveQueue();

	if (this.regionViewActive) {
		this.updateRegionView();
	}

	// Recall the drawloop
	requestAnimationFrame(this.boundDrawLoop);
};

DrawTogether.prototype.paintMoved = function paintMoved(event) {
	this.updateClickableAreas(event);
	if (this.updateSelectionActionBar) this.updateSelectionActionBar();
};

DrawTogether.prototype.setupClickableAreas = function () {
	while (this.clickableAreasContainer.firstChild)
		this.clickableAreasContainer.removeChild(this.clickableAreasContainer.firstChild);

	for (var k = 0; k < this.clickableAreas.length; k++) {
		this.clickableAreas[k].element = document.createElement("div")
		this.clickableAreasContainer.appendChild(this.clickableAreas[k].element);
		this.clickableAreas[k].element.className = "clickableArea";
		this.clickableAreas[k].element.addEventListener("click", this.clickClickableArea.bind(this, k));
	}

	this.updateClickableAreas();
};

DrawTogether.prototype.updateClickableAreas = function updateClickableAreas() {
	for (var k = 0; k < this.clickableAreas.length; k++) {
		this.clickableAreas[k].element.style.left = (this.clickableAreas[k].x - this.paint.public.leftTopX) * this.paint.public.zoom + "px";
		this.clickableAreas[k].element.style.top = (this.clickableAreas[k].y - this.paint.public.leftTopY) * this.paint.public.zoom + "px";
		this.clickableAreas[k].element.style.width = this.clickableAreas[k].width * this.paint.public.zoom + "px";
		this.clickableAreas[k].element.style.height = this.clickableAreas[k].height * this.paint.public.zoom + "px";
	}
};

DrawTogether.prototype.clickClickableArea = function clickClickableArea(index, event) {
	var area = this.clickableAreas[index];
	if (!area) return;
	var url = typeof area.url === "string" ? area.url : "";
	var coords = url.split(",");

	if (event.shiftKey) { // Delete
		var myUserId = this.account.id;
		var ownerId = area.owner;
		if (myUserId == ownerId) {
			this.gui.prompt("You are about to delete your button. Are you sure you want to do that?", ["Yes", "No"], function (answer) {
				if (answer == "Yes") this.deleteClickableArea(index);
			}.bind(this));
		}
		else {
			this.warnUser("You can only delete buttons you own");
		}
		return;
	}

	var targetX = coords.length == 2 ? parseInt(coords[0], 10) : NaN;
	var targetY = coords.length == 2 ? parseInt(coords[1], 10) : NaN;
	if (coords.length == 2 && isFinite(targetX) && isFinite(targetY)) {
		this.handleGotoAndCenter(targetX, targetY);
	} else {
		var safeTargetUrl = null;
		if (url && !/[\u0000-\u001f\u007f]/.test(url)) {
			try {
				var parsedTarget = new URL(url, window.location.href);
				if (parsedTarget.protocol === "http:" || parsedTarget.protocol === "https:") safeTargetUrl = parsedTarget.toString();
			} catch (e) {
				safeTargetUrl = null;
			}
		}
		if (!safeTargetUrl) {
			this.warnUser("This button does not point to a valid http(s) website or canvas location.");
			return;
		}
		this.gui.prompt("You are about to go to " + url + ". Are you sure you want to do that?", ["Yeah I'm brave", "Nah that sounds dangerous"], function (answer) {
			if (answer == "Yeah I'm brave") window.open(safeTargetUrl, "_blank", "noopener,noreferrer");
		}.bind(this));
	}
};

DrawTogether.prototype.deleteClickableArea = function deleteClickableArea(index) {
	this.network.socket.emit("deleteclickablearea", index, function (err) {
		if (err) {
			this.gui.prompt(err, ["Ok"]);
		}
	}.bind(this));
};

DrawTogether.prototype.handleGoto = function handleGoto(x, y) {
	this.paint.goto(x, y);
};

DrawTogether.prototype.handleGotoAndCenter = function handleGotoAndCenter(x, y, skipHistory, requestedZoom) {
	if (!skipHistory && this.current_room) {
		var previous = this.getCurrentLocation();
		if (previous) {
			this.recordTeleport({ x: x, y: y }, { x: previous[0], y: previous[1] });
		}
	}

	var view = this.paint.public;
	var targetZoom = view.zoom;
	if (typeof requestedZoom === "number" && isFinite(requestedZoom) && requestedZoom > 0) {
		targetZoom = typeof this.paint.clampZoom === "function"
			? this.paint.clampZoom(requestedZoom)
			: requestedZoom;
	}
	var screenSize = [view.canvas.width / targetZoom, view.canvas.height / targetZoom];
	var targetPosEnd = [x - screenSize[0] / 2, y - screenSize[1] / 2];
	if (targetZoom !== view.zoom && typeof this.paint.applyViewTransform === "function") {
		this.paint.applyViewTransform(targetZoom, targetPosEnd[0], targetPosEnd[1]);
	} else {
		this.handleGoto(targetPosEnd[0], targetPosEnd[1]);
	}
};

DrawTogether.prototype.sameTeleportLocation = function sameTeleportLocation(a, b) {
	if (!a || !b) return false;
	return Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y);
};

DrawTogether.prototype.recordTeleport = function recordTeleport(destination, previous, skipBackPush) {
	if (!destination || typeof destination.x !== "number" || typeof destination.y !== "number" ||
		isNaN(destination.x) || isNaN(destination.y)) return;

	destination = { x: Math.round(destination.x), y: Math.round(destination.y) };
	if (previous && (typeof previous.x !== "number" || typeof previous.y !== "number" ||
		isNaN(previous.x) || isNaN(previous.y))) {
		previous = null;
	} else if (previous) {
		previous = { x: Math.round(previous.x), y: Math.round(previous.y) };
	}

	if (previous && this.sameTeleportLocation(previous, destination)) return;

	if (previous && !skipBackPush) {
		this.teleportBackStack.push(previous);
		if (this.teleportBackStack.length > this.TELEPORT_HISTORY_LIMIT) {
			this.teleportBackStack.shift();
		}
	}

	for (var k = this.teleportHistory.length - 1; k >= 0; k--) {
		if (this.sameTeleportLocation(this.teleportHistory[k], destination)) {
			this.teleportHistory.splice(k, 1);
		}
	}
	this.teleportHistory.unshift(destination);
	if (this.teleportHistory.length > this.TELEPORT_HISTORY_LIMIT) {
		this.teleportHistory.length = this.TELEPORT_HISTORY_LIMIT;
	}

	this.updateTeleportHistoryDom();
};

DrawTogether.prototype.clearTeleportHistory = function clearTeleportHistory() {
	this.teleportHistory = [];
	this.teleportBackStack = [];
	this.updateTeleportHistoryDom();
};

DrawTogether.prototype.updateHistoryBackButton = function updateHistoryBackButton() {
	if (!this.historyBackButton) return;

	var canGoBack = this.teleportBackStack.length > 0;
	this.historyBackButton.classList.toggle("history-back-disabled", !canGoBack);
	this.historyBackButton.setAttribute("aria-disabled", canGoBack ? "false" : "true");
	if (canGoBack) {
		var previous = this.teleportBackStack[this.teleportBackStack.length - 1];
		this.historyBackButton.title = "Go back to previous location (" + previous.x + ", " + previous.y + ")";
	} else {
		this.historyBackButton.title = "No previous teleport location";
	}
};

DrawTogether.prototype.updateTeleportHistoryDom = function updateTeleportHistoryDom() {
	this.updateHistoryBackButton();
	if (!this.historyContainer) return;

	while (this.historyContainer.firstChild) {
		this.historyContainer.removeChild(this.historyContainer.firstChild);
	}

	if (this.teleportHistory.length === 0) {
		var empty = this.historyContainer.appendChild(document.createElement("div"));
		empty.className = "history-empty";
		empty.textContent = "No teleport history yet.";
		return;
	}

	for (var k = 0; k < this.teleportHistory.length; k++) {
		var entry = this.teleportHistory[k];
		var entryButton = this.historyContainer.appendChild(document.createElement("button"));
		entryButton.type = "button";
		entryButton.className = "coords-button history-entry";
		entryButton.textContent = entry.x + ", " + entry.y;
		entryButton.title = "Teleport to " + entry.x + ", " + entry.y;
		entryButton.addEventListener("click", this.teleportToHistoryEntry.bind(this, entry));
	}
};

DrawTogether.prototype.teleportToHistoryEntry = function teleportToHistoryEntry(entry) {
	if (!entry) return;
	this.handleGotoAndCenter(entry.x, entry.y);
};

DrawTogether.prototype.goBackToPreviousLocation = function goBackToPreviousLocation() {
	if (this.teleportBackStack.length === 0) return;

	var previous = this.teleportBackStack.pop();
	var current = this.getCurrentLocation();
	if (current) {
		this.recordTeleport(previous, { x: current[0], y: current[1] }, true);
	}
	this.handleGotoAndCenter(previous.x, previous.y, true);
};

DrawTogether.prototype.getCurrentLocation = function getCurrentLocation() {
	if (!this.paint || !this.paint.public || !this.paint.public.canvas) return null;

	var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
	this.paint.public.canvas.height / this.paint.public.zoom];

	return [
		Math.round(this.paint.public.leftTopX + screenSize[0] / 2),
		Math.round(this.paint.public.leftTopY + screenSize[1] / 2)
	];
};

DrawTogether.prototype.formatLocationNumber = function formatLocationNumber(value, decimals) {
	if (typeof value !== "number" || !isFinite(value)) return "";
	var factor = Math.pow(10, decimals);
	var rounded = Math.round(value * factor) / factor;
	if (rounded === 0) rounded = 0;
	return String(rounded);
};

DrawTogether.prototype.buildLocationHash = function buildLocationHash(room, centerX, centerY, zoom) {
	var roomPart = String(room || "");
	var hasPoint = typeof centerX === "number" && isFinite(centerX) &&
		typeof centerY === "number" && isFinite(centerY);
	var hasZoom = typeof zoom === "number" && isFinite(zoom) && zoom > 0;
	if (!hasPoint && !hasZoom) return roomPart;
	var parts = [roomPart];
	if (hasPoint) {
		parts.push(this.formatLocationNumber(centerX, 3));
		parts.push(this.formatLocationNumber(centerY, 3));
	} else {
		parts.push("", "");
	}
	if (hasZoom) parts.push(this.formatLocationNumber(zoom, 6));
	return parts.join(",");
};

DrawTogether.prototype.parseLocationHash = function parseLocationHash(hash) {
	var raw = typeof hash === "string" ? hash : "";
	if (raw.charAt(0) === "#") raw = raw.slice(1);
	var parts = raw.split(",");
	function parseNumber(text, requirePositive) {
		if (typeof text !== "string") return null;
		var trimmed = text.trim();
		if (!trimmed) return null;
		var value = Number(trimmed);
		if (!isFinite(value)) return null;
		if (requirePositive && !(value > 0)) return null;
		return value;
	}
	return {
		room: parts[0] || "",
		x: parseNumber(parts[1], false),
		y: parseNumber(parts[2], false),
		zoom: parseNumber(parts[3], true)
	};
};

DrawTogether.prototype.getLocationObject = function getLocationObject() {
	if (typeof location !== "undefined" && location) return location;
	if (typeof window !== "undefined" && window && window.location) return window.location;
	return null;
};

DrawTogether.prototype.setLocationHash = function setLocationHash() {
	var loc = this.getLocationObject();
	if (!loc || !this.current_room || !this.paint || !this.paint.public || !this.paint.public.canvas) return;
	var view = this.paint.public;
	var screenSize = [view.canvas.width / view.zoom, view.canvas.height / view.zoom];
	var centerX = view.leftTopX + screenSize[0] / 2;
	var centerY = view.leftTopY + screenSize[1] / 2;
	var nextHash = this.buildLocationHash(this.current_room, centerX, centerY, view.zoom);
	var currentHash = typeof loc.hash === "string" ? loc.hash.replace(/^#/, "") : "";
	if (currentHash !== nextHash) loc.hash = nextHash;
};

DrawTogether.prototype.shareCurrentLocation = function shareCurrentLocation() {
	if (!this.current_room) {
		this.displayMessage("You are not in a room yet.");
		return;
	}

	if (this.chatHidden) this.setChatHidden(false);

	var location = this.getCurrentLocation();
	if (!location) return;

	this.sendMessage("Current location: " + location[0] + "," + location[1]);
};

DrawTogether.prototype.getDrawingCenter = function getDrawingCenter(drawing) {
	if (!drawing) return null;

	if ((drawing.type === "path" || drawing.type === "shape") && Array.isArray(drawing.points) && drawing.points.length > 0) {
		var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		for (var k = 0; k < drawing.points.length; k++) {
			var point = drawing.points[k];
			if (!Array.isArray(point) || typeof point[0] !== "number" || typeof point[1] !== "number") continue;
			minX = Math.min(minX, point[0]);
			minY = Math.min(minY, point[1]);
			maxX = Math.max(maxX, point[0]);
			maxY = Math.max(maxY, point[1]);
		}
		if (minX !== Infinity) return [(minX + maxX) / 2, (minY + maxY) / 2];
		return null;
	}

	if (typeof drawing.x !== "number" || typeof drawing.y !== "number") return null;

	if (typeof drawing.x1 === "number" && typeof drawing.y1 === "number") {
		return [(drawing.x + drawing.x1) / 2, (drawing.y + drawing.y1) / 2];
	}

	return [drawing.x, drawing.y];
};

DrawTogether.prototype.getRandomLiveDrawingCenter = function getRandomLiveDrawingCenter() {
	if (!this.paint) return null;

	var positions = [];
	var drawings = Array.isArray(this.paint.publicdrawings) ? this.paint.publicdrawings : [];
	for (var k = 0; k < drawings.length; k++) {
		var center = this.getDrawingCenter(drawings[k]);
		if (center) positions.push(center);
	}

	var paths = this.paint.paths || {};
	for (var pathId in paths) {
		if (!Object.prototype.hasOwnProperty.call(paths, pathId)) continue;
		var pathCenter = this.getDrawingCenter(paths[pathId]);
		if (pathCenter) positions.push(pathCenter);
	}

	if (positions.length === 0) return null;
	return positions[Math.floor(Math.random() * positions.length)];
};

DrawTogether.prototype.gotoRandomDrawing = function gotoRandomDrawing() {
	if (!this.current_room) return;
	if (!this.requirePremium("Jump to a random drawing")) return;

	var room = this.current_room;
	var liveCenter = this.getRandomLiveDrawingCenter();
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function () {
		if (req.readyState !== 4 || this.current_room !== room) return;

		var savedCenter = null;
		var errorMessage = null;
		if (req.status === 200) {
			try {
				var data = JSON.parse(req.responseText);
				if (data && data.error) {
					errorMessage = data.error;
				} else if (data && data.drawing && typeof data.drawing.x === "number" && typeof data.drawing.y === "number") {
					savedCenter = [data.drawing.x, data.drawing.y];
				}
			} catch (e) {
				errorMessage = "Invalid response from the image server.";
			}
		} else {
			errorMessage = "Could not reach the image server.";
		}

		var center = savedCenter || liveCenter;
		if (!center) {
			this.displayMessage(errorMessage || "No drawings found in this room.");
			return;
		}

		this.handleGotoAndCenter(center[0], center[1]);
	}.bind(this));

	req.open("GET", this.settings.imageServer + "/randomdrawing?room=" + encodeURIComponent(room) + "&t=" + Date.now());
	req.send();
};

DrawTogether.prototype.gotoHash = function gotoHash() {
	var loc = this.getLocationObject();
	var hash = loc && typeof loc.hash === "string" ? loc.hash : "";
	var info = this.parseLocationHash(hash);
	var room = info.room;
	if (!room) return;

	if (room !== this.current_room) {
		this.changeRoom(
			room,
			undefined,
			info.x !== null ? info.x : undefined,
			info.y !== null ? info.y : undefined,
			true,
			undefined,
			undefined,
			info.zoom !== null ? info.zoom : undefined
		);
		return;
	}
	var view = this.paint.public;
	var centerX = view.leftTopX + (view.canvas.width / view.zoom) / 2;
	var centerY = view.leftTopY + (view.canvas.height / view.zoom) / 2;
	// Ignore our own hash writes (some browsers fire popstate for them too).
	var currentHash = this.buildLocationHash(room, centerX, centerY, view.zoom);
	if (hash.replace(/^#/, "") === currentHash) return;
	var targetZoom = info.zoom !== null ? info.zoom : null;
	var zoomChanged = targetZoom !== null && Math.abs(targetZoom - view.zoom) > 1e-9;
	if (info.x !== null && info.y !== null) {
		if (Math.abs(centerX - info.x) > 0.001 || Math.abs(centerY - info.y) > 0.001 || zoomChanged) {
			this.handleGotoAndCenter(info.x, info.y, undefined, targetZoom !== null ? targetZoom : undefined);
		}
	} else if (zoomChanged) {
		this.handleGotoAndCenter(centerX, centerY, undefined, targetZoom);
	}
};

DrawTogether.prototype.handleMoveQueue = function handleMoveQueue() {
	if (this.moveQueue.length > 0) {
		if (Date.now() - this.lastScreenMove >= this.moveQueue[0].duration) {
			this.lastScreenMove = Date.now();
			this.lastScreenMoveStartPosition = this.moveQueue[0].position;

			this.handleGoto(this.moveQueue[0].position[0], this.moveQueue[0].position[1]);
			this.moveQueue.shift();
			return;
		}

		var delta = Date.now() - this.lastScreenMove;
		var relativeDistance = delta / this.moveQueue[0].duration;
		var distances = [relativeDistance * (this.moveQueue[0].position[0] - this.lastScreenMoveStartPosition[0]),
		relativeDistance * (this.moveQueue[0].position[1] - this.lastScreenMoveStartPosition[1])];

		this.handleGoto(distances[0] + this.lastScreenMoveStartPosition[0],
			distances[1] + this.lastScreenMoveStartPosition[1]);
	}
};

DrawTogether.prototype.autoMoveScreen = function autoMoveScreen() {
	if (this._forceFollow) {

		this.moveScreenTo(this._forceFollow);
		this._followingPlayer = null;

	} else if (this._autoMoveScreen) {

		if (!this._followingPlayer) {
			this._followingPlayer = this.getMaxViewScorePlayer();
			this.lastViewDeduction = Date.now();
		}

		var viewDeductionDelta = Date.now() - this.lastViewDeduction;

		for (var k = 0; k < this.playerList.length; k++) {
			if (this.playerList[k].id == this._followingPlayer) {
				this.playerList[k].viewScore -= viewDeductionDelta;
				break;
			}
		}

		this.lastViewDeduction += viewDeductionDelta;

		this.moveScreenTo(this._followingPlayer);
		this._followingPlayer = this.getMaxViewScorePlayer();

	} else {
		this._followingPlayer = null;
	}

	setTimeout(this.autoMoveScreen.bind(this), 5000);
};

// Move to the given player in 1 second
// If the player is close (1 screen difference in every direction) we just move to it
// If the player is farther we start moving in its direction for half a second
// then jump close (.5 screen) to him and then move from the close point to the player
DrawTogether.prototype.moveScreenTo = function moveScreenTo(playerid) {
	var player = this.playerFromId(playerid);
	if (!player || !player.lastPosition || !player.lastPosition.pos) return;
	if (this.userSettings.getBoolean("Direct teleporting")) {
		this.handleGotoAndCenter(player.lastPosition.pos[0], player.lastPosition.pos[1]);
		return;
	}
	var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
	this.paint.public.canvas.height / this.paint.public.zoom];

	var targetPosEnd = [player.lastPosition.pos[0] - screenSize[0] / 2,
	player.lastPosition.pos[1] - screenSize[1] / 2];

	var distances = [targetPosEnd[0] - this.paint.public.leftTopX,
	targetPosEnd[1] - this.paint.public.leftTopY];

	// If we are still well on the screen lets just not move
	if (Math.abs(distances[0]) < screenSize[0] * 0.35 &&
		Math.abs(distances[1]) < screenSize[1] * 0.35) {
		return;
	}

	// If we are only like a screen away, lets move quickly
	if (Math.abs(distances[0]) < screenSize[0] &&
		Math.abs(distances[1]) < screenSize[1]) {
		this.moveScreenToPosition(targetPosEnd, 3500);
		return;
	}

	var targetPosStart = [this.paint.public.leftTopX + 0.15 * distances[0],
	this.paint.public.leftTopY + 0.15 * distances[1]];

	var targetPosMiddle = [targetPosEnd[0] - distances[0] * 0.15,
	targetPosEnd[1] - distances[1] * 0.15];

	this.moveScreenToPosition(targetPosStart, 500);
	this.moveScreenToPosition(targetPosMiddle, 0);
	this.moveScreenToPosition(targetPosEnd, 500);
};

DrawTogether.prototype.moveScreenToPosition = function moveScreenToPosition(position, duration) {
	if (!this.lastScreenMoveStartPosition || this.moveQueue.length == 0) {
		this.lastScreenMoveStartPosition = [this.paint.public.leftTopX,
		this.paint.public.leftTopY];
		this.lastScreenMove = Date.now();
	}

	if (isNaN(duration) || isNaN(position[0]) || isNaN(position[1]))
		throw "Duration or position was not a number";

	this.moveQueue.push({
		position: position,
		duration: duration
	});

	return true;
};

// Returns the playerid with the biggest viewscore
DrawTogether.prototype.getMaxViewScorePlayer = function getMaxViewScorePlayer() {
	if (this.playerList.length < 1) return null;

	var maxViewScore = -Infinity;
	var maxId = this.playerList[0].id;

	for (var k = 0; k < this.playerList.length; k++) {
		if (this.playerList[k].viewScore > maxViewScore) {
			maxViewScore = this.playerList[k].viewScore;
			maxId = this.playerList[k].id;
		}
	}

	return maxId;
};

DrawTogether.prototype.addCursorOverlayDirtyRect = function addCursorOverlayDirtyRect(minX, minY, maxX, maxY) {
	var pad = 2;
	var rect = [
		Math.floor(minX) - pad,
		Math.floor(minY) - pad,
		Math.ceil(maxX) + pad,
		Math.ceil(maxY) + pad
	];
	if (!this.cursorOverlayDirtyRects) this.cursorOverlayDirtyRects = [];
	this.cursorOverlayDirtyRects.push(rect);
};

DrawTogether.prototype.drawPlayerInteraction = function drawPlayerInteraction(name, position) {
	var ctx = this.userCtx;
	var x = (position[0] - ctx.canvas.leftTopX) * this.paint.public.zoom;
	var y = (position[1] - ctx.canvas.leftTopY) * this.paint.public.zoom - 40;
	ctx.font = "12px monospace";
	ctx.lineWidth = 3;

	ctx.strokeStyle = 'black';
	ctx.strokeText(name, x, y);

	ctx.fillStyle = 'white';
	ctx.fillText(name, x, y);

	var cacheKey = "\u0000interaction:" + name;
	var textWidth = this.cursorTextWidthCache[cacheKey];
	if (typeof textWidth !== "number") {
		textWidth = ctx.measureText(name).width;
		if (Object.keys(this.cursorTextWidthCache).length >= 256) this.cursorTextWidthCache = {};
		this.cursorTextWidthCache[cacheKey] = textWidth;
	}
	this.addCursorOverlayDirtyRect(x - 2, y - 16, x + textWidth + 2, y + 6);
};

DrawTogether.prototype.getCursorToolLabel = function getCursorToolLabel(tool) {
	var labels = {
		brush: "Brush",
		pressure: "Pressure brush",
		eraser: "Eraser",
		blend: "Blend",
		spray: "Spray",
		fill: "Fill",
		gradient: "Gradient",
		line: "Line",
		shape: "Shape",
		curve: "Curve",
		block: "Block",
		text: "Text",
		picker: "Picker",
		zoom: "Zoom",
		grab: "Grab",
		select: "Select",
		move: "Move",
		copy: "Copy",
		importimage: "Import image",
		stamp_ok: "Stamp OK",
		stamp_up: "Stamp thumbs up",
		stamp_down: "Stamp thumbs down",
		stamp_smile: "Stamp smile"
	};
	return labels[tool] || tool || "Tool";
};

DrawTogether.prototype.getCursorIcon = function getCursorIcon(tool) {
	var icons = {
		brush: "images/icons/brush.png",
		pressure: "images/icons/pressurebrush.png",
		eraser: "images/icons/eraser.png",
		blend: "images/icons/blend.svg",
		spray: "images/icons/spray.svg",
		fill: "images/icons/fill.png",
		gradient: "images/icons/blend.svg",
		line: "images/icons/line.png",
		shape: "images/icons/block.png",
		curve: "images/icons/curve.png",
		block: "images/icons/block.png",
		text: "images/icons/text.png",
		picker: "images/icons/picker.png",
		zoom: "images/icons/zoom.png",
		grab: "images/icons/grab.png",
		select: "images/icons/select.png",
		move: "images/icons/selectwindow/move.png",
		copy: "images/icons/selectwindow/copy.png",
		importimage: "images/icons/importimage.png"
	};
	if (!icons[tool]) return null;
	if (!this.cursorIcons[tool]) {
		var image = new Image();
		image.src = icons[tool];
		this.cursorIcons[tool] = image;
	}
	return this.cursorIcons[tool];
};

DrawTogether.prototype.normalizePlayerCursor = function normalizePlayerCursor(cursor) {
	if (!cursor || typeof cursor !== "object") return null;
	if (typeof cursor.x !== "number" || typeof cursor.y !== "number" || !isFinite(cursor.x) || !isFinite(cursor.y)) return null;
	var size = Number(cursor.size);
	if (!isFinite(size) || size <= 0) size = 1;
	return {
		x: cursor.x,
		y: cursor.y,
		tool: typeof cursor.tool === "string" ? cursor.tool : "brush",
		size: Math.min(1000, size),
		color: typeof cursor.color === "string" ? cursor.color : "#000000",
		time: Date.now()
	};
};

DrawTogether.prototype.drawPlayerCursor = function drawPlayerCursor(player, cursor) {
	var ctx = this.userCtx;
	var zoom = this.paint.public.zoom;
	var x = (cursor.x - ctx.canvas.leftTopX) * zoom;
	var y = (cursor.y - ctx.canvas.leftTopY) * zoom;
	var color = cursor.color || "#000000";
	var size = cursor.size || 1;
	var tool = cursor.tool || "brush";
	var dirtyMinX = x - 2;
	var dirtyMinY = y - 2;
	var dirtyMaxX = x + 15;
	var dirtyMaxY = y + 20;

	ctx.save();
	if (["brush", "eraser", "blend", "spray", "line", "shape", "curve", "block", "fill", "gradient"].indexOf(tool) !== -1) {
		var radius = Math.max(1, size * zoom / 2);
		dirtyMinX = Math.min(dirtyMinX, x - radius - 2);
		dirtyMinY = Math.min(dirtyMinY, y - radius - 2);
		dirtyMaxX = Math.max(dirtyMaxX, x + radius + 2);
		dirtyMaxY = Math.max(dirtyMaxY, y + radius + 2);
		ctx.beginPath();
		ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
		ctx.globalAlpha = 0.22;
		ctx.fillStyle = color;
		ctx.fill();
		ctx.globalAlpha = 1;
		if (tool === "eraser" && typeof ctx.setLineDash === "function") ctx.setLineDash([4, 3]);
		ctx.lineWidth = 3;
		ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
		ctx.stroke();
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
		ctx.stroke();
		if (tool === "eraser" && typeof ctx.setLineDash === "function") ctx.setLineDash([]);
	}

	// Colored pointer arrow
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.lineTo(x, y + 14);
	ctx.lineTo(x + 4, y + 10.5);
	ctx.lineTo(x + 7, y + 17);
	ctx.lineTo(x + 9.5, y + 15.8);
	ctx.lineTo(x + 6.8, y + 9.5);
	ctx.lineTo(x + 11.5, y + 9.2);
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = "#000000";
	ctx.stroke();

	// Name + tool + size label
	var name = this.getDisplayName(player);
	var toolLabel = this.getCursorToolLabel(tool);
	var text = name + " \u00b7 " + toolLabel + " " + Math.round(size);
	ctx.font = "12px monospace";
	ctx.textBaseline = "middle";
	var textWidth = this.cursorTextWidthCache[text];
	if (typeof textWidth !== "number") {
		textWidth = ctx.measureText(text).width;
		if (Object.keys(this.cursorTextWidthCache).length >= 256) this.cursorTextWidthCache = {};
		this.cursorTextWidthCache[text] = textWidth;
	}
	var icon = this.getCursorIcon(tool);
	var iconSize = 16;
	var pad = 5;
	var swatch = 8;
	var labelWidth = pad + swatch + 4 + (icon ? iconSize + 4 : 0) + textWidth + pad;
	var labelHeight = 24;
	var labelX = x + 14;
	var labelY = y + 18;
	if (labelX + labelWidth > ctx.canvas.width) labelX = x - 10 - labelWidth;
	if (labelY + labelHeight > ctx.canvas.height) labelY = y - 10 - labelHeight;
	if (labelX < 0) labelX = 0;
	if (labelY < 0) labelY = 0;

	ctx.fillStyle = "rgba(20, 35, 50, 0.82)";
	ctx.fillRect(labelX, labelY, labelWidth, labelHeight);
	ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
	ctx.lineWidth = 1;
	ctx.strokeRect(labelX + 0.5, labelY + 0.5, labelWidth - 1, labelHeight - 1);

	ctx.beginPath();
	ctx.arc(labelX + pad + swatch / 2, labelY + labelHeight / 2, 4, 0, 2 * Math.PI, false);
	ctx.fillStyle = color;
	ctx.fill();
	ctx.strokeStyle = "#ffffff";
	ctx.lineWidth = 1;
	ctx.stroke();

	var textX = labelX + pad + swatch + 4;
	if (icon && icon.complete && icon.naturalWidth) {
		ctx.drawImage(icon, textX, labelY + (labelHeight - iconSize) / 2, iconSize, iconSize);
		textX += iconSize + 4;
	}
	ctx.fillStyle = "#ffffff";
	ctx.fillText(text, textX, labelY + labelHeight / 2 + 1);
	if (labelX - 1 < dirtyMinX) dirtyMinX = labelX - 1;
	if (labelY - 1 < dirtyMinY) dirtyMinY = labelY - 1;
	if (labelX + labelWidth + 1 > dirtyMaxX) dirtyMaxX = labelX + labelWidth + 1;
	if (labelY + labelHeight + 1 > dirtyMaxY) dirtyMaxY = labelY + labelHeight + 1;
	ctx.restore();
	this.addCursorOverlayDirtyRect(dirtyMinX, dirtyMinY, dirtyMaxX, dirtyMaxY);
};

DrawTogether.prototype.flushCursorUpdate = function flushCursorUpdate() {
	if (this.cursorSendTimeout) {
		clearTimeout(this.cursorSendTimeout);
		this.cursorSendTimeout = null;
	}
	if (!this.network || !this.network.socket || !this.network.socket.connected || !this.current_room) {
		this.pendingCursorPayload = undefined;
		return;
	}
	this.network.socket.emit("cursor", this.pendingCursorPayload);
	this.pendingCursorPayload = undefined;
	this.lastCursorSent = Date.now();
};

DrawTogether.prototype.queueCursorUpdate = function queueCursorUpdate(coords, immediate) {
	if (!this.network || !this.network.socket || !this.network.socket.connected || !this.current_room) return;

	if (coords) {
		var state = this.paint.getCursorState();
		this.pendingCursorPayload = {
			x: coords.x,
			y: coords.y,
			tool: state.tool,
			size: state.size,
			color: state.color
		};
	} else {
		this.pendingCursorPayload = null;
	}

	var now = Date.now();
	var delay = immediate ? 0 : Math.max(0, this.CURSOR_SEND_INTERVAL - (now - this.lastCursorSent));
	if (delay === 0) {
		this.flushCursorUpdate();
	} else if (!this.cursorSendTimeout) {
		this.cursorSendTimeout = setTimeout(this.flushCursorUpdate.bind(this), delay);
	}
};

DrawTogether.prototype.setupCursorSharing = function setupCursorSharing() {
	var self = this;
	var canvas = this.paint.effectsCanvas;

	function updateFromEvent(event) {
		if (!self.current_room) return;
		var targetCoords = self.paint.getCoords(event);
		var scaledCoords = self.paint.scaledCoords(targetCoords, event);
		var view = self.paint.public;
		var world = {
			x: view.leftTopX + scaledCoords[0] / view.zoom,
			y: view.leftTopY + scaledCoords[1] / view.zoom
		};
		self.lastCursorWorld = world;
		self.localCursorActive = true;
		self.queueCursorUpdate(world, false);
	}

	function hideCursor() {
		self.localCursorActive = false;
		self.lastCursorWorld = null;
		self.queueCursorUpdate(null, true);
	}

	var events = ["mousemove", "mousedown", "touchstart", "touchmove"];
	for (var k = 0; k < events.length; k++) {
		canvas.addEventListener(events[k], updateFromEvent);
	}
	canvas.addEventListener("mouseleave", hideCursor);
	canvas.addEventListener("touchend", hideCursor);
	canvas.addEventListener("touchcancel", hideCursor);
	window.addEventListener("blur", hideCursor);

	this.paint.addEventListener("cursorstatechange", function () {
		if (self.localCursorActive && self.lastCursorWorld) {
			self.queueCursorUpdate(self.lastCursorWorld, false);
		}
	});
};

DrawTogether.prototype.bindSocketHandlers = function bindSocketHandlers() {
	// Bind all socket events
	var self = this;

	// Startup events
	this.network.on("connect", function () {
		self.isDrawing = false;
		self.oldIpBanChecked = false;
		if (localStorage.getItem("drawtogether-name"))
			self.changeName(localStorage.getItem("drawtogether-name"));

		if (self.account.uKey)
			self.network.socket.emit("uKey", self.account.uKey, self.isAutomaticName());

		self.network.socket.emit("setafk", !!self.isAfk);
		self.sendClientVersion();
		self.resetEditHistory();
		if (self.isStatusWindowOpen()) self.refreshStatusWindow(true);
	});

	if (!this.accountAuthChangeBound) {
		this.accountAuthChangeBound = true;
		this.account.addEventListener("change", function () {
			if (self.network && self.network.socket && self.network.socket.connected) {
				self.network.socket.emit("uKey", self.account.uKey || "", self.isAutomaticName());
			}
		});
	}

	this.network.on("accountname", function (name) {
		if (!name) return;
		self.applyAccountName(name);
	});

	this.network.on("invalidsession", function () {
		if (self.accountRefreshPending) return;
		self.accountRefreshPending = true;
		self.account.checkLogin(function () {
			self.accountRefreshPending = false;
		});
	});

	this.network.on("disconnect", function () {
		self.isDrawing = false;
		self.resetEditHistory();
		if (typeof self.clearStatusRequest === "function") self.clearStatusRequest();
		self.statusRoomStatus = null;
		self.statusRoomStatusError = "Not connected to the realtime server.";
		if (self.isStatusWindowOpen()) self.renderStatusWindow();
		if (self.current_room) {
			var room = self.current_room;
			delete self.current_room;
			self.changeRoom(room, undefined, self.paint.public.leftTopX || 0, self.paint.public.leftTopY || 0, true);
		}
	});

	this.network.on("initname", function (name) {
		// Server gave us a guest name, set name only
		// if we didn't ask for a different one
		if (!localStorage.getItem("drawtogether-name")) {
			self.setName(name);
		}
	});

	this.network.on("finalize", function (amountToKeep) {
		self.lastFinalize = {
			time: Date.now(),
			amountToKeep: typeof amountToKeep === "number" ? amountToKeep : 0
		};
		self.recordRecentPublicDrawings();
		self.paint.finalizeAll(amountToKeep);
		self.updateEditHistoryUI();
		if (self.isStatusWindowOpen()) self.renderStatusWindow();
	});

	this.network.on("clear", function () {
		self.paint.clear();
		self.resetEditHistory();
		self.clearRecentDrawings();
	});

	this.network.on("layers", function (layers) {
		if (!layers || !layers.length) return;
		self.paint.setLayers(layers);
		self.updateLayersWindow();
		self.pruneEditRedoStack();
		self.updateEditHistoryUI();
		if (self.network.socket) {
			self.network.socket.emit("layerid", self.paint.activeLayerId);
		}
	});

	this.network.on("drawing", function (data) {
		var drawing = self.decodeDrawings([data.drawing])[0];
		self.paint.addPublicDrawing(drawing);
		self.recordRecentDrawing(data.socketid, drawing, Date.now());
		self.setPlayerPosition(data.socketid, [drawing.x, drawing.y], Date.now());
		self.noteOwnEditAdded(data.socketid);
	});

	this.network.on("drawingstatus", function (data) {
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == data.id) {
				self.playerList[k].drawing = data.drawing;
				self.schedulePlayerListUpdate();
				return;
			}
		}
	});

	this.network.on("sp", function (props) {
		props.color = tinycolor(props.color);
		self.paint.addPath(props.id, props);
	});

	this.network.on("ep", function (id) {
		var path = self.paint.paths[id];
		self.paint.finalizePath(id);
		if (path) self.recordRecentDrawing(id, path, Date.now());
	});

	this.network.on("cp", function (id) {
		self.paint.removePath(id);
	});

	this.network.on("minclientversion", function (version) {
		self.setMinimumClientVersion(version);
	});

	this.network.on("pp", function (id, point) {
		self.paint.addPathPoint(id, point);
		if (self.paint.paths[id]) self.recordRecentDrawing(id, self.paint.paths[id], Date.now());
		self.setPlayerPosition(id, point, Date.now());
	});

	this.network.on("ppb", function (batches) {
		if (!Array.isArray(batches)) return;
		var ownSocketId = self.network && self.network.socket ? self.network.socket.id : null;
		for (var b = 0; b < batches.length; b++) {
			var entry = batches[b];
			if (!Array.isArray(entry) || entry.length < 2 || entry[0] === ownSocketId) continue;
			var id = entry[0];
			var points = entry[1];
			if (!Array.isArray(points) || points.length === 0) continue;
			var lastPoint = null;
			for (var p = 0; p < points.length; p++) {
				if (!Array.isArray(points[p])) continue;
				self.paint.addPathPoint(id, points[p]);
				lastPoint = points[p];
			}
			if (lastPoint) {
				if (self.paint.paths[id]) self.recordRecentDrawing(id, self.paint.paths[id], Date.now());
				self.setPlayerPosition(id, lastPoint, Date.now());
			}
		}
	});

	this.network.on("paths", function (paths) {
		for (var id in paths) {
			paths[id].color = tinycolor(paths[id].color);
			self.paint.addPath(id, paths[id]);
			if (self.paint.paths[id]) self.recordRecentDrawing(id, self.paint.paths[id], Date.now());
		}
	});

	this.network.on("clickableareas", function (areas) {
		self.clickableAreas = areas;
		self.setupClickableAreas();
	});

	this.network.on("protectedregions", function (regions) {
		self.protectedRegions = Array.isArray(regions) ? regions : [];
		if (self.regionViewActive) {
			self.renderRegionView();
		}
		if (self.publicListContainer) {
			self.renderPublicList();
		}
	});

	// Player(list) events

	this.network.on("playernamechange", function (data) {
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == data.id) {
				self.playerList[k].name = data.newname;
			}
		}
		self.updatePlayerList();
	});

	this.network.on("cursor", function (data) {
		if (!data || typeof data.id === "undefined") return;
		var cursor = self.normalizePlayerCursor(data.cursor);
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == data.id) {
				self.playerList[k].cursor = cursor;
				break;
			}
		}
	});

	this.network.on("playerlist", function (list) {

		// Instead of reassigning, remove players who arent on the new list
		// and update their data TODO
		for (var k = 0; k < list.length; k++) {
			list[k].cursor = self.normalizePlayerCursor(list[k].cursor);
		}
		self.playerList = list;
		self.updatePlayerList();
	});

	this.network.on("leave", function (player) {
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == player.id) {
				self.chat.addElementAsMessage(self.createPlayerLeftDom(self.playerList[k]), "chat-join-leave-message");
				self.playerList.splice(k, 1);
				k--;
			}
		}

		self.removeRecentDrawingsForPlayer(player.id);
		self.updatePlayerList();
	});

	this.network.on("join", function (player) {
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == player.id) {
				return;
			}
		}

		player.cursor = self.normalizePlayerCursor(player.cursor);
		self.playerList.push(player);
		self.chat.addElementAsMessage(self.createPlayerJoinedDom(player), "chat-join-leave-message");
		self.chat.playJoinChime();
		self.updatePlayerList();
	});

	this.network.on("undodrawings", function (id, all) {
		self.handleUndoDrawings(id, all);
		self.handleRecentDrawingsUndo(id, all);
	});

	this.network.on("redodrawings", function (id, drawing) {
		self.handleRedoDrawings(id, drawing);
		if (drawing) self.recordRecentDrawing(id, drawing, Date.now());
	});

	this.network.on("reputation", function (player) {
		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == player.id) {
				self.playerList[k].reputation = player.reputation;
			}
		}

		self.updatePlayerList();
	});

	this.network.on("generalmessage", function (message) {
		self.displayMessage(message);
	});

	this.network.on("gamestatus", function (status) {
		self.chat.addMessage("GAME", self.usernameFromSocketid(status.currentPlayer) + " is now drawing. You have " + Math.round(status.timeLeft / 1000) + " seconds left.");

		if (status.letters == 0) {
			self.chat.addMessage("GAME", self.usernameFromSocketid(status.currentPlayer) + " is picking a word.");
		} else {
			self.chat.addMessage("GAME", "The word: " + Array(status.letters + 1).join("_ ") + "(" + status.letters + " letters)");
			self.displayMessage("The word: " + Array(status.letters + 1).join("_ ") + "(" + status.letters + " letters)");
		}

		for (var k = 0; k < self.playerList.length; k++) {
			if (self.playerList[k].id == status.currentPlayer) {
				self.playerList[k].currentPlayer = true;
			} else {
				self.playerList[k].currentPlayer = false;
			}
		}

		self.updatePlayerList();
	});

	this.network.on("words", function (words) {
		var promptContainer = self.gui.prompt("It is your turn! Pick a word to draw. You have 10 seconds.", words, function (word) {
			self.network.socket.emit("word", word);
		});

		setTimeout(function () {
			if (promptContainer.parentNode)
				promptContainer.parentNode.removeChild(promptContainer);
		}, 10 * 1000);
	});

	this.network.on("gameword", function (word) {
		self.displayMessage("You picked " + word);
		self.chat.addMessage("GAME", "You picked " + word);
		self.weAreCurrentPlayer = true;
	});

	this.network.on("endturn", function () {
		self.weAreCurrentPlayer = false;
	});

	// chat events
	this.network.on("chatmessage", function (data) {
		var data = data || {};
		if (!self.oldIpBanChecked && !data.extraPayload) {
			self.oldIpBanChecked = true;
			var banRaw = localStorage.getItem("ban");
			if (banRaw) { // we have a record of ban but server doesn't know this connection
				try {
					var banInfo = JSON.parse(banRaw);
					if (banInfo && typeof banInfo.arg2 === "string" && banInfo.arg2) {
						self.network.socket.emit("isMyOldIpBanned", banInfo.arg2);
					}
				} catch (e) {
					localStorage.removeItem("ban");
				}
			}
		}
		if (data.extraPayload) {
			localStorage.setItem(data.extraPayload.type, JSON.stringify(data.extraPayload));
		}
		if (data.user === "SERVER" && data.message && !self.isChatVisible() && self.messageDom)
			self.displayMessage(String(data.message), 6000);
		self.chat.addMessage(data.user, data.message, data.userid, data.id, undefined, data.timestamp);
	});

	this.network.on("banmessage", function (data) {
		if (!data) return;
		var moderator = data.moderator || "A moderator";
		var target = data.target || "A player";
		var reason = data.reason || "No reason given";
		var message = "BAN: " + moderator + " banned " + target + " for " + self.formatBanDuration(data.minutes) + ". Reason: " + reason;
		if (!self.isChatVisible() && self.messageDom)
			self.displayMessage(message, 6000);
		self.chat.addBanMessage(message);
	});

	this.network.on("chatanimation", function (data) {
		var data = data || {};
		self.chat.addAnimationMessage(data.animation, data.user, self);
	});

	this.network.on("emote", function (data) {
		var data = data || {};
		self.chat.addMessage(data.user + " " + data.message, undefined, undefined, undefined, undefined, data.timestamp);
	});

	this.network.on("setmemberlevel", function (level) {
		self.memberlevel = level;
		console.log("We have memberlevel ", level);
		if (self.memberlevel > 0) {
			localStorage.setItem("wasPremium", true);
		}

		if (self.memberlevel > 0 && !localStorage.getItem("buyreported")) {
			ga("send", "event", "conversion", "buypremium");
			localStorage.setItem("buyreported", true);
		}

		if (self.updateEditHistoryUI) self.updateEditHistoryUI();
		if (self.updateSelectionActionBar) self.updateSelectionActionBar();
		if (self.syncActiveCustomBrush) self.syncActiveCustomBrush();
	});

	this.network.on("setreputation", function (rep) {
		self.reputation = rep;
		console.log("Our reputation is ", rep);
		self.handleSpawnGuidanceForReputation();
		if (self.layersContainer) self.updateLayersWindow();

		var lastOpen = localStorage.getItem('moderatorwelcomewindowlastopen');
		if (lastOpen) {
			lastOpen = parseInt(lastOpen);
			var remindTime = lastOpen + self.MODERATORWELCOMEWINDOWOPENAFTER;
			if (remindTime < Date.now()) {
				self.openModeratorWelcomeWindow();
			}
		} else {
			self.openModeratorWelcomeWindow();
		}

		var moderatorGuidelines = document.createElement("button");
		moderatorGuidelines.type = "button";
		moderatorGuidelines.className = "chat-inline-link-button";
		moderatorGuidelines.appendChild(document.createTextNode("Click here for the rules."));
		moderatorGuidelines.addEventListener("click", self.openModeratorWelcomeWindow.bind(self));
		self.chat.addElementAsMessage(moderatorGuidelines);
	});

	this.network.on("setink", function (ink) {
		self.ink = ink;
		self.updateInk();
	});
};

DrawTogether.prototype.sendMessage = function sendMessage(message) {
	// Send a chat message
	this.network.socket.emit("chatmessage", message);
};

DrawTogether.prototype.requestRoomChatHistory = function requestRoomChatHistory (before, limit, callback) {
	callback = typeof callback === "function" ? callback : function () {};
	if (!this.network || !this.network.socket || !this.network.socket.connected) {
		callback({ error: "Not connected to the real-time server." });
		return;
	}
	this.network.socket.emit("getchathistory", {
		before: before || 0,
		limit: limit || 50
	}, callback);
};

DrawTogether.prototype.isChatVisible = function isChatVisible() {
	if (!this.chatContainer || !this.chatContainer.getClientRects) return false;
	return this.chatContainer.getClientRects().length > 0 &&
		window.getComputedStyle(this.chatContainer).visibility !== "hidden";
};

DrawTogether.prototype.handleChatMessageAdded = function handleChatMessageAdded() {
	if (this.isChatVisible()) return;
	this.chatUnreadCount++;
	this.updateChatUnreadIndicators();
};

DrawTogether.prototype.clearChatUnread = function clearChatUnread() {
	if (this.chatUnreadCount === 0) return;
	this.chatUnreadCount = 0;
	this.updateChatUnreadIndicators();
};

DrawTogether.prototype.updateChatUnreadIndicators = function updateChatUnreadIndicators() {
	var count = this.chatUnreadCount;
	var label = count > 99 ? "99+" : String(count);
	if (this.mobileChatBadge) {
		this.mobileChatBadge.textContent = label;
		this.mobileChatBadge.style.display = count > 0 ? "inline-flex" : "none";
	}
	if (this.mobileTabChat) {
		this.mobileTabChat.setAttribute("aria-label", count > 0 ? "Chat, " + count + " unread messages" : "Chat");
	}
	this.updateChatToggleButton();
};

DrawTogether.prototype.warnUser = function warnUser(message, chatUser) {
	if (!message) return;
	message = String(message);
	if (this.messageDom && !this.isChatVisible())
		this.displayMessage(message, 6000);
	if (this.chat)
		this.chat.addMessage(chatUser || "SERVER", message, undefined, undefined, true);
};

DrawTogether.prototype.displayMessage = function displayMessage(message, time) {
	// Display the given message and disappear after time
	// If no time set, at least 3 seconds but longer based on message length
	this.messageDom.style.display = "block";

	var textNode = document.createTextNode(message);
	if (this.messageDom.childNodes.length > 0) {
		this.messageDom.replaceChild(textNode, this.messageDom.childNodes[0]);
	} else {
		this.messageDom.appendChild(textNode);
	}

	clearTimeout(this.removeMessageTimeout);

	// Remove the message after the given time
	this.removeMessageTimeout = setTimeout(function () {
		this.messageDom.style.display = "";
	}.bind(this), time || Math.max(Math.ceil(message.length / 10) * 1000, 3000));
};

DrawTogether.prototype.displayTip = function displayTip() {
	if (!this.userSettings.getBoolean("Show tips")) return;

	/*var tips = [
		"Did you know you can use shortcuts? Press C to toggle the color selection!",
		"Tip: use B to switch to the brush tool. (Others: [l]ine, [c]olor, [p]icker, [g]rab, ...)",
		"Tip: You get ink faster if you register an account and get reputation!",
		"Did you know? Private rooms always start with private_",
		"Did you know? There is a member only room where only people with enough reputation can draw.",
		"Tip: If you type Nyan with a capital, a cat will appear.",
		"Tip: If you write Kappa with a capital you will get the twitch emote.",
		"Tip: There are a few commands, try typing /me or /help",
		"Need more ink? Try creating an account.",
		"Tip: Use transparency to get nicer effects.",
		"The ▲ next to peoples name is the upvote button.",
		"Did you know you can ban people once you have 50+ rep?",
		"Got feedback? There is a button at the left where you can leave it!",
		"Try some shortcuts: C, L, B, P, G",
		"If you click on someones name you will jump to their last draw position!",
		"Pressing the eye next to someones name will make your screen follow the player."
	];*/

	var tips = [
		"Tip: Pick a color and brush size at the top of the screen, then draw on the canvas.",
		"We organize a contest, check it out in the left menu.",
		"Hold alt for color picking",
		"Try some shortcuts: C, L, B, P, G",
		"Need more ink? Create an account.",
		"If you type nyan with a capital, a cat will appear.",
		"There are a few commands, try typing /me or /help",
		"If you write kappa with a capital you will get the twitch emote.",
		"Use transparency to get nicer effects.",
		"The ▲ next to peoples name is the upvote button.",
		"Did you know you can ban people once you have 50+ rep?",
		"Got feedback? There is a button at the left where you can leave it!",
		"If you click on someones name you will jump to their last draw position!",
		"Pressing the eye next to someones name will make your screen follow the player."
	];

	this.chat.addMessage(tips[this.nextTip++ % tips.length]);
};

// Get the current spawn point for a given room
DrawTogether.prototype.getSpawn = function getSpawn(room) {
	if (room.indexOf("main") !== 0) return [0, 0];

	var base = [311111, 338360];
	var baseTime = 1508155169891;
	var weeks = Math.floor((Date.now() - baseTime) / (2 * 7 * 24 * 60 * 60 * 1000));
	var width = 3840;

	return [base[0] + weeks * width, base[1]];
};

function getRoomLoadErrorInfo (err) {
	if (!err) {
		return { message: "", code: "", retryAfterMs: 0, capacity: false, retryable: false };
	}
	if (typeof err === "string") {
		return {
			message: err,
			code: "",
			retryAfterMs: 0,
			capacity: err.indexOf("Too many users") !== -1,
			retryable: true
		};
	}

	var message = typeof err.message === "string" ? err.message : String(err);
	var code = typeof err.code === "string" ? err.code : "";
	var retryAfterMs = typeof err.retryAfterMs === "number" && isFinite(err.retryAfterMs) && err.retryAfterMs > 0
		? err.retryAfterMs
		: 0;
	// When the server supplies a structured code, trust the code instead of
	// matching message text so transient handoff/verification errors never
	// look like a full room.
	var capacity = code ? code === "room_full" : message.indexOf("Too many users") !== -1;
	var retryable = code !== "invalid_room" && code !== "missing_room" && code !== "invalid_request";
	return {
		message: message,
		code: code,
		retryAfterMs: retryAfterMs,
		capacity: capacity,
		retryable: retryable
	};
}

DrawTogether.prototype.computeRoomRetryDelay = function computeRoomRetryDelay (attempt, serverRetryAfterMs, random, baseMs) {
	var base = typeof baseMs === "number" && baseMs > 0 ? baseMs : this.ROOM_LOAD_RETRY_BASE_MS;
	if (typeof base !== "number" || !isFinite(base) || base <= 0) base = 1000;
	var cap = this.ROOM_LOAD_RETRY_MAX_MS || 30000;
	var exp = Math.min(cap, base * Math.pow(2, Math.max(0, attempt || 0)));
	var r = typeof random === "number" && isFinite(random) ? Math.min(1, Math.max(0, random)) : Math.random();
	var serverDelay = Number(serverRetryAfterMs);
	if (!isFinite(serverDelay) || serverDelay < 0) serverDelay = 0;
	var maxServerDelay = this.ROOM_LOAD_RETRY_MAX_SERVER_MS || 120000;
	serverDelay = Math.min(serverDelay, maxServerDelay);

	var jittered = exp * (0.5 + r * 0.5);
	var delay = Math.max(jittered, serverDelay);
	if (serverDelay > jittered) {
		delay += r * Math.min(1000, serverDelay * 0.25);
	}
	return Math.ceil(delay);
};

// Try to change the room
// We will change it to the first parameter; if that room is full we try
// room + number where number starts at 1, with a short jittered backoff.
DrawTogether.prototype.changeRoom = function changeRoom(room, number, x, y, specific, override, retryState, requestedZoom) {
	// Change the room to room + number, if not possible try to join
	// room + (number + 1), if not possible keep advancing through numbered rooms
	if (room === this.current_room) {
		this.chat.addMessage("CLIENT", "You are already in room '" + room + "'");
		return;
	}

	// Don't change the room if we are still waiting for the server
	if (this.changingRoom) return;

	if (!retryState) {
		if (this.roomChangeRetryTimer) {
			clearTimeout(this.roomChangeRetryTimer);
			this.roomChangeRetryTimer = null;
		}
		this.roomChangeToken = (this.roomChangeToken || 0) + 1;
		retryState = {
			token: this.roomChangeToken,
			transientAttempts: 0,
			fallbackAttempts: 0
		};
	} else if (retryState.token !== this.roomChangeToken) {
		return;
	}

	this.changingRoom = true;
	if (this.paint && this.paint.clearSelection) this.paint.clearSelection();
	this.hideSpawnGuidanceNotice(false);
	this.spawnGuidanceEligible = false;
	this.clearProtectedRegions();
	var changingRoomTimeout = setTimeout(function () {
		this.changingRoom = false;
	}.bind(this), 2000);

	number = number || "";
	this.network.loadRoom(room + number, specific, false, function (err, drawings, clickableAreas) {
		if (retryState.token !== this.roomChangeToken) return;
		clearTimeout(changingRoomTimeout);
		this.changingRoom = false;
		if (err) {
			var errorInfo = getRoomLoadErrorInfo(err);
			if (errorInfo.capacity) {
				var nextNumber = (number || 0) + 1;
				var fallbackDelay = Math.min(
					this.ROOM_LOAD_FALLBACK_MAX_MS,
					this.computeRoomRetryDelay(
						retryState.fallbackAttempts,
						0,
						undefined,
						this.ROOM_LOAD_FALLBACK_BASE_MS
					)
				);
				retryState.fallbackAttempts++;
				this.warnUser("Room '" + room + number + "' is full! Trying " + room + nextNumber + " shortly.");
				this.roomChangeRetryTimer = setTimeout(function () {
					this.roomChangeRetryTimer = null;
					this.changeRoom(room, nextNumber, x, y, specific, override, retryState, requestedZoom);
				}.bind(this), fallbackDelay);
				return;
			}

			if (!errorInfo.retryable) {
				this.warnUser("Failed to load room '" + room + number + "'. " + errorInfo.message);
				this.removeLoading();
				return;
			}

			var retryDelay = this.computeRoomRetryDelay(retryState.transientAttempts, errorInfo.retryAfterMs);
			retryState.transientAttempts++;
			var retrySeconds = Math.max(1, Math.round(retryDelay / 1000));
			this.warnUser("Failed to load room '" + room + "'. Server error: " + errorInfo.message +
				". Trying again in " + retrySeconds + " second" + (retrySeconds === 1 ? "" : "s") + ".");
			this.roomChangeRetryTimer = setTimeout(function () {
				this.roomChangeRetryTimer = null;
				this.changeRoom(room, number, x, y, specific, override, retryState, requestedZoom);
			}.bind(this), retryDelay);
			return;
		}

		{
			this.setRoom(room + number);

			this.paint.clear();
			this.paint.showAllLayers();
			this.updateLayersWindow();
			var spawn = this.getSpawn(room + number);
			var targetX = x || spawn[0];
			var targetY = y || spawn[1];
			this.handleGotoAndCenter(targetX, targetY, true, requestedZoom);
			this.spawnGuidanceEligible = (room + number).indexOf("main") === 0 &&
				targetX === spawn[0] && targetY === spawn[1];
			this.paint.changeTool("grab");
			this.paint.addPublicDrawings(this.decodeDrawings(drawings));
			this.recordRecentPublicDrawings();
			this.updateEditHistoryUI();
			this.chat.addJoinMarker(room + number, this.requestRoomChatHistory.bind(this));
			this.chat.addMessage("Invite people", "https://www.anondraw.com/#" + room + number);

			if (this.account.uKey) {
				this.getFavorites();
				this.getMyProtectedRegions();
			}

			this.clickableAreas = clickableAreas || [];
			this.setupClickableAreas();
			this.removeLoading();
			if (!this.initialTipShown) {
				this.initialTipShown = true;
				this.displayTip();
			}
			this.handleRoomEntryNotices();
			this.maybeShowSpawnGuidanceNotice();
			this.clearChatUnread();
		}
	}.bind(this));

	this.setLoading(room);
};

DrawTogether.prototype.joinGame = function joinGame(retryState) {
	if (!retryState) {
		if (this.gameJoinRetryTimer) {
			clearTimeout(this.gameJoinRetryTimer);
			this.gameJoinRetryTimer = null;
		}
		this.gameJoinToken = (this.gameJoinToken || 0) + 1;
		retryState = { token: this.gameJoinToken, transientAttempts: 0 };
	} else if (retryState.token !== this.gameJoinToken) {
		return;
	}

	ga("send", "event", "modeselector", "publicgame");
	this.network.joinGame(false, function (err, room, drawings) {
		if (retryState.token !== this.gameJoinToken) return;
		if (err) {
			var errorInfo = getRoomLoadErrorInfo(err);
			if (errorInfo.capacity) {
				this.warnUser("Couldn't join gameroom, too many users.");
				this.gui.prompt("With whom would you like to play?", ["Join strangers", "Create private room", "Cancel"], function (whom) {
					if (whom == "Cancel") this.openModeSelector();
					else if (whom == "Join strangers") this.joinGame();
					else if (whom == "Create private room") this.createPrivateGame();
				}.bind(this));
				return;
			}

			if (!errorInfo.retryable) {
				this.warnUser("Failed to join game. " + errorInfo.message);
				return;
			}

			var retryDelay = this.computeRoomRetryDelay(retryState.transientAttempts, errorInfo.retryAfterMs);
			retryState.transientAttempts++;
			var retrySeconds = Math.max(1, Math.round(retryDelay / 1000));
			this.warnUser("Failed to join game. Trying again in " + retrySeconds + " second" +
				(retrySeconds === 1 ? "" : "s") + ". Error: " + errorInfo.message);
			this.gameJoinRetryTimer = setTimeout(function () {
				this.gameJoinRetryTimer = null;
				this.joinGame(retryState);
			}.bind(this), retryDelay);
			return;
		}

		{
			this.setRoom(room);

			this.paint.clear();
			this.paint.showAllLayers();
			this.updateLayersWindow();
			this.paint.drawDrawings("public", this.decodeDrawings(drawings));
			this.updateEditHistoryUI();
			this.chat.addJoinMarker(room, this.requestRoomChatHistory.bind(this));
			this.chat.addMessage("Welcome to anondraw, enjoy your game!");
			this.chat.addMessage("Invite friends:", "https://www.anondraw.com/#" + room);

			if (this.account.uKey) {
				this.getFavorites();
				this.getMyProtectedRegions();
			}

			this.removeLoading();
		}
	}.bind(this));

	this.setLoading("game");
	this.chat.addMessage("Looking for game to join ...");
};

DrawTogether.prototype.createPrivateGame = function createPrivateGame() {
	ga("send", "event", "modeselector", "newprivategame");
	this.changeRoom("private_game_" + randomPrivateRoomSuffix(16));
};

// DrawTogether.prototype.joinOneOnOne = function joinOneOnOne () {
// 	this.socket.emit("joinprivaterandom");
// };

DrawTogether.prototype.setLoading = function setLoading(room) {
	// Adds the word loading above the canvasses
	// Gets removed when 'drawings' are received
	if (this.loading) return;
	this.loading = this.paintContainer.appendChild(document.createElement("div"));
	this.loading.appendChild(document.createTextNode("Loading room '" + room + "' ..."));
	this.loading.className = "drawtogether-loading";
};

DrawTogether.prototype.removeLoading = function () {
	// Remove the loading screen
	if (!this.loading) return;
	this.loading.parentNode.removeChild(this.loading);
	delete this.loading;
};

DrawTogether.prototype.isAutomaticName = function isAutomaticName() {
	if (!localStorage.getItem("drawtogether-name")) return true;
	return localStorage.getItem("drawtogether-name-automatic") === "1";
};

DrawTogether.prototype.changeName = function changeName(name) {
	// Try to change the name
	var userRequested = typeof name === "undefined";
	if (!name) {
		name = this.controls.byName.name.input.value;
		this.controls.byName.name.input.focus();
	}

	this.network.socket.emit("changename", name, function (err, realname) {
		if (err) {
			this.warnUser(err);
			return;
		}

		localStorage.setItem("drawtogether-name", realname);
		if (userRequested) localStorage.removeItem("drawtogether-name-automatic");
		if (this.chat) this.chat.setOwnName(realname);
	}.bind(this));
};

DrawTogether.prototype.changeNameDelayed = function () {
	clearTimeout(this.changeNameTimeout);
	this.changeNameTimeout = setTimeout(this.changeName.bind(this), 1650);
};

DrawTogether.prototype.getDisplayName = function getDisplayName(player) {
	if (!player) return "";
	return player.name + (player.afk ? " [AFK]" : "");
};

DrawTogether.prototype.getClientVersionInfo = function getClientVersionInfo() {
	var buildSettings = (this.settings && this.settings.buildInfo) || window.clientBuildInfo || {};
	return {
		version: buildSettings.version ? String(buildSettings.version) : "",
		commit: buildSettings.commit ? String(buildSettings.commit) : "",
		builtAt: buildSettings.builtAt ? String(buildSettings.builtAt) : "",
		clientVersion: this.CLIENT_VERSION
	};
};

DrawTogether.prototype.sendClientVersion = function sendClientVersion() {
	if (!this.network || !this.network.socket || !this.network.socket.connected) return;
	this.network.socket.emit("clientversion", this.getClientVersionInfo());
};

DrawTogether.prototype.getLatestClientVersionUrl = function getLatestClientVersionUrl() {
	try {
		return new URL("manifest.json", window.location.href).toString();
	} catch (e) {
		return "manifest.json";
	}
};

DrawTogether.prototype.checkForClientUpdate = function checkForClientUpdate() {
	if (typeof fetch !== "function") return;
	var now = Date.now();
	if (now - (this.lastClientUpdateCheck || 0) < this.CLIENT_UPDATE_MIN_CHECK_INTERVAL) return;
	if (this.clientUpdateCheckPending) return;
	this.lastClientUpdateCheck = now;
	this.clientUpdateCheckPending = true;

	fetch(this.getLatestClientVersionUrl(), { cache: "no-store" })
		.then(function (response) {
			if (!response || !response.ok) throw new Error("HTTP " + (response && response.status));
			return response.json();
		})
		.then(function (data) {
			this.clientUpdateCheckPending = false;
			if (!data || typeof data.version !== "string" || !data.version) return;
			this.latestClientVersion = data.version;
			this.evaluateClientVersion();
		}.bind(this))
		.catch(function () {
			this.clientUpdateCheckPending = false;
		}.bind(this));
};

DrawTogether.prototype.setMinimumClientVersion = function setMinimumClientVersion(value) {
	var minimum = (typeof value === "number" && isFinite(value)) ? Math.trunc(value) : parseInt(value, 10);
	if (!isFinite(minimum) || minimum < 0) return;
	this.minimumClientVersion = minimum;
	this.evaluateClientVersion();
};

DrawTogether.prototype.isClientOutdated = function isClientOutdated() {
	var minimum = (typeof this.minimumClientVersion === "number" && isFinite(this.minimumClientVersion)) ? this.minimumClientVersion : 0;
	return minimum > 0 && (this.CLIENT_VERSION || 0) < minimum;
};

DrawTogether.prototype.evaluateClientVersion = function evaluateClientVersion() {
	var outdated = this.isClientOutdated();
	var current = this.getClientVersionInfo().version;
	var latest = this.latestClientVersion;
	if (!this.clientVersionWarning) {
		if (outdated || (current && latest && current !== latest)) this.createVersionWarning();
		else return;
	}
	if (outdated) {
		this.showVersionWarning(current, latest, true);
		return;
	}
	if (!current || !latest || current === latest) {
		this.clientVersionWarning.style.display = "none";
		return;
	}
	this.showVersionWarning(current, latest, false);
};

DrawTogether.prototype.setupPrivateMessageWarning = function setupPrivateMessageWarning () {
	if (!this.pms) return;
	var self = this;
	this.pms.onNewMessage = function () {
		self.privateMessageWarningDismissedCount = -1;
		self.refreshPrivateMessageWarning(true);
	};
	this.pms.onAccountChange = function () {
		self.refreshPrivateMessageWarning();
	};
	this.refreshPrivateMessageWarning();
};

DrawTogether.prototype.createPrivateMessageWarning = function createPrivateMessageWarning () {
	this.privateMessageWarningDismissedCount = -1;
	this.privateMessageUnreadCount = 0;
	this.privateMessageWarningRequestId = 0;

	var warning = this.container.appendChild(document.createElement("div"));
	warning.className = "drawtogether-pm-warning";
	warning.setAttribute("role", "status");
	warning.setAttribute("aria-live", "polite");
	warning.style.display = "none";

	var text = warning.appendChild(document.createElement("span"));
	text.className = "drawtogether-pm-warning-text";
	text.textContent = "You have unread private messages.";

	var openButton = warning.appendChild(document.createElement("button"));
	openButton.type = "button";
	openButton.className = "drawtogether-pm-warning-open";
	openButton.textContent = "Open messages";
	openButton.addEventListener("click", function () {
		if (this.router) this.router.navigate("/messages");
		else window.location.href = "/messages";
	}.bind(this));

	var dismissButton = warning.appendChild(document.createElement("button"));
	dismissButton.type = "button";
	dismissButton.className = "drawtogether-pm-warning-dismiss";
	dismissButton.textContent = "\u00d7";
	dismissButton.title = "Dismiss";
	dismissButton.setAttribute("aria-label", "Dismiss unread private message warning");
	dismissButton.addEventListener("click", function () {
		this.privateMessageWarningDismissedCount = this.privateMessageUnreadCount || 1;
		warning.style.display = "none";
	}.bind(this));

	this.privateMessageWarning = warning;
	this.privateMessageWarningText = text;
};

DrawTogether.prototype.refreshPrivateMessageWarning = function refreshPrivateMessageWarning (forceShow) {
	if (!this.privateMessageWarning || !this.pms || typeof this.pms.getUnreadCount !== "function") return;
	var self = this;
	var requestId = (this.privateMessageWarningRequestId || 0) + 1;
	this.privateMessageWarningRequestId = requestId;

	this.pms.getUnreadCount(function (err, count) {
		if (requestId !== self.privateMessageWarningRequestId) return;
		count = (!err && count > 0) ? count : 0;
		self.privateMessageUnreadCount = count;

		if (!count) {
			self.privateMessageWarning.style.display = "none";
			return;
		}
		if (!forceShow && self.privateMessageWarningDismissedCount === count) {
			self.privateMessageWarning.style.display = "none";
			return;
		}
		if (self.privateMessageWarningDismissedCount !== count) {
			self.privateMessageWarningDismissedCount = -1;
		}

		self.privateMessageWarningText.textContent = count === 1
			? "You have an unread private message."
			: "You have unread private messages from " + count + " conversations.";
		self.privateMessageWarning.style.display = "flex";
	});
};

DrawTogether.prototype.createVersionWarning = function createVersionWarning() {
	var warning = this.container.appendChild(document.createElement("div"));
	warning.className = "drawtogether-version-warning";
	warning.setAttribute("role", "status");
	warning.setAttribute("aria-live", "polite");
	warning.style.display = "none";

	var text = warning.appendChild(document.createElement("span"));
	text.className = "drawtogether-version-warning-text";
	text.textContent = "A newer version of Anondraw is available. Refreshing the page is recommended.";

	var refreshButton = warning.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-version-warning-refresh";
	refreshButton.textContent = "Refresh page";
	refreshButton.addEventListener("click", function () {
		window.location.reload();
	});

	var dismissButton = warning.appendChild(document.createElement("button"));
	dismissButton.type = "button";
	dismissButton.className = "drawtogether-version-warning-dismiss";
	dismissButton.textContent = "×";
	dismissButton.title = "Dismiss";
	dismissButton.setAttribute("aria-label", "Dismiss update warning");
	dismissButton.addEventListener("click", function () {
		var latest = this.latestClientVersion || "";
		this.clientUpdateWarningDismissedVersion = latest;
		warning.style.display = "none";
		try {
			sessionStorage.setItem("anondraw-dismissed-client-update", latest);
		} catch (e) {}
	}.bind(this));

	try {
		this.clientUpdateWarningDismissedVersion = sessionStorage.getItem("anondraw-dismissed-client-update") || "";
	} catch (e) {}

	this.clientVersionWarning = warning;
	this.clientVersionWarningText = text;
	this.clientVersionWarningDismiss = dismissButton;
};

DrawTogether.prototype.showVersionWarning = function showVersionWarning(current, latest, outdated) {
	if (!this.clientVersionWarning) this.createVersionWarning();
	if (!this.clientVersionWarning) return;
	if (outdated) {
		if (this.clientVersionWarningText) {
			this.clientVersionWarningText.textContent = "Your client is outdated. Refresh the page to continue drawing.";
		}
		if (this.clientVersionWarningDismiss) this.clientVersionWarningDismiss.style.display = "none";
		this.clientVersionWarning.title = "Minimum client version required: " + this.minimumClientVersion +
			(current ? " · Your version: " + current : "");
		this.clientVersionWarning.style.display = "flex";
		return;
	}
	if (this.clientVersionWarningText) {
		this.clientVersionWarningText.textContent = "A newer version of Anondraw is available. Refreshing the page is recommended.";
	}
	if (this.clientVersionWarningDismiss) this.clientVersionWarningDismiss.style.display = "";
	if (this.clientUpdateWarningDismissedVersion === latest) return;
	this.clientVersionWarning.title = "Your version: " + current + " · Latest version: " + latest;
	this.clientVersionWarning.style.display = "flex";
};

DrawTogether.prototype.normalizeClientVersion = function normalizeClientVersion(data) {
	if (!data || typeof data !== "object" || Array.isArray(data)) return null;
	function clean(value, maxLength) {
		if (typeof value !== "string" || value.length > maxLength * 4) return "";
		return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLength);
	}
	var version = clean(data.version, 80);
	var commit = clean(data.commit, 64);
	var builtAt = clean(data.builtAt, 64);
	var clientVersion = "";
	if (typeof data.clientVersion === "number" && isFinite(data.clientVersion)) {
		clientVersion = String(Math.trunc(data.clientVersion));
	} else if (typeof data.clientVersion === "string") {
		clientVersion = clean(data.clientVersion, 32);
	}
	if (!version && !commit && !builtAt && !clientVersion) return null;
	return {
		version: version,
		commit: commit,
		builtAt: builtAt,
		clientVersion: clientVersion
	};
};

DrawTogether.prototype.formatClientVersion = function formatClientVersion(clientversion, detailed) {
	var info = this.normalizeClientVersion(clientversion);
	if (!info) return "Not reported";
	var parts = [];
	if (detailed) {
		if (info.version) parts.push("Build " + info.version);
		if (info.commit) parts.push("Commit " + info.commit);
		if (info.builtAt) parts.push("Built " + info.builtAt);
		if (info.clientVersion) parts.push("Client feature " + info.clientVersion);
	} else {
		if (info.version) parts.push(info.version);
		else if (info.commit) parts.push(info.commit);
		if (info.clientVersion) parts.push("feature " + info.clientVersion);
	}
	return parts.length ? parts.join(" · ") : "Not reported";
};

DrawTogether.prototype.setAfk = function setAfk(afk) {
	afk = !!afk;
	if (this.isAfk === afk) return;
	this.isAfk = afk;
	if (this.network && this.network.socket && this.network.socket.connected) {
		this.network.socket.emit("setafk", afk);
	}
};

DrawTogether.prototype.recordUserActivity = function recordUserActivity() {
	this.lastUserActivity = Date.now();
	if (this.isAfk) this.setAfk(false);
};

DrawTogether.prototype.checkAfk = function checkAfk() {
	if (!this.isAfk && Date.now() - this.lastUserActivity >= this.AFK_TIMEOUT) {
		this.setAfk(true);
	}
};

DrawTogether.prototype.schedulePlayerListUpdate = function schedulePlayerListUpdate() {
	if (this.playerListUpdateFrame) return;
	this.playerListUpdateFrame = requestAnimationFrame(function () {
		this.playerListUpdateFrame = null;
		this.updatePlayerList();
	}.bind(this));
};

DrawTogether.prototype.updatePlayerList = function updatePlayerList() {
	var isCatMeow = this.account.id === 3196;
	// Update the playerlist to reflect the current local list
	while (this.playerListDom.firstChild)
		this.playerListDom.removeChild(this.playerListDom.firstChild)

	var plTitle = this.playerListDom.appendChild(document.createElement("span"));
	plTitle.appendChild(document.createTextNode("PlayerList (" + this.playerList.length + ")"));
	plTitle.className = "drawtogether-pl-title";

	for (var k = 0; k < this.playerList.length; k++) {
		if (isCatMeow && this.playerList[k].userid === 2518) continue;
		this.playerListDom.appendChild(this.createPlayerDom(this.playerList[k]));
	}
};

DrawTogether.prototype.setPlayerPosition = function setPlayerPosition(id, position, time) {
	for (var k = 0; k < this.playerList.length; k++) {
		if (this.playerList[k].id == id) {
			this.playerList[k].lastPosition = this.playerList[k].lastPosition || {};
			this.playerList[k].viewScore = this.playerList[k].viewScore || 0;

			this.playerList[k].lastPosition.pos = position;
			this.playerList[k].lastPosition.time = time;

			this.playerList[k].viewScore += 100;
		}
	}
};

DrawTogether.prototype.updateInk = function updateInk() {
	// Remove the previous text
	while (this.inkDom.firstChild) this.inkDom.removeChild(this.inkDom.firstChild);
	this.inkDom.appendChild(document.createTextNode("Ink: " + Math.floor(this.ink) + "/200000"));

	var width = Math.floor(Math.max(this.ink / 2000, 0));
	if (!this.lastInkWidth || this.lastInkWidth !== width) {
		this.inkDom.style.width = width + "%";
		this.lastInkWidth = width;
	}

	// If ink is below 3000 => set class low
	// if ink is below 8000 => set class middle
	// otherwise remove classes
	// previousInk is used so we don't switch classes every time
	if (this.previousInk >= 3000 && this.ink < 3000) {
		this.inkDom.classList.add("drawtogether-ink-low");
		this.inkDom.classList.remove("drawtogether-ink-middle");
	} else if (this.previousInk >= 8000 && this.ink < 8000) {
		this.inkDom.classList.add("drawtogether-ink-middle");
		this.inkDom.classList.remove("drawtogether-ink-low");
	} else if (this.previousInk < 8000 && this.ink >= 8000) {
		this.inkDom.classList.remove("drawtogether-ink-middle");
		this.inkDom.classList.remove("drawtogether-ink-low");
	}

	this.previousInk = this.ink;
};

DrawTogether.prototype.setDrawingStatus = function setDrawingStatus(drawing) {
	if (this.isDrawing === drawing) return;
	this.isDrawing = drawing;
	if (this.network.socket && this.network.socket.connected) {
		this.network.socket.emit("drawingstatus", drawing);
	}
};

DrawTogether.prototype.trackFirstDrawing = function trackFirstDrawing() {
	if (this.trackedFirstDrawing) return;
	this.trackedFirstDrawing = true;
	if (typeof Analytics !== "undefined" && Analytics && typeof Analytics.trackConversion === "function") {
		Analytics.trackConversion("first_drawing");
	}
};

DrawTogether.prototype.sendDrawing = function sendDrawing(drawing, callback) {
	if (!this.network.socket) return;
	this.network.socket.emit("drawing", this.encodeDrawing(drawing), callback);
};

DrawTogether.prototype.encodeDrawing = function encodeDrawing(drawing) {
	var newDrawing = {};

	for (var k in drawing) {
		newDrawing[k] = drawing[k];
	}

	if (drawing.color && typeof drawing.color.toHex8 === "function")
		newDrawing.color = drawing.color.toHex8();

	return newDrawing;
};

DrawTogether.prototype.decodeDrawings = function decodeDrawings(drawings) {
	for (var dKey = 0; dKey < drawings.length; dKey++) {
		if (typeof drawings[dKey].color !== "undefined")
			drawings[dKey].color = tinycolor(drawings[dKey].color);
	}

	return drawings;
};

DrawTogether.prototype.setName = function setName(name) {
	// Set the input field to our username, mention in chat and save to storage
	this.controls.byName.name.input.value = name;
	if (this.chat) this.chat.setOwnName(name);
	this.chat.addMessage("SERVER", "Name set to '" + name + "'");
	localStorage.setItem("drawtogether-name", name);
	localStorage.setItem("drawtogether-name-automatic", "1");
};

DrawTogether.prototype.applyAccountName = function applyAccountName(name) {
	localStorage.setItem("drawtogether-name", name);
	localStorage.removeItem("drawtogether-name-automatic");
	if (this.controls && this.controls.byName && this.controls.byName.name) {
		this.controls.byName.name.input.value = name;
	}
	if (this.chat) this.chat.setOwnName(name);
};

// After joining a room, make sure everything reflects
// that we joined the given room
DrawTogether.prototype.setRoom = function setRoom(room) {
	this.current_room = room;
	this.isDrawing = false;
	this.resetEditHistory();
	if (typeof this.clearStatusRequest === "function") this.clearStatusRequest();
	this.statusRoomStatus = null;
	this.statusRoomStatusError = null;
	this.statusRoomStatusReceivedAt = 0;
	this.localCursorActive = false;
	this.lastCursorWorld = null;
	this.pendingCursorPayload = undefined;
	if (this.cursorSendTimeout) {
		clearTimeout(this.cursorSendTimeout);
		this.cursorSendTimeout = null;
	}
	this.publicFavorites = [];
	this.publicFavoritesLoaded = false;
	this.publicFavoritesError = null;
	this.roomInput.value = room;
	this.clearTeleportHistory();
	this.clearRecentDrawings();

	if (this.publicListContainer) {
		this.renderPublicList();
	}
	if (this.publicListWindow && this.publicListWindow.style.display !== "none") {
		this.getPublicFavorites();
	}

	this.setLocationHash();
	if (this.overviewMap) this.overviewMap.scheduleUpdate();
};

DrawTogether.prototype.openSettingsWindow = function openSettingsWindow() {
	this.settingsWindow.style.display = "block";
	ga("send", "event", "openwindow", "settings");
};

DrawTogether.prototype.openChatFilterWindow = function openChatFilterWindow() {
	this.chatFilterOptions.style.display = "block";
	ga("send", "event", "openwindow", "chatFilter");
};

DrawTogether.prototype.openShareWindow = function openShareWindow() {
	this.shareWindow.style.display = "block";
	ga("send", "event", "openwindow", "share");

	this.preview.width = this.shareWindow.offsetWidth * 0.9;
	this.preview.height = this.preview.width * (this.paint.public.canvas.height / this.paint.public.canvas.width);

	var ctx = this.preview.getContext("2d");
	ctx.clearRect(0, 0, this.preview.width, this.preview.height);
	var viewWidth = this.paint.public.canvas.width / this.paint.public.zoom;
	var viewHeight = this.paint.public.canvas.height / this.paint.public.zoom;
	var viewCanvas = this.paint.exportImage(
		[this.paint.public.leftTopX, this.paint.public.leftTopY],
		[this.paint.public.leftTopX + viewWidth, this.paint.public.leftTopY + viewHeight],
		true
	);
	ctx.drawImage(viewCanvas, 0, 0, this.preview.width, this.preview.height);
};

DrawTogether.prototype.openExplainShareWindow = function openExplainShareWindow() {
	this.shareWindow.style.display = "block";
	ga("send", "event", "openwindow", "explainshare");


};

DrawTogether.prototype.refreshRoomShareLinks = function refreshRoomShareLinks() {
	if (!this.roomShareContainer || typeof ShareLinks === "undefined" || !ShareLinks || typeof ShareLinks.createRow !== "function") return;
	while (this.roomShareContainer.firstChild) this.roomShareContainer.removeChild(this.roomShareContainer.firstChild);
	var room = this.current_room || "main";
	var label = this.roomShareContainer.appendChild(document.createElement("div"));
	label.className = "drawtogether-room-text";
	label.textContent = "Invite friends to this room:";
	this.roomShareContainer.appendChild(ShareLinks.createRow({
		url: ShareLinks.roomUrl(room),
		text: "Draw with me on AnonDraw",
		className: "room-share-row",
		shareEvent: "room"
	}));
};

DrawTogether.prototype.openRoomWindow = function openRoomWindow() {
	this.roomWindow.style.display = "block";
	ga("send", "event", "openwindow", "rooms");
	this.refreshRoomShareLinks();

	this.network.getRooms(function (err, rooms) {
		while (this.publicRoomsContainer.firstChild)
			this.publicRoomsContainer.removeChild(this.publicRoomsContainer.firstChild);

		if (err || !rooms) {
			var roomError = this.publicRoomsContainer.appendChild(document.createElement("div"));
			roomError.className = "drawtogether-room-text drawtogether-room-error";
			roomError.textContent = err ? (getRoomLoadErrorInfo(err).message || "Could not load rooms.") : "Could not load rooms.";
			return;
		}

		var sorted = Object.keys(rooms).sort();
		for (var k = 0; k < sorted.length; k++) {
			var name = sorted[k];
			var roomButton = this.publicRoomsContainer.appendChild(document.createElement("button"));
			roomButton.type = "button";
			roomButton.className = "drawtogether-button drawtogether-room-button";
			roomButton.appendChild(document.createTextNode(name + " (" + rooms[name] + " users)"))
			roomButton.addEventListener("click", function (name, event) {
				this.changeRoom(name, undefined, 0, 0, true);
				this.closeRoomWindow();
			}.bind(this, name));
		}
	}.bind(this));
};

DrawTogether.prototype.openAccountWindow = function openAccountWindow() {
	this.accWindow.style.display = "block";
	ga("send", "event", "openwindow", "account");
};

DrawTogether.prototype.openModeSelector = function openModeSelector() {
	this.selectWindow.style.display = "flex";
};

DrawTogether.prototype.closeChatFilterWindow = function closeChatFilterWindow() {
	this.chatFilterOptions.style.display = "";
};

DrawTogether.prototype.openKeybindingsWindow = function openKeybindingsWindow() {
	this.closeSettingsWindow();
	this.stopListeningForKeybinding();
	this.renderKeybindingsWindow();
	this.keybindingsWindow.style.display = "block";
	if (this.paint) this.paint.shortcutsDisabled = true;
	ga("send", "event", "openwindow", "keybindings");
};

DrawTogether.prototype.closeKeybindingsWindow = function closeKeybindingsWindow() {
	if (this.keybindingsWindow) this.keybindingsWindow.style.display = "";
	this.stopListeningForKeybinding();
	if (this.paint) this.paint.shortcutsDisabled = false;
};

DrawTogether.prototype.setKeybindingsStatus = function setKeybindingsStatus(message, isError) {
	if (!this.keybindingsStatus) return;
	this.keybindingsStatus.textContent = message || "";
	this.keybindingsStatus.classList.toggle("error", !!isError);
};

DrawTogether.prototype.createKeybindingsWindow = function createKeybindingsWindow() {
	var keybindingsWindow = this.container.appendChild(document.createElement("div"));
	keybindingsWindow.className = "drawtogether-window drawtogether-keybindingswindow";
	this.keybindingsWindow = keybindingsWindow;

	var content = keybindingsWindow.appendChild(document.createElement("div"));
	content.className = "drawtogether-keybindings-container";
	this.keybindingsContent = content;
};

DrawTogether.prototype.renderKeybindingsWindow = function renderKeybindingsWindow(statusMessage, isError) {
	this.stopListeningForKeybinding();

	var container = this.keybindingsContent;
	while (container.firstChild) container.removeChild(container.firstChild);
	this.createDialogCloseButton(container, "keybindings", this.closeKeybindingsWindow.bind(this));

	var title = container.appendChild(document.createElement("h1"));
	title.textContent = "Custom keybindings";

	var help = container.appendChild(document.createElement("p"));
	help.className = "drawtogether-keybindings-help";
	help.textContent = "Click a key next to an action, then press a letter key from A to Z. Press Escape to cancel.";

	var table = container.appendChild(document.createElement("table"));
	table.className = "drawtogether-keybindings-table";

	var headerRow = table.appendChild(document.createElement("tr"));
	headerRow.className = "drawtogether-keybindings-header";
	var actionHeader = headerRow.appendChild(document.createElement("th"));
	actionHeader.textContent = "Action";
	var keyHeader = headerRow.appendChild(document.createElement("th"));
	keyHeader.textContent = "Key";

	var actions = this.paint.getKeybindingActions();
	for (var k = 0; k < actions.length; k++) {
		var action = actions[k];
		var row = table.appendChild(document.createElement("tr"));
		row.setAttribute("data-keybinding-action", action.id);

		var actionCell = row.appendChild(document.createElement("td"));
		actionCell.className = "drawtogether-keybindings-action";
		actionCell.textContent = action.label;

		var keyCell = row.appendChild(document.createElement("td"));
		keyCell.className = "drawtogether-keybindings-key";
		var keyButton = keyCell.appendChild(document.createElement("button"));
		keyButton.type = "button";
		keyButton.className = "drawtogether-keybinding-button";
		keyButton.textContent = action.keyName;
		keyButton.title = "Click to change this keybinding";
		keyButton.setAttribute("aria-label", "Change keybinding for " + action.label + ", currently " + action.keyName);
		keyButton.setAttribute("data-keybinding-action", action.id);
		keyButton.addEventListener("click", function (actionId, button) {
			this.startListeningForKeybinding(actionId, button);
		}.bind(this, action.id, keyButton));
	}

	var status = container.appendChild(document.createElement("div"));
	status.className = "drawtogether-keybindings-status";
	this.keybindingsStatus = status;
	if (statusMessage) this.setKeybindingsStatus(statusMessage, isError);

	var buttons = container.appendChild(document.createElement("div"));
	buttons.className = "drawtogether-keybindings-buttons";

	var resetButton = buttons.appendChild(document.createElement("button"));
	resetButton.type = "button";
	resetButton.className = "drawtogether-button drawtogether-keybinding-reset";
	resetButton.textContent = "Reset to defaults";
	resetButton.addEventListener("click", function () {
		this.stopListeningForKeybinding();
		this.paint.resetKeybindings();
		this.renderKeybindingsWindow("Keybindings reset to defaults.", false);
	}.bind(this));

	var fixedInfo = container.appendChild(document.createElement("div"));
	fixedInfo.className = "drawtogether-keybindings-fixed";
	var fixedTitle = fixedInfo.appendChild(document.createElement("h3"));
	fixedTitle.textContent = "Fixed shortcuts";
	var fixedLine1 = fixedInfo.appendChild(document.createElement("p"));
	fixedLine1.textContent = "Transparency: 0-9. Brush size: [ and ]. Hold Space: grab. Hold Alt: picker. Hold Ctrl+Space: zoom. Undo: Ctrl+Z. Redo: Ctrl+Y or Ctrl+Shift+Z.";
	var fixedLine2 = fixedInfo.appendChild(document.createElement("p"));
	fixedLine2.textContent = "Escape resets rotation and mirrors and closes open windows.";
	var fixedLine3 = fixedInfo.appendChild(document.createElement("p"));
	fixedLine3.textContent = "Select tool: drag or two-click to select, drag inside to move, Alt-drag to copy, drag handles to resize, arrow keys nudge (Shift = 10px), Delete removes, Esc cancels. Drawing tools are clipped to the active selection; use Fill in the selection bar or Actions > Deselect selection.";
};

DrawTogether.prototype.startListeningForKeybinding = function startListeningForKeybinding(actionId, keyButton) {
	this.stopListeningForKeybinding();

	var actionLabel = this.paint.getShortcutLabel(actionId);
	this.keybindingsListeningAction = actionId;
	this.keybindingsListeningButton = keyButton;
	keyButton.classList.add("listening");
	keyButton.textContent = "Press a key...";
	this.setKeybindingsStatus("Press a letter key from A to Z for " + actionLabel + ". Press Escape to cancel.", false);

	var self = this;
	this.keybindingsKeyHandler = function (event) {
		event.preventDefault();
		event.stopPropagation();
		if (event.stopImmediatePropagation) event.stopImmediatePropagation();

		var key = event.keyCode || event.which;
		if (key == 27) {
			self.stopListeningForKeybinding();
			self.setKeybindingsStatus("Cancelled.", false);
			return;
		}

		if (event.ctrlKey || event.altKey || event.metaKey) {
			self.setKeybindingsStatus("Modifier keys can't be used. Press a plain letter key from A to Z, or Escape to cancel.", true);
			return;
		}

		var result = self.paint.setKeybinding(actionId, key);
		if (!result.success) {
			self.setKeybindingsStatus(result.error + " Try another key, or press Escape to cancel.", true);
			return;
		}

		self.stopListeningForKeybinding();
		self.renderKeybindingsWindow(actionLabel + " is now bound to " + result.keyName + ".", false);
	};
	document.addEventListener("keydown", this.keybindingsKeyHandler, true);
};

DrawTogether.prototype.stopListeningForKeybinding = function stopListeningForKeybinding() {
	if (this.keybindingsKeyHandler) {
		document.removeEventListener("keydown", this.keybindingsKeyHandler, true);
		this.keybindingsKeyHandler = null;
	}
	if (this.keybindingsListeningButton) {
		this.keybindingsListeningButton.classList.remove("listening");
		if (this.keybindingsListeningAction && this.paint) {
			this.keybindingsListeningButton.textContent = this.paint.getShortcutKeyName(
				this.paint.getKeybindingKey(this.keybindingsListeningAction)
			);
		}
	}
	this.keybindingsListeningAction = null;
	this.keybindingsListeningButton = null;
};

DrawTogether.prototype.closeSettingsWindow = function closeSettingsWindow() {
	this.settingsWindow.style.display = "";
};

DrawTogether.prototype.closeShareWindow = function closeShareWindow() {
	this.shareWindow.style.display = "";
};

DrawTogether.prototype.closeAccountWindow = function closeAccountWindow() {
	this.accWindow.style.display = "";
};

DrawTogether.prototype.closeRoomWindow = function () {
	this.roomWindow.style.display = "";
};

DrawTogether.prototype.initDom = function initDom() {
	this.chatHidden = localStorage.getItem("drawtogether-hide-chat") === "true";
	this.container.classList.toggle("drawtogether-chat-hidden", this.chatHidden);

	// Create the chat, drawzone and controls
	this.createChat();
	this.createRoomInformation();
	//this.createGameInformation();
	this.createDrawZone();
	this.setupCursorSharing();
	this.createControls();
	this.createMessage();
	this.createVersionWarning();
	this.createPrivateMessageWarning();
	this.createMobileTabs();

	this.createShareWindow();
	this.createAccountWindow();
	this.createRoomWindow();
	this.createModeSelector();
	this.createSettingsWindow();
	this.createKeybindingsWindow();
	this.createStatusWindow();
	this.setupEditHistory();
	this.setupCanvasActionMenu();
	this.setAdvancedToolsEnabled(this.userSettings.getBoolean("Show advanced tools"));
	this.setProLayoutEnabled(this.userSettings.getBoolean("Pro drawing layout"));
	this.setupTooltips();
	this.refreshCustomEmotes();
};

DrawTogether.prototype.setupTooltips = function setupTooltips () {
	if (this._tooltipSetup) return;
	this._tooltipSetup = true;
	var tooltip = document.createElement("div");
	tooltip.className = "drawtogether-tooltip";
	tooltip.setAttribute("role", "tooltip");
	tooltip.hidden = true;
	document.body.appendChild(tooltip);
	this._tooltipElement = tooltip;
	var showTimer = null;
	var activeTarget = null;
	var suppressedTitles = [];

	function containsNode (parent, node) {
		if (!parent || !node) return false;
		if (parent === node) return true;
		if (typeof parent.contains === "function") return parent.contains(node);
		return false;
	}

	function isInteractive (element) {
		if (!element || !element.matches) return false;
		return !!(element.matches("button") || element.matches("a") ||
			element.matches(".control-button") || element.matches("input") ||
			element.matches("select") || element.matches("textarea"));
	}

	function findInfo (node) {
		var current = node;
		var fallback = null;
		var fallbackText = "";
		while (current && current !== document.body) {
			if (current.getAttribute) {
				var text = current.getAttribute("data-tooltip") || current.getAttribute("title") || current.getAttribute("aria-label");
				if (text && !fallback) {
					fallback = current;
					fallbackText = text;
				}
				if (isInteractive(current)) {
					return {
						element: current,
						text: current.getAttribute("data-tooltip") || current.getAttribute("title") || current.getAttribute("aria-label") || fallbackText
					};
				}
			}
			current = current.parentNode;
		}
		if (fallbackText) return { element: fallback, text: fallbackText };
		return null;
	}

	function suppressNativeTitles (node) {
		var list = [];
		var current = node;
		while (current && current !== document.body) {
			if (current.getAttribute && current.getAttribute("title") !== null) {
				list.push({ element: current, title: current.getAttribute("title") });
				current.removeAttribute("title");
			}
			current = current.parentNode;
		}
		return list;
	}

	function restoreNativeTitles () {
		for (var k = suppressedTitles.length - 1; k >= 0; k--) {
			var entry = suppressedTitles[k];
			if (entry.element && entry.element.getAttribute("title") === null) {
				entry.element.setAttribute("title", entry.title);
			}
		}
		suppressedTitles = [];
	}

	function hide () {
		if (showTimer) {
			clearTimeout(showTimer);
			showTimer = null;
		}
		tooltip.hidden = true;
		activeTarget = null;
		restoreNativeTitles();
	}

	function positionTooltip (target) {
		if (!target || !target.getBoundingClientRect) return;
		var rect = target.getBoundingClientRect();
		var tipRect = tooltip.getBoundingClientRect();
		var viewportWidth = window.innerWidth || 1024;
		var viewportHeight = window.innerHeight || 768;
		var left = rect.left + rect.width / 2 - tipRect.width / 2;
		left = Math.max(8, Math.min(viewportWidth - tipRect.width - 8, left));
		var top = rect.top - tipRect.height - 10;
		if (top < 8) top = rect.bottom + 10;
		if (top + tipRect.height > viewportHeight - 8) top = Math.max(8, viewportHeight - tipRect.height - 8);
		tooltip.style.left = Math.round(left) + "px";
		tooltip.style.top = Math.round(top) + "px";
	}

	function scheduleShow (node, delay) {
		var info = findInfo(node);
		if (!info) {
			hide();
			return;
		}
		if (activeTarget === info.element && !tooltip.hidden) return;
		if (showTimer) {
			clearTimeout(showTimer);
			showTimer = null;
		}
		if (activeTarget) {
			tooltip.hidden = true;
			activeTarget = null;
			restoreNativeTitles();
		}
		showTimer = setTimeout(function () {
			showTimer = null;
			activeTarget = info.element;
			suppressedTitles = suppressNativeTitles(node);
			tooltip.textContent = info.text;
			tooltip.hidden = false;
			positionTooltip(info.element);
		}, delay);
	}

	document.addEventListener("mouseover", function (event) {
		var target = event.target;
		if (!target || !target.getAttribute) return;
		if (target === tooltip || containsNode(tooltip, target)) return;
		if (activeTarget && containsNode(activeTarget, target)) return;
		scheduleShow(target, 110);
	});
	document.addEventListener("mouseout", function (event) {
		if (!activeTarget) {
			if (showTimer) {
				clearTimeout(showTimer);
				showTimer = null;
			}
			return;
		}
		var related = event.relatedTarget;
		if (related && containsNode(activeTarget, related)) return;
		hide();
	});
	document.addEventListener("focusin", function (event) {
		if (!event.target || !event.target.getAttribute) return;
		scheduleShow(event.target, 0);
	});
	document.addEventListener("focusout", hide);
	document.addEventListener("mousedown", hide);
	document.addEventListener("scroll", hide, true);
	document.addEventListener("keydown", function (event) {
		if (event.key === "Escape" || event.keyCode === 27) hide();
	});
	window.addEventListener("resize", hide);
	this._hideTooltip = hide;
};

DrawTogether.prototype.setupModLoadPrompt = function setupModLoadPrompt () {
	if (!window.AnonMods || typeof window.AnonMods.getInstalled !== "function") return;
	var installed = window.AnonMods.getInstalled();
	var enabled = [];
	for (var k = 0; k < installed.length; k++) {
		var record = installed[k];
		if (record && record.enabled && record.kind !== "modpack") enabled.push(record);
	}
	function loadMods () {
		if (typeof window.AnonMods.loadEnabledMods === "function") window.AnonMods.loadEnabledMods();
	}
	if (!enabled.length) {
		loadMods();
		return;
	}
	if (!this.gui || typeof this.gui.prompt !== "function") {
		loadMods();
		return;
	}
	var names = enabled.map(function (record) { return record.name || record.uuid; });
	var visibleNames = names.slice(0, 4).join(", ");
	if (names.length > 4) visibleNames += " and " + (names.length - 4) + " more";
	var countLabel = enabled.length + " installed mod" + (enabled.length === 1 ? "" : "s");
	var self = this;
	this.gui.prompt(
		"Load " + countLabel + " this session? (" + visibleNames + "). If AnonDraw is misbehaving, start without mods to troubleshoot.",
		["Load mods", "Start without mods"],
		function (answer) {
			if (answer === "Load mods") {
				loadMods();
				return;
			}
			self.modsPausedForSession = true;
			if (typeof self.displayMessage === "function") {
				self.displayMessage("Mods are paused for this session. Open Mods → Installed mods and choose Reload on a mod to load it.", 9000);
			}
		}
	);
};

DrawTogether.prototype.usernameFromSocketid = function usernameFromSocketid(socketid) {
	for (var k = 0; k < this.playerList.length; k++) {
		if (this.playerList[k].id == socketid) {
			return this.getDisplayName(this.playerList[k]);
		}
	}

	return "[Not found]";
};

DrawTogether.prototype.playerFromUserId = function playerFromUserId(id) {
	for (var k = 0; k < this.playerList.length; k++) {
		if (this.playerList[k].userid == id) {
			return this.playerList[k];
		}
	}

	return null;
};

DrawTogether.prototype.playerFromId = function playerFromId(id) {
	for (var k = 0; k < this.playerList.length; k++) {
		if (this.playerList[k].id == id) {
			return this.playerList[k];
		}
	}

	return null;
};

DrawTogether.prototype.createPermissionChatMessageWithTimeout = function createPermissionChatMessageWithTimeout(messageFromServer) {
	if (this.insideProtectedRegionWarningTimeout != null) {
		window.clearTimeout(this.insideProtectedRegionWarningTimeout);
	}

	this.insideProtectedRegionWarningTimeout = window.setTimeout(function () {
		this.chat.addElementAsMessage(this.createPermissionChatMessage(messageFromServer));
		this.insideProtectedRegionWarningTimeout = null
	}.bind(this), 2000);
};

DrawTogether.prototype.createPermissionChatMessage = function createPermissionChatMessage(messageFromServer) {
	var PermissionDom = document.createElement("div");
	PermissionDom.className = "drawtogether-player";

	if (this.reputation >= this.MODERATE_REGION_MIN_REP) {
		var removeRegionButton = document.createElement("button");
		removeRegionButton.type = "button";
		removeRegionButton.className = "drawtogether-player-button drawtogether-kickban-button";

		removeRegionButton.appendChild(document.createTextNode("Delete their region?"));

		removeRegionButton.addEventListener("click", this.removeProtectedRegion.bind(this, messageFromServer.regionid, false, true));

		PermissionDom.appendChild(removeRegionButton);
	}

	var messageText = document.createElement("span");
	messageText.className = "drawtogether-player-name";



	var owner = this.playerFromUserId(messageFromServer.ownerid) || messageFromServer;//messageFromServer.name can be outdated
	var ownerPermissionSentence = "";
	var reputationSentence = "";
	var loggedInSentence = "";

	if (!this.account.uKey)
		loggedInSentence = "You have to be logged in to draw in protected regions."
	else if (this.reputation < messageFromServer.minRepAllowed && messageFromServer.minRepAllowed <= this.MAX_REP_TO_DISPLAY)
		reputationSentence = "This region requires at least " + messageFromServer.minRepAllowed + " Reputation.";

	if (owner)
		ownerPermissionSentence = "You can ask for permission from " + owner.name + ".";
	else
		ownerPermissionSentence = "The region owner is offline.";


	var messageToUser = "This is a protected region. "
		+ loggedInSentence + " "
		+ reputationSentence + " "
		+ ownerPermissionSentence;

	messageText.appendChild(document.createTextNode(messageToUser))

	PermissionDom.appendChild(messageText);

	return PermissionDom;
};

DrawTogether.prototype.isInsideProtectedSpawnArea = function isInsideProtectedSpawnArea(x, y) {
	return x >= this.SPAWN_AREA_MIN_X && x <= this.SPAWN_AREA_MAX_X &&
		y >= this.SPAWN_AREA_MIN_Y && y <= this.SPAWN_AREA_MAX_Y;
};

DrawTogether.prototype.isDrawableRandomLocation = function isDrawableRandomLocation(x, y) {
	if ((this.reputation || 0) < this.SPAWN_MIN_REP && this.isInsideProtectedSpawnArea(x, y))
		return false;
	for (var k = 0; k < this.protectedRegions.length; k++) {
		var region = this.protectedRegions[k];
		if (x >= region.minX && x <= region.maxX && y >= region.minY && y <= region.maxY)
			return false;
	}
	return true;
};

DrawTogether.prototype.findDrawableRandomLocation = function findDrawableRandomLocation() {
	var maxCoords = this.paint && this.paint.MAX_RANDOM_COORDS ? this.paint.MAX_RANDOM_COORDS : 1048576;
	for (var attempt = 0; attempt < 80; attempt++) {
		var x = Math.random() * maxCoords * 2 - maxCoords;
		var y = Math.random() * maxCoords * 2 - maxCoords;
		if (this.isDrawableRandomLocation(x, y))
			return { x: x, y: y };
	}
	return { x: -Math.random() * maxCoords, y: Math.random() * maxCoords * 2 - maxCoords };
};

DrawTogether.prototype.showInkWarning = function showInkWarning() {
	var message = "Not enough ink! Wait a moment for ink to regenerate, or create an account for more ink.";
	this.displayMessage(message, 5000);
	this.chat.addMessage("SERVER", message, undefined, undefined, true);
	this.chat.addMessage("SERVER", "Tip: Small brushes use less ink.", undefined, undefined, true);
};

DrawTogether.prototype.getDeepZoomThreshold = function getDeepZoomThreshold() {
	return this.paint && typeof this.paint.DEEP_ZOOM_THRESHOLD === "number"
		? this.paint.DEEP_ZOOM_THRESHOLD
		: (0.25 / Math.SQRT2);
};

DrawTogether.prototype.warnDeepZoomDrawingDisabled = function warnDeepZoomDrawingDisabled() {
	if (Date.now() - this.lastDeepZoomDrawingWarning < 3000) return;
	this.lastDeepZoomDrawingWarning = Date.now();
	var threshold = Math.round(this.getDeepZoomThreshold() * 100);
	this.displayMessage("Drawing is disabled while zoomed out below " + threshold + "%. Zoom in to draw.", 4000);
};

DrawTogether.prototype.isDeepZoomDrawingDisabled = function isDeepZoomDrawingDisabled() {
	return !!(this.paint && typeof this.paint.isDeepZoomDrawingDisabled === "function" && this.paint.isDeepZoomDrawingDisabled());
};

DrawTogether.prototype.returnToDrawableZoom = function returnToDrawableZoom() {
	if (!this.paint || !this.paint.public || !this.paint.public.canvas) return;
	var view = this.paint.public;
	var width = view.canvas.width;
	var height = view.canvas.height;
	var centerX = view.leftTopX + width / view.zoom / 2;
	var centerY = view.leftTopY + height / view.zoom / 2;
	var targetZoom = this.getDeepZoomThreshold();
	if (typeof this.paint.clampZoom === "function") targetZoom = this.paint.clampZoom(targetZoom);
	var leftTopX = centerX - width / targetZoom / 2;
	var leftTopY = centerY - height / targetZoom / 2;
	if (typeof this.paint.applyViewTransform === "function") {
		this.paint.applyViewTransform(targetZoom, leftTopX, leftTopY);
	} else if (typeof this.paint.zoomAbsolute === "function") {
		this.paint.zoomAbsolute(targetZoom);
	}
	this.setLocationHash();
};

DrawTogether.prototype.createDeepZoomNotice = function createDeepZoomNotice() {
	if (!this.container) return;
	var notice = this.container.appendChild(document.createElement("div"));
	notice.className = "drawtogether-deep-zoom-notice";
	notice.setAttribute("role", "status");
	notice.style.display = "none";

	var text = notice.appendChild(document.createElement("span"));
	text.className = "drawtogether-deep-zoom-notice-text";

	var button = notice.appendChild(document.createElement("button"));
	button.type = "button";
	button.className = "drawtogether-button drawtogether-deep-zoom-safe-button";
	button.addEventListener("click", function () {
		this.returnToDrawableZoom();
	}.bind(this));

	this.deepZoomNotice = notice;
	this.deepZoomNoticeText = text;
	this.deepZoomNoticeButton = button;
};

DrawTogether.prototype.formatZoomPercent = function formatZoomPercent(zoom) {
	var percent = zoom * 100;
	if (!(percent > 0) || !isFinite(percent)) return "0";
	if (percent >= 1) return String(Math.round(percent));
	if (percent >= 0.1) return percent.toFixed(1).replace(/\.0$/, "");
	return percent.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
};

DrawTogether.prototype.updateDeepZoomNotice = function updateDeepZoomNotice(event) {
	if (!this.paint || !this.paint.public) return;
	var zoom = typeof event === "object" && event && typeof event.zoom === "number"
		? event.zoom
		: this.paint.public.zoom;
	if (typeof zoom !== "number" || !isFinite(zoom)) return;
	var threshold = this.getDeepZoomThreshold();
	var isDeep = zoom < threshold - 1e-9;
	if (!isDeep) {
		if (this.deepZoomNotice) this.deepZoomNotice.style.display = "none";
		return;
	}
	if (!this.deepZoomNotice) this.createDeepZoomNotice();
	if (!this.deepZoomNotice) return;

	var percent = this.formatZoomPercent(zoom);
	var noticeText = "Zoomed out to " + percent + "% — showing low-resolution overview tiles. Drawing is disabled.";
	if (this.deepZoomNoticeText) {
		this.deepZoomNoticeText.textContent = noticeText;
	}
	if (this.deepZoomNoticeButton) {
		this.deepZoomNoticeButton.textContent = "Back to " + Math.round(threshold * 100) + "% zoom";
	}
	this.deepZoomNotice.style.display = "flex";
};

DrawTogether.prototype.hideSpawnGuidanceNotice = function hideSpawnGuidanceNotice(dismissed) {
	if (dismissed) this.spawnGuidanceDismissed = true;
	this.spawnGuidanceEligible = false;
	if (this.spawnGuidanceNotice && this.spawnGuidanceNotice.parentNode)
		this.spawnGuidanceNotice.parentNode.removeChild(this.spawnGuidanceNotice);
	this.spawnGuidanceNotice = null;
};

DrawTogether.prototype.maybeShowSpawnGuidanceNotice = function maybeShowSpawnGuidanceNotice() {
	if (this.proLayoutEnabled) return;
	if (!this.spawnGuidanceEligible || this.spawnGuidanceDismissed || this.spawnGuidanceNotice) return;
	if (!this.current_room || this.current_room.indexOf("main") !== 0) return;
	if (this.account && this.account.uKey && typeof this.reputation !== "number") return;
	if ((this.reputation || 0) >= this.SPAWN_MIN_REP) return;
	if (this.paint && this.paint.public && this.paint.public.canvas) {
		var view = this.paint.public;
		var centerX = view.leftTopX + view.canvas.width / 2 / view.zoom;
		var centerY = view.leftTopY + view.canvas.height / 2 / view.zoom;
		if (!this.isInsideProtectedSpawnArea(centerX, centerY)) {
			this.spawnGuidanceEligible = false;
			return;
		}
	}

	var notice = this.paintContainer.appendChild(document.createElement("div"));
	notice.className = "drawtogether-spawn-notice";
	notice.setAttribute("role", "region");
	notice.setAttribute("aria-label", "Protected spawn drawing guidance");

	var text = notice.appendChild(document.createElement("div"));
	text.className = "drawtogether-spawn-notice-text";
	text.textContent = "You are at the protected spawn. New guests can look around here, but drawing here unlocks at " +
		this.SPAWN_MIN_REP + " reputation. You can draw right away somewhere else.";

	var actions = notice.appendChild(document.createElement("div"));
	actions.className = "drawtogether-spawn-notice-actions";

	var findButton = actions.appendChild(document.createElement("button"));
	findButton.type = "button";
	findButton.className = "drawtogether-button drawtogether-spawn-find-button";
	findButton.appendChild(document.createTextNode("Find a drawing spot"));
	findButton.addEventListener("click", function () {
		this.hideSpawnGuidanceNotice(true);
		var location = this.findDrawableRandomLocation();
		this.handleGotoAndCenter(location.x, location.y);
	}.bind(this));

	var dismissButton = actions.appendChild(document.createElement("button"));
	dismissButton.type = "button";
	dismissButton.className = "drawtogether-button drawtogether-spawn-dismiss-button";
	dismissButton.appendChild(document.createTextNode("Not now"));
	dismissButton.addEventListener("click", function () {
		this.hideSpawnGuidanceNotice(true);
	}.bind(this));

	this.spawnGuidanceNotice = notice;
};

DrawTogether.prototype.handleSpawnGuidanceForReputation = function handleSpawnGuidanceForReputation() {
	if (this.spawnGuidanceNotice && (this.reputation || 0) >= this.SPAWN_MIN_REP) {
		this.hideSpawnGuidanceNotice(false);
		return;
	}
	this.maybeShowSpawnGuidanceNotice();
};

DrawTogether.prototype.createRegionProtectedWindow = function createRegionProtectedWindow(regionInfo) {
	if (this.regionProtectedWindowTimeout && Date.now() - this.regionProtectedWindowTimeout < 15000) return;
	this.regionProtectedWindowTimeout = Date.now();

	var inSpawn = !!(regionInfo && regionInfo.inSpawnArea);
	var protectedWindow = this.gui.createWindow({
		title: inSpawn ? "Protected spawn" : "Protected area"
	});

	var content = protectedWindow.appendChild(document.createElement("div"));
	content.classList.add("content");

	var title = content.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode(inSpawn ? "The spawn is view-only for new guests." : "This area is protected."));

	var p = content.appendChild(document.createElement("p"));
	if (inSpawn) {
		p.appendChild(document.createTextNode("You can look around the spawn first; drawing here unlocks at " +
			this.SPAWN_MIN_REP + " reputation. You can start drawing right away at a free spot elsewhere." +
			(this.account.uKey ? "" : " Creating an account and earning reputation unlocks the spawn.")));
	} else {
		p.appendChild(document.createTextNode("Another player protected this area. Ask the owner for permission, or find a free spot elsewhere to draw and build up reputation."));
	}

	var button = content.appendChild(document.createElement("button"));
	button.type = "button";
	button.className = "drawtogether-button";
	button.appendChild(document.createTextNode("Find a drawing spot"));
	button.addEventListener("click", function () {
		var location = this.findDrawableRandomLocation();
		this.handleGotoAndCenter(location.x, location.y);
		if (protectedWindow.parentNode) protectedWindow.parentNode.removeChild(protectedWindow);
	}.bind(this));
};

DrawTogether.prototype.upvotePlayer = function upvotePlayer(playerid) {
	if (!this.isPremium()) {
		this.network.socket.emit("upvote", playerid);
		return;
	}

	this.gui.prompt("Give how much reputation? Premium members can give up to 5.", ["1", "2", "3", "4", "5", "Cancel"], function (amount) {
		if (!amount || amount === "Cancel") return;
		var parsedAmount = parseInt(amount, 10);
		if (isNaN(parsedAmount) || parsedAmount < 1 || parsedAmount > 5) return;
		this.network.socket.emit("upvote", playerid, parsedAmount);
	}.bind(this));
};

DrawTogether.prototype.recordRecentDrawing = function recordRecentDrawing(socketId, drawing, time) {
	if (!this.recentDrawings || socketId === undefined || socketId === null || socketId === "") return;
	if (!drawing || drawing.erase) return;
	var now = typeof time === "number" ? time : Date.now();
	var hadRecent = this.recentDrawings.has(socketId, now);
	var entry = this.recentDrawings.record(socketId, drawing, now);
	if (!entry) return;
	if (!hadRecent) this.schedulePlayerListUpdate();
	if (this.recentDrawingsPanelPlayerId !== null &&
	    String(this.recentDrawingsPanelPlayerId) === String(socketId)) {
		this.scheduleRecentDrawingsPanelRefresh();
	}
};

DrawTogether.prototype.recordRecentPublicDrawings = function recordRecentPublicDrawings() {
	if (!this.recentDrawings || !this.paint || !Array.isArray(this.paint.publicdrawings)) return;
	var now = Date.now();
	var changed = false;
	for (var k = 0; k < this.paint.publicdrawings.length; k++) {
		var drawing = this.paint.publicdrawings[k];
		if (!drawing || drawing.erase) continue;
		var ownerId = RecentDrawings.getOwnerId(drawing);
		if (!ownerId) continue;
		var hadRecent = this.recentDrawings.has(ownerId, now);
		var entry = this.recentDrawings.record(ownerId, drawing, now);
		if (entry && !hadRecent) changed = true;
		if (entry && this.recentDrawingsPanelPlayerId !== null &&
		    String(this.recentDrawingsPanelPlayerId) === String(ownerId)) {
			this.scheduleRecentDrawingsPanelRefresh();
		}
	}
	if (changed) this.schedulePlayerListUpdate();
};

DrawTogether.prototype.clearRecentDrawings = function clearRecentDrawings() {
	if (this.recentDrawings) this.recentDrawings.clear();
	this.closeRecentDrawingsPanel();
	this.recentDrawingsClusters = [];
	this.recentDrawingActiveClusterIndex = -1;
};

DrawTogether.prototype.removeRecentDrawingsForPlayer = function removeRecentDrawingsForPlayer(socketId) {
	var hadRecent = false;
	if (this.recentDrawings) {
		hadRecent = this.recentDrawings.has(socketId, Date.now());
		this.recentDrawings.removePlayer(socketId);
	}
	if (this.recentDrawingsPanelPlayerId !== null &&
	    String(this.recentDrawingsPanelPlayerId) === String(socketId)) {
		this.closeRecentDrawingsPanel();
	}
	if (hadRecent) this.schedulePlayerListUpdate();
};

DrawTogether.prototype.handleRecentDrawingsUndo = function handleRecentDrawingsUndo(socketId, all) {
	if (!this.recentDrawings) return;
	this.recentDrawings.removeUndo(socketId, all);
	if (this.recentDrawingsPanelPlayerId !== null &&
	    String(this.recentDrawingsPanelPlayerId) === String(socketId)) {
		this.scheduleRecentDrawingsPanelRefresh();
	}
	if (!this.recentDrawings.has(socketId, Date.now())) this.schedulePlayerListUpdate();
};

DrawTogether.prototype.formatRecentDrawingAge = function formatRecentDrawingAge(time) {
	var seconds = Math.max(0, Math.floor((Date.now() - (time || 0)) / 1000));
	if (seconds < 15) return "just now";
	if (seconds < 60) return seconds + "s ago";
	var minutes = Math.floor(seconds / 60);
	if (minutes < 60) return minutes + "m ago";
	var hours = Math.floor(minutes / 60);
	return hours + "h ago";
};

DrawTogether.prototype.closeRecentDrawingsPanel = function closeRecentDrawingsPanel() {
	if (this.recentDrawingsPanelRefreshTimeout) {
		clearTimeout(this.recentDrawingsPanelRefreshTimeout);
		this.recentDrawingsPanelRefreshTimeout = null;
	}
	var wasOpen = !!(this.recentDrawingsWindow || this.recentDrawingsPanelPlayerId !== null);
	if (this.recentDrawingsWindow && this.recentDrawingsWindow.parentNode) {
		this.recentDrawingsWindow.parentNode.removeChild(this.recentDrawingsWindow);
	}
	this.recentDrawingsWindow = null;
	this.recentDrawingsContent = null;
	this.recentDrawingsPanelPlayerId = null;
	this.recentDrawingsClusters = [];
	this.recentDrawingActiveClusterIndex = -1;
	this.recentDrawingLocationButtons = null;
	if (wasOpen) this.schedulePlayerListUpdate();
};

DrawTogether.prototype.toggleRecentDrawingsPanel = function toggleRecentDrawingsPanel(playerId) {
	if (!this.recentDrawings || !this.recentDrawings.has(playerId, Date.now())) {
		this.displayMessage("This player hasn't drawn anything recently.");
		return;
	}
	if (this.recentDrawingsPanelPlayerId !== null &&
	    String(this.recentDrawingsPanelPlayerId) === String(playerId)) {
		this.closeRecentDrawingsPanel();
		return;
	}
	this.openRecentDrawingsPanel(playerId);
};

DrawTogether.prototype.openRecentDrawingsPanel = function openRecentDrawingsPanel(playerId) {
	var player = this.playerFromId(playerId);
	if (!player) return;
	this.closeRecentDrawingsPanel();
	this.recentDrawingsPanelPlayerId = playerId;
	this.recentDrawingsWindow = this.gui.createWindow({
		title: "Recent drawings - " + this.getDisplayName(player),
		onclose: function () {
			this.closeRecentDrawingsPanel();
		}.bind(this)
	});
	this.recentDrawingsWindow.classList.add("recent-drawings-window");
	this.recentDrawingsContent = this.recentDrawingsWindow.appendChild(document.createElement("div"));
	this.recentDrawingsContent.className = "content recent-drawings-content";
	this.renderRecentDrawingsPanel();
	this.schedulePlayerListUpdate();
};

DrawTogether.prototype.scheduleRecentDrawingsPanelRefresh = function scheduleRecentDrawingsPanelRefresh() {
	if (this.recentDrawingsPanelRefreshTimeout) return;
	if (!this.recentDrawingsPanelPlayerId) return;
	this.recentDrawingsPanelRefreshTimeout = setTimeout(function () {
		this.recentDrawingsPanelRefreshTimeout = null;
		if (!this.recentDrawingsPanelPlayerId || !this.recentDrawingsWindow) return;
		this.renderRecentDrawingsPanel();
	}.bind(this), 300);
};

DrawTogether.prototype.renderRecentDrawingsPanel = function renderRecentDrawingsPanel() {
	if (!this.recentDrawingsWindow || !this.recentDrawingsContent) return;
	var player = this.playerFromId(this.recentDrawingsPanelPlayerId);
	if (!player) {
		this.closeRecentDrawingsPanel();
		return;
	}
	var now = Date.now();
	var entries = this.recentDrawings ? this.recentDrawings.getEntries(player.id, now) : [];
	if (!entries.length) {
		this.closeRecentDrawingsPanel();
		return;
	}

	var displayName = this.getDisplayName(player);
	var titleContainer = this.recentDrawingsWindow.children && this.recentDrawingsWindow.children[0];
	var titleNode = titleContainer && titleContainer.children && titleContainer.children[0];
	if (titleNode) titleNode.textContent = "Recent drawings - " + displayName;

	var clusters = RecentDrawings.clusterEntries(entries, RecentDrawings.CLUSTER_GAP);
	this.recentDrawingsClusters = clusters;
	if (this.recentDrawingActiveClusterIndex >= clusters.length) this.recentDrawingActiveClusterIndex = -1;
	this.recentDrawingLocationButtons = [];

	var content = this.recentDrawingsContent;
	while (content.firstChild) content.removeChild(content.firstChild);

	var summary = content.appendChild(document.createElement("p"));
	summary.className = "recent-drawings-summary";
	summary.textContent = displayName + " recently drew " + entries.length + " mark" + (entries.length === 1 ? "" : "s") +
		" in " + clusters.length + " location" + (clusters.length === 1 ? "" : "s") + ".";

	var note = content.appendChild(document.createElement("p"));
	note.className = "recent-drawings-note";
	note.textContent = "Highlighted on the canvas. Jumping pans at your current zoom, so far-apart locations are visited one at a time without loading extra chunks.";

	var list = content.appendChild(document.createElement("div"));
	list.className = "recent-drawings-list";

	for (var k = 0; k < clusters.length; k++) {
		(function (index, cluster) {
			var item = list.appendChild(document.createElement("button"));
			item.type = "button";
			item.className = "recent-drawing-location" + (index === this.recentDrawingActiveClusterIndex ? " active" : "");
			item.setAttribute("aria-label", "Jump to recent drawing location " + (index + 1));

			var preview = item.appendChild(document.createElement("canvas"));
			preview.className = "recent-drawing-preview";
			preview.width = 128;
			preview.height = 128;
			RecentDrawings.renderPreview(preview, this.paint, cluster.entries, cluster.bounds);

			var info = item.appendChild(document.createElement("span"));
			info.className = "recent-drawing-location-info";

			var heading = info.appendChild(document.createElement("span"));
			heading.className = "recent-drawing-location-title";
			heading.textContent = "Location " + (index + 1) + (clusters.length > 1 ? " of " + clusters.length : "");

			var meta = info.appendChild(document.createElement("span"));
			meta.className = "recent-drawing-location-meta";
			var center = cluster.center || RecentDrawings.getBoundsCenter(cluster.bounds);
			meta.textContent = cluster.count + " mark" + (cluster.count === 1 ? "" : "s") + " \u00b7 last " +
				this.formatRecentDrawingAge(cluster.lastTime) + " \u00b7 (" + Math.round(center[0]) + ", " + Math.round(center[1]) + ")";

			var hint = info.appendChild(document.createElement("span"));
			hint.className = "recent-drawing-location-hint";
			hint.textContent = "Jump to this location";

			item.addEventListener("click", function (event) {
				if (event && typeof event.preventDefault === "function") event.preventDefault();
				this.jumpToRecentDrawingCluster(index);
			}.bind(this));

			this.recentDrawingLocationButtons.push(item);
		}).call(this, k, clusters[k]);
	}
};

DrawTogether.prototype.jumpToRecentDrawingCluster = function jumpToRecentDrawingCluster(index) {
	var cluster = this.recentDrawingsClusters && this.recentDrawingsClusters[index];
	if (!cluster || !cluster.bounds || !this.paint) return;
	this.recentDrawingActiveClusterIndex = index;
	if (this.recentDrawingLocationButtons) {
		for (var k = 0; k < this.recentDrawingLocationButtons.length; k++) {
			this.recentDrawingLocationButtons[k].classList.toggle("active", k === index);
		}
	}
	var center = cluster.center || RecentDrawings.getBoundsCenter(cluster.bounds);
	this.moveQueue.length = 0;
	this.handleGotoAndCenter(center[0], center[1]);
};

DrawTogether.prototype.tickRecentDrawings = function tickRecentDrawings() {
	var now = Date.now();
	if (now - this.lastRecentDrawingsTick < 5000) return;
	this.lastRecentDrawingsTick = now;
	if (!this.recentDrawings) return;
	var changed = this.recentDrawings.prune(now);
	if (changed) {
		this.schedulePlayerListUpdate();
		if (this.recentDrawingsPanelPlayerId !== null) {
			var entries = this.recentDrawings.getEntries(this.recentDrawingsPanelPlayerId, now);
			if (!entries.length) {
				this.closeRecentDrawingsPanel();
			} else {
				this.scheduleRecentDrawingsPanelRefresh();
			}
		}
	}
	if (this.recentDrawingsPanelPlayerId !== null && !this.playerFromId(this.recentDrawingsPanelPlayerId)) {
		this.closeRecentDrawingsPanel();
	}
};

DrawTogether.prototype.drawRecentDrawingHighlights = function drawRecentDrawingHighlights(context) {
	if (!context || !this.recentDrawingsWindow || this.recentDrawingsPanelPlayerId === null) return;
	if (!this.paint || !this.paint.public || !this.recentDrawingsClusters || !this.recentDrawingsClusters.length) return;
	var view = this.paint.public;
	var left = context.canvas && typeof context.canvas.leftTopX === "number" ? context.canvas.leftTopX : view.leftTopX;
	var top = context.canvas && typeof context.canvas.leftTopY === "number" ? context.canvas.leftTopY : view.leftTopY;
	var zoom = view.zoom;
	var canvasWidth = context.canvas.width;
	var canvasHeight = context.canvas.height;
	var player = this.playerFromId(this.recentDrawingsPanelPlayerId);
	var displayName = player ? this.getDisplayName(player) : "Player";

	for (var k = 0; k < this.recentDrawingsClusters.length; k++) {
		var cluster = this.recentDrawingsClusters[k];
		var bounds = cluster && cluster.bounds;
		if (!bounds) continue;
		var x0 = (bounds.minX - left) * zoom - 4;
		var y0 = (bounds.minY - top) * zoom - 4;
		var x1 = (bounds.maxX - left) * zoom + 4;
		var y1 = (bounds.maxY - top) * zoom + 4;
		if (x1 - x0 < 10) {
			var midX = (x0 + x1) / 2;
			x0 = midX - 5;
			x1 = midX + 5;
		}
		if (y1 - y0 < 10) {
			var midY = (y0 + y1) / 2;
			y0 = midY - 5;
			y1 = midY + 5;
		}
		if (x1 < 0 || y1 < 0 || x0 > canvasWidth || y0 > canvasHeight) continue;
		if (x0 < 0) x0 = 0;
		if (y0 < 0) y0 = 0;
		if (x1 > canvasWidth) x1 = canvasWidth;
		if (y1 > canvasHeight) y1 = canvasHeight;

		var active = k === this.recentDrawingActiveClusterIndex;
		var label = displayName;
		if (this.recentDrawingsClusters.length > 1) label += " \u00b7 Location " + (k + 1);
		if (cluster.count > 1) label += " \u00b7 " + cluster.count + " marks";

		context.save();
		context.font = "12px monospace";
		var textWidth = context.measureText(label).width;
		var labelWidth = Math.ceil(textWidth) + 12;
		var labelHeight = 20;
		var labelX = Math.max(4, Math.min(canvasWidth - labelWidth - 4, x0));
		var labelY = y0 - labelHeight - 4;
		if (labelY < 4) labelY = Math.min(canvasHeight - labelHeight - 4, y1 + 4);
		if (labelY < 4) labelY = 4;

		this.addCursorOverlayDirtyRect(
			Math.min(x0 - 4, labelX - 2),
			Math.min(y0 - 4, labelY - 2),
			Math.max(x1 + 4, labelX + labelWidth + 2),
			Math.max(y1 + 4, labelY + labelHeight + 2)
		);

		context.lineWidth = active ? 3 : 2;
		context.strokeStyle = "rgba(12, 22, 32, 0.9)";
		context.setLineDash([]);
		context.strokeRect(x0, y0, x1 - x0, y1 - y0);
		context.lineWidth = active ? 2.5 : 1.5;
		context.strokeStyle = active ? "#ffd166" : "#8ee7ff";
		if (active) context.setLineDash([]);
		else context.setLineDash([8, 5]);
		context.strokeRect(x0, y0, x1 - x0, y1 - y0);
		context.setLineDash([]);

		context.fillStyle = "rgba(16, 27, 38, 0.9)";
		context.fillRect(labelX, labelY, labelWidth, labelHeight);
		context.lineWidth = 1;
		context.strokeStyle = active ? "#ffd166" : "#8ee7ff";
		context.strokeRect(labelX + 0.5, labelY + 0.5, labelWidth - 1, labelHeight - 1);
		context.fillStyle = "#ffffff";
		context.textBaseline = "middle";
		context.fillText(label, labelX + 6, labelY + labelHeight / 2 + 0.5);
		context.restore();
	}
};

DrawTogether.prototype.createPlayerProfileLink = function createPlayerProfileLink(player) {
	return UserProfileLink.create(
		player.userid,
		this.getDisplayName(player),
		this.router,
		"drawtogether-player-button drawtogether-profile-button fa fa-user"
	);
};

DrawTogether.prototype.createPlayerActionButton = function createPlayerActionButton (classes, label, title) {
	var button = document.createElement("button");
	button.type = "button";
	button.className = "drawtogether-player-button " + classes;
	button.title = title || label;
	button.setAttribute("aria-label", label);
	return button;
};

DrawTogether.prototype.createPlayerChatDom = function createPlayerChatDom(player, appendedText) {
	var playerDom = document.createElement("div");
	playerDom.className = "drawtogether-player";
	var displayName = this.getDisplayName(player);
	var clientVersion = this.formatClientVersion(player.clientversion, true);
	if (clientVersion !== "Not reported") {
		playerDom.title = "Client version: " + clientVersion;
	}

	if (this.canBanPlayers()) {
		var kickbanButton = this.createPlayerActionButton("drawtogether-kickban-button fa fa-trash", "Ban " + displayName, "Ban " + displayName);

		kickbanButton.addEventListener("click", function (playerid, event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			this.kickban(playerid);
		}.bind(this, player.id));

		playerDom.appendChild(kickbanButton);
	}

	var upvoteButton = this.createPlayerActionButton("drawtogether-upvote-button fa fa-caret-up", "Upvote " + displayName, "Give reputation to " + displayName);

	upvoteButton.addEventListener("click", function (playerid, event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		this.upvotePlayer(playerid);
	}.bind(this, player.id));

	var messageButton = null;
	var profileButton = null;
	if (player.userid) {
		profileButton = this.createPlayerProfileLink(player);
		profileButton.title = "Open " + displayName + "'s profile";

		messageButton = this.createPlayerActionButton("drawtogether-upvote-button fa fa-envelope", "Send private message to " + displayName, "Send private message to " + displayName);

		messageButton.addEventListener("click", function (userid, event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			this.pms.createChatWindow(userid, player.name);
		}.bind(this, player.userid));
	}

	var nameText = document.createElement("span");
	nameText.className = "drawtogether-player-name";

	var rep = "", score = "";
	if (typeof player.reputation !== "undefined") {
		var rep = " (" + player.reputation + " R)";
	}

	if (typeof player.gamescore !== "undefined") {
		score = " [" + player.gamescore + " Points]";
	}

	nameText.appendChild(document.createTextNode(this.getDisplayName(player) + rep + score + appendedText))

	playerDom.appendChild(upvoteButton);
	if (profileButton) playerDom.appendChild(profileButton);
	if (messageButton) playerDom.appendChild(messageButton);
	playerDom.appendChild(nameText);

	return playerDom;
};

DrawTogether.prototype.createPlayerDrewInAreaDom = function createPlayerDrewInAreaDom(player) {
	return this.createPlayerChatDom(player, " drew in this area.");
};

DrawTogether.prototype.createPlayerJoinedDom = function createPlayerJoinedDom(player) {
	return this.createPlayerChatDom(player, " has joined.");
};

DrawTogether.prototype.createPlayerLeftDom = function createPlayerLeftDom(player) {
	return this.createPlayerChatDom(player, " has left.");
};

DrawTogether.prototype.createPlayerDom = function createPlayerDom(player) {
	var playerDom = document.createElement("div");
	playerDom.className = "drawtogether-player " + (player.currentPlayer ? "currentplayer" : "");
	var displayName = this.getDisplayName(player);
	var clientVersion = this.formatClientVersion(player.clientversion, true);
	if (clientVersion !== "Not reported") {
		playerDom.title = "Client version: " + clientVersion;
	}

	playerDom.addEventListener("click", function (playerid, event) {
		this.moveQueue.length = 0;
		this.moveScreenTo(playerid);
	}.bind(this, player.id));

	var followActive = player.id == this._forceFollow;
	var followLabel = (followActive ? "Stop following " : "Follow ") + displayName;
	var followButton = playerDom.appendChild(this.createPlayerActionButton(
		"drawtogether-follow-button" + (followActive ? " drawtogether-activated" : ""),
		followLabel,
		followLabel
	));

	var img = followButton.appendChild(document.createElement("img"));
	img.src = "images/icons/eye.png";
	img.alt = "";

	followButton.addEventListener("click", function (playerid, event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		this.moveQueue.length = 0;

		if (this._forceFollow == playerid) {
			this._forceFollow = null;
		} else {
			this._forceFollow = playerid;
		}

		this.updatePlayerList();
	}.bind(this, player.id));

	var upvoteButton = this.createPlayerActionButton("drawtogether-upvote-button fa fa-caret-up", "Upvote " + displayName, "Give reputation to " + displayName);

	upvoteButton.addEventListener("click", function (playerid, event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		this.upvotePlayer(playerid);
	}.bind(this, player.id));

	var messageButton = null;
	var profileButton = null;
	if (player.userid) {
		profileButton = this.createPlayerProfileLink(player);
		profileButton.title = "Open " + displayName + "'s profile";

		messageButton = this.createPlayerActionButton("fa fa-envelope", "Send private message to " + displayName, "Send private message to " + displayName);

		messageButton.addEventListener("click", function (userid, event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			this.pms.createChatWindow(userid, player.name);
		}.bind(this, player.userid));
	}

	var recentButton = null;
	var recentCount = this.recentDrawings ? this.recentDrawings.getEntries(player.id, Date.now()).length : 0;
	if (recentCount > 0) {
		recentButton = this.createPlayerActionButton(
			"drawtogether-recent-drawings-button fa fa-paint-brush" +
				(String(this.recentDrawingsPanelPlayerId) === String(player.id) ? " drawtogether-activated" : ""),
			"Show recent drawings by " + displayName,
			"Show recent drawings (" + recentCount + ")"
		);
		recentButton.addEventListener("click", function (playerid, event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			this.toggleRecentDrawingsPanel(playerid);
		}.bind(this, player.id));
	}

	if (this.canBanPlayers()) {
		var kickbanButton = this.createPlayerActionButton("drawtogether-kickban-button fa fa-trash", "Ban " + displayName, "Ban " + displayName);

		kickbanButton.addEventListener("click", function (playerid, event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			this.kickban(playerid);
		}.bind(this, player.id));

		playerDom.appendChild(kickbanButton);
	}

	var nameText = document.createElement("span");
	nameText.className = "drawtogether-player-name";

	var rep = "", score = "", drawing = "", icons = "";
	if (typeof player.reputation !== "undefined") {
		var rep = " (" + player.reputation + " R)";
	}

	if (typeof player.gamescore !== "undefined") {
		score = " [" + player.gamescore + " Points]";
	}

	if (player.currentPlayer) {
		drawing = " | DRAWING"
	}

	if (player.memberlevel == 1) {
		icons += "❤";
		nameText.className += " premium";
	}

	nameText.appendChild(document.createTextNode(this.getDisplayName(player) + rep + score + drawing))

	if (player.drawing) {
		var drawingIcon = document.createElement("span");
		drawingIcon.className = "drawtogether-player-drawing fa fa-pencil";
		drawingIcon.title = "Currently drawing";
		drawingIcon.setAttribute("aria-label", "Currently drawing");
		nameText.appendChild(drawingIcon);
	}

	playerDom.appendChild(upvoteButton);

	if (profileButton)
		playerDom.appendChild(profileButton);

	if (messageButton)
		playerDom.appendChild(messageButton);

	if (recentButton)
		playerDom.appendChild(recentButton);

	playerDom.appendChild(nameText);

	var iconDom = document.createElement("span");
	iconDom.appendChild(document.createTextNode(icons));
	iconDom.className = "icons";
	playerDom.appendChild(iconDom);

	return playerDom;
};

DrawTogether.prototype.createSnapshotChatDom = function createSnapshotChatDom(playerName) {
	var snapshotDom = document.createElement("div");

	var proofImgWindow = document.createElement("button");
	proofImgWindow.type = "button";
	proofImgWindow.className = "drawtogether-player-button";
	proofImgWindow.textContent = "View image before/after proof";
	proofImgWindow.addEventListener("click", function (e) {
		this.exportImageFromSrc("Proof of grief by " + playerName + " (right click to save)", this.lastBanSnapshot);
	}.bind(this));

	snapshotDom.appendChild(proofImgWindow);
	return snapshotDom;
};

DrawTogether.prototype.formatBanDuration = function formatBanDuration (minutes) {
	minutes = Math.round(Number(minutes));
	if (!isFinite(minutes) || minutes <= 0) return "an unknown duration";

	var units = [
		{ minutes: 365 * 24 * 60, label: "year" },
		{ minutes: 30 * 24 * 60, label: "month" },
		{ minutes: 7 * 24 * 60, label: "week" },
		{ minutes: 24 * 60, label: "day" },
		{ minutes: 60, label: "hour" },
		{ minutes: 1, label: "minute" }
	];
	var parts = [];
	var remaining = minutes;

	for (var k = 0; k < units.length; k++) {
		var amount = Math.floor(remaining / units[k].minutes);
		if (amount <= 0) continue;
		remaining -= amount * units[k].minutes;
		parts.push(amount + " " + units[k].label + (amount === 1 ? "" : "s"));
	}

	return parts.join(" ");
};

DrawTogether.prototype.kickban = function kickban(playerid) {
	var player = this.playerFromId(playerid);
	var personText = "this person";
	if (player && player.name) {
		personText = player.name;
	}
	this.gui.prompt("How long do you want to kickban " + personText + " for? (minutes)", ["freepick", "10 year", "1 year", "1 month", "1 week", "1 day", "1 hour", "5 minutes", "1 minute", "Cancel"], function (minutes) {
		if (minutes == "Cancel") return;
		if (minutes == "10 year") minutes = 10 * 365 * 24 * 60;
		if (minutes == "1 year") minutes = 365 * 24 * 60;
		if (minutes == "1 month") minutes = 30 * 24 * 60;
		if (minutes == "1 week") minutes = 7 * 24 * 60;
		if (minutes == "1 day") minutes = 24 * 60;
		if (minutes == "1 hour") minutes = 60;
		if (minutes == "5 minutes") minutes = 5;
		if (minutes == "1 minute") minutes = 1;
		this.gui.prompt("Should we ban the account, the ip or both?", ["account", "ip", "both", "Cancel"], function (type) {
			if (type == "Cancel") return;
			this.gui.prompt("What is the reason you want to ban him?", ["freepick", "Destroying drawings", "Cancel"], function (reason) {
				if (reason == "Cancel") return;
				this.gui.prompt("Are you sure you want to ban " + this.usernameFromSocketid(playerid) + " (bantype: " + type + ") for " + minutes + " minutes. Reason: " + reason, ["Yes", "No"], function (confirmation) {
					if (confirmation == "Yes") {
						var tempSnapshotCanvas = document.createElement("canvas");
						var canvasHeight = this.paint.public.canvas.height
						var canvasWidth = this.paint.public.canvas.width;

						tempSnapshotCanvas.width = canvasWidth;
						tempSnapshotCanvas.height = canvasHeight * 2;

						var ctx = tempSnapshotCanvas.getContext("2d");
						ctx.drawImage(this.paint.background.canvas, 0, 0, canvasWidth, canvasHeight);
						ctx.drawImage(this.paint.public.canvas, 0, 0, canvasWidth, canvasHeight);
						this.lastBanSnapshot;

						this.network.socket.emit("kickban", [playerid, minutes, type, reason], function (data) {
							data = data || {};
							this.warnUser(data.error || data.success || "Ban request finished.");
							if (data.success) {
								var banRecords = Array.isArray(data.bans) ? data.bans : [];
								this.takeSnapshotTimeout = setTimeout(function () {
									ctx.drawImage(this.paint.background.canvas, 0, canvasHeight, canvasWidth, canvasHeight);
									ctx.drawImage(this.paint.public.canvas, 0, canvasHeight, canvasWidth, canvasHeight);
									this.lastBanSnapshot = tempSnapshotCanvas.toDataURL("image/png");
									this.uploadBanImage(function (uploadErr, url) {
										if (uploadErr) {
											console.log("ban image error", uploadErr);
											return;
										}
										this.saveBanEvidence(banRecords, url);
									}.bind(this));
									this.chat.addElementAsMessage(this.createSnapshotChatDom(personText));
									this.takeSnapshotTimeout = undefined;
								}.bind(this), 2000);
							}
						}.bind(this));
					}
				}.bind(this));
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

DrawTogether.prototype.createChat = function createChat() {
	var chatContainer = this.container.appendChild(document.createElement("div"));
	chatContainer.className = "drawtogether-chat-container";
	this.chat = new Chat(chatContainer, this.sendMessage.bind(this), this.soundSettings, this.emotesHash);
	this.chat.onTeleport = this.handleGotoAndCenter.bind(this);
	this.chat.onMention = function (user, message) {
		if (!this.isChatVisible()) this.displayMessage(user + " mentioned you: " + message, 8000);
	}.bind(this);
	this.chatContainer = chatContainer;

	var chatToggleButton = this.container.appendChild(document.createElement("button"));
	chatToggleButton.type = "button";
	chatToggleButton.className = "drawtogether-chat-toggle";
	chatToggleButton.addEventListener("click", this.toggleChat.bind(this));
	this.chatToggleButton = chatToggleButton;
	this.updateChatToggleButton();

	this.chat.addMessage("Welcome to anondraw, the free interactive group drawing app.");
	this.chat.onMessageAdded = this.handleChatMessageAdded.bind(this);
};

DrawTogether.prototype.refreshCustomEmotes = function refreshCustomEmotes() {
	if (!this.account || !this.account.getCustomEmotes || !this.chat) return;
	this.account.getCustomEmotes(function (err, data) {
		if (err || !data || data.error || !Array.isArray(data.emotes)) return;
		var customEmotes = {};
		for (var k = 0; k < data.emotes.length; k++) {
			var emote = data.emotes[k];
			if (!emote || !emote.name || !emote.imageId) continue;
			customEmotes[emote.name] = this.account.getCustomEmoteImageUrl(emote.imageId, emote.mediaType);
		}
		this.chat.setCustomEmotes(customEmotes);
	}.bind(this));
};

DrawTogether.prototype.updateChatToggleButton = function updateChatToggleButton() {
	if (!this.chatToggleButton) return;

	var label = this.chatHidden ? "Show chat" : "Hide chat";
	if (this.chatHidden && this.chatUnreadCount > 0)
		label += " (" + (this.chatUnreadCount > 99 ? "99+" : this.chatUnreadCount) + ")";
	this.chatToggleButton.textContent = label;
	this.chatToggleButton.title = this.chatHidden
		? "Show the chat and player list" + (this.chatUnreadCount > 0 ? " (" + this.chatUnreadCount + " new messages)" : "")
		: "Hide the chat and player list for a bigger drawing area";
	this.chatToggleButton.setAttribute("aria-label", this.chatToggleButton.title);
};

DrawTogether.prototype.setChatHidden = function setChatHidden(hidden) {
	this.chatHidden = !!hidden;
	this.container.classList.toggle("drawtogether-chat-hidden", this.chatHidden);
	localStorage.setItem("drawtogether-hide-chat", this.chatHidden ? "true" : "false");
	if (!this.chatHidden) this.clearChatUnread();
	this.updateChatToggleButton();
	if (this.paint) this.paint.resize();
};

DrawTogether.prototype.toggleChat = function toggleChat() {
	this.setChatHidden(!this.chatHidden);
};

DrawTogether.prototype.createMobileTabs = function createMobileTabs() {
	var tabs = document.createElement("div");
	tabs.className = "drawtogether-mobile-tabs";

	function createTab(view, label, icon) {
		var tab = tabs.appendChild(document.createElement("div"));
		tab.className = "drawtogether-mobile-tab" + (view === "draw" ? " active" : "");
		tab.dataset.view = view;
		tab.setAttribute("role", "button");
		tab.setAttribute("tabindex", "0");
		tab.setAttribute("aria-pressed", view === "draw" ? "true" : "false");
		tab.title = view === "chat" ? "Switch to chat" : "Switch to drawing";

		var iconElement = tab.appendChild(document.createElement("i"));
		iconElement.className = "fa fa-" + icon;
		iconElement.setAttribute("aria-hidden", "true");

		var labelElement = tab.appendChild(document.createElement("span"));
		labelElement.textContent = label;

		tab.addEventListener("click", this.setMobileView.bind(this, view));
		tab.addEventListener("keydown", function (event) {
			if (event.keyCode === 13 || event.keyCode === 32) {
				event.preventDefault();
				this.setMobileView(view);
			}
		}.bind(this));

		return tab;
	}

	this.mobileTabDraw = createTab.call(this, "draw", "Draw", "paint-brush");
	this.mobileTabChat = createTab.call(this, "chat", "Chat", "comments");
	var chatBadge = this.mobileTabChat.appendChild(document.createElement("span"));
	chatBadge.className = "drawtogether-mobile-tab-badge";
	chatBadge.style.display = "none";
	this.mobileChatBadge = chatBadge;
	this.updateChatUnreadIndicators();
	this.mobileTabs = tabs;
	this.container.appendChild(tabs);
};

DrawTogether.prototype.setMobileView = function setMobileView(view) {
	this.mobileView = view === "chat" ? "chat" : "draw";
	this.container.classList.toggle("drawtogether-mobile-chat", this.mobileView === "chat");
	if (this.mobileTabDraw) {
		this.mobileTabDraw.classList.toggle("active", this.mobileView === "draw");
		this.mobileTabDraw.setAttribute("aria-pressed", this.mobileView === "draw" ? "true" : "false");
	}
	if (this.mobileTabChat) {
		this.mobileTabChat.classList.toggle("active", this.mobileView === "chat");
		this.mobileTabChat.setAttribute("aria-pressed", this.mobileView === "chat" ? "true" : "false");
	}
	if (this.mobileView === "chat") {
		if (this.chat) this.chat.scrollChat();
		this.clearChatUnread();
	} else if (this.paint) {
		this.paint.resize();
	}
};

DrawTogether.prototype.setLoadImage = function setLoadImage(loadTime) {
	loadTime = loadTime || 5000;
	var loadImage = new Image();

	loadImage.onload = function () {
		this.paint.setLoadingImage(loadImage);
	}.bind(this);

	loadImage.onerror = function () {
		setTimeout(this.setLoadImage.bind(this, loadTime * 2), loadTime * 2);
	}.bind(this);

	loadImage.src = "images/loadingChunk.png";
};

DrawTogether.prototype.createDrawZone = function createDrawZone() {
	var drawContainer = this.container.appendChild(document.createElement("div"));
	drawContainer.className = "drawtogether-paint-container";
	this.paintContainer = drawContainer;

	this.paint = new Paint(drawContainer, {
		storageKeys: {
			shortcuts: "anondraw-keybindings",
			palette: "anondraw.palette",
			colorModel: "anondraw-color-model"
		}
	});
	var self = this;
	this.paint.addControl({
		name: "custom-brushes",
		type: "button",
		classAppend: "custom-brushes-button ",
		text: "\u2726",
		title: "Custom brushes (Premium)",
		action: function () {
			self.openCustomBrushesWindow();
		}
	});
	this.setupCustomBrushState();
	this.setupSymmetryPanel();
	this.paint.addEventListener("zoomchange", this.updateDeepZoomNotice.bind(this));
	if (typeof OverviewMap === "function") {
		this.overviewMap = new OverviewMap(drawContainer, {
			insertBefore: this.paint.gridCanvas,
			imageServer: this.settings.imageServer,
			getRoom: function () { return this.current_room; }.bind(this),
			getView: function () {
				var view = this.paint && this.paint.public;
				if (!view || !view.canvas) return null;
				return {
					leftTopX: view.leftTopX,
					leftTopY: view.leftTopY,
					zoom: view.zoom,
					width: view.canvas.width,
					height: view.canvas.height
				};
			}.bind(this),
			getLayers: function () {
				if (!this.paint) return [];
				return this.paint.layerOrder.filter(function (id) {
					return !this.paint.hiddenLayers[id];
				}.bind(this));
			}.bind(this),
			getLevel: function (zoom) {
				if (!this.paint || typeof this.paint.getOverviewLevel !== "function") return 0;
				return this.paint.getOverviewLevel(zoom);
			}.bind(this)
		});
		this.paint.addEventListener("move", this.overviewMap.scheduleUpdate.bind(this.overviewMap));
		this.paint.addEventListener("zoomchange", this.overviewMap.scheduleUpdate.bind(this.overviewMap));
		this.paint.addEventListener("layerchange", this.overviewMap.scheduleUpdate.bind(this.overviewMap));
		window.addEventListener("resize", this.overviewMap.scheduleUpdate.bind(this.overviewMap));
	}
	this.setupPaintToolbarOrder();
	this.paint.addEventListener("randomdrawing", this.gotoRandomDrawing.bind(this));
	this.paint.addEventListener("randomlocation", function (event) {
		var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
		this.paint.public.canvas.height / this.paint.public.zoom];
		var centerX = event.leftTopX + screenSize[0] / 2;
		var centerY = event.leftTopY + screenSize[1] / 2;
		if (!this.isDrawableRandomLocation(centerX, centerY)) {
			var drawableLocation = this.findDrawableRandomLocation();
			event.leftTopX = drawableLocation.x - screenSize[0] / 2;
			event.leftTopY = drawableLocation.y - screenSize[1] / 2;
		}
		var previous = this.getCurrentLocation();
		if (previous) {
			this.recordTeleport({
				x: event.leftTopX + screenSize[0] / 2,
				y: event.leftTopY + screenSize[1] / 2
			}, { x: previous[0], y: previous[1] });
		}
		this.handleGoto(event.leftTopX, event.leftTopY);
	}.bind(this));
	this.paint.addEventListener("move", function () {
		if (!this.spawnGuidanceNotice || !this.paint) return;
		var view = this.paint.public;
		var centerX = view.leftTopX + view.canvas.width / 2 / view.zoom;
		var centerY = view.leftTopY + view.canvas.height / 2 / view.zoom;
		if (!this.isInsideProtectedSpawnArea(centerX, centerY))
			this.hideSpawnGuidanceNotice(false);
	}.bind(this));
	this.userCtx = this.paint.newCanvasOnTop("userinteraction").getContext("2d");
	this.setLoadImage();

	this.paint.requestUserChunk = function requestUserChunk(layerId, chunkX, chunkY, callback, time) {
		var image = new Image();
		var time = time || 0;
		time += 5000 * Math.random() + 2500;

		image.onload = function onChunkImageLoad(event) {
			if (image.naturalWidth === 1 && image.naturalHeight === 1) callback(null);
			else callback(image);
		};

		image.onerror = function onChunkImageError(event) {
			console.error("Failed to load chunk ", chunkX, chunkY, "layer", layerId, " retrying in " + Math.round(time / 1000) + " seconds");
			setTimeout(function () {
				this.paint.requestUserChunk(layerId, chunkX, chunkY, callback, time);
			}.bind(this), time);
		}.bind(this);

		var room = encodeURIComponent(this.current_room);
		var layer = encodeURIComponent(layerId);
		chunkX = encodeURIComponent(chunkX);
		chunkY = encodeURIComponent(chunkY);

		image.crossOrigin = "Anonymous";
		if (!this.current_room) {
			callback(image);
			return;
		}
		image.src = this.settings.imageServer + "/chunk?room=" + room + "&layer=" + layer + "&x=" + chunkX + "&y=" + chunkY;
	}.bind(this);

	this.paint.addEventListener("userdrawing", function (event) {
		if ((this.current_room.indexOf("game_") === 0 ||
			this.current_room.indexOf("private_game_") === 0) &&
			!this.weAreCurrentPlayer) {
			this.displayMessage("Not your turn!");
			event.removeDrawing();
			return;
		}

		if (this.isDeepZoomDrawingDisabled()) {
			this.warnDeepZoomDrawingDisabled();
			event.removeDrawing();
			return;
		}

		// Lower our ink with how much it takes to draw this
		// Only do that if we are connected and in a room that does not start with private_ or game_
		if (this.current_room.indexOf("private_") !== 0 && this.current_room.indexOf("game_") !== 0
			&& (this.reputation || 0) < this.IGNORE_INK_REP && !this.memberlevel) {

			if (!(this.reputation >= this.BIG_BRUSH_MIN_REP) &&
				((event.drawing.size > 20 && typeof event.drawing.text == "undefined") || event.drawing.size > 20)) {
				if (Date.now() - this.lastBrushSizeWarning > 5000) {
					this.warnUser("Brush sizes above 20 and text sizes above 20 require an account with " + this.BIG_BRUSH_MIN_REP + " reputation! Registering is free and easy. You don't even need to confirm your email!");
					this.lastBrushSizeWarning = Date.now();
				}

				event.removeDrawing();
				return;
			}

			// When a drawing is made check if we have ink left
			var usage = this.inkUsageFromDrawing(event.drawing);
			if (this.ink < usage) {
				if (Date.now() - this.lastInkWarning > 5000) {
					this.showInkWarning();
					this.lastInkWarning = Date.now();
				}
				event.removeDrawing();
				return;
			}

			// If we are logged out we aren't allowed to draw zoomed out
			if (this.reputation < this.ZOOMED_OUT_MIN_REP && this.paint.public.zoom < 1) {
				if (Date.now() - this.lastZoomWarning > 5000) {
					this.warnUser("Drawing while zoomed out this far is only allowed if you have more than " + this.ZOOMED_OUT_MIN_REP + " reputation.");
				}
				this.lastZoomWarning = Date.now();

				event.removeDrawing();
				return;
			}

			this.ink -= usage;
			this.updateInk();
		}

		this.trackFirstDrawing();

		// Send the drawing to the server and remove from the local
		// layer once we got a confirmation from the server
		this.sendDrawing(event.drawing, function (success) {
			if (typeof success !== 'undefined' && typeof success.isAllowed !== 'undefined' && !success.isAllowed) {
				this.createPermissionChatMessageWithTimeout(success);
				this.createRegionProtectedWindow(success);
			}
			else if (typeof success !== 'undefined' && typeof success.inSpawnArea !== 'undefined') {
				this.createRegionProtectedWindow(success);
			}

			event.removeDrawing();
		}.bind(this));
	}.bind(this));

	this.paint.addEventListener("undo", function (event) {
		this.requestUndo(1);
	}.bind(this));

	this.paint.addEventListener("redo", function (event) {
		this.requestRedo(1);
	}.bind(this));

	this.paint.addEventListener("startuserpath", function (event) {
		this.trackFirstDrawing();
		// start path
		this.network.socket.emit("sp", event.props.color.toHex8(), event.props.size, event.props.captype, !!event.props.erase, event.props.clip || null, event.props.symmetry || null, event.props.brush || null);
		this.lastPathSize = event.props.size;
		this.lastPathPoint = undefined;
		this.noteOwnPathStarted();
	}.bind(this));

	this.paint.addEventListener("enduserpath", function (event) {
		var localPath = this.paint.localUserPaths[this.paint.localUserPaths.length - 1];
		this.network.socket.emit("ep", function (id, success) {
			event.removePath(success, id);
			if (success && localPath) this.recordRecentDrawing(id, localPath, Date.now());
			this.lastPathPoint = undefined;
			this.updateEditHistoryUI();
		}.bind(this));
	}.bind(this));

	this.paint.addEventListener("canceluserpath", this.handlePaintCancelUserPath.bind(this));

	this.paint.addEventListener("startdrawing", function () {
		this.setDrawingStatus(true);
	}.bind(this));

	this.paint.addEventListener("stopdrawing", function () {
		this.setDrawingStatus(false);
	}.bind(this));

	this.paint.addEventListener("userpathpoint", this.handlePaintUserPathPoint.bind(this));

	this.paint.addEventListener("blockeddrawing", function () {
		if (!this.lastHiddenLayerWarning || Date.now() - this.lastHiddenLayerWarning > 3000) {
			this.displayMessage("This layer is hidden. Show it or choose another layer to draw on.");
			this.lastHiddenLayerWarning = Date.now();
		}
	}.bind(this));

	this.paint.addEventListener("drawingdisabled", function (event) {
		if (event && event.reason === "zoom") this.warnDeepZoomDrawingDisabled();
	}.bind(this));

	this.paint.addEventListener("fillwarning", function (event) {
		var message = "This fill will cover " + event.pixelCount + " pixels and use " + event.inkUsage + " ink. Continue?";
		if (event.truncated) {
			message = "This fill area is too large or unbounded. It will be limited to " + event.pixelCount + " pixels (using " + event.inkUsage + " ink). Continue?";
		}
		this.gui.prompt(message, ["Fill", "Cancel"], function (answer) {
			if (answer === "Fill") event.confirm();
		}.bind(this));
	}.bind(this));

	this.paint.addEventListener("fillerror", function (event) {
		this.displayMessage(event.message);
	}.bind(this));

	this.paint.addEventListener("shapeerror", function (event) {
		this.displayMessage(event.message || "This shape is too large.");
	}.bind(this));

	this.paint.addEventListener("moveerror", function (event) {
		this.displayMessage(event.message);
	}.bind(this));

	this.paint.addEventListener("imageerror", function (event) {
		this.displayMessage(event.message);
	}.bind(this));

	if (this.paint.getShortcutActionId) {
		var originalGetShortcutActionId = this.paint.getShortcutActionId.bind(this.paint);
		this.paint.getShortcutActionId = function (key) {
			var actionId = originalGetShortcutActionId(key);
			if (!this.advancedToolsEnabled && actionId && this.simpleModeHiddenShortcutActions.indexOf(actionId) !== -1)
				return null;
			return actionId;
		}.bind(this);
	}

	this.paint.addEventListener("importimage", this.openImportImageWindow.bind(this));

	this.paint.addEventListener("cursorstatechange", function () {
		if (!this.isPremium() && this.paint.current_tool === "pressure") {
			this.paint.changeTool("brush");
			this.requirePremium("Pressure support");
		}
	}.bind(this));

	this.paintContainer.addEventListener("mousedown", function (event) {
		if (!this.isPremium() && event.altKey && this.paint.current_tool === "select" && this.paint.selection) {
			event.preventDefault();
			event.stopPropagation();
			this.requirePremium("Copy selection");
		}
	}.bind(this), true);

	window.addEventListener("keydown", function (event) {
		if (this.isPremium()) return;
		if (!this.container || !document.body.contains(this.container)) return;
		if (event.target !== document.body) return;
		if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
		var actionId = this.paint.getShortcutActionId ? this.paint.getShortcutActionId(event.keyCode || event.which) : null;
		if (actionId === "horizontalMirror" || actionId === "verticalMirror") {
			event.preventDefault();
			event.stopPropagation();
			this.requirePremium("Rotate and mirror the canvas");
		}
	}.bind(this), true);

	this.paint.addEventListener("selectionchange", this.updateSelectionActionBar.bind(this));

	var hashTimeout;
	var boundSetHash = this.setLocationHash.bind(this);

	this.paint.addEventListener("move", function (event) {
		clearTimeout(hashTimeout);
		hashTimeout = setTimeout(boundSetHash, 100);
	});

	this.paint.addEventListener("move", this.paintMoved.bind(this));

	// Insert the clicableareascontainer right after the last canvas
	// Noob trap: lastcanvas is actually the second last canvas
	this.clickableAreasContainer = document.createElement("div");
	this.clickableAreasContainer.className = "clickableareas-container";
	this.paint.lastCanvas.parentNode.insertBefore(this.clickableAreasContainer, this.paint.lastCanvas.nextSibling.nextSibling);

	this.regionViewOverlay = document.createElement("div");
	this.regionViewOverlay.className = "region-view-overlay";
	this.paintContainer.insertBefore(this.regionViewOverlay, this.clickableAreasContainer.nextSibling);

	this.setupSelectionUI();
	this.paint.changeTool("grab");

	// Share current location to chat
	var shareLocationButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	shareLocationButton.type = "button";
	shareLocationButton.className = "control-button share-location-button";

	var shareLocationButtonImage = shareLocationButton.appendChild(document.createElement("img"));
	shareLocationButtonImage.src = "images/icons/selectwindow/share.png";
	shareLocationButtonImage.alt = "Share current location in chat";
	shareLocationButtonImage.title = "Share current location in chat";
	shareLocationButton.title = "Share current location in chat";
	shareLocationButton.setAttribute("aria-label", "Share current location in chat");
	shareLocationButton.addEventListener("click", this.shareCurrentLocation.bind(this));

	//Spawn button 
	var spawnButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	spawnButton.type = "button";
	spawnButton.className = "control-button spawn-button";

	var spawnButtonImage = spawnButton.appendChild(document.createElement("img"));
	spawnButtonImage.src = "images/icons/home.png";
	spawnButtonImage.alt = "Goto spawn";
	spawnButtonImage.title = "Goto spawn";
	spawnButton.title = "Go to spawn";
	spawnButton.setAttribute("aria-label", "Go to spawn");
	spawnButton.addEventListener("click", function () {
		var spawn = this.getSpawn(this.current_room);
		this.handleGotoAndCenter(spawn[0], spawn[1]);
	}.bind(this));

	//Favorites button 
	var favoritesButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	favoritesButton.type = "button";
	favoritesButton.className = "control-button favorites-button";

	var favoritesButtonImage = favoritesButton.appendChild(document.createElement("img"));
	favoritesButtonImage.src = "images/icons/locations.png";
	favoritesButtonImage.alt = "Open Favorites Menu";
	favoritesButtonImage.title = "Open Favorites Menu";
	favoritesButton.title = "Open favorites menu";
	favoritesButton.setAttribute("aria-label", "Open favorites menu");
	favoritesButton.addEventListener("click", function () {
		if ($(".favorites-window").is(":visible")) {
			$(".favorites-window").hide();
		} else {
			this.updateFavoriteDom();
			this.closeEditHistoryWindow();
			$(".regions-window").hide();
			$(".history-window").hide();
			$(".public-list-window").hide();
			this.animationsWindow.classList.remove("show");
			//this.framesWindow.classList.remove("show");
			$(".favorites-window").show();
		}
	}.bind(this));

	var favoritesWindow = this.paint.container.appendChild(document.createElement("div"));
	favoritesWindow.className = "coords-window favorites-window";

	this.favoritesContainer = favoritesWindow.appendChild(document.createElement("div"));
	this.favoritesContainer.className = "favorites-container";

	//History back button
	this.historyBackButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	this.historyBackButton.type = "button";
	this.historyBackButton.className = "control-button history-back-button history-back-disabled";

	var historyBackButtonImage = this.historyBackButton.appendChild(document.createElement("img"));
	historyBackButtonImage.src = "images/icons/undo.png";
	historyBackButtonImage.alt = "Back to previous location";
	historyBackButtonImage.title = "Back to previous location";
	this.historyBackButton.title = "Back to previous location";
	this.historyBackButton.setAttribute("aria-label", "Back to previous location");
	this.historyBackButton.addEventListener("click", this.goBackToPreviousLocation.bind(this));

	//History button
	this.historyButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	this.historyButton.type = "button";
	this.historyButton.className = "control-button history-button";
	this.historyButton.title = "Show teleport history";
	this.historyButton.setAttribute("aria-label", "Show teleport history");
	var historyButtonIcon = this.historyButton.appendChild(document.createElement("i"));
	historyButtonIcon.className = "fa fa-clock-o";
	historyButtonIcon.setAttribute("aria-hidden", "true");
	this.historyButton.addEventListener("click", function () {
		if ($(".history-window").is(":visible")) {
			$(".history-window").hide();
		} else {
			this.updateTeleportHistoryDom();
			this.closeEditHistoryWindow();
			$(".favorites-window").hide();
			$(".regions-window").hide();
			$(".public-list-window").hide();
			this.animationsWindow.classList.remove("show");
			$(".history-window").show();
		}
	}.bind(this));

	this.historyWindow = this.paint.container.appendChild(document.createElement("div"));
	this.historyWindow.className = "coords-window history-window";

	this.historyContainer = this.historyWindow.appendChild(document.createElement("div"));
	this.historyContainer.className = "history-container";

	this.updateTeleportHistoryDom();

	//Regions button
	var regionsButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	regionsButton.type = "button";
	regionsButton.className = "control-button regions-button";
	regionsButton.addEventListener("click", function () {
		if ($(".regions-window").is(":visible")) {
			$(".regions-window").hide();
			this.getMyProtectedRegions();
		} else {
			this.getMyProtectedRegions(function () {
				this.closeEditHistoryWindow();
				$(".favorites-window").hide();
				$(".history-window").hide();
				$(".public-list-window").hide();
				this.animationsWindow.classList.remove("show");
				//this.framesWindow.classList.remove("show");
				$(".regions-window").show();

				if (!this.myRegions || this.myRegions.length === 0) {
					this.displayRegionTutorial(true);
				}
			}.bind(this));
		}
	}.bind(this));

	var regionsButtonImage = regionsButton.appendChild(document.createElement("img"));
	regionsButtonImage.src = "images/icons/pregion.png";
	regionsButtonImage.alt = "Open Regions Menu";
	regionsButtonImage.title = "Open Regions Menu";
	regionsButton.title = "Open regions menu";
	regionsButton.setAttribute("aria-label", "Open regions menu");

	this.regionViewButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	this.regionViewButton.type = "button";
	this.regionViewButton.className = "control-button region-view-button";
	this.regionViewButton.title = "Toggle region view";
	this.regionViewButton.setAttribute("aria-label", "Toggle region view");
	var regionViewButtonIcon = this.regionViewButton.appendChild(document.createElement("i"));
	regionViewButtonIcon.className = "fa fa-eye";
	regionViewButtonIcon.setAttribute("aria-hidden", "true");
	this.regionViewButton.addEventListener("click", this.toggleRegionView.bind(this));

	var regionsWindow = this.paint.container.appendChild(document.createElement("div"));
	regionsWindow.className = "coords-window regions-window";

	this.regionTutorialContainer = regionsWindow.appendChild(document.createElement("div"));
	this.regionTutorialContainer.className = "region-tutorial";
	this.createRegionTutorialDom();

	this.regionsContainer = regionsWindow.appendChild(document.createElement("div"));
	this.regionsContainer.className = "regions-container";

	//Public list button
	var publicListButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	publicListButton.type = "button";
	publicListButton.className = "control-button public-list-button";
	publicListButton.title = "Open the public list for this room";
	publicListButton.setAttribute("aria-label", "Open the public list for this room");
	var publicListButtonIcon = publicListButton.appendChild(document.createElement("i"));
	publicListButtonIcon.className = "fa fa-list";
	publicListButtonIcon.setAttribute("aria-hidden", "true");
	publicListButton.addEventListener("click", function () {
		if ($(".public-list-window").is(":visible")) {
			$(".public-list-window").hide();
		} else {
			this.closeEditHistoryWindow();
			$(".favorites-window").hide();
			$(".regions-window").hide();
			$(".history-window").hide();
			this.animationsWindow.classList.remove("show");
			if (this.framesWindow) this.framesWindow.classList.remove("show");
			this.publicFavorites = [];
			this.publicFavoritesLoaded = false;
			this.publicFavoritesError = null;
			this.renderPublicList();
			$(".public-list-window").show();
			this.getPublicFavorites();
		}
	}.bind(this));

	var publicListWindow = this.paint.container.appendChild(document.createElement("div"));
	publicListWindow.className = "coords-window public-list-window";
	this.publicListWindow = publicListWindow;
	this.publicListContainer = publicListWindow.appendChild(document.createElement("div"));
	this.publicListContainer.className = "public-list-container";

	var animationsButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	animationsButton.type = "button";
	animationsButton.className = "control-button anim-manager-button";
	animationsButton.addEventListener("click", this.toggleAnimationManager.bind(this));

	var animationButtonImage = animationsButton.appendChild(document.createElement("img"));
	animationButtonImage.src = "images/icons/frames.png";
	animationButtonImage.alt = "Open Animation Manager";
	animationButtonImage.title = "Open Animation Manager";
	animationsButton.title = "Open animation manager";
	animationsButton.setAttribute("aria-label", "Open animation manager");

	this.createAnimationManager();

	var mapButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	mapButton.type = "button";
	mapButton.className = "control-button tilesmap-button";
	mapButton.addEventListener("click", this.openTilesMap.bind(this));

	var mapButtonImage = mapButton.appendChild(document.createElement("img"));
	mapButtonImage.src = "images/icons/map.png";
	mapButtonImage.alt = "Open the tile map";
	mapButtonImage.title = "Open the tile map";
	mapButton.title = "Open the tile map";
	mapButton.setAttribute("aria-label", "Open the tile map");

	this.clickableAreaButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	this.clickableAreaButton.type = "button";
	this.clickableAreaButton.className = "control-button clickablearea-button activated";
	this.clickableAreaButton.addEventListener("click", this.toggleClickableArea.bind(this));

	var clickableAreaButtonImage = this.clickableAreaButton.appendChild(document.createElement("img"));
	clickableAreaButtonImage.src = "images/icons/clickable.png";
	clickableAreaButtonImage.alt = "Toggle the canvas buttons";
	clickableAreaButtonImage.title = "Toggle the canvas buttons";
	this.clickableAreaButton.title = "Toggle the canvas buttons";
	this.clickableAreaButton.setAttribute("aria-label", "Toggle the canvas buttons");

	var layersButton = this.paint.coordDiv.appendChild(document.createElement("button"));
	layersButton.type = "button";
	layersButton.className = "control-button layers-button";
	layersButton.title = "Layers";
	layersButton.setAttribute("aria-label", "Layers");
	var layersButtonIcon = layersButton.appendChild(document.createElement("i"));
	layersButtonIcon.className = "fa fa-clone";
	layersButtonIcon.setAttribute("aria-hidden", "true");
	layersButton.addEventListener("click", function () {
		if (this.layersWindow.classList.contains("show")) {
			this.layersWindow.classList.remove("show");
		} else {
			this.updateLayersWindow();
			this.closeEditHistoryWindow();
			$(".favorites-window").hide();
			$(".regions-window").hide();
			$(".history-window").hide();
			$(".public-list-window").hide();
			this.animationsWindow.classList.remove("show");
			if (this.framesWindow) this.framesWindow.classList.remove("show");
			this.layersWindow.classList.add("show");
		}
	}.bind(this));

	this.layersWindow = this.paint.container.appendChild(document.createElement("div"));
	this.layersWindow.className = "coords-window layers-window";
	this.layersContainer = this.layersWindow.appendChild(document.createElement("div"));
	this.layersContainer.className = "layers-container";
	this.updateLayersWindow();

	if (!this.accountLayerChangeBound) {
		this.accountLayerChangeBound = true;
		this.account.addEventListener("change", function () {
			if (this.layersContainer) this.updateLayersWindow();
		}.bind(this));
	}

	var popout = this.paint.container.appendChild(document.createElement("img"));
	popout.className = "popout-button";
	popout.src = "images/icons/popout.png";
	popout.alt = "Popout";
	popout.title = "Popout";
	popout.addEventListener('click', this.toggleFullscreen.bind(this));
};

DrawTogether.prototype.setupCanvasActionMenu = function setupCanvasActionMenu () {
	if (!this.paint || !this.paint.coordDiv || this.canvasActionMenu) return;
	var coordDiv = this.paint.coordDiv;
	var menuParent = this.paint.container || this.container;
	var self = this;
	var menu = document.createElement("div");
	menu.className = "drawtogether-canvas-menu";
	menu.setAttribute("role", "menu");
	menu.hidden = true;

	function setTooltip (element, text) {
		if (element && element.setAttribute) element.setAttribute("data-tooltip", text);
	}

	setTooltip(coordDiv.querySelector(".random-button"), "Random location — jump somewhere new");
	setTooltip(coordDiv.querySelector(".random-drawing-button"), "Random drawing — jump to a random artwork");
	setTooltip(coordDiv.querySelector(".history-back-button"), "Back — return to your previous location");
	setTooltip(coordDiv.querySelector(".layers-button"), "Layers — show or hide layers");
	var inputs = coordDiv.querySelectorAll("input");
	var numberIndex = 0;
	for (var i = 0; i < inputs.length; i++) {
		if (inputs[i].type === "number") {
			setTooltip(inputs[i], numberIndex === 0 ? "Canvas X coordinate — type a value to jump" : "Canvas Y coordinate — type a value to jump");
			numberIndex++;
		}
	}

	var groups = [{
		heading: "Location",
		items: [
			{ selector: ".share-location-button", label: "Share location", description: "Post this view in chat" },
			{ selector: ".spawn-button", label: "Go to spawn", description: "Jump to the shared starting area" },
			{ selector: ".favorites-button", label: "Favorites", description: "Saved places to revisit" },
			{ selector: ".history-button", label: "Teleport history", description: "Recent places you have visited" }
		]
	}, {
		heading: "Canvas panels",
		items: [
			{ selector: ".regions-button", label: "Protected regions", description: "Manage your protected areas" },
			{ selector: ".region-view-button", label: "Region view", description: "Show protected regions on the canvas" },
			{ selector: ".public-list-button", label: "Public list", description: "Popular places in this room" },
			{ selector: ".anim-manager-button", label: "Animations", description: "Frames and animation timeline" },
			{ selector: ".edit-history-button", label: "Undo history", description: "See undo and redo history" },
			{ selector: ".tilesmap-button", label: "Minimap", description: "Jump around with the tile map" },
			{ selector: ".clickablearea-button", label: "Canvas buttons", description: "Show or hide clickable canvas buttons" }
		]
	}];

	for (var g = 0; g < groups.length; g++) {
		var headingAdded = false;
		for (var itemIndex = 0; itemIndex < groups[g].items.length; itemIndex++) {
			var item = groups[g].items[itemIndex];
			var button = coordDiv.querySelector(item.selector);
			if (!button) continue;
			if (!headingAdded) {
				var heading = document.createElement("div");
				heading.className = "drawtogether-canvas-menu-heading";
				heading.textContent = groups[g].heading;
				menu.appendChild(heading);
				headingAdded = true;
			}
			setTooltip(button, item.label + " — " + item.description);
			var copy = document.createElement("span");
			copy.className = "drawtogether-menu-copy";
			var label = copy.appendChild(document.createElement("span"));
			label.className = "drawtogether-menu-label";
			label.textContent = item.label;
			var description = copy.appendChild(document.createElement("span"));
			description.className = "drawtogether-menu-desc";
			description.textContent = item.description;
			button.appendChild(copy);
			menu.appendChild(button);
		}
	}

	var moreButton = document.createElement("button");
	moreButton.type = "button";
	moreButton.className = "control-button drawtogether-more-button";
	moreButton.setAttribute("aria-haspopup", "true");
	moreButton.setAttribute("aria-expanded", "false");
	moreButton.setAttribute("aria-label", "More canvas tools");
	moreButton.setAttribute("data-tooltip", "More canvas tools and panels");
	var moreIcon = moreButton.appendChild(document.createElement("span"));
	moreIcon.className = "drawtogether-more-icon";
	moreIcon.setAttribute("aria-hidden", "true");
	moreIcon.textContent = "⋯";
	var moreLabel = moreButton.appendChild(document.createElement("span"));
	moreLabel.className = "drawtogether-more-label";
	moreLabel.textContent = "More";
	coordDiv.appendChild(moreButton);

	menuParent.appendChild(menu);
	this.canvasActionMenu = menu;
	this.canvasMenuButton = moreButton;

	moreButton.addEventListener("click", function (event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		self.setCanvasActionMenuOpen(menu.hidden);
	});
	menu.addEventListener("click", function (event) {
		var target = event && event.target;
		while (target && target !== menu) {
			if (target.tagName === "BUTTON") {
				self.setCanvasActionMenuOpen(false);
				break;
			}
			target = target.parentNode;
		}
	});
	this._canvasMenuOutsideHandler = function (event) {
		if (!self.canvasActionMenu || self.canvasActionMenu.hidden) return;
		var target = event && event.target;
		if (self.canvasActionMenu.contains && self.canvasActionMenu.contains(target)) return;
		if (self.canvasMenuButton && (self.canvasMenuButton === target || (self.canvasMenuButton.contains && self.canvasMenuButton.contains(target)))) return;
		self.setCanvasActionMenuOpen(false);
	};
	document.addEventListener("click", this._canvasMenuOutsideHandler);
	this._canvasMenuKeyHandler = function (event) {
		if (event && (event.key === "Escape" || event.keyCode === 27)) self.setCanvasActionMenuOpen(false);
	};
	document.addEventListener("keydown", this._canvasMenuKeyHandler);
};

DrawTogether.prototype.setCanvasActionMenuOpen = function setCanvasActionMenuOpen (open) {
	if (!this.canvasActionMenu || !this.canvasMenuButton) return;
	this.canvasActionMenu.hidden = !open;
	this.canvasMenuButton.setAttribute("aria-expanded", open ? "true" : "false");
	if (!open) return;
	this.canvasActionMenu.style.position = "fixed";
	var rect = this.canvasMenuButton.getBoundingClientRect();
	var menuWidth = this.canvasActionMenu.offsetWidth || 304;
	var menuHeight = this.canvasActionMenu.offsetHeight || 420;
	var viewportWidth = window.innerWidth || 1024;
	var viewportHeight = window.innerHeight || 768;
	var left = rect.right - menuWidth;
	if (left < 8) left = 8;
	if (left + menuWidth > viewportWidth - 8) left = Math.max(8, viewportWidth - menuWidth - 8);
	var top = rect.top - menuHeight - 8;
	if (top < 8) top = 8;
	this.canvasActionMenu.style.left = Math.round(left) + "px";
	this.canvasActionMenu.style.top = Math.round(top) + "px";
};

DrawTogether.prototype.canManageLayers = function canManageLayers () {
	if (!this.current_room) return false;
	if (this.current_room.indexOf("user_") === 0) {
		var ownerId = parseInt(this.current_room.slice(5), 10);
		if (!isNaN(ownerId) && this.account && this.account.id && parseInt(this.account.id, 10) === ownerId) return true;
	}
	return typeof this.reputation === "number" && this.reputation >= this.MODERATE_REGION_MIN_REP;
};

DrawTogether.prototype.setActiveLayer = function setActiveLayer (layerId) {
	if (!this.paint.setActiveLayer(layerId)) return;
	if (this.network.socket) this.network.socket.emit("layerid", layerId);
	this.updateLayersWindow();
};

DrawTogether.prototype.addLayer = function addLayer (position) {
	if (!this.network.socket) return;
	this.network.socket.emit("addlayer", position, function (err) {
		if (err) {
			var message = typeof err === "string" ? err : (err.error || "Could not add a layer.");
			this.chat.addMessage("SERVER", message);
			this.displayMessage(message);
		}
	}.bind(this));
};

DrawTogether.prototype.buildLayerRow = function buildLayerRow (state, id) {
	var self = this;
	var isActive = id === this.paint.activeLayerId;
	var row = document.createElement("div");
	row.className = "layer-row" + (isActive ? " active" : "");
	row.setAttribute("data-layer", id);
	row.setAttribute("tabindex", "0");
	row.setAttribute("role", "button");
	row.setAttribute("aria-label", "Select layer " + state.name);
	row.setAttribute("aria-pressed", isActive ? "true" : "false");

	var visible = this.paint.isLayerVisible(id);

	var vis = row.appendChild(document.createElement("button"));
	vis.type = "button";
	vis.className = "layer-visibility-button";
	vis.title = visible ? "Hide this layer (only for you)" : "Show this layer";
	vis.setAttribute("aria-label", (visible ? "Hide " : "Show ") + state.name + " layer");
	var visImg = vis.appendChild(document.createElement("img"));
	visImg.src = visible ? "images/icons/visible.png" : "images/icons/hidden.png";
	visImg.alt = "";
	vis.addEventListener("click", function (event) {
		event.stopPropagation();
		self.paint.setLayerVisible(id, !self.paint.isLayerVisible(id));
		self.updateLayersWindow();
	});

	var name = row.appendChild(document.createElement("span"));
	name.className = "layer-name";
	name.appendChild(document.createTextNode(state.name));

	if (isActive) {
		var badge = row.appendChild(document.createElement("span"));
		badge.className = "layer-active-badge";
		badge.appendChild(document.createTextNode("drawing"));
	}

	row.addEventListener("click", function () {
		self.setActiveLayer(id);
	});
	row.addEventListener("keydown", function (event) {
		if (event.target !== row) return;
		if (event.keyCode === 13 || event.keyCode === 32 || event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			self.setActiveLayer(id);
		}
	});

	return row;
};

DrawTogether.prototype.updateLayersWindow = function updateLayersWindow () {
	if (!this.layersContainer) return;

	while (this.layersContainer.firstChild)
		this.layersContainer.removeChild(this.layersContainer.firstChild);

	var header = this.layersContainer.appendChild(document.createElement("div"));
	header.className = "layers-header";
	header.appendChild(document.createTextNode("Layers"));

	var activeState = this.paint.getActiveLayerState();
	if (activeState && !this.paint.isLayerVisible(activeState.id)) {
		var warning = this.layersContainer.appendChild(document.createElement("div"));
		warning.className = "layers-warning";
		warning.appendChild(document.createTextNode("Active layer is hidden. Drawing is disabled."));
	}

	for (var k = this.paint.layerOrder.length - 1; k >= 0; k--) {
		var id = this.paint.layerOrder[k];
		var state = this.paint.layerStates[id];
		if (!state) continue;
		this.layersContainer.appendChild(this.buildLayerRow(state, id));
	}

	if (this.canManageLayers()) {
		var buttons = this.layersContainer.appendChild(document.createElement("div"));
		buttons.className = "layer-add-buttons";

		var addTop = buttons.appendChild(document.createElement("button"));
		addTop.type = "button";
		addTop.className = "layer-add-button";
		addTop.title = "Add a new layer on top of the stack";
		addTop.appendChild(document.createTextNode("Add on top"));
		addTop.addEventListener("click", function (event) {
			event.stopPropagation();
			this.addLayer("top");
		}.bind(this));

		var addBottom = buttons.appendChild(document.createElement("button"));
		addBottom.type = "button";
		addBottom.className = "layer-add-button";
		addBottom.title = "Add a new layer at the bottom of the stack";
		addBottom.appendChild(document.createTextNode("Add on bottom"));
		addBottom.addEventListener("click", function (event) {
			event.stopPropagation();
			this.addLayer("bottom");
		}.bind(this));
	}
};

DrawTogether.prototype.toggleClickableArea = function toggleClickableArea() {
	var hidden = this.clickableAreasContainer.classList.toggle("hide");
	this.clickableAreaButton.classList.toggle("activated", !hidden);
};

DrawTogether.prototype.toggleFullscreen = function toggleFullscreen() {
	this.paint.container.classList.toggle("fullscreen");
	this.paint.resize();
	ga("send", "event", "fullscreen", "toggle");
};

DrawTogether.prototype.openTilesMap = function openTilesMap() {
	if (!this.requirePremium("The minimap")) return;
	this.closeEditHistoryWindow();
	var tileWindow = this.gui.createWindow({ title: "TileMap for room " + this.current_room });

	var content = tileWindow.appendChild(document.createElement("div"));
	content.classList.add("content");

	var canvas = new RoomTileCanvas(this.favList);
	var mapCanvas = content.appendChild(canvas.container);
	canvas.resize();
	canvas.addEventListener("click", function (event) {
		this.handleGotoAndCenter(event.position[0], event.position[1]);
	}.bind(this));

	canvas.tiledCanvas.goto(
		this.paint.public.leftTopX / this.paint.public.settings.chunkSize * canvas.settings.tileSize,
		this.paint.public.leftTopY / this.paint.public.settings.chunkSize * canvas.settings.tileSize
	);

	this.tiles = this.tiles || {};
	if (this.tiles[this.current_room]) {
		canvas.useTiles(this.tiles[this.current_room]);
	} else {
		var room = this.current_room;
		canvas.requestData(this.settings.imageServer, room);
		canvas.callbacks.push(function () {
			this.tiles[room] = canvas.tiles;
		}.bind(this));
	}
};

DrawTogether.prototype.createFramesManager = function createFramesManager() {
	this.framesWindow = this.paint.container.appendChild(document.createElement("div"));
	this.framesWindow.className = "coords-window frames-window";
	this.updateFramesManager();
};

/*
	Adds the current frames to the manager and
	show location and options (disable/enable, delete, ...)
*/
DrawTogether.prototype.updateFramesManager = function updateFramesManager() {
	while (this.framesWindow.firstChild) this.framesWindow.removeChild(this.framesWindow.firstChild);

	var container = this.framesWindow.appendChild(document.createElement("div"));
	container.className = "container";

	if (this.paint.frames.length === 0) {
		container.appendChild(document.createTextNode("You haven't made any frames."));
	}

	for (var k = 0; k < this.paint.frames.length; k++) {
		container.appendChild(this.buildFrameButtons(this.paint.frames[k]));
	}
};

/*
	Returns a div containing buttons bounded with eventlisteners
	that control the given frame
*/
DrawTogether.prototype.buildFrameButtons = function buildFrameButtons(frame) {
	var container = document.createElement("div");

	var gotoButton = container.appendChild(document.createElement("button"));
	gotoButton.type = "button";
	gotoButton.className = "coords-button position-button";
	gotoButton.appendChild(document.createTextNode(frame.leftTop[0] + ", " + frame.leftTop[1]));
	gotoButton.addEventListener("click", this.frameGotoHandler.bind(this, frame));

	container.appendChild(this.buildFrameOnOffButton(frame));
	container.appendChild(this.buildFrameRemoveButton(frame));

	return container;
};

DrawTogether.prototype.frameGotoHandler = function frameGotoHandler(frame, event) {
	this.handleGoto(frame.leftTop[0], frame.leftTop[1]);
};

DrawTogether.prototype.frameOnOffHandler = function frameOnOffHandler(frame, event) {
	frame.disabled = !frame.disabled;
	this.paint.redrawFrames();
	this.updateFramesManager();
};

DrawTogether.prototype.buildFrameOnOffButton = function buildFrameOnOffButton(frame) {
	var button = document.createElement("button");
	button.type = "button";
	button.classList.add("coords-button");

	var image = document.createElement("img");
	image.src = frame.disabled ? "images/icons/hidden.png" : "images/icons/visible.png";
	button.appendChild(image);

	button.addEventListener("click", this.frameOnOffHandler.bind(this, frame));
	return button;
};

DrawTogether.prototype.frameRemoveHandler = function frameRemoveHandler(frame, button, event) {
	if (button.classList.contains("confirm")) {
		for (var k = 0; k < this.paint.frames.length; k++) {
			if (this.paint.frames[k] == frame) {
				this.paint.frames.splice(k, 1);
				this.paint.redrawFrames();
				this.updateFramesManager();
				return;
			}
		}
	} else {
		button.classList.add("confirm");

		setTimeout(function () {
			button.classList.remove("confirm");
		}, 3000);
	}
};

DrawTogether.prototype.buildFrameRemoveButton = function buildFrameRemoveButton(frame) {
	var button = document.createElement("button");
	button.type = "button";
	button.classList.add("coords-button");

	var image = document.createElement("img");
	image.src = "images/icons/remove.png";
	button.appendChild(image);

	button.addEventListener("click", this.frameRemoveHandler.bind(this, frame, button));
	return button;
};

DrawTogether.prototype.toggleFramesManager = function toggleFramesManager() {
	if (this.framesWindow.classList.contains("show")) {
		this.framesWindow.classList.remove("show");
	} else {
		this.closeEditHistoryWindow();
		this.framesWindow.classList.add("show");
		$(".regions-window").hide();
		$(".favorites-window").hide();
		$(".history-window").hide();
		$(".public-list-window").hide();
		this.updateFramesManager();
	}
};

DrawTogether.prototype.getAnimationsFromCookie = function getAnimationsFromCookie() {
	var temp = localStorage.getItem('myAnimations');
	if (!temp) return [];
	try {
		var animations = JSON.parse(temp);
		if (!Array.isArray(animations)) return [];
		return animations.filter(function (anim) {
			return !!anim && typeof anim === "object" &&
				typeof anim.fps === "number" && isFinite(anim.fps) && anim.fps > 0 &&
				Array.isArray(anim.leftTop) &&
				typeof anim.leftTop[0] === "number" && isFinite(anim.leftTop[0]) &&
				typeof anim.leftTop[1] === "number" && isFinite(anim.leftTop[1]) &&
				typeof anim.squares === "number" && isFinite(anim.squares) && anim.squares >= 1 &&
				typeof anim.sqwidth === "number" && isFinite(anim.sqwidth) && anim.sqwidth > 0 &&
				typeof anim.sqheight === "number" && isFinite(anim.sqheight) && anim.sqheight > 0 &&
				typeof anim.gutter === "number" && isFinite(anim.gutter) && anim.gutter >= 0 &&
				anim.bufferFrames && typeof anim.bufferFrames === "object" && !Array.isArray(anim.bufferFrames);
		});
	} catch (e) {
		return [];
	}
};
DrawTogether.prototype.updateAnimationsCookieDelay = function updateAnimationsCookieDelay() {
	if (this.updateAnimationsCookieDelayTimeout)
		clearTimeout(this.updateAnimationsCookieDelayTimeout);

	this.updateAnimationsCookieDelayTimeout = setTimeout(this.updateAnimationsCookie.bind(this), 2000);

};

DrawTogether.prototype.updateAnimationsCookie = function updateAnimationsCookie() {
	localStorage.setItem('myAnimations', JSON.stringify(this.myAnimations));
};

DrawTogether.prototype.createAnimationManager = function createAnimationManager() {
	this.animationsWindow = this.paint.container.appendChild(document.createElement("div"));
	this.animationsWindow.className = "coords-window animation-window";
	this.updateAnimationManager();
};

DrawTogether.prototype.updateAnimationManager = function updateAnimationManager() {
	while (this.animationsWindow.firstChild) this.animationsWindow.removeChild(this.animationsWindow.firstChild);

	var container = this.animationsWindow.appendChild(document.createElement("div"));
	container.className = "container";

	if (this.myAnimations.length === 0) {
		container.appendChild(document.createTextNode("You haven't made any animations."));
	}

	for (var k = 0; k < this.myAnimations.length; k++) {
		container.appendChild(this.buildAnimationButtons(this.myAnimations[k], k));
	}
};
//keyframes, name(coords if empty), pencil, export, cloud icon, remove

DrawTogether.prototype.buildAnimationButtons = function buildAnimationButtons(myAnimation, index) {
	var container = document.createElement("div");

	var keyframeManagerButton = container.appendChild(document.createElement("button"));
	keyframeManagerButton.type = "button";
	keyframeManagerButton.className = "coords-button";
	keyframeManagerButton.appendChild(document.createTextNode("Keyframe Manager"));
	keyframeManagerButton.addEventListener("click", this.openKeyframeManager.bind(this, myAnimation, index));


	var gotoButton = container.appendChild(document.createElement("button"));
	gotoButton.type = "button";
	gotoButton.className = "coords-button position-button";
	var gototext = myAnimation.name || (myAnimation.leftTop[0] + ", " + myAnimation.leftTop[1]);
	gotoButton.appendChild(document.createTextNode(gototext));
	gotoButton.addEventListener("click", this.animationGotoHandler.bind(this, myAnimation));

	var sendToChatButton = container.appendChild(document.createElement("button"));
	sendToChatButton.type = "button";
	sendToChatButton.className = "coords-button";
	sendToChatButton.appendChild(document.createTextNode("send to chat->"));
	sendToChatButton.addEventListener("click", this.sendAnimationToChat.bind(this, myAnimation));

	var exportButton = container.appendChild(document.createElement("button"));
	exportButton.type = "button";
	exportButton.className = "coords-button";

	exportButton.appendChild(document.createTextNode("export"));
	exportButton.addEventListener("click", this.exportMyAnimation.bind(this, myAnimation, index));

	container.appendChild(this.buildAnimationRemoveButton(myAnimation));

	return container;
};

DrawTogether.prototype.sendAnimationToChat = function sendAnimationToChat(myAnimation, event) {
	this.network.socket.emit("chatanimation", JSON.stringify(myAnimation));
};

DrawTogether.prototype.buildKeyframe = function buildKeyframe(i, frameType, totalCount, hasBufferFrames) {
	var labelBar = this.keyframeManager.keyframeNumberLabelBar.appendChild(document.createElement("div"));
	if (totalCount % 5 == 0)
		labelBar.appendChild(document.createTextNode(totalCount));
	else
		labelBar.appendChild(document.createTextNode('\u00A0')); //space character
	labelBar.className = "keyframe-labelbar";

	var dividerBorders = labelBar.appendChild(document.createElement("div"));
	dividerBorders.className = "keyframe-labelbar-digit-divider";

	var keyFrame = this.keyframeManager.keyframeBar.appendChild(document.createElement("div"));

	keyFrame.className = "keyframe-unit " + frameType + (hasBufferFrames ? " keyframe-hasBufferFrames" : "");
	if (frameType != '')
		keyFrame.addEventListener("click", function keyframeclick(e) {
			var element = e.srcElement || e.target;
			if (element.classList.contains("keyframe-selected")) {
				element.classList.remove("keyframe-selected");
			}
			else {
				element.classList.add("keyframe-selected");
				this.keyframeGoto(this.myAnimations[this.keyframeManager.animationIndex], i);
			}
		}.bind(this));



};
DrawTogether.prototype.keyframeGoto = function keyframeGoto(myAnimation, keyframeindex) {
	var offset = keyframeindex * myAnimation.sqwidth + keyframeindex * myAnimation.gutter;
	this.handleGotoAndCenter(myAnimation.leftTop[0] + offset, myAnimation.leftTop[1]);
};
DrawTogether.prototype.openKeyframeManager = function openKeyframeManager(myAnimation, index, event) {
	if (!this.keyframeManager) this.createKeyframeManager();
	//this.keyframeManager.window.hidden = true;
	$(".keyframe-number-labelbar-container .keyframe-labelbar").remove();

	while (this.keyframeManager.keyframeBar.firstChild)
		this.keyframeManager.keyframeBar.removeChild(this.keyframeManager.keyframeBar.firstChild);

	var totalCount = 0;

	for (var i = 0; i < myAnimation.squares + 20; i++) {
		var frameType = ''; // non-allocated frame
		if (i < myAnimation.squares)
			frameType = 'keyframe-full keyframe-full-keyed'; // keyframe
		var hasBufferFrames = myAnimation.bufferFrames && typeof myAnimation.bufferFrames[i] == "number" && myAnimation.bufferFrames[i] > 0;

		this.buildKeyframe(i, frameType, ++totalCount, hasBufferFrames);
		if (hasBufferFrames)
			for (var x = 0; x < myAnimation.bufferFrames[i]; x++) {
				this.buildKeyframe(i, "keyframe-full", ++totalCount); // buffer frame

			}

	}

	this.keyframeManager.fpsInput.value = myAnimation.fps;
	this.keyframeManager.window.hidden = false;
	this.keyframeManager.animationIndex = index;
};
//keyframes manager
// fps: numeric updown, onion toggle, blank keyframe: +/-
// click keyframe to jump to it 
// 1  2  3  4  5
//[o][ ][o][o][o] //four frames with one blank filler frame
//
DrawTogether.prototype.createKeyframeManager = function createKeyframeManager() {
	this.keyframeManager = {
		window: this.gui.createWindow({
			title: "Keyframe Manager", thinTitlebar: true,
			isModal: true,
			onclose: function closemanager(ctx) { ctx.hidden = true }
		})
	};
	this.keyframeManager.window.hidden = true;

	var topControlsContainer = this.keyframeManager.window.appendChild(document.createElement("div"));
	topControlsContainer.className = "keyframe-top-control-container";

	var fpsLabel = topControlsContainer.appendChild(document.createElement("div"));
	fpsLabel.appendChild(document.createTextNode("fps:"));
	fpsLabel.className = "keyframe-control keyframe-control-label";

	var fpsInput = topControlsContainer.appendChild(document.createElement("input"));
	fpsInput.className = "keyframe-control keyframe-fps-input";
	fpsInput.type = "number";
	fpsInput.min = 1;
	fpsInput.max = 240;
	fpsInput.defaultValue = 24;
	fpsInput.addEventListener("input", function (e) {
		var animation = this.myAnimations[this.keyframeManager.animationIndex];
		if (!animation) return;
		var parsedFps = parseInt(e.target.value, 10);
		if (isNaN(parsedFps) || parsedFps < 1 || parsedFps > 240) return;
		animation.fps = parsedFps;
		this.updateAnimationsCookieDelay();
	}.bind(this));
	fpsInput.addEventListener("change", function (e) {
		var animation = this.myAnimations[this.keyframeManager.animationIndex];
		if (!animation) return;
		var parsedFps = parseInt(e.target.value, 10);
		if (isNaN(parsedFps)) parsedFps = animation.fps || 24;
		parsedFps = Math.max(1, Math.min(240, parsedFps));
		animation.fps = parsedFps;
		e.target.value = parsedFps;
		this.updateAnimationsCookieDelay();
	}.bind(this));
	this.keyframeManager.fpsInput = fpsInput;

	var onionButton = topControlsContainer.appendChild(document.createElement("button"));
	onionButton.type = "button";
	onionButton.className = "keyframe-control control-button";
	onionButton.title = "Toggle onion skin";
	onionButton.setAttribute("aria-label", "Toggle onion skin");
	onionButton.appendChild(document.createTextNode("🌰"));
	this.keyframeManager.onionButton = onionButton;

	onionButton.addEventListener("click", function () {
		if (onionButton.classList.contains("keyframe-onion-toggle")) {
			if (onionButton.classList.contains("keyframe-onion-toggle-loop")) {
				onionButton.classList.remove("keyframe-onion-toggle-loop");
				onionButton.classList.remove("keyframe-onion-toggle");
				onionSliderLeft.style.display = "none";
				onionSliderRight.style.display = "none";
				this.keyframeManager.onionLoop = false;
				this.paint.frames = [];
				this.paint.redrawFrames();
			}
			else {
				onionButton.classList.add("keyframe-onion-toggle-loop");
				this.keyframeManager.onionLoop = true;
				this.onionLoopLastFrame();
			}
		}
		else {
			onionButton.classList.add("keyframe-onion-toggle");
			onionSliderLeft.style.display = "";
			onionSliderRight.style.display = "";
			this.slideSuccessful();
		}

	}.bind(this));

	var fpsLabel = topControlsContainer.appendChild(document.createElement("div"));
	fpsLabel.appendChild(document.createTextNode("Blank Keyframe:"));
	fpsLabel.className = "keyframe-control keyframe-fps-label";

	var plusButton = topControlsContainer.appendChild(document.createElement("button"));
	plusButton.type = "button";
	plusButton.className = "control-button keyframe-control keyframe-updown-button";
	plusButton.appendChild(document.createTextNode("+"));
	plusButton.title = "Add blank frame";
	plusButton.setAttribute("aria-label", "Add blank frame");
	plusButton.addEventListener("click", this.addRemoveBufferFrames.bind(this, "add"))

	var minusButton = topControlsContainer.appendChild(document.createElement("button"));
	minusButton.type = "button";
	minusButton.className = "control-button keyframe-control keyframe-updown-button";
	minusButton.appendChild(document.createTextNode("-"));
	minusButton.title = "Remove blank frame";
	minusButton.setAttribute("aria-label", "Remove blank frame");
	minusButton.addEventListener("click", this.addRemoveBufferFrames.bind(this, "remove"))

	var bottomControls = this.keyframeManager.window.appendChild(document.createElement("div"));
	bottomControls.className = "keyframe-bottom-control-container";
	var keyframeNumberLabelBar = bottomControls.appendChild(document.createElement("div"));
	keyframeNumberLabelBar.className = "keyframe-number-labelbar-container";

	this.keyframeManager.keyframeNumberLabelBar = keyframeNumberLabelBar;

	var onionSliderLeft = keyframeNumberLabelBar.appendChild(document.createElement("div"));
	onionSliderLeft.className = "keyframe-onion-slider keyframe-onion-slider-left";

	var leftTriangleTop = onionSliderLeft.appendChild(document.createElement("div"));
	leftTriangleTop.className = "keyframe-onion-triangle keyframe-onion-left-top-triangle";

	var leftTriangleBottom = onionSliderLeft.appendChild(document.createElement("div"));
	leftTriangleBottom.className = "keyframe-onion-triangle keyframe-onion-left-bottom-triangle";

	var onionSliderLeftBall = onionSliderLeft.appendChild(document.createElement("div"));
	onionSliderLeftBall.className = "keyframe-onion-slider-ball";

	var onionSliderRight = keyframeNumberLabelBar.appendChild(document.createElement("div"));
	onionSliderRight.className = "keyframe-onion-slider keyframe-onion-slider-right";

	var rightTriangleTop = onionSliderRight.appendChild(document.createElement("div"));
	rightTriangleTop.className = "keyframe-onion-triangle keyframe-onion-right-top-triangle";

	var rightTriangleBottom = onionSliderRight.appendChild(document.createElement("div"));
	rightTriangleBottom.className = "keyframe-onion-triangle keyframe-onion-right-bottom-triangle";

	var onionSliderRightBall = onionSliderRight.appendChild(document.createElement("div"));
	onionSliderRightBall.className = "keyframe-onion-slider-ball";

	this.makeSliderDraggable([onionSliderLeftBall], onionSliderLeft, bottomControls, true
		, function boundsCheck(newLeft) {
			var respectingOtherSlider = newLeft < (onionSliderRight.offsetLeft - 2);
			var respectingContainerLeft = newLeft >= 0;
			var respectingContainerRight = newLeft < bottomControls.getBoundingClientRect().width + bottomControls.scrollLeft;
			return respectingOtherSlider && respectingContainerLeft && respectingContainerRight;
		}, this.slideSuccessful.bind(this));

	this.makeSliderDraggable([onionSliderRightBall], onionSliderRight, bottomControls, true
		, function bounds(newLeft) {
			var respectingOtherSlider = newLeft > (onionSliderLeft.offsetLeft + 2);;
			var respectingContainerLeft = newLeft > 0;
			var respectingContainerRight = newLeft < bottomControls.getBoundingClientRect().width + bottomControls.scrollLeft;
			return respectingOtherSlider && respectingContainerLeft && respectingContainerRight;
		}, this.slideSuccessful.bind(this));

	onionSliderLeft.style.display = "none";
	onionSliderRight.style.display = "none";

	var keyframeBar = bottomControls.appendChild(document.createElement("div"));
	keyframeBar.className = "keyframe-bar";

	this.keyframeManager.keyframeBar = keyframeBar;
	this.keyframeManager.onionSliderRight = onionSliderRight;
	this.keyframeManager.onionSliderLeft = onionSliderLeft;
	this.keyframeManager.onionLoop = false;
};
DrawTogether.prototype.onionLoopLastFrame = function onionLoopLastFrame() {
	var anim = this.myAnimations[this.keyframeManager.animationIndex];
	var lastFrame = anim.squares - 1;
	var frames = Math.max(1, lastFrame);
	var from = [anim.leftTop[0], anim.leftTop[1]];

	var step = (anim.sqwidth + anim.gutter) * lastFrame;

	var toOffsetX = anim.sqwidth * lastFrame;
	toOffsetX += anim.gutter * lastFrame - 1;
	var to = [anim.leftTop[0] + toOffsetX, anim.leftTop[1] + anim.sqheight];
	//this.paint.frames = [];

	this.paint.addFrame(from, to, frames, 0.3, anim.gutter, step, anim.sqwidth);
};
DrawTogether.prototype.slideSuccessful = function slideSuccessful() {
	var keyframes = $(".keyframe-full-keyed");
	var leftSlidersKeyframeIndex = 0;
	var rightSlidersKeyframeIndex = 0;
	for (var i = 0; i < keyframes.length; i++) {
		if (keyframes[i].offsetLeft <= this.keyframeManager.onionSliderLeft.offsetLeft) {
			leftSlidersKeyframeIndex = i;
		}
		if (keyframes[i].offsetLeft <= this.keyframeManager.onionSliderRight.offsetLeft) {
			rightSlidersKeyframeIndex = i;
		}
	}
	var frames = rightSlidersKeyframeIndex - leftSlidersKeyframeIndex;
	if (frames <= 0) {
		return;
	}
	//console.log(leftSlidersKeyframeIndex, rightSlidersKeyframeIndex)

	var anim = this.myAnimations[this.keyframeManager.animationIndex];
	var fromOffsetX = (anim.sqwidth + anim.gutter) * leftSlidersKeyframeIndex;

	//fromOffsetX -= anim.gutter * frames;
	//console.log("fromOffsetX",fromOffsetX)
	var from = [anim.leftTop[0] + fromOffsetX, anim.leftTop[1]];

	var toOffsetX = anim.sqwidth * rightSlidersKeyframeIndex;
	toOffsetX += anim.gutter * rightSlidersKeyframeIndex - 1;


	var to = [anim.leftTop[0] + toOffsetX, anim.leftTop[1] + anim.sqheight];
	this.paint.frames = [];
	this.paint.addFrame(from, to, frames, 0.3, anim.gutter, anim.sqwidth + anim.gutter);

	if (this.keyframeManager.onionLoop)
		this.onionLoopLastFrame();
};

DrawTogether.prototype.makeSliderDraggable = function makeSliderDraggable(handleElements, elementToMove, container, step, boundsCheckFunction, successfulDragFunction) {
	//var offset = this.keyframeManager.window.offsetLeft;
	var handler = function handler(handleElement, targetElement) {
		if (!handleElement) handleElement = targetElement;

		var startPos = [];
		var elementStartPos = [];
		var dragging = false;

		function handleStart(event) {
			dragging = true;
			var offset = this.keyframeManager.window.offsetLeft - $(".keyframe-bottom-control-container")[0].scrollLeft;

			startPos = [event.clientX || 0, event.clientY || 0];

			if (event.changedTouches && event.changedTouches[0])
				startPos = [event.changedTouches[0].clientX - offset || 0,
				event.changedTouches[0].clientY || 0]

			var boundingRect = targetElement.getBoundingClientRect();
			elementStartPos = [boundingRect.left, boundingRect.top];

			event.preventDefault();
		}

		function handleMove(event) {
			if (dragging) {
				var offset = this.keyframeManager.window.offsetLeft - $(".keyframe-bottom-control-container")[0].scrollLeft;
				if (step)
					var stepWidth = $(".keyframe-labelbar")[0].getBoundingClientRect().width
				//targetElement.style.left = elementStartPos[0] - startPos[0] + (event.clientX - offset || event.changedTouches[0].clientX  - offset) + "px";
				var newLeft = elementStartPos[0] - startPos[0] + (event.clientX || event.changedTouches[0].clientX) - offset;
				newLeft -= newLeft % stepWidth; //snap
				newLeft -= 2;
				if (boundsCheckFunction(newLeft)) {
					targetElement.style.left = newLeft + "px";
					successfulDragFunction();
				}
				//targetElement.style.top = elementStartPos[1] - startPos[1] + (event.clientY || event.changedTouches[0].clientY) + "px";
				event.preventDefault();
			}
		}

		handleElement.addEventListener("mousedown", handleStart.bind(this));
		handleElement.addEventListener("touchstart", handleStart.bind(this));

		document.addEventListener("mousemove", handleMove.bind(this));
		document.addEventListener("touchmove", handleMove.bind(this));

		function endDrag() {
			dragging = false;

		}
		handleElement.addEventListener("mouseup", endDrag);
		handleElement.addEventListener("touchend", endDrag);
		container.addEventListener("mouseup", endDrag);
		container.addEventListener("touchend", endDrag);
	}.bind(this);
	for (var i = 0; i < handleElements.length; i++) {
		handler(handleElements[i], elementToMove);
	}

};

DrawTogether.prototype.addRemoveBufferFrames = function addRemoveBufferFrames(operation) {
	var fullFrames = $(this.keyframeManager.keyframeBar).children(".keyframe-full");
	var valueToAdd = 1;
	if (operation == "remove")
		valueToAdd = -1;
	//check for selectedIndexes
	var trueIndex = 0; // only count keyframes not buffers

	var selectedIndexes = new Array(this.myAnimations[this.keyframeManager.animationIndex].squares);
	for (var i = 0; i < fullFrames.length; i++) {
		if (fullFrames[i].classList.contains("keyframe-full-keyed"))
			if (i != 0)
				trueIndex++;
		if (fullFrames[i].classList.contains("keyframe-selected")) {
			if (typeof selectedIndexes[trueIndex] != "number")
				selectedIndexes[trueIndex] = 0;
			selectedIndexes[trueIndex]++;

			var bufferFramesAmt = this.myAnimations[this.keyframeManager.animationIndex].bufferFrames[trueIndex];


			if (isNaN(parseFloat(bufferFramesAmt))) {
				bufferFramesAmt = 0;
				this.myAnimations[this.keyframeManager.animationIndex].bufferFrames[trueIndex] = 0;
			}
			bufferFramesAmt += valueToAdd * selectedIndexes[trueIndex];
			bufferFramesAmt = Math.max(0, bufferFramesAmt);
			this.myAnimations[this.keyframeManager.animationIndex].bufferFrames[trueIndex] = bufferFramesAmt;

		}
	}
	this.refreshAnimationManager(selectedIndexes);
};

DrawTogether.prototype.refreshAnimationManager = function refreshAnimationManager(selectedIndexes) {
	$(".keyframe-unit").removeClass("keyframe-selected");
	this.openKeyframeManager(this.myAnimations[this.keyframeManager.animationIndex], this.keyframeManager.animationIndex);
	for (var i = 0; i < selectedIndexes.length; i++) {
		if (selectedIndexes[i] > 0)
			$(".keyframe-full-keyed").eq(i).addClass("keyframe-selected")
	}
	this.updateAnimationsCookieDelay();
}

DrawTogether.prototype.animationRemoveHandler = function animationRemoveHandler(myAnimation, button, event) {
	if (button.classList.contains("confirm")) {
		for (var k = 0; k < this.myAnimations.length; k++) {
			if (this.myAnimations[k] == myAnimation) {
				this.myAnimations.splice(k, 1);
				this.updateAnimationsCookie();
				this.updateAnimationManager();
				return;
			}
		}
	} else {
		button.classList.add("confirm");

		setTimeout(function () {
			button.classList.remove("confirm");
		}, 3000);
	}
};

DrawTogether.prototype.buildAnimationRemoveButton = function buildAnimationRemoveButton(myAnimation) {
	var button = document.createElement("button");
	button.type = "button";
	button.classList.add("coords-button");

	var image = document.createElement("img");
	image.src = "images/icons/remove.png";
	button.appendChild(image);

	button.addEventListener("click", this.animationRemoveHandler.bind(this, myAnimation, button));
	return button;
};

DrawTogether.prototype.animationGotoHandler = function animationGotoHandler(myAnimation, event) {
	this.handleGoto(myAnimation.leftTop[0], myAnimation.leftTop[1]);
};

DrawTogether.prototype.toggleAnimationManager = function toggleAnimationManager() {
	if (this.animationsWindow.classList.contains("show")) {
		this.animationsWindow.classList.remove("show");
	} else {
		this.closeEditHistoryWindow();
		this.animationsWindow.classList.add("show");
		$(".regions-window").hide();
		$(".favorites-window").hide();
		$(".history-window").hide();
		$(".public-list-window").hide();
		this.updateAnimationManager();
	}
};

DrawTogether.prototype.isPathPointResponseDenied = function isPathPointResponseDenied(success) {
	if (!success) return true;
	if (typeof success === "object") {
		return success.isAllowed === false || success.inSpawnArea === true;
	}
	return false;
};

DrawTogether.prototype.handlePaintCancelUserPath = function handlePaintCancelUserPath() {
	this.lastPathPoint = undefined;
	if (this.network && this.network.socket) this.network.socket.emit("cp");
	if (this.updateEditHistoryUI) this.updateEditHistoryUI();
};

DrawTogether.prototype.handlePaintUserPathPoint = function handlePaintUserPathPoint(event) {
	if ((this.current_room.indexOf("game_") === 0 ||
		this.current_room.indexOf("private_game_") === 0) &&
		!this.weAreCurrentPlayer) {
		this.displayMessage("Not your turn!");
		event.removePathPoint();
		return;
	}

	if (this.isDeepZoomDrawingDisabled()) {
		this.warnDeepZoomDrawingDisabled();
		event.removePathPoint();
		return;
	}

	// Lower our ink with how much it takes to draw this
	// Only do that if we are connected and in a room that does not start with private_ or game_
	if (this.current_room.indexOf("private_") !== 0 && this.current_room.indexOf("game_") !== 0
		&& (this.reputation || 0) < this.IGNORE_INK_REP && !this.memberlevel) {

		if (!(this.reputation >= this.BIG_BRUSH_MIN_REP) && this.lastPathSize > 20) {
			if (Date.now() - this.lastBrushSizeWarning > 5000) {
				this.warnUser("Brush sizes above 20 and text sizes above 20 require an account with " + this.BIG_BRUSH_MIN_REP + " reputation! Registering is free and easy. You don't even need to confirm your email!");
				this.lastBrushSizeWarning = Date.now();
			}

			event.removePathPoint();
			return;
		}

		// When a drawing is made check if we have ink left
		var usage = this.inkUsageFromPath(event.point, this.lastPathPoint, this.lastPathSize);
		if (this.ink < usage) {
			if (Date.now() - this.lastInkWarning > 20000) {
				this.showInkWarning();
				this.lastInkWarning = Date.now();
			}
			event.removePathPoint();
			return;
		}

		// If we are logged out we aren't allowed to draw zoomed out
		if (this.reputation < this.ZOOMED_OUT_MIN_REP && this.paint.public.zoom < 1) {
			if (Date.now() - this.lastZoomWarning > 5000) {
				this.warnUser("Drawing while zoomed out this far is only allowed if you have more than " + this.ZOOMED_OUT_MIN_REP + " reputation.");
				this.lastZoomWarning = Date.now();
			}

			event.removePathPoint();
			return;
		}

		this.ink -= usage;
		this.updateInk();
	}

	this.network.socket.emit("pp", event.point, timeoutCallback(function (success, timeOut) {


		var denied = this.isPathPointResponseDenied(success);
		if (denied) {
			event.removePathPoint();

			if (success && typeof success === "object" && typeof success.isAllowed !== 'undefined') {
				this.createPermissionChatMessageWithTimeout(success);
				this.outlineProtectedRegion(success, true);
				this.createRegionProtectedWindow(success);
			} else if (success && typeof success === "object" && typeof success.inSpawnArea !== 'undefined') {
				this.createRegionProtectedWindow(success);
			}

			if (typeof timeOut !== 'undefined' && timeOut) {
				var curr_time = Date.now();
				if (curr_time - this.lastTimeoutError > this.TIME_BETWEEN_TIMEOUT_WARNINGS) {
					this.warnUser("The server took longer than " + Math.round(this.SOCKET_TIMEOUT / 1000) + " seconds to respond. You should probably refresh your page.");
					this.lastTimeoutError = curr_time;
				}
			}
		}
	}.bind(this), this.SOCKET_TIMEOUT, this, [false, true]));//[,,]=[success,timeOut]

	this.lastPathPoint = event.point;
};

DrawTogether.prototype.setupSelectionUI = function setupSelectionUI() {
	var self = this;
	var bar = document.createElement("div");
	bar.className = "selection-action-bar";
	bar.setAttribute("role", "toolbar");
	bar.setAttribute("aria-label", "Selection actions");
	bar.style.display = "none";
	this.selectionActionBar = bar;

	function addButton(key, label, title, handler) {
		var button = document.createElement("button");
		button.type = "button";
		button.className = "selection-action-button selection-action-" + key;
		button.textContent = label;
		button.title = title;
		button.setAttribute("aria-label", title);
		button.addEventListener("click", function (event) {
			event.preventDefault();
			event.stopPropagation();
			if (button.blur) button.blur();
			handler();
		});
		self.selectionActionButtons[key] = button;
		bar.appendChild(button);
	}

	addButton("move", "Move", "Move selection (drag inside selection, or click to place)", function () {
		self.startSelectionMove("move");
	});
	addButton("copy", "Copy", "Copy selection (Alt-drag inside selection, or click to place)", function () {
		self.startSelectionMove("copy");
	});
	addButton("fill", "Fill", "Fill selection with the current color", function () {
		self.paint.fillSelection();
	});
	addButton("delete", "Delete", "Delete selected pixels (Delete or Backspace)", function () {
		self.paint.deleteSelection();
	});
	addButton("actions", "Actions\u2026", "More selection actions", function () {
		self.handlePaintSelection();
	});

	var status = document.createElement("span");
	status.className = "selection-action-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	this.selectionActionStatus = status;
	bar.appendChild(status);

	bar.addEventListener("keydown", function (event) {
		var key = event.keyCode || event.which;
		if (key === 27) {
			event.preventDefault();
			event.stopPropagation();
			if (bar.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
			self.paint.handleSelectionCancel();
			return;
		}
		if ((key === 46 || key === 8) && !event.ctrlKey && !event.altKey && !event.metaKey) {
			event.preventDefault();
			event.stopPropagation();
			if (bar.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
			self.paint.deleteSelection();
			return;
		}
		if (key >= 37 && key <= 40 && !event.ctrlKey && !event.altKey && !event.metaKey) {
			event.preventDefault();
			var step = event.shiftKey ? 10 : 1;
			var dx = key === 37 ? -step : (key === 39 ? step : 0);
			var dy = key === 38 ? -step : (key === 40 ? step : 0);
			self.paint.nudgeSelection(dx, dy);
		}
	});

	var clipOverlay = document.createElement("div");
	clipOverlay.className = "selection-clip-overlay";
	clipOverlay.style.display = "none";
	this.selectionClipOverlay = clipOverlay;
	this.paintContainer.appendChild(clipOverlay);

	this.paintContainer.appendChild(bar);
	this.updateSelectionActionBar();
};

DrawTogether.prototype.updateSelectionActionBar = function updateSelectionActionBar() {
	var bar = this.selectionActionBar;
	if (!bar || !this.paint || !this.paint.getSelectionState) return;
	var state = this.paint.getSelectionState();
	var clipOverlay = this.selectionClipOverlay;
	var showClip = !!(state && state.active && state.ready && state.layerId === this.paint.activeLayerId &&
		this.paint.current_tool !== "select" && !state.placing && !state.interacting && !state.creating);
	if (clipOverlay) {
		if (showClip) {
			var clipView = this.paint.public;
			var clipZoom = clipView.zoom;
			clipOverlay.style.display = "block";
			clipOverlay.style.left = Math.round((state.x - clipView.leftTopX) * clipZoom) + "px";
			clipOverlay.style.top = Math.round((state.y - clipView.leftTopY) * clipZoom) + "px";
			clipOverlay.style.width = Math.max(1, Math.round(state.width * clipZoom)) + "px";
			clipOverlay.style.height = Math.max(1, Math.round(state.height * clipZoom)) + "px";
			clipOverlay.classList.toggle("selection-clip-hidden", !!state.hidden);
		} else if (clipOverlay.style.display !== "none") {
			clipOverlay.style.display = "none";
		}
	}
	var show = !!(state && state.ready && !state.placing && !state.interacting &&
		!state.creating && state.layerId === this.paint.activeLayerId);
	if (!show) {
		if (bar.style.display !== "none") {
			if (bar.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
			bar.style.display = "none";
		}
		return;
	}

	bar.style.display = "flex";
	var hidden = !!state.hidden;
	bar.classList.toggle("selection-action-bar-hidden-layer", hidden);

	var moveButton = this.selectionActionButtons.move;
	if (moveButton) {
		moveButton.disabled = hidden;
		moveButton.title = hidden
			? "Show the active layer before moving the selection"
			: "Move selection (drag inside selection, or click to place)";
		moveButton.setAttribute("aria-label", moveButton.title);
	}
	var copyButton = this.selectionActionButtons.copy;
	if (copyButton) {
		copyButton.disabled = hidden;
		copyButton.title = hidden
			? "Show the active layer before copying the selection"
			: "Copy selection (Alt-drag inside selection, or click to place)";
		copyButton.setAttribute("aria-label", copyButton.title);
	}
	var fillButton = this.selectionActionButtons.fill;
	if (fillButton) {
		var fillTooLarge = state.width * state.height > this.paint.FILL_MAX_PIXELS;
		fillButton.disabled = hidden || fillTooLarge;
		fillButton.title = hidden
			? "Show the active layer before filling the selection"
			: (fillTooLarge
				? "Selection is too large to fill (maximum 500,000 pixels)"
				: "Fill selection with the current color");
		fillButton.setAttribute("aria-label", fillButton.title);
	}
	var deleteButton = this.selectionActionButtons.delete;
	if (deleteButton) {
		deleteButton.disabled = hidden;
		deleteButton.title = hidden
			? "Show the active layer before deleting the selection"
			: "Delete selected pixels (Delete or Backspace)";
		deleteButton.setAttribute("aria-label", deleteButton.title);
	}
	var actionsButton = this.selectionActionButtons.actions;
	if (actionsButton) {
		actionsButton.title = "More selection actions";
		actionsButton.setAttribute("aria-label", "More selection actions");
	}

	var statusText = "Selection " + state.width + " by " + state.height +
		" at " + state.x + ", " + state.y + "." + (hidden ? " Active layer is hidden." : "");
	if (this.selectionActionStatus && this.selectionActionStatus.textContent !== statusText) {
		this.selectionActionStatus.textContent = statusText;
	}

	var view = this.paint.public;
	var zoom = view.zoom;
	var left = (state.x - view.leftTopX) * zoom;
	var top = (state.y - view.leftTopY) * zoom;
	var width = state.width * zoom;
	var height = state.height * zoom;
	var containerWidth = this.paintContainer.clientWidth;
	var containerHeight = this.paintContainer.clientHeight;
	var barWidth = bar.offsetWidth;
	var barHeight = bar.offsetHeight;
	var margin = 6;
	var desiredLeft = left + width / 2 - barWidth / 2;
	var maxLeft = containerWidth - barWidth - margin;
	if (maxLeft < margin) maxLeft = margin;
	if (desiredLeft < margin) desiredLeft = margin;
	if (desiredLeft > maxLeft) desiredLeft = maxLeft;
	var desiredTop = top - barHeight - 32;
	if (desiredTop < margin) desiredTop = top + height + 10;
	if (desiredTop + barHeight > containerHeight - margin) {
		desiredTop = Math.max(margin, containerHeight - barHeight - margin);
	}
	bar.style.left = Math.round(desiredLeft) + "px";
	bar.style.top = Math.round(desiredTop) + "px";
};

DrawTogether.prototype.handlePaintSelection = function handlePaintSelection(event) {
	var from, to;
	if (event && event.from && event.to) {
		from = event.from;
		to = event.to;
	} else {
		var selectionState = this.paint.getSelectionState ? this.paint.getSelectionState() : null;
		if (!selectionState || !selectionState.active) return;
		from = selectionState.from;
		to = selectionState.to;
	}

	this.gui.prompt("What do you want to do with your selection?", [
		{
			text: "Share to feed",
			icon: "images/icons/selectwindow/share.png"
		},
		{
			text: "Export video/gif",
			icon: "images/icons/selectwindow/video.png"
		},
		{
			text: "Create protected region",
			icon: "images/icons/selectwindow/region.png"
		},
		{
			text: "Create button",
			icon: "images/icons/selectwindow/clickable.png"
		},
		{
			text: "Move selection",
			icon: "images/icons/selectwindow/move.png"
		},
		{
			text: "Copy selection",
			icon: "images/icons/selectwindow/copy.png"
		},
		{
			text: "Inspect tool",
			icon: "images/icons/selectwindow/inspect.png"
		},
		{
			text: "Create grid",
			icon: "images/icons/selectwindow/grid.png"
		},
		{
			text: "Show video frames",
			icon: "images/icons/selectwindow/frames.png"
		},
		{
			text: "Enter the contest",
			icon: "images/icons/selectwindow/contest.png"
		},
		{
			text: "Deselect selection",
			icon: "images/icons/selectwindow/cancel.png"
		},
		{
			text: "Cancel",
			icon: "images/icons/selectwindow/cancel.png"
		},
	], function (answer) {
		if (answer === "Cancel") return;
		if (answer === "Deselect selection") {
			this.paint.clearSelection();
			return;
		}

		var handlers = {
			"Share to feed": this.exportImage.bind(this),
			"Export video/gif": this.exportVideo.bind(this),
			"Create protected region": this.createProtectedRegion.bind(this),
			"Inspect tool": this.whoDrewInThisArea.bind(this),
			"Show video frames": this.showVideoFrames.bind(this),
			"Create grid": this.createGridInSelection.bind(this),
			"Enter the contest": this.enterTheContest.bind(this),
			"Create button": this.createClickableArea.bind(this),
			"Move selection": this.startSelectionMove.bind(this, "move"),
			"Copy selection": this.startSelectionMove.bind(this, "copy")
		};

		handlers[answer](from, to);
	}.bind(this));
};

DrawTogether.prototype.startSelectionMove = function startSelectionMove(mode, from, to) {
	if (mode === "copy" && !this.requirePremium("Copy selection")) return;
	if (!from || !to) {
		var state = this.paint.getSelectionState ? this.paint.getSelectionState() : null;
		if (!state || !state.active) return;
		from = state.from;
		to = state.to;
	}
	if (this.paint.startMovePlacement(from, to, mode)) {
		this.displayMessage("Click to place the selection. Right-click or Esc to cancel.");
	}
};

DrawTogether.prototype.openImportImageWindow = function openImportImageWindow() {
	if (!this.isPremium() && (this.reputation || 0) < this.IMAGE_IMPORT_MIN_REP) {
		this.displayMessage("Importing images requires at least " + this.IMAGE_IMPORT_MIN_REP + " reputation, or Premium.");
		return;
	}

	var self = this;
	var windowDom = this.gui.createWindow({ title: "Import image" });
	windowDom.classList.add("import-image-window");

	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "import-image-content";

	var help = content.appendChild(document.createElement("div"));
	help.className = "import-image-help";
	help.appendChild(document.createTextNode("Choose a local image file or enter an image URL."));

	var fileRow = content.appendChild(document.createElement("div"));
	fileRow.className = "import-image-row";
	var fileLabel = fileRow.appendChild(document.createElement("span"));
	fileLabel.className = "import-image-label";
	fileLabel.appendChild(document.createTextNode("File"));
	var fileInput = fileRow.appendChild(document.createElement("input"));
	fileInput.type = "file";
	fileInput.accept = "image/png,image/jpeg,image/webp,image/gif";
	fileInput.className = "import-image-file";

	var urlRow = content.appendChild(document.createElement("div"));
	urlRow.className = "import-image-row";
	var urlLabel = urlRow.appendChild(document.createElement("span"));
	urlLabel.className = "import-image-label";
	urlLabel.appendChild(document.createTextNode("URL"));
	var urlInput = urlRow.appendChild(document.createElement("input"));
	urlInput.type = "text";
	urlInput.placeholder = "https://...";
	urlInput.className = "import-image-url";
	var loadButton = urlRow.appendChild(document.createElement("button"));
	loadButton.type = "button";
	loadButton.className = "drawtogether-button import-image-button";
	loadButton.appendChild(document.createTextNode("Load"));

	var status = content.appendChild(document.createElement("div"));
	status.className = "import-image-status";

	var actions = content.appendChild(document.createElement("div"));
	actions.className = "import-image-actions";
	var cancelButton = actions.appendChild(document.createElement("button"));
	cancelButton.type = "button";
	cancelButton.className = "drawtogether-button import-image-button";
	cancelButton.appendChild(document.createTextNode("Cancel"));

	function closeWindow() {
		if (windowDom.parentNode) windowDom.parentNode.removeChild(windowDom);
	}

	function setStatus(message) {
		status.textContent = message || "";
	}

	function handleResult(err, result) {
		if (err) {
			setStatus(err);
			return;
		}
		closeWindow();
		if (self.paint.startImagePlacement(result.image, result.width, result.height)) {
			self.displayMessage("Click to place the image, move or drag to size it, then click again to confirm. Right-click or Esc cancels.");
		}
	}

	function loadUrl() {
		var url = urlInput.value.trim();
		if (!url) {
			setStatus("Enter an image URL.");
			return;
		}
		if (!/^https?:\/\//i.test(url)) {
			setStatus("Image URL must start with http:// or https://.");
			return;
		}
		setStatus("Loading image...");
		self.loadImportedImageFromUrl(url, handleResult);
	}

	fileInput.addEventListener("change", function () {
		var file = fileInput.files && fileInput.files[0];
		if (!file) return;
		setStatus("Loading image...");
		self.paint.loadImportedImageFile(file, handleResult);
	});
	loadButton.addEventListener("click", loadUrl);
	urlInput.addEventListener("keydown", function (event) {
		if (event.keyCode === 13) {
			event.preventDefault();
			loadUrl();
		}
	});
	cancelButton.addEventListener("click", closeWindow);
};

DrawTogether.prototype.loadImportedImageFromUrl = function loadImportedImageFromUrl(url, callback) {
	var self = this;
	if (typeof fetch !== "function") {
		callback("Could not load the image from the URL.");
		return;
	}

	fetch(url).then(function (response) {
		if (!response.ok) throw new Error("HTTP " + response.status);
		return response.blob();
	}).then(function (blob) {
		if (!blob || !blob.type || blob.type.indexOf("image/") !== 0) {
			throw new Error("URL did not return an image");
		}
		var objectUrl = URL.createObjectURL(blob);
		var image = new Image();
		image.onload = function () {
			URL.revokeObjectURL(objectUrl);
			self.paint.normalizeImportedImage(image, callback);
		};
		image.onerror = function () {
			URL.revokeObjectURL(objectUrl);
			callback("Could not load the image from the URL.");
		};
		image.src = objectUrl;
	}).catch(function (err) {
		callback("Could not load image from URL: " + (err && err.message ? err.message : "request failed") + ". The image host must allow cross-origin access.");
	});
};

DrawTogether.prototype.createClickableArea = function createClickableArea(from, to) {
	this.gui.prompt("Where should this button take you?", ["A website", "A location on the canvas", "Cancel"], function (type) {
		if (type == "Cancel") return;
		var question = "Enter the coords (for example: 500,600)";
		if (type == "A website") question = "Enter the url, start with http(s)://";

		this.gui.prompt(question, ["freepick", "Cancel"], function (url) {
			if (url == "Cancel") return;

			if (!url) {
				this.gui.prompt("You need or provide a url or a location", ["Ok"]);
				return;
			}

			var pos = [
				Math.min(from[0], to[0]),
				Math.min(from[1], to[1])
			];

			var size = [
				Math.max(from[0], to[0]) - pos[0],
				Math.max(from[1], to[1]) - pos[1]
			];

			this.network.socket.emit("createclickablearea", pos, size, url, function (err, data) {
				if (err) {
					this.gui.prompt(err, ["Ok"]);
				}
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

DrawTogether.prototype.showVideoFrames = function showVideoFrames(from, to) {
	var generationSettings = QuickSettings.create(50, 50, "Frame settings");
	generationSettings.addControl({
		type: "range",
		title: "Frames",
		min: 1,
		max: 50,
		value: 5,
		step: 1
	});

	generationSettings.addControl({
		type: "range",
		title: "Opacity",
		min: 0,
		max: 1,
		value: 0.5,
		step: 0.05
	});

	generationSettings.addButton("Show", function () {
		var frames = generationSettings.getRangeValue("Frames");
		var opacity = generationSettings.getRangeValue("Opacity");
		this.paint.addFrame(from, to, frames, opacity);
		this.updateFramesManager();
		generationSettings._panel.parentNode.removeChild(generationSettings._panel);
	}.bind(this));

	generationSettings.addButton("Cancel", function () {
		generationSettings._panel.parentNode.removeChild(generationSettings._panel);
	});
};

// Send null for unchanging value
DrawTogether.prototype.updateIndividualFavoriteDom = function updateIndividualFavoriteDom(newX, newY, newName, newOwner, element) {
	if (newX !== null)
		element.dataset.x = newX;
	if (newY !== null)
		element.dataset.y = newY;
	if (newName !== null)
		element.dataset.name = newName;
	if (newOwner !== null)
		element.dataset.owner = newOwner;

	var coordinateButton = element.getElementsByClassName("fav-coor-button")[0];
	var inputRename = element.getElementsByClassName("rename-input")[0];
	if ((newName || element.dataset.name) === "") {
		inputRename.value = "";
		coordinateButton.textContent = (newX || element.dataset.x) + "," + (newY || element.dataset.y);
		coordinateButton.title = "";
	} else {
		inputRename.value = (newName || element.dataset.name);
		coordinateButton.textContent = (newName || element.dataset.name);
		coordinateButton.title = (newX || element.dataset.x) + "," + (newY || element.dataset.y);
	}
};

DrawTogether.prototype.updateFavoritePublicButton = function updateFavoritePublicButton(element, isPublic) {
	element.dataset.public = isPublic ? "1" : "0";
	var publicButton = element.getElementsByClassName("fav-public-button")[0];
	if (!publicButton) return;
	publicButton.textContent = isPublic ? "Public" : "Private";
	publicButton.classList.toggle("is-public", !!isPublic);
	publicButton.title = isPublic ? "This favorite is public. Click to make it private." : "This favorite is private. Click to make it public.";
};

DrawTogether.prototype.createFavoritePublicButton = function createFavoritePublicButton() {
	var favoritePublicButton = document.createElement("button");
	favoritePublicButton.type = "button";
	favoritePublicButton.className = "coords-button fav-public-button";
	favoritePublicButton.addEventListener("click", function (e) {
		var element = e.srcElement || e.target;
		var favoriteContainer = element.parentNode;
		var isPublic = favoriteContainer.dataset.public === "1";
		this.setFavoritePublic(favoriteContainer.dataset.x, favoriteContainer.dataset.y, favoriteContainer.dataset.name, favoriteContainer, !isPublic);
	}.bind(this));

	return favoritePublicButton;
};

DrawTogether.prototype.createFavoriteDeleteButton = function createFavoriteDeleteButton() {
	var favoriteMinusButton = document.createElement("button");
	favoriteMinusButton.type = "button";
	favoriteMinusButton.className = "coords-button fav-delete-button";
	favoriteMinusButton.title = "Remove favorite";
	favoriteMinusButton.setAttribute("aria-label", "Remove favorite");
	var favoriteDeleteIcon = favoriteMinusButton.appendChild(document.createElement("i"));
	favoriteDeleteIcon.className = "fa fa-times";
	favoriteDeleteIcon.setAttribute("aria-hidden", "true");
	favoriteMinusButton.addEventListener("click", function (e) {
		var element = e.srcElement || e.target;
		if (element.classList.contains("fav-button-confirmation")) {
			var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
			coord.dataset.tempConf = coord.innerHTML;
			element.classList.remove("fav-button-confirmation");

			var curFavContainer = element.parentNode;

			var x = curFavContainer.dataset.x;
			var y = curFavContainer.dataset.y;
			var name = curFavContainer.dataset.name;
			this.removeFavorite(x, y, name, curFavContainer);
		}
		else {
			var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
			coord.dataset.tempConf = coord.innerHTML;
			coord.innerHTML = "Click again to delete";
			element.classList.add("fav-button-confirmation");
			setTimeout(function () {
				var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
				coord.innerHTML = coord.dataset.tempConf;
				element.classList.remove("fav-button-confirmation");
			}.bind(this), 4000);
		}
	}.bind(this));

	return favoriteMinusButton;
};

DrawTogether.prototype.createSetPositionButton = function createSetPositionButton() {
	var favoritePlusButton = document.createElement("button");
	favoritePlusButton.type = "button";
	favoritePlusButton.className = "coords-button fav-move-button";
	favoritePlusButton.title = "Move favorite to the current view center";
	favoritePlusButton.setAttribute("aria-label", favoritePlusButton.title);
	var favoriteMoveIcon = favoritePlusButton.appendChild(document.createElement("i"));
	favoriteMoveIcon.className = "fa fa-crosshairs";
	favoriteMoveIcon.setAttribute("aria-hidden", "true");

	favoritePlusButton.addEventListener("click", function (e) {
		var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
		this.paint.public.canvas.height / this.paint.public.zoom];

		var element = e.srcElement || e.target;
		var x = element.parentNode.dataset.x;
		var y = element.parentNode.dataset.y;
		var name = element.parentNode.dataset.name;
		var centerX = parseInt(this.paint.public.leftTopX + screenSize[0] / 2);
		var centerY = parseInt(this.paint.public.leftTopY + screenSize[1] / 2);

		if (element.classList.contains("fav-button-confirmation")) {
			var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
			coord.innerHTML = coord.dataset.tempConf;
			coord.dataset.tempConf = "5215random_string_tempconf5152";
			element.classList.remove("fav-button-confirmation");

			this.setCoordFavorite(centerX, centerY, x, y, name, element.parentNode);
		} else {
			var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
			coord.dataset.tempConf = coord.innerHTML;
			coord.innerHTML = "Change to " + centerX + "," + centerY + "?";
			element.classList.add("fav-button-confirmation");
			setTimeout(function () {
				var coord = element.parentNode.getElementsByClassName("fav-coor-button")[0];
				if (coord.dataset.tempConf !== "5215random_string_tempconf5152")
					coord.innerHTML = coord.dataset.tempConf;
				element.classList.remove("fav-button-confirmation");
			}.bind(this), 2000);
		}
	}.bind(this));

	favoritePlusButton.addEventListener("mouseover", function (e) {
		var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
		this.paint.public.canvas.height / this.paint.public.zoom];
		var element = e.srcElement || e.target;
		var centerX = parseInt(this.paint.public.leftTopX + screenSize[0] / 2);
		var centerY = parseInt(this.paint.public.leftTopY + screenSize[1] / 2);
		element.title = "Change to " + centerX + "," + centerY + " ?";
	}.bind(this));

	return favoritePlusButton;
};

DrawTogether.prototype.insertOneFavorite = function insertOneFavorite(x, y, name, owner, isPublic) {
	var favoriteContainer = this.favoritesContainer.appendChild(document.createElement("div"));
	favoriteContainer.className = "favorite-container";
	favoriteContainer.dataset.x = x;
	favoriteContainer.dataset.y = y;
	favoriteContainer.dataset.name = name;
	favoriteContainer.dataset.owner = owner;
	favoriteContainer.dataset.public = isPublic ? "1" : "0";

	var favoriteCoorButton = favoriteContainer.appendChild(document.createElement("button"));
	favoriteCoorButton.type = "button";
	favoriteCoorButton.className = "coords-button fav-coor-button";
	favoriteCoorButton.addEventListener("click", function (e) {
		var element = e.srcElement || e.target;
		var x = parseInt(element.parentNode.dataset.x, 10);
		var y = parseInt(element.parentNode.dataset.y, 10);

		if (!isNaN(x) && !isNaN(y)) {
			this.handleGotoAndCenter(x, y);
		}
	}.bind(this));

	var favoritePencilButton = favoriteContainer.appendChild(document.createElement("button"));
	favoritePencilButton.type = "button";
	favoritePencilButton.className = "coords-button fav-pencil-button";
	favoritePencilButton.title = "Rename favorite";
	favoritePencilButton.setAttribute("aria-label", "Rename favorite");
	var favoritePencilIcon = favoritePencilButton.appendChild(document.createElement("i"));
	favoritePencilIcon.className = "fa fa-pencil";
	favoritePencilIcon.setAttribute("aria-hidden", "true");

	var favoriteRenameContainer = favoriteContainer.appendChild(document.createElement("div"));
	favoriteRenameContainer.className = "rename-container";

	var favoriteRenameInput = favoriteRenameContainer.appendChild(document.createElement("input"));
	favoriteRenameInput.className = "rename-input";
	favoriteRenameInput.type = "text";
	favoriteRenameInput.placeholder = "Rename"

	var _favoriteRenameDelayTimeout;
	favoriteRenameInput.addEventListener("input", function (e) {
		var element = e.srcElement || e.target;
		if (_favoriteRenameDelayTimeout !== undefined)
			clearTimeout(_favoriteRenameDelayTimeout);
		_favoriteRenameDelayTimeout = setTimeout(function () {
			var newName = element.value;
			var curFavContainer = favoriteContainer;
			var x = curFavContainer.dataset.x;
			var y = curFavContainer.dataset.y;

			favoriteRenameContainer.style.visibility = "";
			favoriteRenameContainer.style.opacity = 0;

			this.renameFavorite(x, y, newName, curFavContainer);
		}.bind(this), 2500);
	}.bind(this));

	favoritePencilButton.addEventListener("click", function (e) {
		if (favoriteRenameContainer.style.visibility == "visible") {
			favoriteRenameContainer.style.visibility = "";
			favoriteRenameContainer.style.opacity = 0;
			var element = e.srcElement || e.target;
			var associatedInputBox = element.parentNode.getElementsByClassName("rename-input")[0];
			var newName = associatedInputBox.value;
			var curFavContainer = favoriteContainer;
			clearTimeout(_favoriteRenameDelayTimeout);
			this.renameFavorite(curFavContainer.dataset.x, curFavContainer.dataset.y, newName, curFavContainer);
		} else {
			favoriteRenameContainer.style.visibility = "visible";
			favoriteRenameContainer.style.opacity = 1;
			favoriteRenameInput.focus();
			favoriteRenameInput.select();
			favoriteRenameInput.setSelectionRange(0, favoriteRenameInput.value.length);
		}
	}.bind(this));

	if (name.length > 0) {
		favoriteCoorButton.textContent = name;
		favoriteCoorButton.title = x + "," + y;
		favoriteRenameInput.value = name;
	} else {
		favoriteCoorButton.textContent = x + "," + y;
	}


	favoriteContainer.appendChild(this.createFavoritePublicButton());
	favoriteContainer.appendChild(this.createSetPositionButton());
	favoriteContainer.appendChild(this.createFavoriteDeleteButton());
	this.updateFavoritePublicButton(favoriteContainer, isPublic);
};

DrawTogether.prototype.insertOneRegionToDom = function insertOneRegionToDom(owner, name, permissions, minX, minY, maxX, maxY, index) {
	var regionContainer = this.regionsContainer.appendChild(document.createElement("div"));
	regionContainer.className = "region-container";
	regionContainer.dataset.minX = minX;
	regionContainer.dataset.minY = minY;
	regionContainer.dataset.maxX = maxX;
	regionContainer.dataset.maxY = maxY;
	regionContainer.dataset.owner = owner;
	regionContainer.dataset.name = name;
	regionContainer.dataset.index = index;

	var myRegion = this.myRegions[index];
	if (myRegion) {
		regionContainer.title = "Created: " + this.formatRegionTimestamp(myRegion.created) + "\nModified: " + this.formatRegionModified(myRegion);
	}

	var regionPositionButton = regionContainer.appendChild(document.createElement("button"));
	regionPositionButton.type = "button";
	regionPositionButton.className = "coords-button reg-position-button";
	regionPositionButton.textContent = minX + ", " + minY;
	regionPositionButton.addEventListener("click", function (e) {
		var x = parseInt(minX, 10);
		var y = parseInt(minY, 10);
		if (!isNaN(x) && !isNaN(y)) {
			this.handleGotoAndCenter(x, y);
		}

	}.bind(this));


	regionPositionButton.addEventListener("mouseover", function (e) {
		var region = {
			minX: minX,
			minY: minY,
			maxX: maxX,
			maxY: maxY
		};
		this.outlineProtectedRegion(region);

	}.bind(this));

	var regionRenameContainer = regionContainer.appendChild(document.createElement("div"));
	regionRenameContainer.className = "rename-container";

	var regionRenameInput = regionRenameContainer.appendChild(document.createElement("input"));
	regionRenameInput.className = "rename-input";
	regionRenameInput.type = "text";
	regionRenameInput.placeholder = "Rename"

	var regionPencilButton = regionContainer.appendChild(document.createElement("button"));
	regionPencilButton.type = "button";
	regionPencilButton.className = "coords-button reg-pencil-button";
	regionPencilButton.title = "Rename region";
	regionPencilButton.setAttribute("aria-label", "Rename region");
	var regionPencilIcon = regionPencilButton.appendChild(document.createElement("i"));
	regionPencilIcon.className = "fa fa-pencil";
	regionPencilIcon.setAttribute("aria-hidden", "true");

	if (name.length > 0) {
		regionPositionButton.textContent = name;
		regionPositionButton.title = minX + ", " + minY;
		regionRenameInput.value = name;
	} else {
		regionPositionButton.textContent = minX + ", " + minY;
	}

	var _regionRenameDelayTimeout;
	regionRenameInput.addEventListener("input", function (e) {
		var element = e.srcElement || e.target;
		if (_regionRenameDelayTimeout !== undefined)
			clearTimeout(_regionRenameDelayTimeout);
		_regionRenameDelayTimeout = setTimeout(function () {
			var newName = element.value;
			var curRegContainer = regionContainer;
			var index = curRegContainer.dataset.index;
			var regionId = this.myRegions[index].regionId;

			regionRenameContainer.style.visibility = "";
			regionRenameContainer.style.opacity = 0;

			this.setNameOfProtectedRegion(newName, regionId, curRegContainer);
		}.bind(this), 2500);
	}.bind(this));

	regionPencilButton.addEventListener("click", function (e) {
		if (regionRenameContainer.style.visibility == "visible") {
			regionRenameContainer.style.visibility = "";
			regionRenameContainer.style.opacity = 0;
			var element = e.srcElement || e.target;
			var associatedInputBox = element.parentNode.getElementsByClassName("rename-input")[0];
			var newName = associatedInputBox.value;
			var curRegContainer = regionContainer;
			var regionId = this.myRegions[index].regionId;

			clearTimeout(_regionRenameDelayTimeout);
			this.setNameOfProtectedRegion(newName, regionId, curRegContainer);
		} else {
			regionRenameContainer.style.visibility = "visible";
			regionRenameContainer.style.opacity = 1;
			regionRenameInput.focus();
			regionRenameInput.select();
			regionRenameInput.setSelectionRange(0, regionRenameInput.value.length);
		}

	}.bind(this));

	var regionEditPermissionsButton = regionContainer.appendChild(document.createElement("button"));
	regionEditPermissionsButton.type = "button";
	regionEditPermissionsButton.className = "coords-button reg-editpermissions-button";
	//regionEditPermissionsButton.textContent = "Permissions...";
	regionEditPermissionsButton.addEventListener("click", function (e) {
		var regionListIndex = regionEditPermissionsButton.parentNode.dataset.index;

		if (regionListIndex) {
			if (typeof this.regionPermissionsWindow === "undefined")
				this.createRegionPermissionsWindow(regionListIndex);
			else
				this.regionPermissionsWindow.regionIndex = regionListIndex;
			this.regionPermissionsWindow.reload();
			this.regionPermissionsWindow.show();
		}

	}.bind(this));
	var permissionCounter = regionEditPermissionsButton.appendChild(document.createElement("div"));

	if (permissions.length > 0) {
		permissionCounter.className = "reg-editpermissions-button-counter";
		permissionCounter.textContent = '\uD83D\uDC64' + permissions.length.toString(); //👤 BUST IN SILHOUETTE symbol
	}
	else if (this.myRegions[index].minRepAllowed < 300) {
		permissionCounter.className = "reg-editpermissions-button-counter";
		permissionCounter.textContent = this.myRegions[index].minRepAllowed + 'R+';
	}

	var permissionsButtonImage = regionEditPermissionsButton.appendChild(document.createElement("img"));
	permissionsButtonImage.src = "images/icons/permission.png";
	permissionsButtonImage.alt = "Open Permissions Menu";
	permissionsButtonImage.title = "Open Permissions Menu";

	var regionHistoryButton = regionContainer.appendChild(document.createElement("button"));
	regionHistoryButton.type = "button";
	regionHistoryButton.className = "coords-button reg-history-button";
	regionHistoryButton.title = "View region modification history";
	regionHistoryButton.setAttribute("aria-label", "View region modification history");
	var regionHistoryIcon = regionHistoryButton.appendChild(document.createElement("i"));
	regionHistoryIcon.className = "fa fa-history";
	regionHistoryIcon.setAttribute("aria-hidden", "true");
	regionHistoryButton.addEventListener("click", function (e) {
		var regionListIndex = regionContainer.dataset.index;
		var region = this.myRegions[regionListIndex];
		if (region) this.openRegionHistoryWindow(region);
	}.bind(this));

	var regionDeleteButton = regionContainer.appendChild(document.createElement("button"));
	regionDeleteButton.type = "button";
	regionDeleteButton.className = "coords-button reg-delete-button";
	regionDeleteButton.title = "Delete region";
	regionDeleteButton.setAttribute("aria-label", "Delete region");
	var regionDeleteIcon = regionDeleteButton.appendChild(document.createElement("i"));
	regionDeleteIcon.className = "fa fa-times";
	regionDeleteIcon.setAttribute("aria-hidden", "true");
	regionDeleteButton.addEventListener("click", function (e) {
		var element = e.srcElement || e.target;
		var regionListIndex = element.parentNode.dataset.index;

		if (element.classList.contains("reg-button-confirmation")) {
			element.classList.remove("reg-button-confirmation");
			this.removeProtectedRegion(this.myRegions[regionListIndex].regionId, element.parentNode);
		}
		else {
			var coord = element.parentNode.getElementsByClassName("reg-position-button")[0];
			coord.dataset.tempConf = coord.innerHTML;
			coord.innerHTML = "Click again to delete";
			element.classList.add("reg-button-confirmation");
			setTimeout(function () {
				var coord = element.parentNode.getElementsByClassName("reg-position-button")[0];
				coord.innerHTML = coord.dataset.tempConf;
				element.classList.remove("reg-button-confirmation");
			}.bind(this), 4000);
		}

	}.bind(this));
};

DrawTogether.prototype.permissionWindowVisibilityDom = function permissionWindowVisibilityDom(makeVisible) {
	if (this.regionPermissionsWindow) {
		if (makeVisible)
			this.regionPermissionsWindow.show();
		else
			this.regionPermissionsWindow.hide();
	}
};

DrawTogether.prototype.displayRegionTutorial = function displayRegionTutorial(makeVisible) {
	if (makeVisible)
		this.regionTutorialContainer.style.display = "block";
	else
		this.regionTutorialContainer.style.display = "none";
};

DrawTogether.prototype.createRegionTutorialDom = function createRegionTutorialDom() {
	this.regionTutorialContainer.appendChild(document.createTextNode("You currently have no regions. If you wish to create one, select the "));
	var permissionsButtonImage = this.regionTutorialContainer.appendChild(document.createElement("img"));
	permissionsButtonImage.src = "images/icons/select.png";
	permissionsButtonImage.alt = "Example select button";
	permissionsButtonImage.title = "Example select button";

	this.regionTutorialContainer.appendChild(document.createTextNode(" tool on the top of your screen. You can make one region at 30+ rep or unlimited with premium."));
};

DrawTogether.prototype.updateRegionsDom = function updateRegionsDom() {
	while (this.regionsContainer.firstChild)
		this.regionsContainer.removeChild(this.regionsContainer.firstChild)

	this.displayRegionTutorial(this.myRegions.length === 0);

	for (var k = this.myRegions.length - 1; k >= 0; k--) {
		this.insertOneRegionToDom(this.myRegions[k]['owner'], this.myRegions[k]['name'], this.myRegions[k]['permissions'], this.myRegions[k]['minX'], this.myRegions[k]['minY'], this.myRegions[k]['maxX'], this.myRegions[k]['maxY'], k);
	}

};

DrawTogether.prototype.clearProtectedRegions = function clearProtectedRegions() {
	this.protectedRegions = [];
	this.regionViewLastKey = null;
	if (this.regionViewActive) {
		this.renderRegionView();
	}
	if (this.publicListContainer) {
		this.renderPublicList();
	}
};

DrawTogether.prototype.toggleRegionView = function toggleRegionView() {
	this.regionViewActive = !this.regionViewActive;
	this.paintContainer.classList.toggle("region-view-active", this.regionViewActive);
	this.regionViewOverlay.classList.toggle("active", this.regionViewActive);
	this.regionViewButton.classList.toggle("activated", this.regionViewActive);
	this.regionViewButton.title = this.regionViewActive ? "Switch back to drawing view" : "Toggle region view";
	this.regionViewButton.setAttribute("aria-label", this.regionViewButton.title);

	if (this.regionViewActive) {
		this.regionViewPreviousTool = this.paint.current_tool;
		this.paint.disableDrawing = true;
		this.paint.changeTool("grab");
		this.renderRegionView();
	} else {
		this.paint.disableDrawing = false;
		if (this.regionViewPreviousTool) {
			this.paint.changeTool(this.regionViewPreviousTool);
		}
		this.regionViewPreviousTool = null;
		this.regionViewElements = [];
		this.regionViewLastKey = null;
		while (this.regionViewOverlay.firstChild) {
			this.regionViewOverlay.removeChild(this.regionViewOverlay.firstChild);
		}
	}
};

DrawTogether.prototype.formatRegionTimestamp = function formatRegionTimestamp (value) {
	if (!value) return "Unknown";
	var date = new Date(value);
	return isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
};

DrawTogether.prototype.formatRegionMinRep = function formatRegionMinRep (value) {
	var parsed = Number(value);
	if (!isFinite(parsed)) return value === null || typeof value === "undefined" ? "Unknown" : String(value);
	if (parsed <= this.MAX_REP_TO_DISPLAY) return parsed + "R+";
	return "Invite only";
};

DrawTogether.prototype.formatRegionModified = function formatRegionModified (region) {
	if (!region || !region.modified) return "Unknown";
	var text = this.formatRegionTimestamp(region.modified);
	if (region.modifiedByName) text += " by " + region.modifiedByName;
	else if (region.modifiedBy) text += " by User #" + region.modifiedBy;
	return text;
};

DrawTogether.prototype.canViewRegionHistory = function canViewRegionHistory (region) {
	if (!region) return false;
	if (this.account && this.account.id && String(region.owner) === String(this.account.id)) return true;
	return typeof this.reputation === "number" && this.reputation >= this.MODERATE_REGION_MIN_REP;
};

DrawTogether.prototype.formatRegionHistoryAction = function formatRegionHistoryAction (entry) {
	var target = entry.targetName || ("User #" + entry.targetUserId);
	switch (entry.action) {
		case "created":
			return "Created region.";
		case "renamed":
			return "Renamed from \"" + (entry.oldValue || "(unnamed)") + "\" to \"" + (entry.newValue || "(unnamed)") + "\".";
		case "min_rep_changed":
			return "Minimum reputation changed from " + this.formatRegionMinRep(entry.oldValue) + " to " + this.formatRegionMinRep(entry.newValue) + ".";
		case "permission_added":
			return "Permission added for " + target + ".";
		case "permission_removed":
			return "Permission removed for " + target + ".";
		case "deleted":
			return "Region deleted.";
		default:
			return "Region updated (" + entry.action + ").";
	}
};

DrawTogether.prototype.createRegionHistoryButton = function createRegionHistoryButton (region, extraClass) {
	var button = document.createElement("button");
	button.type = "button";
	button.className = "region-history-button" + (extraClass ? " " + extraClass : "");
	button.title = "View region modification history";
	button.setAttribute("aria-label", "View region modification history");
	var buttonIcon = button.appendChild(document.createElement("i"));
	buttonIcon.className = "fa fa-history";
	buttonIcon.setAttribute("aria-hidden", "true");
	button.addEventListener("click", function (event) {
		if (event) {
			event.preventDefault();
			event.stopPropagation();
		}
		this.openRegionHistoryWindow(region);
	}.bind(this));
	return button;
};

DrawTogether.prototype.openRegionHistoryWindow = function openRegionHistoryWindow (region) {
	if (!region) return;
	var regionId = region.id || region.regionId;
	if (!regionId) return;

	var historyWindow = this.gui.createWindow({ title: "Region history" });
	historyWindow.classList.add("region-history-window");

	var content = historyWindow.appendChild(document.createElement("div"));
	content.className = "region-history-content";

	var header = content.appendChild(document.createElement("div"));
	header.className = "region-history-header";
	header.textContent = (region.name || ("Region #" + regionId)) + " (#" + regionId + ")";

	var body = content.appendChild(document.createElement("div"));
	body.className = "region-history-list";
	body.textContent = "Loading history...";

	this.account.getRegionHistory(regionId, function (err, data) {
		while (body.firstChild) body.removeChild(body.firstChild);

		if (err || !data || data.error) {
			body.className = "region-history-error";
			body.textContent = err || (data && data.error) || "Could not load region history.";
			return;
		}

		var history = data.history || [];
		if (!history.length) {
			body.className = "region-history-empty";
			body.textContent = "No modification history recorded for this region.";
			return;
		}

		body.className = "region-history-list";
		for (var k = 0; k < history.length; k++) {
			var entry = history[k];
			var row = body.appendChild(document.createElement("div"));
			row.className = "region-history-entry";

			var meta = row.appendChild(document.createElement("div"));
			meta.className = "region-history-meta";
			var actor = entry.actorName || ("User #" + entry.actorId);
			var role = entry.actorId == entry.regionOwner ? "owner" : "moderator";
			meta.textContent = this.formatRegionTimestamp(entry.createdAt) + " \u00b7 " + actor + " (" + role + ")";

			var action = row.appendChild(document.createElement("div"));
			action.className = "region-history-action";
			action.textContent = this.formatRegionHistoryAction(entry);
		}
	}.bind(this));
};

DrawTogether.prototype.renderRegionView = function renderRegionView() {
	while (this.regionViewOverlay.firstChild) {
		this.regionViewOverlay.removeChild(this.regionViewOverlay.firstChild);
	}
	this.regionViewElements = [];
	this.regionViewLastKey = null;

	if (this.protectedRegions.length === 0) {
		var empty = this.regionViewOverlay.appendChild(document.createElement("div"));
		empty.className = "region-view-empty";
		empty.textContent = "No protected regions in this room.";
		return;
	}

	for (var k = 0; k < this.protectedRegions.length; k++) {
		var region = this.protectedRegions[k];
		var box = this.regionViewOverlay.appendChild(document.createElement("div"));
		box.className = "region-view-region";
		var isOwn = this.account && this.account.id && String(region.owner) === String(this.account.id);
		if (isOwn) box.classList.add("own-region");
		box.dataset.regionId = region.id;

		var info = box.appendChild(document.createElement("div"));
		info.className = "region-view-info";

		var title = info.appendChild(document.createElement("div"));
		title.className = "region-view-name";
		title.textContent = region.name ? region.name : ("Region #" + region.id);

		var owner = info.appendChild(document.createElement("div"));
		owner.textContent = "Owner: " + (region.ownerName || ("User #" + region.owner));

		var minRep = info.appendChild(document.createElement("div"));
		var minRepValue = (typeof region.minRepAllowed === "number" && region.minRepAllowed <= this.MAX_REP_TO_DISPLAY)
			? region.minRepAllowed
			: "Invite only";
		minRep.textContent = "Min rep: " + minRepValue;

		var regionWidth = Math.abs(region.maxX - region.minX);
		var regionHeight = Math.abs(region.maxY - region.minY);
		var coords = info.appendChild(document.createElement("div"));
		coords.textContent = "Area: (" + region.minX + ", " + region.minY + ") - (" + region.maxX + ", " + region.maxY + ") \u00b7 Size: " + regionWidth + " \u00d7 " + regionHeight;

		var created = info.appendChild(document.createElement("div"));
		created.textContent = "Created: " + this.formatRegionTimestamp(region.created);

		var modified = info.appendChild(document.createElement("div"));
		modified.textContent = "Modified: " + this.formatRegionModified(region);

		var permissionsCount = info.appendChild(document.createElement("div"));
		permissionsCount.textContent = "Permissions: " + (typeof region.permissionCount === "number" ? region.permissionCount : 0);

		if (this.canViewRegionHistory(region)) {
			info.appendChild(this.createRegionHistoryButton(region));
		}

		this.regionViewElements.push({
			element: box,
			region: region
		});
	}

	this.updateRegionView(true);
};

DrawTogether.prototype.updateRegionView = function updateRegionView(force) {
	if (!this.regionViewActive || !this.regionViewOverlay) return;

	var view = this.paint.public;
	var zoom = view.zoom || 1;
	var leftTopX = view.leftTopX || 0;
	var leftTopY = view.leftTopY || 0;
	var viewWidth = view.canvas ? view.canvas.width : (this.paint.canvasArray[0] ? this.paint.canvasArray[0].width : 0);
	var viewHeight = view.canvas ? view.canvas.height : (this.paint.canvasArray[0] ? this.paint.canvasArray[0].height : 0);
	var key = leftTopX + "|" + leftTopY + "|" + zoom + "|" + viewWidth + "|" + viewHeight;

	if (!force && key === this.regionViewLastKey) return;
	this.regionViewLastKey = key;

	for (var k = 0; k < this.regionViewElements.length; k++) {
		var item = this.regionViewElements[k];
		var region = item.region;
		var left = (region.minX - leftTopX) * zoom;
		var top = (region.minY - leftTopY) * zoom;
		var width = (region.maxX - region.minX) * zoom;
		var height = (region.maxY - region.minY) * zoom;

		if (left + width < 0 || top + height < 0 || left > viewWidth || top > viewHeight) {
			item.element.style.display = "none";
			continue;
		}

		item.element.style.display = "block";
		item.element.style.left = left + "px";
		item.element.style.top = top + "px";
		item.element.style.width = width + "px";
		item.element.style.height = height + "px";
	}
};

DrawTogether.prototype.updateFavoriteDom = function updateFavoriteDom() {
	while (this.favoritesContainer.firstChild)
		this.favoritesContainer.removeChild(this.favoritesContainer.firstChild)

	var addNewFavoriteElementButton = this.favoritesContainer.appendChild(this.createDialogActionButton("Add location", "coords-button fav-add-new-fav"));
	addNewFavoriteElementButton.title = "Add new Favorite"
	addNewFavoriteElementButton.addEventListener("click", function (e) {
		var screenSize = [this.paint.public.canvas.width / this.paint.public.zoom,
		this.paint.public.canvas.height / this.paint.public.zoom];

		var centerX = parseInt(this.paint.public.leftTopX + screenSize[0] / 2);
		var centerY = parseInt(this.paint.public.leftTopY + screenSize[1] / 2);

		this.createFavorite(centerX, centerY, "");

	}.bind(this));
	for (var k = this.favList.length - 1; k >= 0; k--) {
		this.insertOneFavorite(this.favList[k]['x'], this.favList[k]['y'], this.favList[k]['name'], this.favList[k]['owner'], this.favList[k]['isPublic'] == 1);
	}
};

DrawTogether.prototype.setCoordFavorite = function (newX, newY, x, y, name, element) {
	this.account.setCoordFavorite(newX, newY, x, y, name, this.current_room, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Changing coordinate of Favorite");
			return;
		}

		if (result.success) {
			this.updateIndividualFavoriteDom(newX, newY, null, null, element);
			this.getFavorites();
		}
	}.bind(this));
};

DrawTogether.prototype.removeFavorite = function (x, y, name, element) {
	this.account.removeFavorite(x, y, name, this.current_room, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Removing Favorite");
			return;
		}
		if (result.success) {
			element.remove();
			this.getFavorites();
		}
		return;
	}.bind(this));
};
DrawTogether.prototype.setFavoritePublic = function (x, y, name, element, isPublic) {
	this.account.setFavoritePublic(x, y, name, this.current_room, isPublic, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Changing favorite visibility");
			return;
		}

		if (result.success) {
			this.updateFavoritePublicButton(element, isPublic);
			this.getFavorites();
		}
	}.bind(this));
};

DrawTogether.prototype.renameFavorite = function (x, y, name, element) {
	this.account.renameFavorite(x, y, name, this.current_room, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Renaming Favorite");
			return;
		}

		if (result.success) {
			this.updateIndividualFavoriteDom(null, null, name, null, element);
			this.getFavorites();
		}
	}.bind(this));
};

DrawTogether.prototype.getFavorites = function () {
	this.account.getFavorites(this.current_room, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Getting Favorites");
			return;
		}
		if (result) {
			// sort favorites alphabetically
			this.favList = result.sort(function sortMyFavorites(a, b) {
				if (a.name.toUpperCase() < b.name.toUpperCase()) return 1;
				if (a.name.toUpperCase() > b.name.toUpperCase()) return -1;
				return 0;
			});
		}
		else
			this.favList = [];
	}.bind(this));
};

DrawTogether.prototype.getPublicFavorites = function (callback) {
	var room = this.current_room;
	this.account.getPublicFavorites(room, function (err, result) {
		if (room !== this.current_room) return;

		if (err) {
			this.publicFavorites = [];
			this.publicFavoritesError = err;
		} else {
			this.publicFavorites = Array.isArray(result) ? result : [];
			this.publicFavoritesError = null;
		}
		this.publicFavoritesLoaded = true;
		if (this.publicListContainer) {
			this.renderPublicList();
		}
		if (typeof callback === "function") callback();
	}.bind(this));
};

DrawTogether.prototype.renderPublicList = function renderPublicList() {
	if (!this.publicListContainer) return;

	var container = this.publicListContainer;
	while (container.firstChild) container.removeChild(container.firstChild);

	var title = container.appendChild(document.createElement("div"));
	title.className = "public-list-title";
	title.textContent = "Public list - " + (this.current_room || "no room");

	var regionsHeader = container.appendChild(document.createElement("div"));
	regionsHeader.className = "public-list-header";
	regionsHeader.textContent = "Protected regions (" + this.protectedRegions.length + ")";

	if (this.protectedRegions.length === 0) {
		var noRegions = container.appendChild(document.createElement("div"));
		noRegions.className = "public-list-empty";
		noRegions.textContent = "No protected regions in this room.";
	} else {
		var sortedRegions = this.protectedRegions.slice().sort(function (a, b) {
			var aName = (a.name || "").toLowerCase();
			var bName = (b.name || "").toLowerCase();
			if (aName < bName) return -1;
			if (aName > bName) return 1;
			return (a.id || 0) - (b.id || 0);
		});

		for (var k = 0; k < sortedRegions.length; k++) {
			var region = sortedRegions[k];
			var regionRow = container.appendChild(document.createElement("div"));
			regionRow.className = "public-list-entry public-region-entry";
			regionRow.dataset.regionId = region.id;

			var regionButton = regionRow.appendChild(document.createElement("button"));
			regionButton.type = "button";
			regionButton.className = "coords-button public-list-position";
			regionButton.textContent = region.name || ("Region #" + region.id);
			regionButton.title = "(" + region.minX + ", " + region.minY + ") - (" + region.maxX + ", " + region.maxY + ")";
			regionButton.addEventListener("click", function (region) {
				var centerX = (region.minX + region.maxX) / 2;
				var centerY = (region.minY + region.maxY) / 2;
				this.handleGotoAndCenter(centerX, centerY);
			}.bind(this, region));

			regionRow.addEventListener("mouseover", function (region) {
				this.outlineProtectedRegion(region);
			}.bind(this, region));

			var regionMeta = regionRow.appendChild(document.createElement("div"));
			regionMeta.className = "public-list-meta";
			var minRep = (typeof region.minRepAllowed === "number" && region.minRepAllowed <= this.MAX_REP_TO_DISPLAY)
				? region.minRepAllowed + "R+"
				: "Invite only";
			regionMeta.textContent = "Owner: " + (region.ownerName || ("User #" + region.owner)) + " \u00b7 Min rep: " + minRep + " \u00b7 (" + region.minX + ", " + region.minY + ")";

			var regionTimes = regionRow.appendChild(document.createElement("div"));
			regionTimes.className = "public-list-meta";
			regionTimes.textContent = "Created: " + this.formatRegionTimestamp(region.created) + " \u00b7 Modified: " + this.formatRegionModified(region) + " \u00b7 Permissions: " + (typeof region.permissionCount === "number" ? region.permissionCount : 0);

			if (this.canViewRegionHistory(region)) {
				regionRow.appendChild(this.createRegionHistoryButton(region, "public-list-history-button"));
			}
		}
	}

	var favoritesHeader = container.appendChild(document.createElement("div"));
	favoritesHeader.className = "public-list-header";
	if (this.publicFavoritesLoaded) {
		favoritesHeader.textContent = "Public favorites (" + this.publicFavorites.length + ")";
	} else {
		favoritesHeader.textContent = "Public favorites";
	}

	if (!this.publicFavoritesLoaded) {
		var loadingFavorites = container.appendChild(document.createElement("div"));
		loadingFavorites.className = "public-list-empty";
		loadingFavorites.textContent = "Loading public favorites...";
	} else if (this.publicFavoritesError) {
		var favoritesError = container.appendChild(document.createElement("div"));
		favoritesError.className = "public-list-empty";
		favoritesError.textContent = "Could not load public favorites: " + this.publicFavoritesError;
	} else if (this.publicFavorites.length === 0) {
		var noFavorites = container.appendChild(document.createElement("div"));
		noFavorites.className = "public-list-empty";
		noFavorites.textContent = "No public favorites in this room.";
	} else {
		for (var f = 0; f < this.publicFavorites.length; f++) {
			var favorite = this.publicFavorites[f];
			var favoriteRow = container.appendChild(document.createElement("div"));
			favoriteRow.className = "public-list-entry public-favorite-entry";

			var favoriteButton = favoriteRow.appendChild(this.createDialogActionButton(favorite.name || (favorite.x + ", " + favorite.y), "coords-button public-list-position"));
			favoriteButton.title = favorite.x + ", " + favorite.y;
			favoriteButton.addEventListener("click", function (favorite) {
				this.handleGotoAndCenter(favorite.x, favorite.y);
			}.bind(this, favorite));

			var favoriteMeta = favoriteRow.appendChild(document.createElement("div"));
			favoriteMeta.className = "public-list-meta";
			favoriteMeta.textContent = "By: " + (favorite.ownerName || ("User #" + favorite.owner)) + " \u00b7 (" + favorite.x + ", " + favorite.y + ")";
		}
	}
};

DrawTogether.prototype.createFavorite = function (x, y, name) {
	if (!this.account.uKey) {
		this.warnUser("You must login to save or create favorites!");
		return;
	}

	if (!this.memberlevel && this.favList.length >= 5) {
		this.warnUser("Buy premium to create more than 5 favorite locations.");
		return;
	}

	this.account.createFavorite(x, y, name, this.current_room, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Favorite");
			return;
		}

		if (result.success) {
			this.chat.addMessage("Favorite added", result.success);
			this.insertOneFavorite(x, y, name, result.owner, false);
			this.getFavorites();
		}
	}.bind(this));
};

DrawTogether.prototype.whoDrewInThisArea = function (from, to) {
	var minX = Math.min(from[0], to[0]);
	var minY = Math.min(from[1], to[1]);
	var maxX = Math.max(from[0], to[0]);
	var maxY = Math.max(from[1], to[1]);

	var peopleWhoDrewInTheAreaHash = new Object();
	peopleWhoDrewInTheAreaHash.length = 0;
	for (var i = this.paint.publicdrawings.length - 1; i >= 0; i--) {
		var drawing = this.paint.publicdrawings[i];
		var socketid = drawing.id || drawing.socketid;
		var points = Array.isArray(drawing.points) ? drawing.points : null;

		if (peopleWhoDrewInTheAreaHash[socketid]) continue; //already found user in region

		if (!points) {
			if (drawing.type === 'line') {
				if ((drawing.x >= minX
					&& drawing.x <= maxX
					&& drawing.y >= minY
					&& drawing.y <= maxY)
					||
					(drawing.x1 >= minX
						&& drawing.x1 <= maxX
						&& drawing.y1 >= minY
						&& drawing.y1 <= maxY)) {
					var player = this.playerFromId(socketid);
					peopleWhoDrewInTheAreaHash[socketid] = true;
					peopleWhoDrewInTheAreaHash.length++;
					if (player) {
						this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(player));
					}
					else {
						this.network.socket.emit("playerfromsocketid", socketid, function (result) {
							if (result.error) {
								this.warnUser("Error: " + result.error, "Inspect tool");
								return;
							}
							this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(result));
						}.bind(this));
					}
				}
				continue;
			}
			else if (drawing.type === 'text') {
				if ((drawing.x >= minX
					&& drawing.x <= maxX
					&& drawing.y >= minY
					&& drawing.y <= maxY)
					||
					(drawing.x1 >= minX
						&& drawing.x1 <= maxX
						&& drawing.y + drawing.size >= minY
						&& drawing.y + drawing.size <= maxY)) {
					var player = this.playerFromId(socketid);
					peopleWhoDrewInTheAreaHash[socketid] = true;
					peopleWhoDrewInTheAreaHash.length++;
					if (player) {
						this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(player));
					}
					else {
						this.network.socket.emit("playerfromsocketid", socketid, function (result) {
							if (result.error) {
								this.warnUser("Error: " + result.error, "Inspect tool");
								return;
							}
							this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(result));
						}.bind(this));
					}
				}
				continue;
			}
			continue;
		}

		var pointsamt = points.length;

		//var checkEveryX = Math.round(pointsamt / 5);

		for (var k = pointsamt - 1; k >= 0; k--) {//i -= checkEveryX){
			var point = points[k];
			if (!Array.isArray(point) || point.length < 2) continue;
			if (point[0] >= minX
				&& point[0] <= maxX
				&& point[1] >= minY
				&& point[1] <= maxY) {
				var player = this.playerFromId(socketid);
				peopleWhoDrewInTheAreaHash[socketid] = true;
				peopleWhoDrewInTheAreaHash.length++;
				if (player) {
					this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(player));
				}
				else {
					this.network.socket.emit("playerfromsocketid", socketid, function (result) {
						if (result.error) {
							this.chat.addMessage("Inspect tool", "Error: " + result.error);
							return;
						}
						this.chat.addElementAsMessage(this.createPlayerDrewInAreaDom(result));
					}.bind(this));
				}
				break;
			}
		}
	}

	if (peopleWhoDrewInTheAreaHash.length === 0) {
		this.warnUser("No recently drawn lines found in this area.", "Inspect tool");
	}
};

DrawTogether.prototype.createProtectedRegion = function (from, to) {
	if (!this.account.uKey) {
		this.warnUser("You must be logged in to create protected regions.");
		return;
	}
	var regionCount = this.myRegions.length || 0;

	if (!this.memberlevel) {
		if ((this.reputation || 0) < this.REGION_MIN_REP) {

			this.warnUser("You must have at least " + this.REGION_MIN_REP + " rep!");
			return;
		}
		if (typeof this.myRegions !== 'undefined' && typeof this.myRegions.length === 'number') {
			if (this.myRegions.length >= 1) {
				this.warnUser("Having more than one region is premium only!");
				return;
			}
		}
	}

	this.network.socket.emit("createprotectedregion", from, to, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Regions");
			return;
		}

		if (result.success) {
			setTimeout(this.getMyProtectedRegions.bind(this), 2000);
			this.chat.addMessage("Regions", result.success);
		}
	}.bind(this));
};

DrawTogether.prototype.resetProtectedRegions = function () {
	this.permissionWindowVisibilityDom(false);

	this.network.socket.emit("resetprotectedregions", function (err, result) {
		if (err) {
			this.warnUser("Reset Error: " + err, "Regions");
			return;
		}
		this.getMyProtectedRegions();
		this.chat.addMessage("Regions", "Reset your regions");
	}.bind(this));
};

DrawTogether.prototype.removeProtectedRegion = function (regionId, element, override) {
	this.permissionWindowVisibilityDom(false);

	this.network.socket.emit("removeprotectedregion", regionId, override, function (err, result) {
		if (err) {
			this.warnUser("Reset Error: " + err, "Regions");
			return;
		}
		if (element) {
			if ($('.region-container').length <= 1) {
				this.displayRegionTutorial(true);
			}
			element.style.display = "none";
			if (element.parentNode) element.parentNode.removeChild(element);
		}

		setTimeout(this.getMyProtectedRegions.bind(this), 2000);
		this.chat.addMessage("Regions", "Removed the region");
	}.bind(this));
};

DrawTogether.prototype.getMyProtectedRegions = function (callback) {
	if (!this.network.socket) {
		console.log("Network socket was not defined.");
		return;
	}
	this.network.socket.emit("getmyprotectedregions", function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Getting Protected Regions");
		}
		if (result) {
			this.myRegions = result.sort(function sortMyRegionsById(a, b) {
				return b.regionId - a.regionId;
			});
		}
		else
			this.myRegions = [];

		if (typeof callback == "function")
			callback();
		this.updateRegionsDom();
	}.bind(this));
};

DrawTogether.prototype.addUsersToMyProtectedRegion = function (userIdArr, regionId, callback) {
	this.network.socket.emit("adduserstomyprotectedregion", userIdArr, regionId, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Adding users to protected region");
			return;
		}
		setTimeout(function () {
			this.getMyProtectedRegions(callback);
		}.bind(this), 1000);

		this.chat.addMessage("Regions", result.success);
	}.bind(this));
};

DrawTogether.prototype.removeUsersFromMyProtectedRegion = function (userIdArr, regionId, callback) {
	this.network.socket.emit("removeUsersFromMyProtectedRegion", userIdArr, regionId, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Remove users to protected region");
			return;
		}
		setTimeout(function () {
			this.getMyProtectedRegions(callback);
		}.bind(this), 1000);

		this.chat.addMessage("Regions", result.success);
	}.bind(this));
};

DrawTogether.prototype.setNameOfProtectedRegion = function (newName, regionId, curRegContainer) {
	this.network.socket.emit("setnameofprotectedregion", newName, regionId, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Regions");
			return;
		}
		curRegContainer.dataset.name = newName;

		var coordinateButton = curRegContainer.getElementsByClassName("reg-position-button")[0];
		var inputRename = curRegContainer.getElementsByClassName("rename-input")[0];
		inputRename.value = newName;
		coordinateButton.textContent = newName;

		setTimeout(function () {
			this.getMyProtectedRegions();
		}.bind(this), 1000);

		this.chat.addMessage("Regions", result.success);
	}.bind(this));
};

DrawTogether.prototype.setMinimumRepInProtectedRegion = function (repAmount, regionId) {
	this.network.socket.emit("setminimumrepinprotectedregion", repAmount, regionId, function (err, result) {
		if (err) {
			this.warnUser("Error: " + err, "Regions");
			return;
		}
		setTimeout(function () {
			this.getMyProtectedRegions();
		}.bind(this), 1000);

		this.chat.addMessage("Regions", result.success);
	}.bind(this));
};

DrawTogether.prototype.normalizeContestTeammateCandidate = function normalizeContestTeammateCandidate(user) {
	if (!user || user.id === undefined || user.id === null || user.id === "") return null;
	var id = Number(user.id);
	if (!isFinite(id) || id <= 0) return null;
	return {
		id: id,
		last_username: user.last_username || user.name || ("User " + id)
	};
};

DrawTogether.prototype.collectContestTeammateCandidates = function collectContestTeammateCandidates(users, selectedMemberIds, limit, seen) {
	var result = [];
	if (!Array.isArray(users)) return result;
	if (!seen) seen = {};
	if (!limit || limit < 1) limit = 10;
	for (var k = 0; k < users.length && result.length < limit; k++) {
		var candidate = this.normalizeContestTeammateCandidate(users[k]);
		if (!candidate) continue;
		var key = String(candidate.id);
		if (this.account && this.account.id !== undefined && this.account.id !== null &&
			String(this.account.id) === key) continue;
		if (selectedMemberIds && selectedMemberIds[key]) continue;
		if (seen[key]) continue;
		seen[key] = true;
		result.push(candidate);
	}
	return result;
};

DrawTogether.prototype.getContestTeammateGroups = function getContestTeammateGroups(suggestions, selectedMemberIds, maxPerGroup) {
	var seen = {};
	if (this.account && this.account.id !== undefined && this.account.id !== null) {
		seen[String(this.account.id)] = true;
	}
	if (selectedMemberIds) {
		for (var selectedId in selectedMemberIds) {
			if (Object.prototype.hasOwnProperty.call(selectedMemberIds, selectedId) && selectedMemberIds[selectedId]) {
				seen[String(selectedId)] = true;
			}
		}
	}
	var limit = maxPerGroup || 8;
	var roomUsers = [];
	if (Array.isArray(this.playerList)) {
		for (var k = 0; k < this.playerList.length; k++) {
			var player = this.playerList[k];
			if (!player || player.userid === undefined || player.userid === null || player.userid === "") continue;
			roomUsers.push({
				id: player.userid,
				last_username: player.name || player.last_username || ("User " + player.userid)
			});
		}
	}
	var groups = [
		{ key: "room", label: "In this room", users: this.collectContestTeammateCandidates(roomUsers, selectedMemberIds, limit, seen) },
		{ key: "friends", label: "Friends", users: this.collectContestTeammateCandidates(suggestions && suggestions.friends, selectedMemberIds, limit, seen) },
		{ key: "previous", label: "Previous contest teammates", users: this.collectContestTeammateCandidates(suggestions && suggestions.previousTeammates, selectedMemberIds, limit, seen) },
		{ key: "recent", label: "Recently active", users: this.collectContestTeammateCandidates(suggestions && suggestions.recentlyActive, selectedMemberIds, limit, seen) }
	];
	var visibleGroups = [];
	for (var g = 0; g < groups.length; g++) {
		if (groups[g].users.length) visibleGroups.push(groups[g]);
	}
	return visibleGroups;
};

DrawTogether.prototype.enterTheContest = function (from, to) {
	var img = document.createElement("img");
	var imageBase64 = this.paint.exportImage(from, to);
	img.src = imageBase64;
	img.alt = "Exported image";

	ga("send", "event", "openwindow", "enterTheContest");

	var exportwindow = this.gui.createWindow({ title: "Enter the monthly contest" });
	exportwindow.classList.add("contestwindow");

	var content = exportwindow.appendChild(document.createElement("div"));
	content.className = "content";

	var imageContainer = content.appendChild(document.createElement("div"));
	imageContainer.className = "imagecontainer";
	imageContainer.appendChild(img);

	var form = content.appendChild(document.createElement("div"));
	form.classList.add("form");

	var status = form.appendChild(document.createElement("div"));
	status.classList.add("status");

	function setStatus(message, isError) {
		while (status.firstChild) status.removeChild(status.firstChild);
		status.classList.toggle("error", !!isError);
		if (message) status.appendChild(document.createTextNode(message));
	}

	var fields = form.appendChild(document.createElement("div"));
	fields.className = "contest-entry-fields";

	var defaultProfileUrl = function (userId) {
		return window.location.origin + "/profile/" + userId;
	};

	// Team owner is always a member; they only need to provide/confirm their profile URL.
	var ownerSection = fields.appendChild(document.createElement("div"));
	ownerSection.className = "contest-section";
	var ownerTitle = ownerSection.appendChild(document.createElement("h4"));
	ownerTitle.appendChild(document.createTextNode("Team owner (you)"));

	var ownerRow = ownerSection.appendChild(document.createElement("div"));
	ownerRow.className = "contest-member-row";
	var ownerName = ownerRow.appendChild(document.createElement("span"));
	ownerName.className = "contest-member-name";
	ownerName.appendChild(document.createTextNode("You"));

	var ownerSocialInput = ownerRow.appendChild(document.createElement("input"));
	ownerSocialInput.type = "text";
	ownerSocialInput.placeholder = "Anondraw profile url";
	if (this.account.id) ownerSocialInput.value = defaultProfileUrl(this.account.id);

	if (this.account.uKey && this.account.id) {
		this.account.getProfileData(this.account.id, function (err, data) {
			if (!err && data && data.profile && data.profile.last_username) {
				while (ownerName.firstChild) ownerName.removeChild(ownerName.firstChild);
				ownerName.appendChild(document.createTextNode(data.profile.last_username));
			}
		});
	}

	// Registered teammates via contextual suggestions and user search picker.
	var registeredSection = fields.appendChild(document.createElement("div"));
	registeredSection.className = "contest-section";
	var registeredTitle = registeredSection.appendChild(document.createElement("h4"));
	registeredTitle.appendChild(document.createTextNode("Registered teammates"));

	var searchLabel = registeredSection.appendChild(document.createElement("label"));
	searchLabel.className = "contest-user-search-label";
	searchLabel.htmlFor = "contest-user-search-input";
	searchLabel.appendChild(document.createTextNode("Search by username or account ID"));

	var searchInput = registeredSection.appendChild(document.createElement("input"));
	searchInput.type = "text";
	searchInput.id = "contest-user-search-input";
	searchInput.className = "contest-user-search";
	searchInput.placeholder = "Username or account ID (e.g. #123)";
	searchInput.autocomplete = "off";
	searchInput.maxLength = 64;
	searchInput.setAttribute("role", "combobox");
	searchInput.setAttribute("aria-autocomplete", "list");
	searchInput.setAttribute("aria-expanded", "false");
	searchInput.setAttribute("aria-controls", "contest-user-suggestions");
	searchInput.setAttribute("aria-describedby", "contest-user-search-status");

	var searchStatus = registeredSection.appendChild(document.createElement("div"));
	searchStatus.id = "contest-user-search-status";
	searchStatus.className = "contest-user-search-status";
	searchStatus.setAttribute("role", "status");
	searchStatus.setAttribute("aria-live", "polite");

	var suggestions = registeredSection.appendChild(document.createElement("div"));
	suggestions.id = "contest-user-suggestions";
	suggestions.className = "contest-user-suggestions";
	suggestions.setAttribute("role", "listbox");
	suggestions.setAttribute("aria-label", "Teammate suggestions");

	var searchActions = registeredSection.appendChild(document.createElement("div"));
	searchActions.className = "contest-user-search-actions";

	var selectedMembersContainer = registeredSection.appendChild(document.createElement("div"));
	selectedMembersContainer.className = "contest-selected-members";

	var selectedMembers = [];
	var selectedMemberIds = {};
	var searchTimer = null;
	var searchRequestId = 0;
	var searchResults = [];
	var searchHasMore = false;
	var searchOffset = 0;
	var searchLoading = false;
	var searchLoadingMore = false;
	var searchError = "";
	var searchQueryText = "";
	var contextSuggestions = null;
	var contextLoading = false;
	var contextError = false;
	var suggestionButtons = [];
	var activeSuggestionIndex = -1;
	var account = this.account;
	var drawTogether = this;

	function setSearchStatus(message, isError) {
		while (searchStatus.firstChild) searchStatus.removeChild(searchStatus.firstChild);
		searchStatus.classList.toggle("error", !!isError);
		if (message) searchStatus.appendChild(document.createTextNode(message));
	}

	function resetActiveSuggestion() {
		activeSuggestionIndex = -1;
		if (searchInput.removeAttribute) searchInput.removeAttribute("aria-activedescendant");
	}

	function clearSuggestions() {
		suggestionButtons = [];
		resetActiveSuggestion();
		while (suggestions.firstChild) suggestions.removeChild(suggestions.firstChild);
		while (searchActions.firstChild) searchActions.removeChild(searchActions.firstChild);
		searchInput.setAttribute("aria-expanded", "false");
	}

	function setActiveSuggestion(index) {
		activeSuggestionIndex = index;
		for (var k = 0; k < suggestionButtons.length; k++) {
			var selected = k === index;
			suggestionButtons[k].classList.toggle("active", selected);
			suggestionButtons[k].setAttribute("aria-selected", selected ? "true" : "false");
		}
		if (index >= 0 && suggestionButtons[index]) {
			searchInput.setAttribute("aria-activedescendant", suggestionButtons[index].id);
			if (typeof suggestionButtons[index].scrollIntoView === "function") {
				suggestionButtons[index].scrollIntoView({ block: "nearest" });
			}
		} else if (searchInput.removeAttribute) {
			searchInput.removeAttribute("aria-activedescendant");
		}
	}

	function appendSuggestionItem(user, groupLabel) {
		if (groupLabel) {
			var label = suggestions.appendChild(document.createElement("div"));
			label.className = "contest-user-suggestion-group";
			label.setAttribute("role", "presentation");
			label.appendChild(document.createTextNode(groupLabel));
		}
		var item = suggestions.appendChild(document.createElement("button"));
		item.type = "button";
		item.className = "contest-user-suggestion";
		item.id = suggestions.id + "-option-" + suggestionButtons.length;
		item.setAttribute("role", "option");
		item.setAttribute("aria-selected", "false");
		item._contestTeammate = user;

		var name = item.appendChild(document.createElement("span"));
		name.className = "contest-user-suggestion-name";
		name.appendChild(document.createTextNode(user.last_username));

		var idLabel = item.appendChild(document.createElement("span"));
		idLabel.className = "contest-user-suggestion-id";
		idLabel.appendChild(document.createTextNode("#" + user.id));

		item.addEventListener("click", function (selectedUser) {
			chooseSuggestion(selectedUser);
		}.bind(null, user));
		suggestionButtons.push(item);
		searchInput.setAttribute("aria-expanded", "true");
	}

	function getVisibleSearchResults() {
		var seen = {};
		if (account && account.id !== undefined && account.id !== null) seen[String(account.id)] = true;
		for (var selectedId in selectedMemberIds) {
			if (Object.prototype.hasOwnProperty.call(selectedMemberIds, selectedId) && selectedMemberIds[selectedId]) {
				seen[String(selectedId)] = true;
			}
		}
		return drawTogether.collectContestTeammateCandidates(searchResults, selectedMemberIds, 10, seen);
	}

	function renderContextSuggestions() {
		if (searchInput.value.trim()) return;
		clearSuggestions();
		if (contextLoading) {
			setSearchStatus("Loading suggestions...", false);
			return;
		}
		var groups = drawTogether.getContestTeammateGroups(contextSuggestions || {}, selectedMemberIds, 6);
		if (!groups.length) {
			setSearchStatus(
				contextError
					? "Could not load suggestions. Search by username or account ID."
					: "Type a username or account ID (e.g. #123) to find a teammate.",
				contextError
			);
			return;
		}
		setSearchStatus(
			contextError
				? "Could not load all suggestions. Showing available teammates."
				: "Suggested teammates. Type a username or account ID to search all users.",
			contextError
		);
		for (var g = 0; g < groups.length; g++) {
			for (var k = 0; k < groups[g].users.length; k++) {
				appendSuggestionItem(groups[g].users[k], k === 0 ? groups[g].label : null);
			}
		}
	}

	function renderSearchResults() {
		clearSuggestions();
		if (searchLoading) {
			setSearchStatus("Searching users...", false);
			return;
		}
		if (searchError) {
			setSearchStatus(searchError, true);
			return;
		}
		if (!searchQueryText) {
			renderContextSuggestions();
			return;
		}
		var visible = getVisibleSearchResults();
		for (var k = 0; k < visible.length; k++) {
			appendSuggestionItem(visible[k], null);
		}
		if (searchLoadingMore) {
			setSearchStatus("Loading more users...", false);
		} else if (!visible.length) {
			setSearchStatus(
				searchResults.length
					? "All matching users are already selected or unavailable."
					: "No users matched your search.",
				false
			);
		} else {
			setSearchStatus("Select a teammate from the results below.", false);
		}
		if (searchHasMore) {
			var loadMore = searchActions.appendChild(document.createElement("button"));
			loadMore.type = "button";
			loadMore.className = "button-small contest-user-load-more";
			loadMore.disabled = searchLoadingMore;
			loadMore.setAttribute("aria-label", "Load more user search results");
			loadMore.appendChild(document.createTextNode(searchLoadingMore ? "Loading more..." : "Load more"));
			loadMore.addEventListener("click", loadMoreSearchResults);
		}
	}

	function chooseSuggestion(user) {
		addSelectedMember(user);
		clearTimeout(searchTimer);
		searchRequestId++;
		searchInput.value = "";
		searchResults = [];
		searchHasMore = false;
		searchOffset = 0;
		searchLoading = false;
		searchLoadingMore = false;
		searchError = "";
		searchQueryText = "";
		renderContextSuggestions();
		if (typeof searchInput.focus === "function") searchInput.focus();
	}

	function runSearch(query) {
		var requestId = ++searchRequestId;
		searchLoading = true;
		searchLoadingMore = false;
		searchError = "";
		searchQueryText = query;
		searchResults = [];
		searchHasMore = false;
		searchOffset = 0;
		renderSearchResults();
		account.searchUsers(query, function (err, data) {
			if (requestId !== searchRequestId) return;
			searchLoading = false;
			if (err || !data) {
				searchError = err || "Could not search users. Please try again.";
				renderSearchResults();
				return;
			}
			searchResults = Array.isArray(data.users) ? data.users : [];
			searchHasMore = !!data.hasMore;
			searchOffset = searchResults.length;
			renderSearchResults();
		}, { limit: 10, offset: 0 });
	}

	function loadMoreSearchResults() {
		if (!searchHasMore || searchLoading || searchLoadingMore || !searchQueryText) return;
		var query = searchQueryText;
		var offset = searchOffset;
		var requestId = ++searchRequestId;
		searchLoadingMore = true;
		renderSearchResults();
		account.searchUsers(query, function (err, data) {
			if (requestId !== searchRequestId || query !== searchQueryText) return;
			searchLoadingMore = false;
			if (err || !data) {
				searchError = err || "Could not load more users. Please try again.";
				renderSearchResults();
				return;
			}
			var users = Array.isArray(data.users) ? data.users : [];
			for (var k = 0; k < users.length; k++) searchResults.push(users[k]);
			searchOffset += users.length;
			searchHasMore = !!data.hasMore;
			searchError = "";
			renderSearchResults();
		}, { limit: 10, offset: offset });
	}

	function loadContextSuggestions() {
		if (!account || typeof account.getTeammateSuggestions !== "function") {
			contextSuggestions = {};
			contextLoading = false;
			if (!searchInput.value.trim()) renderContextSuggestions();
			return;
		}
		contextLoading = true;
		contextError = false;
		if (!searchInput.value.trim()) renderContextSuggestions();
		account.getTeammateSuggestions(function (err, data) {
			contextLoading = false;
			if (err || !data) {
				contextError = true;
			} else {
				contextSuggestions = data;
				contextError = false;
			}
			if (!searchInput.value.trim()) renderContextSuggestions();
		});
	}

	function renderSelectedMembers() {
		while (selectedMembersContainer.firstChild) selectedMembersContainer.removeChild(selectedMembersContainer.firstChild);

		for (var k = 0; k < selectedMembers.length; k++) {
			var member = selectedMembers[k];
			var row = selectedMembersContainer.appendChild(document.createElement("div"));
			row.className = "contest-member-row";

			var name = row.appendChild(document.createElement("span"));
			name.className = "contest-member-name";
			name.appendChild(document.createTextNode(member.last_username + " (#" + member.userId + ")"));

			var urlInput = row.appendChild(document.createElement("input"));
			urlInput.type = "text";
			urlInput.placeholder = "Anondraw profile url";
			urlInput.value = member.social;
			urlInput.addEventListener("input", function (member, event) {
				member.social = event.target.value;
			}.bind(null, member));

			var remove = row.appendChild(document.createElement("button"));
			remove.type = "button";
			remove.className = "button-small contest-remove-member";
			remove.appendChild(document.createTextNode("Remove"));
			remove.addEventListener("click", function (member) {
				delete selectedMemberIds[member.userId];
				selectedMembers.splice(selectedMembers.indexOf(member), 1);
				renderSelectedMembers();
				if (!searchInput.value.trim()) renderContextSuggestions();
			}.bind(null, member));
		}
	}

	function addSelectedMember(user) {
		var candidate = drawTogether.normalizeContestTeammateCandidate(user);
		if (!candidate) return;
		if (account && account.id !== undefined && account.id !== null && candidate.id === Number(account.id)) return;
		if (selectedMemberIds[candidate.id]) return;
		selectedMemberIds[candidate.id] = true;
		selectedMembers.push({
			userId: candidate.id,
			last_username: candidate.last_username,
			social: defaultProfileUrl(candidate.id)
		});
		renderSelectedMembers();
	}

	searchInput.addEventListener("input", function () {
		clearTimeout(searchTimer);
		var query = searchInput.value.trim();
		var requestId = ++searchRequestId;
		searchLoading = false;
		searchLoadingMore = false;
		searchError = "";
		if (!query) {
			searchQueryText = "";
			searchResults = [];
			searchHasMore = false;
			searchOffset = 0;
			renderContextSuggestions();
			return;
		}
		var isIdQuery = /^#?[0-9]{1,10}$/.test(query);
		if (!isIdQuery && query.length < 2) {
			searchQueryText = "";
			searchResults = [];
			searchHasMore = false;
			clearSuggestions();
			setSearchStatus("Type at least 2 characters or an account ID (e.g. #123).", false);
			return;
		}
		searchQueryText = query;
		searchResults = [];
		searchHasMore = false;
		searchLoading = true;
		clearSuggestions();
		setSearchStatus("Searching users...", false);
		searchTimer = setTimeout(function () {
			if (requestId !== searchRequestId) return;
			runSearch(query);
		}, 250);
	});

	searchInput.addEventListener("keydown", function (event) {
		var key = event.key || event.keyCode;
		if (key === "Escape" || key === 27) {
			clearSuggestions();
			setSearchStatus("", false);
			return;
		}
		if (!suggestionButtons.length) return;
		if (key === "ArrowDown" || key === 40) {
			event.preventDefault();
			setActiveSuggestion(activeSuggestionIndex < suggestionButtons.length - 1 ? activeSuggestionIndex + 1 : 0);
		} else if (key === "ArrowUp" || key === 38) {
			event.preventDefault();
			setActiveSuggestion(activeSuggestionIndex > 0 ? activeSuggestionIndex - 1 : suggestionButtons.length - 1);
		} else if (key === "Enter" || key === 13) {
			event.preventDefault();
			var index = activeSuggestionIndex >= 0 ? activeSuggestionIndex : 0;
			var button = suggestionButtons[index];
			if (button && button._contestTeammate) chooseSuggestion(button._contestTeammate);
		}
	});

	loadContextSuggestions();

	// Optional external guests without Anondraw accounts.
	var externalSection = fields.appendChild(document.createElement("div"));
	externalSection.className = "contest-section";
	var externalTitle = externalSection.appendChild(document.createElement("h4"));
	externalTitle.appendChild(document.createTextNode("External guests (optional)"));

	var externalContainer = externalSection.appendChild(document.createElement("div"));
	externalContainer.className = "contest-external-members";
	var externalRows = [];

	function addExternalRow() {
		var row = externalContainer.appendChild(document.createElement("div"));
		row.className = "contest-member-row";

		var nameInput = row.appendChild(document.createElement("input"));
		nameInput.type = "text";
		nameInput.placeholder = "Guest's name";

		var socialInput = row.appendChild(document.createElement("input"));
		socialInput.type = "text";
		socialInput.placeholder = "Profile/social url (optional)";

		var record = { row: row, nameInput: nameInput, socialInput: socialInput };
		externalRows.push(record);

		var remove = row.appendChild(document.createElement("button"));
		remove.type = "button";
		remove.className = "button-small contest-remove-member";
		remove.appendChild(document.createTextNode("Remove"));
		remove.addEventListener("click", function () {
			var index = externalRows.indexOf(record);
			if (index !== -1) externalRows.splice(index, 1);
			if (record.row.parentNode) record.row.parentNode.removeChild(record.row);
		});
	}

	addExternalRow();

	var addExternalButton = externalSection.appendChild(document.createElement("button"));
	addExternalButton.type = "button";
	addExternalButton.className = "button-small contest-add-external";
	addExternalButton.appendChild(document.createTextNode("+ Add external member"));
	addExternalButton.addEventListener("click", addExternalRow);

	var button = form.appendChild(document.createElement("button"));
	button.type = "button";
	button.classList = "drawtogether-button share-to-feed";
	button.appendChild(document.createTextNode("Enter"));
	var submitting = false;

	button.addEventListener("click", function () {
		if (submitting) return;

		var externalTeam = [];
		for (var k = 0; k < externalRows.length; k++) {
			var guestName = externalRows[k].nameInput.value.trim();
			var guestSocial = externalRows[k].socialInput.value.trim();
			if (!guestName && !guestSocial) continue;
			if (!guestName) {
				setStatus("Each external member needs a display name.", true);
				return;
			}
			externalTeam.push({ name: guestName, social: guestSocial });
		}

		var selectedTeam = [];
		for (var s = 0; s < selectedMembers.length; s++) {
			selectedTeam.push({
				userId: selectedMembers[s].userId,
				social: selectedMembers[s].social.trim()
			});
		}

		submitting = true;
		fields.classList.add("disabled");
		setStatus("", false);

		account.enterContest(imageBase64, {
			ownerSocial: ownerSocialInput.value.trim(),
			members: selectedTeam,
			external: externalTeam
		}, function (err) {
			submitting = false;
			fields.classList.remove("disabled");

			if (err) {
				setStatus(err, true);
				return;
			}

			fields.style.display = "none";
			button.style.display = "none";
			setStatus("Your entry has been registered!", false);
		});
	});

	fields.addEventListener("input", function () {
		if (status.classList.contains("error")) setStatus("", false);
	});
};

DrawTogether.prototype.exportImage = function (from, to) {
	var img = document.createElement("img");
	var imageBase64 = this.paint.exportImage(from, to);
	img.src = imageBase64;
	img.alt = "Exported image";


	ga("send", "event", "openwindow", "exportImageShare");

	var exportwindow = this.gui.createWindow({ title: "Share image to feed" });
	exportwindow.classList.add("exportwindow");

	var content = exportwindow.appendChild(document.createElement("div"));
	content.className = "content";

	var imageContainer = content.appendChild(document.createElement("div"));
	imageContainer.className = "imagecontainer";
	imageContainer.appendChild(img);

	var form = content.appendChild(document.createElement("div"));
	form.classList.add("form");

	var status = form.appendChild(document.createElement("div"));
	status.classList.add("status");

	var textarea = form.appendChild(document.createElement("textarea"));
	textarea.placeholder = "Share your thoughts";

	var button = form.appendChild(document.createElement("button"));
	button.type = "button";
	button.classList = "drawtogether-button share-to-feed";
	button.appendChild(document.createTextNode("Post"));

	button.addEventListener("click", function () {
		form.classList.add("disabled");
		this.account.sharePicture(imageBase64, textarea.value, "story", function (err) {
			form.classList.remove("disabled");
			while (status.firstChild) status.removeChild(status.firstChild);

			if (err) {
				status.appendChild(document.createTextNode(err));
				status.classList.add("error");
				return;
			}

			status.classList.remove("error");
			if (textarea.parentNode) textarea.parentNode.removeChild(textarea);
			if (button.parentNode) button.parentNode.removeChild(button);
			status.appendChild(document.createTextNode("Your image has been posted!"));
		});
	}.bind(this));
};

DrawTogether.prototype.exportImageFromSrc = function (title, src) {
	var img = document.createElement("img");
	img.src = src
	img.alt = "Exported image";

	var exportwindow = this.gui.createWindow({ title: title });
	exportwindow.classList.add("exportwindow");
	exportwindow.appendChild(img);
};

DrawTogether.prototype.loadCaptureLibrary = function loadCaptureLibrary () {
	if (typeof CCapture !== "undefined") return Promise.resolve();
	if (this.captureLoadPromise) return this.captureLoadPromise;
	var version = "";
	if (this.settings && this.settings.buildInfo && this.settings.buildInfo.version) {
		version = this.settings.buildInfo.version;
	} else if (typeof clientBuildInfo !== "undefined" && clientBuildInfo && clientBuildInfo.version) {
		version = clientBuildInfo.version;
	}
	var src = "anondraw-capture.min.js" + (version ? "?v=" + encodeURIComponent(version) : "");
	var container = document.head || document.body || document.documentElement;
	this.captureLoadPromise = new Promise(function (resolve, reject) {
		var script = document.createElement("script");
		script.src = src;
		script.async = true;
		script.onload = function () {
			if (typeof CCapture === "undefined") {
				reject(new Error("Capture bundle loaded without CCapture"));
				return;
			}
			resolve();
		};
		script.onerror = function () {
			if (script.parentNode && typeof script.parentNode.removeChild === "function") script.parentNode.removeChild(script);
			reject(new Error("Failed to load " + src));
		};
		container.appendChild(script);
	}).catch(function (err) {
		this.captureLoadPromise = null;
		throw err;
	}.bind(this));
	return this.captureLoadPromise;
};

DrawTogether.prototype.exportVideoRender = function (fileName, from, to, leftTop, squares, sqwidth, sqheight, gutter, bufferFrames) {
	if (typeof CCapture === "undefined") {
		var exportArgs = arguments;
		this.loadCaptureLibrary().then(function () {
			this.exportVideoRender.apply(this, exportArgs);
		}.bind(this), function (err) {
			if (typeof console !== "undefined" && console.error) console.error("[Anondraw] Could not load video capture library", err);
			this.displayMessage("Video export could not be loaded. Check your connection and try again.");
		}.bind(this));
		return;
	}

	var start = leftTop || [
		Math.min(from[0], to[0]),
		Math.min(from[1], to[1])
	];
	start[0] = Math.floor(start[0]);
	start[1] = Math.floor(start[1]);

	var endY = 0;
	if (leftTop)
		endY = leftTop[1] + sqheight;
	else
		endY = Math.max(from[1], to[1]);

	endY = Math.ceil(endY);

	var exportFuncs = {
		boolean: "getBoolean",
		range: "getRangeValue",
		dropdown: "getDropDownValue"
	};

	var captureSettings = {
		name: fileName,
		workersPath: ''
	};

	for (var k = 0; k < this.defaultVideoExportSettings.length; k++) {
		var funcName = exportFuncs[this.defaultVideoExportSettings[k].type];
		var value = this.videoExportSettings[funcName](this.defaultVideoExportSettings[k].title)
		if (typeof value == "object") value = value.value;
		captureSettings[this.defaultVideoExportSettings[k].title] = value;
	}

	console.log("CaptureSettings:", captureSettings);

	var capturer = new CCapture(captureSettings);
	capturer.start();

	var frames = squares;
	var gutter = gutter || 0;

	var frameWidth = 0;
	if (sqwidth)
		frameWidth = sqwidth
	else
		frameWidth = Math.abs(Math.abs(to[0] - from[0]) - ((frames - 1) * gutter)) / frames;

	frameWidth = Math.floor(frameWidth);

	for (var k = 0; k < frames; k++) {
		var tempFrom = [
			start[0] + frameWidth * k + k * gutter,
			start[1]
		];

		var tempTo = [
			tempFrom[0] + frameWidth,
			endY
		];

		if (captureSettings.verbose) {
			console.log("Capturing frame", k + 1, "of", frames, "Region", tempFrom, tempTo);
		}
		capturer.capture(this.paint.exportImage(tempFrom, tempTo, true));
		if (bufferFrames && !isNaN(bufferFrames[k])) {
			var bufferFramesAmtAtKeyframe = bufferFrames[k];
			for (var m = 0; m < bufferFramesAmtAtKeyframe; m++) {
				capturer.capture(this.paint.exportImage(tempFrom, tempTo, true));
			}
		}
	}

	capturer.stop();
	if (captureSettings.format === "webm")
		capturer.save(); //directly save webm format
	else
		capturer.save(function (blob) {
			var exportwindow = this.gui.createWindow({ title: "Exported animation (right click to save)" });

			var img = document.createElement("img");
			img.src = URL.createObjectURL(blob);
			img.alt = "Exported image";

			exportwindow.classList.add("exportwindow");
			exportwindow.appendChild(img);
		}.bind(this));
};

DrawTogether.prototype.renderMyAnimation = function (myAnimation) {
	this.exportVideoRender(
		myAnimation.name || '',
		null, null,
		myAnimation.leftTop,
		myAnimation.squares,
		myAnimation.sqwidth,
		myAnimation.sqheight,
		myAnimation.gutter,
		myAnimation.bufferFrames);
};

DrawTogether.prototype.exportMyAnimation = function (myAnimation, index) {
	this.exportVideo(
		null, null,
		myAnimation.leftTop,
		myAnimation.squares,
		myAnimation.sqwidth,
		myAnimation.sqheight,
		myAnimation.gutter,
		index);
};

DrawTogether.prototype.exportVideo = function (from, to, leftTop, squares, sqwidth, sqheight, gutter, myAnimationIndex) {
	var exportVideoWindow = this.gui.createWindow({ title: "Export to video region: " + JSON.stringify(from) + JSON.stringify(to) });
	var myAnimation = (typeof myAnimationIndex == "number") ? this.myAnimations[myAnimationIndex] : null;

	var settings = QuickSettings.create(0, 0, "Specific settings");
	var title = "Your title";
	if (myAnimation && myAnimation.name)
		title = myAnimation.name;
	var timeout = null;
	settings.addText("Name", title, function (value) {
		if (myAnimation) {
			myAnimation.name = value;
			if (timeout)
				clearTimeout(timeout)
			timeout = setTimeout(this.updateAnimationManager.bind(this), 2000);
			this.updateAnimationsCookieDelay();
		}
	}.bind(this));
	settings.addRange("Frames", 1, squares || 200, squares || 10, 1);
	settings.addRange("Gutter", 0, 200, gutter || 0, 1);

	if (myAnimation) {
		settings._controls.Frames.container.style.display = "none"
		settings._controls.Gutter.container.style.display = "none"
		var fps = myAnimation.fps;
		this.videoExportSettings._controls.framerate.label.textContent = "framerate: " + fps
		this.videoExportSettings._controls.framerate.control.value = fps;
	}
	exportVideoWindow.appendChild(settings._panel);

	var container = exportVideoWindow.appendChild(document.createElement("div"))
	container.className = "content";

	var renderButton = container.appendChild(document.createElement("button"));
	renderButton.type = "button";
	renderButton.appendChild(document.createTextNode("Render"));
	renderButton.className = "drawtogether-button";
	renderButton.addEventListener("click", function () {
		this.exportVideoRender(settings.getText("Name"), from, to, leftTop, settings.getRangeValue("Frames"), sqwidth, sqheight, settings.getRangeValue("Gutter"), myAnimation ? myAnimation.bufferFrames : undefined);
	}.bind(this));

	var settingsButton = container.appendChild(document.createElement("button"));
	settingsButton.type = "button";
	settingsButton.appendChild(document.createTextNode("General export settings"));
	settingsButton.className = "drawtogether-button";
	settingsButton.addEventListener("click", function () {
		this.videoExportSettings.show();
	}.bind(this));
};

DrawTogether.prototype.createMessage = function createMessage() {
	this.messageDom = this.container.appendChild(document.createElement("div"));
	this.messageDom.className = "drawtogether-general-message";
};

// Returns the inkusage for a pathpoint
// (point1, point2, size) or (point1, undefined, size)
DrawTogether.prototype.inkUsageFromPath = function inkUsageFromPath(point1, point2, size) {
	var length = size + (point2 ? this.utils.distance(point1[0], point1[1], point2[0], point2[1]) : 0);
	return Math.ceil(size * length / 25);
};

DrawTogether.prototype.fillPixelCount = function fillPixelCount(drawing) {
	var rects = drawing && drawing.rects;
	if (!Array.isArray(rects)) return 0;

	var total = 0;
	for (var k = 0; k < rects.length; k++) {
		var rect = rects[k];
		if (!Array.isArray(rect) || rect.length < 4) continue;
		if (typeof rect[2] !== "number" || typeof rect[3] !== "number") continue;
		if (rect[2] > 0 && rect[3] > 0) total += rect[2] * rect[3];
	}
	return total;
};

DrawTogether.prototype.shapeInkUsage = function shapeInkUsage(drawing) {
	if (!drawing || drawing.type !== "shape" || !Array.isArray(drawing.points) || drawing.points.length < 2) return 0;
	var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (var k = 0; k < drawing.points.length; k++) {
		var point = drawing.points[k];
		if (!Array.isArray(point) || point.length < 2 || typeof point[0] !== "number" || typeof point[1] !== "number" ||
			!isFinite(point[0]) || !isFinite(point[1])) return 0;
		minX = Math.min(minX, point[0]);
		minY = Math.min(minY, point[1]);
		maxX = Math.max(maxX, point[0]);
		maxY = Math.max(maxY, point[1]);
	}
	var width = maxX - minX;
	var height = maxY - minY;
	if (!(width > 0) || !(height > 0)) return 0;
	var perimeter = 0;
	var fillArea = width * height;
	if (drawing.shape === "rectangle") {
		perimeter = 2 * (width + height);
	} else if (drawing.shape === "ellipse") {
		var a = width / 2;
		var b = height / 2;
		perimeter = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
		fillArea = Math.PI * a * b;
	} else if (drawing.shape === "polygon") {
		var areaSum = 0;
		for (var p = 0; p < drawing.points.length; p++) {
			var current = drawing.points[p];
			var next = drawing.points[(p + 1) % drawing.points.length];
			areaSum += current[0] * next[1] - next[0] * current[1];
			perimeter += this.utils.distance(current[0], current[1], next[0], next[1]);
		}
		fillArea = Math.abs(areaSum) / 2;
	} else {
		return 0;
	}
	var mode = drawing.mode === "fill" || drawing.mode === "stroke" || drawing.mode === "both" ? drawing.mode : "both";
	var size = typeof drawing.size === "number" && isFinite(drawing.size) && drawing.size > 0 ? drawing.size : 1;
	var total = 0;
	if (mode === "fill" || mode === "both") total += Math.ceil(fillArea);
	if (mode === "stroke" || mode === "both") total += Math.ceil(size * perimeter / 25);
	return Math.max(1, total);
};

DrawTogether.prototype.inkUsageFromDrawing = function inkUsageFromDrawing(drawing) {
	if (drawing && drawing.type === "fill")
		return this.fillPixelCount(drawing);

	if (drawing && drawing.type === "shape")
		return this.shapeInkUsage(drawing);

	if (drawing && drawing.type === "gradient") {
		var gradientBounds = drawing.bounds;
		if (gradientBounds && typeof gradientBounds.width === "number" && typeof gradientBounds.height === "number" &&
			gradientBounds.width > 0 && gradientBounds.height > 0) {
			return Math.ceil(gradientBounds.width * gradientBounds.height / 25);
		}
		return 0;
	}

	if (drawing && drawing.type === "move") {
		var width = drawing.width, height = drawing.height;
		if (typeof width === "number" && typeof height === "number" && width > 0 && height > 0)
			return Math.ceil(width * height);
		return 0;
	}

	if (drawing && drawing.type === "image") {
		var width = drawing.width, height = drawing.height;
		if (typeof width === "number" && typeof height === "number" && width > 0 && height > 0)
			return Math.ceil(width * height);
		return 0;
	}

	if (drawing && (drawing.type === "blend" || drawing.type === "spray")) {
		var dabCount = Array.isArray(drawing.dabs) ? drawing.dabs.length : 0;
		return Math.ceil(drawing.size * drawing.size * dabCount / 25);
	}

	if (drawing && drawing.type === "stamp") {
		var stampSize = Math.max(8, drawing.size * 4);
		return Math.ceil(stampSize * stampSize / 25);
	}

	// If its a brush the ink usage is (size * size)
	// If it is a line the ink usage is (size * length)
	var length = drawing.size;

	if (typeof drawing.x1 == "number")
		length = this.utils.distance(drawing.x, drawing.y, drawing.x1, drawing.y1);

	if (typeof drawing.text == "string")
		length *= drawing.text.length;

	return Math.ceil(drawing.size * length / 25);
};

DrawTogether.prototype.createRoomInformation = function createRoomInformation() {
	var infoContainer = this.container.appendChild(document.createElement("div"));
	infoContainer.className = "drawtogether-info-container";
	this.infoContainer = infoContainer;

	var inkContainer = infoContainer.appendChild(document.createElement("div"));
	inkContainer.className = "drawtogether-ink-container";

	this.inkDom = inkContainer.appendChild(document.createElement("div"));
	this.inkDom.className = "drawtogether-ink";

	this.playerListDom = infoContainer.appendChild(document.createElement("div"));
	this.playerListDom.className = "drawtogether-info-playerlist";
};

DrawTogether.prototype.createGameInformation = function createGameInformation() {
	var gameInfoContainer = this.container.appendChild(document.createElement("div"));
	gameInfoContainer.className = "drawtogether-gameinfo-container";
	this.gameInfoContainer = gameInfoContainer;
};

DrawTogether.prototype.createRegionPermissionsWindow = function createRegionPermissionsWindow(regionIndex) {
	var regionPermissionsWindow = QuickSettings.create(30, 10, "Region Permissions");
	regionPermissionsWindow.hide();

	regionPermissionsWindow.regionIndex = regionIndex;

	this.regionPermissionsWindow = regionPermissionsWindow; //only one.

	var regionPermissionsContainer = document.createElement("div");

	var regionListContainer = regionPermissionsContainer.appendChild(document.createElement("div"));
	regionListContainer.className = "region-list-container";


	var regionListBox1 = regionListContainer.appendChild(document.createElement("select"));
	regionListBox1.className = "region-listbox";
	regionListBox1.multiple = true;

	var clonedPlayerList = JSON.parse(JSON.stringify(this.playerList)); //static playerlist

	for (var i = 0; i < clonedPlayerList.length; i++) {
		var option = document.createElement("option");
		option.label = clonedPlayerList[i].name;
		regionListBox1.add(option);
	};

	var buttonContainers = regionListContainer.appendChild(document.createElement("div"));
	buttonContainers.className = "region-button-container";

	var regionAddButton = buttonContainers.appendChild(document.createElement("button"));
	regionAddButton.type = "button";
	regionAddButton.className = "region-window-permission-button";
	regionAddButton.textContent = "Add to permissions >";
	regionAddButton.addEventListener("click", function (e) {
		var temparr = [];
		for (var i = 0; i < regionListBox1.length; i++) {
			if (regionListBox1.options[i].selected) {
				var loggedIn = typeof clonedPlayerList[i].userid !== 'undefined';

				if (!loggedIn)
					this.warnUser("User " + clonedPlayerList[i].name + " isn't logged in! Can't add permission.", "Regions");

				var alreadyInPermissions = false;

				for (var x = 0; x < this.myRegions[this.regionPermissionsWindow.regionIndex].permissions.length; x++) {
					if (clonedPlayerList[i].userid == this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[x].id)
						alreadyInPermissions = true;
				}

				var thereAreNoPermissionsYet = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions.length === 0;
				var notAddingMyself = clonedPlayerList[i].userid != this.myRegions[this.regionPermissionsWindow.regionIndex].owner;

				var readyToPush = loggedIn && (!alreadyInPermissions || thereAreNoPermissionsYet) && notAddingMyself;
				if (readyToPush) {
					temparr.push(clonedPlayerList[i].userid);
				}
			}
		}
		if (temparr.length > 0) {
			this.addUsersToMyProtectedRegion(temparr, this.myRegions[this.regionPermissionsWindow.regionIndex].regionId, function () {
				//regionlist should be updated
				for (var i = regionListBox2.length - 1; i >= 0; i--)
					regionListBox2.options.remove(i);

				for (var i = 0; i < this.myRegions[this.regionPermissionsWindow.regionIndex].permissions.length; i++) {
					var option = document.createElement("option");
					option.label = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
					option.textContent = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
					regionListBox2.add(option);
				};

			}.bind(this));
		}
		for (var i = regionListBox1.length - 1; i >= 0; i--)
			regionListBox1.options.remove(i);
		clonedPlayerList = JSON.parse(JSON.stringify(this.playerList)); //static playerlist

		for (var i = 0; i < clonedPlayerList.length; i++) {
			var option = document.createElement("option");
			option.label = clonedPlayerList[i].name;
			regionListBox1.add(option);
		};

	}.bind(this));



	var regionListBox2 = regionListContainer.appendChild(document.createElement("select"));
	regionListBox2.className = "region-listbox";
	regionListBox2.multiple = true;



	for (var i = 0; i < this.myRegions[this.regionPermissionsWindow.regionIndex].permissions.length; i++) {
		var option = document.createElement("option");
		option.label = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
		option.textContent = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
		regionListBox2.add(option);
	};

	var regionRemoveButton = regionPermissionsContainer.appendChild(document.createElement("button"));
	regionRemoveButton.type = "button";
	regionRemoveButton.className = "region-window-permission-button";
	regionRemoveButton.textContent = "Remove selected from permissions";

	regionRemoveButton.addEventListener("click", function (e) {
		var temparr = [];
		for (var i = 0; i < regionListBox2.length; i++) {
			if (regionListBox2.options[i].selected) {
				temparr.push(this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].id);
			}
		}
		if (temparr.length > 0) {
			this.removeUsersFromMyProtectedRegion(temparr, this.myRegions[this.regionPermissionsWindow.regionIndex].regionId, function () {
				//regionlist should be updated
				for (var i = regionListBox2.length - 1; i >= 0; i--)
					regionListBox2.options.remove(i);

				var region = this.myRegions[this.regionPermissionsWindow.regionIndex];
				if (!region || !Array.isArray(region.permissions)) return;
				for (var i = 0; i < region.permissions.length; i++) {
					var option = document.createElement("option");
					option.label = region.permissions[i].oldName;
					option.textContent = region.permissions[i].oldName;
					regionListBox2.add(option);
				}
			}.bind(this));
		}
	}.bind(this));

	regionPermissionsWindow.addElement("", regionPermissionsContainer);

	var rep = (this.myRegions[this.regionPermissionsWindow.regionIndex].minRepAllowed <= this.MAX_REP_TO_DISPLAY) ? this.myRegions[this.regionPermissionsWindow.regionIndex].minRepAllowed : this.MAX_REP_TO_DISPLAY;

	regionPermissionsWindow.addRange("Minimum Rep Allowed", 0, this.MAX_REP_TO_DISPLAY, rep, 1, function (value) {
		var region = this.myRegions[this.regionPermissionsWindow.regionIndex];
		if (!region) return;
		var regionId = region.regionId;

		if (regionPermissionsWindow.minRepTimeout)
			clearTimeout(regionPermissionsWindow.minRepTimeout);

		regionPermissionsWindow.minRepTimeout = setTimeout(function () {
			this.setMinimumRepInProtectedRegion(value, regionId);
		}.bind(this), 2000)

	}.bind(this));

	this.addQuickSettingsCloseButton(regionPermissionsWindow, "region permissions");

	regionPermissionsWindow.reload = function () {
		for (var i = regionListBox1.length - 1; i >= 0; i--)
			regionListBox1.options.remove(i);
		for (var i = regionListBox2.length - 1; i >= 0; i--)
			regionListBox2.options.remove(i);

		clonedPlayerList = JSON.parse(JSON.stringify(this.playerList)); //static playerlist

		for (var i = 0; i < clonedPlayerList.length; i++) {
			var option = document.createElement("option");
			option.label = clonedPlayerList[i].name;
			option.textContent = clonedPlayerList[i].name;
			regionListBox1.add(option);
		};

		for (var i = 0; i < this.myRegions[this.regionPermissionsWindow.regionIndex].permissions.length; i++) {
			var option = document.createElement("option");
			option.label = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
			option.textContent = this.myRegions[this.regionPermissionsWindow.regionIndex].permissions[i].oldName;
			regionListBox2.add(option);
		};
		var rep = (this.myRegions[this.regionPermissionsWindow.regionIndex].minRepAllowed <= this.MAX_REP_TO_DISPLAY) ? this.myRegions[this.regionPermissionsWindow.regionIndex].minRepAllowed : this.MAX_REP_TO_DISPLAY;
		regionPermissionsWindow.setRangeValue("Minimum Rep Allowed", rep);
	}.bind(this);

};

DrawTogether.prototype.createSettingsWindow = function createSettingsWindow() {
	if (this.settingsWindow)
		this.settingsWindow.parentNode.removeChild(this.settingsWindow);

	var settingsWindow = this.container.appendChild(document.createElement("div"));
	settingsWindow.className = "drawtogether-window drawtogether-settingswindow";
	this.settingsWindow = settingsWindow;

	var settingsContainer = settingsWindow.appendChild(document.createElement("div"));
	settingsContainer.className = "drawtogether-settingswindow-container";

	for (var k = 0; k < this.defaultUserSettings.length; k++) {
		var userSetting = this.defaultUserSettings[k];
		if (userSetting.title === "Show advanced tools") {
			userSetting = this.utils.copy(userSetting);
			userSetting.callback = function (show) {
				this.setAdvancedToolsEnabled(show);
			}.bind(this);
		}
		if (userSetting.title === "Pro drawing layout") {
			userSetting = this.utils.copy(userSetting);
			userSetting.callback = function (show) {
				this.setProLayoutEnabled(show);
			}.bind(this);
		}
		if (userSetting.title === "Show join/leave messages") {
			userSetting = this.utils.copy(userSetting);
			userSetting.callback = function (show) {
				this.chat.setShowJoinLeaveMessages(show);
			}.bind(this);
		}
		this.userSettings.addControl(userSetting);
	}
	this.chat.setShowJoinLeaveMessages(this.userSettings.getBoolean("Show join/leave messages"));

	this.userSettings.addControl({
		title: "Loaded chunks",
		type: "range",
		value: 100,
		step: 5,
		min: 10,
		max: 2000,
		callback: function (chunks) {
			this.paint.forEachTiledCanvas(function (tiledCanvas) {
				tiledCanvas.settings.maxLoadedChunks = chunks;
			});
		}.bind(this)
	});

	var loadedChunks = this.userSettings.getRangeValue("Loaded chunks");
	this.paint.forEachTiledCanvas(function (tiledCanvas) {
		tiledCanvas.settings.maxLoadedChunks = loadedChunks;
	});

	for (var k = 0; k < this.defaultVideoExportSettings.length; k++) {
		this.videoExportSettings.addControl(this.defaultVideoExportSettings[k]);
	}

	this.soundSettings.addControl({
		title: "Mute chat",
		type: "boolean",
		value: false
	});

	// Preserve preferences saved under the old "beep" name.
	var legacyJoinLeaveKey = "quicksettings-Mute join/leave beep";
	var legacyJoinLeaveSetting = localStorage.getItem(legacyJoinLeaveKey);
	if (legacyJoinLeaveSetting !== null && localStorage.getItem("quicksettings-Mute join/leave chime") === null)
		localStorage.setItem("quicksettings-Mute join/leave chime", legacyJoinLeaveSetting);
	if (legacyJoinLeaveSetting !== null)
		localStorage.removeItem(legacyJoinLeaveKey);

	this.soundSettings.addControl({
		title: "Mute join/leave chime",
		type: "boolean",
		value: false
	});

	this.soundSettings.addControl({
		title: "Mute ban sound",
		type: "boolean",
		value: false
	});

	var storedSoundVolume = localStorage.getItem("chatChimeVolume");
	var legacyStoredSoundVolume = localStorage.getItem("chatBeepVolume");
	if (storedSoundVolume === null && legacyStoredSoundVolume !== null) {
		storedSoundVolume = legacyStoredSoundVolume;
		localStorage.setItem("chatChimeVolume", storedSoundVolume);
	}
	if (legacyStoredSoundVolume !== null)
		localStorage.removeItem("chatBeepVolume");
	var soundVolume = storedSoundVolume === null ? 100 : Math.round(parseFloat(storedSoundVolume) * 100);
	if (!isFinite(soundVolume)) soundVolume = 100;

	this.soundSettings.addControl({
		title: "Sound volume",
		type: "range",
		min: 0,
		max: 100,
		step: 5,
		value: soundVolume,
		callback: function (value) {
			localStorage.setItem("chatChimeVolume", value * 0.01);
		}
	});

	var advancedOptions = QuickSettings.create(30, 10, "Advanced options");
	advancedOptions.hide();
	this.addQuickSettingsCloseButton(advancedOptions, "advanced options");
	this.advancedOptions = advancedOptions;
	this.paint.addEventListener("toggleadvancedoptions", function () {
		advancedOptions.toggleVisibility();
	});

	var rotation = 0;
	var horizontal = false;
	var vertical = false;

	advancedOptions.addInfo("Tip 1:", "Press ESC to undo anything out of this menu.");
	advancedOptions.addInfo("Tip 2:", "Shortcuts can be customized in Settings -> Customize keybindings.");

	advancedOptions.addRange("Rotation", -180, 180, 0, 1, function (value) {
		if (!this.requirePremium("Rotate and mirror the canvas")) {
			var currentRotation = this.paint.rotation;
			if (currentRotation > 180) currentRotation -= 360;
			advancedOptions.setRangeValue("Rotation", currentRotation, false);
			return;
		}
		this.paint.setRotation(value);
	}.bind(this));

	advancedOptions.addBoolean("Flip horizontal", false, function (value) {
		if (!this.requirePremium("Rotate and mirror the canvas")) {
			advancedOptions.setBoolean("Flip horizontal", this.paint.scale[0] === -1, false);
			return;
		}
		this.paint.setHorizontalMirror(value);
	}.bind(this));

	advancedOptions.addBoolean("Flip vertical", false, function (value) {
		if (!this.requirePremium("Rotate and mirror the canvas")) {
			advancedOptions.setBoolean("Flip vertical", this.paint.scale[1] === -1, false);
			return;
		}
		this.paint.setVerticalMirror(value);
	}.bind(this));

	var blurOnZoomCallback = function blurOnZoomCallback(val) {
		this.paint.forEachTiledCanvas(function (tiledCanvas) {
			tiledCanvas.settings.blurOnZoom = val;
			tiledCanvas.relativeZoom(1);
		});
	}.bind(this);

	// addControl persistently remembers last state 
	advancedOptions.addControl({
		type: "boolean",
		title: "Blur on zoom",
		value: false,
		callback: blurOnZoomCallback.bind(this)
	});

	blurOnZoomCallback(this.advancedOptions.getBoolean("Blur on zoom"));

	var zoomLevelCallback = function (val) {
		this.paint.forEachTiledCanvas(function (tiledCanvas) {
			tiledCanvas.settings.zoomLevelToPixelate = val;
			tiledCanvas.relativeZoom(1);
		});
	}.bind(this);

	advancedOptions.addControl({
		type: "range",
		title: "The zoom-in level where it becomes pixelated",
		value: 3,
		step: 1,
		min: 1,
		max: 30,
		callback: zoomLevelCallback.bind(this)
	});

	zoomLevelCallback(this.advancedOptions.getRangeValue("The zoom-in level where it becomes pixelated"));

	advancedOptions.addBoolean("Use block brush", false, function (value) {
		this.paint.setCaptype(value ? 'square' : 'round');
	}.bind(this));

	advancedOptions.addButton("Generate grid", function () {
		this.openGenerateGridWindow();
		advancedOptions.hide();
	}.bind(this));

	advancedOptions.addButton("Toggle auto camera", function () {
		this.toggleFollow()
	}.bind(this));

	this.paint.addEventListener("canvaschange", function (event) {
		var rotation = event.rotation;
		if (event.rotation > 180) rotation = -360 + event.rotation;
		advancedOptions.setRangeValue("Rotation", rotation, false);
		advancedOptions.setBoolean("Flip horizontal", event.scale[0] == -1, false);
		advancedOptions.setBoolean("Flip vertical", event.scale[1] == -1, false);
	});

	settingsContainer.appendChild(this.userSettings._panel);
	this.createDialogCloseButton(this.userSettings._titleBar, "settings", this.closeSettingsWindow.bind(this));

	var soundSettingsButton = settingsContainer.appendChild(document.createElement("button"));
	soundSettingsButton.type = "button";
	soundSettingsButton.appendChild(document.createTextNode("Open sound settings"));
	soundSettingsButton.className = "drawtogether-button";
	soundSettingsButton.addEventListener("click", function () {
		this.closeSettingsWindow();
		this.soundSettings.show();
	}.bind(this));

	var openAdvancedButton = settingsContainer.appendChild(document.createElement("button"));
	openAdvancedButton.type = "button";
	openAdvancedButton.appendChild(document.createTextNode("Open advanced settings"));
	openAdvancedButton.className = "drawtogether-button";
	openAdvancedButton.addEventListener("click", function () {
		this.closeSettingsWindow();
		advancedOptions.show();
	}.bind(this));

	var openKeybindingsButton = settingsContainer.appendChild(document.createElement("button"));
	openKeybindingsButton.type = "button";
	openKeybindingsButton.appendChild(document.createTextNode("Customize keybindings"));
	openKeybindingsButton.className = "drawtogether-button";
	openKeybindingsButton.addEventListener("click", function () {
		this.openKeybindingsWindow();
	}.bind(this));

	var openStatusButton = settingsContainer.appendChild(document.createElement("button"));
	openStatusButton.type = "button";
	openStatusButton.appendChild(document.createTextNode("Open status & about"));
	openStatusButton.className = "drawtogether-button drawtogether-status-open-button";
	openStatusButton.addEventListener("click", function () {
		this.closeSettingsWindow();
		this.openStatusWindow();
	}.bind(this));

	var videoExportSettingsButton = settingsContainer.appendChild(document.createElement("button"));
	videoExportSettingsButton.type = "button";
	videoExportSettingsButton.appendChild(document.createTextNode("Open video export settings"));
	videoExportSettingsButton.className = "drawtogether-button";
	videoExportSettingsButton.addEventListener("click", function () {
		this.closeSettingsWindow();
		this.videoExportSettings.show();
	}.bind(this));

	var chatFilterOptions = QuickSettings.create(30, 10, "Chat filter options");
	chatFilterOptions.hide();
	this.chatFilterOptions = chatFilterOptions;

	var ChatFilterListContainer = document.createElement("div");
	ChatFilterListContainer.className = "chat-filter-list-container";

	//var muteNewPeopleCheckbox = muteNewPeopleLabel.appendChild(document.createElement("input"));
	//muteNewPeopleCheckbox.type = "checkbox";

	var chatFilterByWordsHeader = document.createElement("H3");
	chatFilterByWordsHeader.appendChild(document.createTextNode("Filter by Words/Phrases options:"));
	ChatFilterListContainer.appendChild(chatFilterByWordsHeader);

	var chatFilterByWordsTableWrapper = ChatFilterListContainer.appendChild(document.createElement("div"));
	chatFilterByWordsTableWrapper.className = "chat-filter-wrapper";

	var chatFilterByWordsTable = chatFilterByWordsTableWrapper.appendChild(document.createElement("table"));
	chatFilterByWordsTable.className = "chat-filter-table";

	var chatFilterByWordsHeaderRow = chatFilterByWordsTable.appendChild(document.createElement("tr"));

	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Word/Phrase")).parentNode);
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Loose Match")).parentNode);//loosematch
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Visibility")).parentNode);
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("🔊")).parentNode);
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Global notification")).parentNode);
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Override Mute Chat")).parentNode);
	chatFilterByWordsHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Delete")).parentNode);

	var chatFilterByWordsAddRow = chatFilterByWordsTable.appendChild(document.createElement("tr"));
	var chatFilterByWordsAddRowData = chatFilterByWordsAddRow.appendChild(document.createElement("td"));
	chatFilterByWordsAddRowData.colSpan = "7";

	var chatFilterByWordsAddRowButton = chatFilterByWordsAddRowData.appendChild(document.createElement("button"));
	chatFilterByWordsAddRowButton.appendChild(document.createTextNode("V Add Word/Phrase Row V"));
	chatFilterByWordsAddRowButton.className = "chat-filter-add-word";

	var addEmptyObjectToEnd = true;
	var chatFilterByWordsArr = this.getFilterByWordsArr();

	for (var k = 0; k < chatFilterByWordsArr.length; k++) {
		var newWordRow = chatFilterByWordsTable.insertBefore(document.createElement("tr"), chatFilterByWordsAddRow);
		this.createFilterByWordRow(
			newWordRow,
			k,
			chatFilterByWordsArr[k].inputText,
			chatFilterByWordsArr[k].looseMatch,
			chatFilterByWordsArr[k].visibility,
			chatFilterByWordsArr[k].mute,
			chatFilterByWordsArr[k].globalNotification,
			chatFilterByWordsArr[k].overrideMute
		);
	}

	chatFilterByWordsAddRowButton.addEventListener("click", function (e) {
		var newWordRow = chatFilterByWordsTable.insertBefore(document.createElement("tr"), chatFilterByWordsAddRow);

		var addEmptyObjectToEnd = true;
		var chatFilterByWordsArr = this.getFilterByWordsArr(addEmptyObjectToEnd);

		var index = chatFilterByWordsArr.length - 1;

		this.createFilterByWordRow(
			newWordRow,
			index,
			chatFilterByWordsArr[index].inputText,
			chatFilterByWordsArr[index].looseMatch,
			chatFilterByWordsArr[index].visibility,
			chatFilterByWordsArr[index].mute,
			chatFilterByWordsArr[index].globalNotification,
			chatFilterByWordsArr[index].overrideMute
		);

		localStorage.setItem("chatFilterByWordsArr", JSON.stringify(chatFilterByWordsArr));
	}.bind(this));

	var chatFilterByPlayerHeader = document.createElement("H3");
	chatFilterByPlayerHeader.appendChild(document.createTextNode("Player filter options:"));
	ChatFilterListContainer.appendChild(chatFilterByPlayerHeader);

	var chatFilterByPlayerTableWrapper = ChatFilterListContainer.appendChild(document.createElement("div"));
	chatFilterByPlayerTableWrapper.className = "chat-filter-wrapper";

	var chatFilterByPlayerTable = chatFilterByPlayerTableWrapper.appendChild(document.createElement("table"));
	chatFilterByPlayerTable.className = "chat-filter-table chat-filter-player-table";

	var chatFilterByPlayerHeaderRow = chatFilterByPlayerTable.appendChild(document.createElement("tr"));

	chatFilterByPlayerHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Name")).parentNode);
	chatFilterByPlayerHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Visibility")).parentNode);
	chatFilterByPlayerHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("🔊")).parentNode);
	chatFilterByPlayerHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Global notification")).parentNode);
	chatFilterByPlayerHeaderRow.appendChild(document.createElement("th").appendChild(document.createTextNode("Override Mute Chat")).parentNode);

	chatFilterOptions.addElement("", ChatFilterListContainer);

	chatFilterOptions.reload = function chatFilterOptionsReload() { //naming just for stack trace
		while (chatFilterByPlayerTable.children.length > 1) {
			chatFilterByPlayerTable.removeChild(chatFilterByPlayerTable.children[1]);
		}

		clonedPlayerList = JSON.parse(JSON.stringify(this.playerList)); //static playerlist

		var chatFilterByPlayerArr = this.getFilterByPlayerArr(clonedPlayerList);

		for (var i = 0; i < clonedPlayerList.length; i++) {
			var userid = clonedPlayerList[i].userid;
			var nameInput = clonedPlayerList[i].name;
			var visibility = 100;
			var mute = false;
			var globalNotification = false;
			var overrideMute = false;
			var socketid = clonedPlayerList[i].id;

			for (var k = chatFilterByPlayerArr.length - 1; k >= 0; k--) {
				var savedFilter = chatFilterByPlayerArr[k];
				if (!savedFilter) continue;
				var samePlayer = (clonedPlayerList[i].userid !== undefined && clonedPlayerList[i].userid !== null)
					? (savedFilter.userid !== undefined && savedFilter.userid !== null && savedFilter.userid == clonedPlayerList[i].userid)
					: (!!savedFilter.socketid && savedFilter.socketid == clonedPlayerList[i].id);
				if (samePlayer) { // found
					nameInput += "(" + savedFilter.name + ")";
					visibility = savedFilter.visibility;
					mute = savedFilter.mute;
					globalNotification = savedFilter.globalNotification;
					overrideMute = savedFilter.overrideMute;
					chatFilterByPlayerArr.splice(k, 1); //remove from array
				}
			}
			var row = chatFilterByPlayerTable.appendChild(document.createElement("tr"));

			this.createFilterByPlayerRow(
				row,
				userid,
				nameInput,
				visibility,
				mute,
				globalNotification,
				overrideMute,
				socketid
			);
		}

		for (var v = 0; v < chatFilterByPlayerArr.length; v++) {
			var userid = chatFilterByPlayerArr[v].userid;
			var nameInput = chatFilterByPlayerArr[v].name;
			var visibility = chatFilterByPlayerArr[v].visibility;
			var mute = chatFilterByPlayerArr[v].mute;
			var globalNotification = chatFilterByPlayerArr[v].globalNotification;
			var overrideMute = chatFilterByPlayerArr[v].overrideMute;

			var row = chatFilterByPlayerTable.appendChild(document.createElement("tr"));
			this.createFilterByPlayerRow(
				row,
				userid,
				nameInput,
				visibility,
				mute,
				globalNotification,
				overrideMute,
				chatFilterByPlayerArr[v].socketid
			);
		}
	}.bind(this);

	this.addQuickSettingsCloseButton(chatFilterOptions, "chat filter options", function () {
		chatFilterOptions.hide();
		if (typeof chatFilterOptions.reload === "function") chatFilterOptions.reload();
	});

	//Button itself----------------------------------------
	var openChatFilterButton = settingsContainer.appendChild(document.createElement("button"));
	openChatFilterButton.type = "button";
	openChatFilterButton.appendChild(document.createTextNode("Open chat filter options"));
	openChatFilterButton.className = "drawtogether-button";

	openChatFilterButton.addEventListener("click", function () {
		this.closeSettingsWindow();
		chatFilterOptions.reload();
		chatFilterOptions.show();
	}.bind(this));
};

DrawTogether.prototype.getFilterByPlayerArr = function getFilterByPlayerArr(playerlist) {
	var chatFilterByPlayerArrStringified = localStorage.getItem("chatFilterByPlayerArr");
	var chatFilterByPlayerArr = null;
	try {
		chatFilterByPlayerArr = chatFilterByPlayerArrStringified ? JSON.parse(chatFilterByPlayerArrStringified) : null;
	} catch (e) {
		chatFilterByPlayerArr = null;
	}
	var changed = false;

	if (!Array.isArray(chatFilterByPlayerArr)) {
		chatFilterByPlayerArr = [];
		changed = true;
	} else {
		var validFilters = [];
		for (var f = 0; f < chatFilterByPlayerArr.length; f++) {
			if (chatFilterByPlayerArr[f] && typeof chatFilterByPlayerArr[f] === "object" && !Array.isArray(chatFilterByPlayerArr[f])) {
				validFilters.push(chatFilterByPlayerArr[f]);
			} else {
				changed = true;
			}
		}
		chatFilterByPlayerArr = validFilters;
	}
	if (playerlist) {
		for (var i = chatFilterByPlayerArr.length - 1; i >= 0; i--) {
			if (!chatFilterByPlayerArr[i].userid) {
				var found = false;
				for (var k = 0; k < playerlist.length; k++) {
					if (chatFilterByPlayerArr[i].socketid == playerlist[k].id)
						found = true;
				}
				if (!found) {
					chatFilterByPlayerArr.splice(i, 1);
					changed = true;
				}
			}
		}
	}
	if (changed)
		localStorage.setItem("chatFilterByPlayerArr", JSON.stringify(chatFilterByPlayerArr));
	return chatFilterByPlayerArr;
};

DrawTogether.prototype.searchForPlayerInFilterArr = function searchForPlayerInFilterArr(arr, userid, socketid) {
	for (var i = 0; i < arr.length; i++) {
		if (!arr[i]) continue;
		if (socketid && arr[i].socketid == socketid)
			return i;
		if (userid !== undefined && userid !== null && arr[i].userid !== undefined && arr[i].userid !== null && arr[i].userid == userid)
			return i
	}
	return -1;
}

DrawTogether.prototype.getFilterByWordsArr = function getFilterByWordsArr(addEmptyObjectToEnd) {
	var chatFilterByWordsArrStringified = localStorage.getItem("chatFilterByWordsArr");
	var chatFilterByWordsArr = [];

	try {
		chatFilterByWordsArr = chatFilterByWordsArrStringified ? JSON.parse(chatFilterByWordsArrStringified) : [];
	} catch (e) {
		chatFilterByWordsArr = [];
	}
	if (!Array.isArray(chatFilterByWordsArr)) {
		chatFilterByWordsArr = [];
		addEmptyObjectToEnd = true;
	} else {
		var validWordFilters = [];
		for (var w = 0; w < chatFilterByWordsArr.length; w++) {
			var wordFilter = chatFilterByWordsArr[w];
			if (!wordFilter || typeof wordFilter !== "object" || Array.isArray(wordFilter)) continue;
			validWordFilters.push({
				inputText: typeof wordFilter.inputText === "string" ? wordFilter.inputText : "",
				looseMatch: !!wordFilter.looseMatch,
				visibility: (typeof wordFilter.visibility === "number" || typeof wordFilter.visibility === "string") ? wordFilter.visibility : 100,
				mute: !!wordFilter.mute,
				globalNotification: !!wordFilter.globalNotification,
				overrideMute: !!wordFilter.overrideMute
			});
		}
		if (validWordFilters.length !== chatFilterByWordsArr.length) addEmptyObjectToEnd = true;
		chatFilterByWordsArr = validWordFilters;
	}
	if (!chatFilterByWordsArr.length) addEmptyObjectToEnd = true;

	if (addEmptyObjectToEnd) {
		chatFilterByWordsArr.push({
			inputText: "",
			looseMatch: true,
			visibility: 100,
			mute: false,
			globalNotification: false,
			overrideMute: false
		});

		localStorage.setItem("chatFilterByWordsArr", JSON.stringify(chatFilterByWordsArr)); // resanitize array
	}

	return chatFilterByWordsArr;
};

DrawTogether.prototype.createFilterByPlayerRow = function createFilterByPlayerRow(newPlayerRow, userid, name, visibility, mute, globalNotification, overrideMute, socketid) {
	newPlayerRow.dataset.userid = userid;
	if (socketid)
		newPlayerRow.dataset.socketid = socketid;

	var nameRowData1 = newPlayerRow.appendChild(document.createElement("td"));
	var nameLabel = nameRowData1.appendChild(document.createElement("label"));
	var nameText = nameLabel.appendChild(document.createTextNode(name));

	var visibilityRowData2 = newPlayerRow.appendChild(document.createElement("td"));
	var visibilitySlider = visibilityRowData2.appendChild(document.createElement("input"));
	visibilitySlider.type = "range";
	visibilitySlider.className = "chat-filter-visibility";
	visibilitySlider.value = visibility != null ? visibility : 100;
	visibilitySlider.addEventListener("change", function (e) {
		var chatFilterByPlayerArr = this.getFilterByPlayerArr();
		var indexOfPlayer = this.searchForPlayerInFilterArr(chatFilterByPlayerArr, userid, socketid)
		if (indexOfPlayer == -1) {
			//create and push player object
			var playerObject = {
				userid: userid,
				name: name,
				visibility: visibility,
				mute: mute,
				globalNotification: globalNotification,
				overrideMute: overrideMute,
				socketid: socketid
			}
			playerObject.visibility = visibilitySlider.value;

			chatFilterByPlayerArr.push(playerObject);
		}
		else
			chatFilterByPlayerArr[indexOfPlayer].visibility = visibilitySlider.value;

		localStorage.setItem("chatFilterByPlayerArr", JSON.stringify(chatFilterByPlayerArr));
	}.bind(this));

	var muteRowData4 = newPlayerRow.appendChild(document.createElement("td"));
	var muteCheckbox = muteRowData4.appendChild(document.createElement("input"));
	muteCheckbox.type = "checkbox";
	muteCheckbox.className = "chat-filter-mute";
	muteCheckbox.checked = !mute;
	muteCheckbox.addEventListener("change", function (e) {
		var chatFilterByPlayerArr = this.getFilterByPlayerArr();
		var indexOfPlayer = this.searchForPlayerInFilterArr(chatFilterByPlayerArr, userid, socketid)
		if (indexOfPlayer == -1) {
			//create and push player object
			var playerObject = {
				userid: userid,
				name: name,
				visibility: visibility,
				mute: mute,
				globalNotification: globalNotification,
				overrideMute: overrideMute,
				socketid: socketid
			}
			playerObject.mute = !muteCheckbox.checked;

			chatFilterByPlayerArr.push(playerObject);
		}
		else
			chatFilterByPlayerArr[indexOfPlayer].mute = !muteCheckbox.checked;

		localStorage.setItem("chatFilterByPlayerArr", JSON.stringify(chatFilterByPlayerArr));
	}.bind(this));

	var globalNotificationRowData5 = newPlayerRow.appendChild(document.createElement("td"));
	var globalNotificationCheckbox = globalNotificationRowData5.appendChild(document.createElement("input"));
	globalNotificationCheckbox.type = "checkbox";
	globalNotificationCheckbox.className = "chat-filter-globalNotification";
	globalNotificationCheckbox.checked = globalNotification;
	globalNotificationCheckbox.addEventListener("change", function (e) {
		var chatFilterByPlayerArr = this.getFilterByPlayerArr();
		var indexOfPlayer = this.searchForPlayerInFilterArr(chatFilterByPlayerArr, userid, socketid)
		if (indexOfPlayer == -1) {
			//create and push player object
			var playerObject = {
				userid: userid,
				name: name,
				visibility: visibility,
				mute: mute,
				globalNotification: globalNotification,
				overrideMute: overrideMute,
				socketid: socketid
			}
			playerObject.globalNotification = globalNotificationCheckbox.checked;

			chatFilterByPlayerArr.push(playerObject);
		}
		else
			chatFilterByPlayerArr[indexOfPlayer].globalNotification = globalNotificationCheckbox.checked;

		localStorage.setItem("chatFilterByPlayerArr", JSON.stringify(chatFilterByPlayerArr));
		if (typeof Notification !== "undefined" && Notification.permission !== "granted")
			Notification.requestPermission();
	}.bind(this));

	var overrideMuteRowData6 = newPlayerRow.appendChild(document.createElement("td"));
	var overrideMuteChatCheckbox = overrideMuteRowData6.appendChild(document.createElement("input"));
	overrideMuteChatCheckbox.type = "checkbox";
	overrideMuteChatCheckbox.className = "chat-filter-overrideMute";
	overrideMuteChatCheckbox.checked = overrideMute;
	overrideMuteChatCheckbox.addEventListener("change", function (e) {
		var chatFilterByPlayerArr = this.getFilterByPlayerArr();
		var indexOfPlayer = this.searchForPlayerInFilterArr(chatFilterByPlayerArr, userid, socketid)
		if (indexOfPlayer == -1) {
			//create and push player object
			var playerObject = {
				userid: userid,
				name: name,
				visibility: visibility,
				mute: mute,
				globalNotification: globalNotification,
				overrideMute: overrideMute,
				socketid: socketid
			}
			playerObject.overrideMute = overrideMuteChatCheckbox.checked;

			chatFilterByPlayerArr.push(playerObject);
		}
		else
			chatFilterByPlayerArr[indexOfPlayer].overrideMute = overrideMuteChatCheckbox.checked;

		localStorage.setItem("chatFilterByPlayerArr", JSON.stringify(chatFilterByPlayerArr));
	}.bind(this));
};

DrawTogether.prototype.createFilterByWordRow = function createFilterByWordRow(newWordRow, index, inputText, looseMatch, visibility, mute, globalNotification, overrideMute) {
	newWordRow.dataset.index = index;

	function updateRowField(drawTogether, field, value) {
		var rowIndex = parseInt(newWordRow.dataset.index, 10);
		if (isNaN(rowIndex) || rowIndex < 0) return;
		var chatFilterByWordsArr = drawTogether.getFilterByWordsArr();
		if (!chatFilterByWordsArr[rowIndex]) return;
		chatFilterByWordsArr[rowIndex][field] = value;
		localStorage.setItem("chatFilterByWordsArr", JSON.stringify(chatFilterByWordsArr));
	}

	var newWordRowData1 = newWordRow.appendChild(document.createElement("td"));
	var newWordInputText = newWordRowData1.appendChild(document.createElement("input"));
	newWordInputText.type = "text";
	newWordInputText.className = "chat-filter-word-input";
	newWordInputText.value = inputText || "";
	newWordInputText.placeholder = "Enter at least one character";
	newWordInputText.addEventListener("change", function (e) {
		updateRowField(this, "inputText", newWordInputText.value);
	}.bind(this));

	var newWordRowData2 = newWordRow.appendChild(document.createElement("td"));
	var looseMatchCheckbox = newWordRowData2.appendChild(document.createElement("input"));
	looseMatchCheckbox.type = "checkbox";
	looseMatchCheckbox.className = "chat-filter-looseMatch";
	looseMatchCheckbox.checked = looseMatch;
	looseMatchCheckbox.addEventListener("change", function (e) {
		updateRowField(this, "looseMatch", looseMatchCheckbox.checked);
	}.bind(this));


	var newWordRowData3 = newWordRow.appendChild(document.createElement("td"));
	var newWordVisibilitySlider = newWordRowData3.appendChild(document.createElement("input"));
	newWordVisibilitySlider.type = "range";
	newWordVisibilitySlider.className = "chat-filter-visibility";
	newWordVisibilitySlider.value = visibility != null ? visibility : 100;
	newWordVisibilitySlider.addEventListener("change", function (e) {
		updateRowField(this, "visibility", newWordVisibilitySlider.value);
	}.bind(this));

	var newWordRowData4 = newWordRow.appendChild(document.createElement("td"));
	var muteCheckbox = newWordRowData4.appendChild(document.createElement("input"));
	muteCheckbox.type = "checkbox";
	muteCheckbox.className = "chat-filter-mute";
	muteCheckbox.checked = !mute;
	muteCheckbox.addEventListener("change", function (e) {
		updateRowField(this, "mute", !muteCheckbox.checked);
	}.bind(this));

	var newWordRowData5 = newWordRow.appendChild(document.createElement("td"));
	var globalNotificationCheckbox = newWordRowData5.appendChild(document.createElement("input"));
	globalNotificationCheckbox.type = "checkbox";
	globalNotificationCheckbox.className = "chat-filter-globalNotification";
	globalNotificationCheckbox.checked = globalNotification;
	globalNotificationCheckbox.addEventListener("change", function (e) {
		updateRowField(this, "globalNotification", globalNotificationCheckbox.checked);

		if (typeof Notification !== "undefined" && Notification.permission !== "granted")
			Notification.requestPermission();
	}.bind(this));

	var newWordRowData6 = newWordRow.appendChild(document.createElement("td"));
	var overrideMuteChatCheckbox = newWordRowData6.appendChild(document.createElement("input"));
	overrideMuteChatCheckbox.type = "checkbox";
	overrideMuteChatCheckbox.className = "chat-filter-overrideMute";
	overrideMuteChatCheckbox.checked = overrideMute;
	overrideMuteChatCheckbox.addEventListener("change", function (e) {
		updateRowField(this, "overrideMute", overrideMuteChatCheckbox.checked);
	}.bind(this));

	var newWordRowData7 = newWordRow.appendChild(document.createElement("td"));
	var removeRowButton = newWordRowData7.appendChild(document.createElement("button"));
	removeRowButton.appendChild(document.createTextNode("X"));
	removeRowButton.className = "chat-filter-removeRow";
	removeRowButton.addEventListener("click", function (e) {
		var rowIndex = parseInt(newWordRow.dataset.index, 10);
		var chatFilterByWordsArr = this.getFilterByWordsArr();
		if (!isNaN(rowIndex) && rowIndex >= 0 && rowIndex < chatFilterByWordsArr.length) {
			chatFilterByWordsArr.splice(rowIndex, 1);
		}
		if (chatFilterByWordsArr.length < 1) {
			chatFilterByWordsArr.push({
				inputText: "",
				looseMatch: true,
				visibility: 100,
				mute: false,
				globalNotification: false,
				overrideMute: false
			});
		}
		localStorage.setItem("chatFilterByWordsArr", JSON.stringify(chatFilterByWordsArr));
		var table = newWordRow.parentNode;
		if (table) {
			table.removeChild(newWordRow);
			var remainingRows = table.querySelectorAll("tr[data-index]");
			for (var r = 0; r < remainingRows.length; r++) {
				remainingRows[r].dataset.index = r;
			}
		}
	}.bind(this));
};

DrawTogether.prototype.createAccountWindow = function createAccountWindow() {
	if (this.accWindow) {
		this.accWindow.parentNode.removeChild(this.accWindow);
	}
	this.rememberInput = null;

	var accWindow = this.container.appendChild(document.createElement("div"));
	accWindow.className = "drawtogether-window drawtogether-accountwindow";
	this.accWindow = accWindow;

	this.account.checkLogin(function (err, loggedIn) {
		var formContainer = accWindow.appendChild(document.createElement("div"));
		formContainer.className = "drawtogether-account-formcontainer";
		this.createDialogCloseButton(formContainer, "account window", this.closeAccountWindow.bind(this));

		var dialogHeading = formContainer.appendChild(document.createElement("h2"));
		dialogHeading.className = "drawtogether-dialog-heading";
		dialogHeading.textContent = loggedIn ? "Account" : "Sign in";

		this.loginMessage = formContainer.appendChild(document.createElement("div"));
		this.loginMessage.className = "drawtogether-login-message";

		if (this.account.mail) this.accountSuccess("Logged in as " + this.account.mail);
		if (err) this.accountError("Error getting session state: " + err);

		if (!loggedIn) {
			var emailInput = formContainer.appendChild(document.createElement("input"));
			emailInput.type = "email";
			emailInput.placeholder = "email@example.com";
			this.emailInput = emailInput;

			var passInput = formContainer.appendChild(document.createElement("input"));
			passInput.type = "password";
			passInput.placeholder = "*********";
			this.passInput = passInput;

			var rememberRow = formContainer.appendChild(document.createElement("label"));
			rememberRow.className = "drawtogether-remember-row";
			var rememberInput = rememberRow.appendChild(document.createElement("input"));
			rememberInput.type = "checkbox";
			rememberInput.id = "account-remember-me";
			rememberInput.checked = true;
			this.rememberInput = rememberInput;
			rememberRow.appendChild(document.createTextNode(" Remember me for 30 days"));

			this.emailInput.addEventListener("keydown", function (event) {
				if (event.keyCode == 13) this.formLogin();
			}.bind(this));
			this.passInput.addEventListener("keydown", function (event) {
				if (event.keyCode == 13) this.formLogin();
			}.bind(this));

			var loginButton = formContainer.appendChild(this.createDialogActionButton("Login", "drawtogether-button drawtogether-login-button"));
			loginButton.addEventListener("click", this.formLogin.bind(this));

			var registerButton = formContainer.appendChild(this.createDialogActionButton("Register", "drawtogether-button drawtogether-register-button"));
			registerButton.addEventListener("click", this.formRegister.bind(this));
		} else {
			var resetButton = formContainer.appendChild(this.createDialogActionButton("Reset protected regions", "drawtogether-button"));
			resetButton.addEventListener("click", function () {
				this.resetProtectedRegions();
			}.bind(this));

			var referralButton = formContainer.appendChild(this.createDialogActionButton("Referral", "drawtogether-button"));
			referralButton.addEventListener("click", function () {
				this.closeAccountWindow();
				this.openReferralWindow();
			}.bind(this));

			var premiumButton = formContainer.appendChild(this.createDialogActionButton("Premium", "drawtogether-button"));
			premiumButton.addEventListener("click", function () {
				this.closeAccountWindow();
				this.openPremiumBuyWindow();
			}.bind(this));

			var customEmoteButton = formContainer.appendChild(this.createDialogActionButton("Custom emote", "drawtogether-button"));
			customEmoteButton.addEventListener("click", function () {
				this.closeAccountWindow();
				this.openCustomEmoteWindow();
			}.bind(this));

			var discordLinkContainer = formContainer.appendChild(document.createElement("div"));
			discordLinkContainer.className = "drawtogether-account-discord";
			this.discordLinkContainer = discordLinkContainer;
			this.renderAccountDiscordLink();

			if (this.account.isAdmin()) {
				var reviewEmotesButton = formContainer.appendChild(this.createDialogActionButton("Review custom emotes", "drawtogether-button"));
				reviewEmotesButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openEmoteAdminWindow();
				}.bind(this));

				var reviewReportsButton = formContainer.appendChild(this.createDialogActionButton("Review reported posts", "drawtogether-button"));
				reviewReportsButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openPostModerationWindow();
				}.bind(this));

				var bansButton = formContainer.appendChild(this.createDialogActionButton("Bans and appeals", "drawtogether-button"));
				bansButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openBanAdminWindow();
				}.bind(this));

				var analyticsButton = formContainer.appendChild(this.createDialogActionButton("View analytics", "drawtogether-button"));
				analyticsButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openAnalyticsWindow();
				}.bind(this));

				var observabilityButton = formContainer.appendChild(this.createDialogActionButton("Server status", "drawtogether-button"));
				observabilityButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openObservabilityWindow();
				}.bind(this));

				var adminSettingsButton = formContainer.appendChild(this.createDialogActionButton("Admin settings", "drawtogether-button"));
				adminSettingsButton.addEventListener("click", function () {
					this.closeAccountWindow();
					this.openAdminSettingsWindow();
				}.bind(this));
			}

			var sessionsButton = formContainer.appendChild(this.createDialogActionButton("Active sessions", "drawtogether-button"));
			sessionsButton.addEventListener("click", function () {
				this.closeAccountWindow();
				this.openSessionsWindow();
			}.bind(this));

			var logoutButton = formContainer.appendChild(this.createDialogActionButton("Logout", "drawtogether-button drawtogether-logout-button"));
			logoutButton.addEventListener("click", function () {
				this.account.logout(function (err) {
					if (err) {
						this.accountError("Couldn't logout: " + err);
						return;
					}

					this.createAccountWindow();
					this.network.socket.emit("uKey", this.account.uKey, this.isAutomaticName());
				}.bind(this));
			}.bind(this));

			this.getFavorites();
			this.getMyProtectedRegions();
		}
	}.bind(this));
};

DrawTogether.prototype.renderAccountDiscordLink = function renderAccountDiscordLink() {
	var container = this.discordLinkContainer;
	if (!container) return;
	while (container.firstChild) container.removeChild(container.firstChild);
	if (!this.account || !this.account.uKey || typeof this.account.getDiscordLink !== "function") {
		container.style.display = "none";
		return;
	}
	this.account.getDiscordLink(function (err, data) {
		if (this.discordLinkContainer !== container) return;
		if (err || !data || !data.oauthEnabled) {
			container.style.display = "none";
			return;
		}
		container.style.display = "";
		var status = container.appendChild(document.createElement("div"));
		status.className = "drawtogether-discord-link-label";
		if (data.linked && data.link) {
			status.textContent = "Discord: linked as " + (data.link.username || data.link.discordUserId);
			if (typeof this.account.setDiscordProfileBadge === "function") {
				var badgeToggle = container.appendChild(document.createElement("label"));
				badgeToggle.className = "drawtogether-discord-badge-toggle";
				var badgeCheckbox = badgeToggle.appendChild(document.createElement("input"));
				badgeCheckbox.type = "checkbox";
				badgeCheckbox.checked = !!data.link.showProfileBadge;
				badgeCheckbox.addEventListener("change", function () {
					badgeCheckbox.disabled = true;
					this.account.setDiscordProfileBadge(badgeCheckbox.checked, function (badgeErr) {
						badgeCheckbox.disabled = false;
						if (badgeErr) {
							badgeCheckbox.checked = !badgeCheckbox.checked;
							this.accountError("Couldn't update Discord badge: " + badgeErr);
							return;
						}
						this.renderAccountDiscordLink();
					}.bind(this));
				}.bind(this));
				badgeToggle.appendChild(document.createTextNode(" Show Discord badge on my profile"));
			}
			var unlinkButton = container.appendChild(this.createDialogActionButton("Disconnect Discord", "drawtogether-button drawtogether-logout-button"));
			unlinkButton.addEventListener("click", function () {
				unlinkButton.disabled = true;
				this.account.unlinkDiscord(function (unlinkErr) {
					if (unlinkErr) {
						this.accountError("Couldn't unlink Discord: " + unlinkErr);
						unlinkButton.disabled = false;
						return;
					}
					this.renderAccountDiscordLink();
				}.bind(this));
			}.bind(this));
		} else {
			status.textContent = "Discord: not linked";
			var connectLink = container.appendChild(document.createElement("a"));
			connectLink.className = "drawtogether-button drawtogether-discord-connect";
			connectLink.href = this.settings.accountServer + "/discord/oauth/start?uKey=" + encodeURIComponent(this.account.uKey);
			connectLink.target = "_blank";
			connectLink.rel = "noopener noreferrer";
			connectLink.textContent = "Connect Discord";
		}
	}.bind(this));
};

DrawTogether.prototype.formatCustomEmoteDetails = function formatCustomEmoteDetails(emote) {
	if (!emote) return "";
	var parts = [
		emote.width + "x" + emote.height,
		Math.max(1, Math.round((emote.fileSize || 0) / 1024)) + " KB"
	];
	if ((emote.frameCount || 1) > 1) {
		parts.push(emote.frameCount + " frames");
		parts.push((emote.durationMs / 1000).toFixed(2) + "s per loop");
		if (emote.loopCount === 0) parts.push("loops infinitely");
		else parts.push((emote.loopCount || 1) + (emote.loopCount === 1 ? " loop" : " loops"));
	}
	return parts.join(" \u00b7 ");
};

DrawTogether.prototype.appendCustomEmoteWarnings = function appendCustomEmoteWarnings(container, warnings) {
	if (!warnings || !warnings.length) return;
	var warningList = container.appendChild(document.createElement("ul"));
	warningList.className = "emote-warnings";
	for (var k = 0; k < warnings.length; k++) {
		var item = warningList.appendChild(document.createElement("li"));
		item.textContent = warnings[k];
	}
};

DrawTogether.prototype.loadCustomBrushes = function loadCustomBrushes() {
	var brushes = [];
	try {
		var raw = localStorage.getItem(this.CUSTOM_BRUSH_STORAGE_KEY);
		var parsed = raw ? JSON.parse(raw) : [];
		if (Array.isArray(parsed)) {
			var seen = {};
			for (var k = 0; k < parsed.length && brushes.length < (this.CUSTOM_BRUSH_MAX_COUNT || 32); k++) {
				var item = parsed[k];
				if (!item || typeof item !== "object") continue;
				var pattern = normalizeCustomBrushPattern(item.pattern);
				if (!pattern) continue;
				var name = String(item.name || "").trim().slice(0, 32);
				if (!name) continue;
				var id = typeof item.id === "string" && item.id ? item.id.slice(0, 64) : ("custom-" + k);
				if (seen[id]) continue;
				seen[id] = true;
				brushes.push({ id: id, name: name, pattern: pattern });
			}
		}
	} catch (e) {
		brushes = [];
	}
	this.customBrushes = brushes;
	return brushes;
};

DrawTogether.prototype.saveCustomBrushesToStorage = function saveCustomBrushesToStorage() {
	try {
		localStorage.setItem(this.CUSTOM_BRUSH_STORAGE_KEY, JSON.stringify(this.customBrushes || []));
		return true;
	} catch (e) {
		return false;
	}
};

DrawTogether.prototype.getCustomBrushPresets = function getCustomBrushPresets() {
	return CUSTOM_BRUSH_PRESETS.map(function (preset) {
		return { id: preset.id, name: preset.name, pattern: preset.pattern };
	});
};

DrawTogether.prototype.getStoredActiveCustomBrush = function getStoredActiveCustomBrush() {
	try {
		var raw = localStorage.getItem(this.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY);
		if (!raw) return null;
		var parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return null;
		var pattern = normalizeCustomBrushPattern(parsed.pattern);
		if (!pattern) return null;
		return {
			pattern: pattern,
			name: String(parsed.name || "Custom brush").trim().slice(0, 32) || "Custom brush"
		};
	} catch (e) {
		return null;
	}
};

DrawTogether.prototype.setupCustomBrushState = function setupCustomBrushState() {
	this.loadCustomBrushes();
	this.activeCustomBrush = this.getStoredActiveCustomBrush();
	if (this.paint) {
		this.paint.setCustomBrush(this.isPremium() && this.activeCustomBrush ? this.activeCustomBrush.pattern : null);
	}
	this.updateCustomBrushesControl();
};

DrawTogether.prototype.syncActiveCustomBrush = function syncActiveCustomBrush() {
	this.activeCustomBrush = this.getStoredActiveCustomBrush();
	if (this.paint) {
		this.paint.setCustomBrush(this.isPremium() && this.activeCustomBrush ? this.activeCustomBrush.pattern : null);
	}
	this.updateCustomBrushesControl();
};

DrawTogether.prototype.updateCustomBrushesControl = function updateCustomBrushesControl() {
	if (!this.paint || !this.paint.controls || !this.paint.controls.byName) return;
	var control = this.paint.controls.byName["custom-brushes"];
	if (!control || !control.input) return;
	var active = this.activeCustomBrush && this.isPremium() ? this.activeCustomBrush : null;
	if (control.input.classList) control.input.classList.toggle("paint-toggle-active", !!active);
	var title = active ? "Custom brushes (active: " + active.name + ")" : "Custom brushes (Premium)";
	control.input.title = title;
	if (control.input.setAttribute) {
		control.input.setAttribute("aria-label", title);
		control.input.setAttribute("data-tooltip", title);
	}
};

DrawTogether.prototype.saveCustomBrush = function saveCustomBrush(name, pattern, editId) {
	var normalized = normalizeCustomBrushPattern(pattern);
	if (!normalized) return { error: "Turn on at least one pixel in the brush pattern." };
	name = String(name || "").trim().slice(0, 32);
	if (!name) return { error: "Give your brush a name." };
	this.loadCustomBrushes();
	var brushes = this.customBrushes;
	var existing = null;
	if (editId) {
		for (var k = 0; k < brushes.length; k++) {
			if (brushes[k].id === editId) {
				existing = brushes[k];
				break;
			}
		}
	}
	if (existing) {
		existing.name = name;
		existing.pattern = normalized;
	} else {
		if (brushes.length >= (this.CUSTOM_BRUSH_MAX_COUNT || 32)) {
			return { error: "You can save at most " + (this.CUSTOM_BRUSH_MAX_COUNT || 32) + " custom brushes." };
		}
		var id;
		var attempts = 0;
		do {
			id = "custom-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1679616).toString(36);
			attempts++;
		} while (attempts < 20 && brushes.some(function (brush) { return brush.id === id; }));
		existing = { id: id, name: name, pattern: normalized };
		brushes.push(existing);
	}
	this.saveCustomBrushesToStorage();
	return { error: null, brush: existing };
};

DrawTogether.prototype.deleteCustomBrush = function deleteCustomBrush(id) {
	this.loadCustomBrushes();
	var removed = null;
	for (var k = 0; k < this.customBrushes.length; k++) {
		if (this.customBrushes[k].id === id) {
			removed = this.customBrushes.splice(k, 1)[0];
			break;
		}
	}
	if (!removed) return false;
	this.saveCustomBrushesToStorage();
	if (this.activeCustomBrush && this.activeCustomBrush.pattern === removed.pattern) this.clearActiveCustomBrush();
	return true;
};

DrawTogether.prototype.applyCustomBrush = function applyCustomBrush(pattern, name) {
	var normalized = normalizeCustomBrushPattern(pattern);
	if (!normalized) return false;
	if (!this.isPremium()) {
		this.requirePremium("Custom brushes");
		return false;
	}
	var active = {
		pattern: normalized,
		name: String(name || "Custom brush").trim().slice(0, 32) || "Custom brush"
	};
	this.activeCustomBrush = active;
	try {
		localStorage.setItem(this.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY, JSON.stringify(active));
	} catch (e) { }
	if (this.paint) this.paint.setCustomBrush(normalized);
	this.updateCustomBrushesControl();
	return true;
};

DrawTogether.prototype.clearActiveCustomBrush = function clearActiveCustomBrush() {
	this.activeCustomBrush = null;
	try {
		localStorage.removeItem(this.CUSTOM_BRUSH_ACTIVE_STORAGE_KEY);
	} catch (e) { }
	if (this.paint) this.paint.setCustomBrush(null);
	this.updateCustomBrushesControl();
	return true;
};

DrawTogether.prototype.renderCustomBrushPreview = function renderCustomBrushPreview(canvas, pattern, color) {
	if (!canvas || typeof canvas.getContext !== "function") return;
	var context;
	try {
		context = canvas.getContext("2d");
	} catch (e) {
		context = null;
	}
	if (!context || typeof context.clearRect !== "function") return;
	var size = Number(canvas.width) || 56;
	context.clearRect(0, 0, size, size);
	var cells = decodeCustomBrushPattern(pattern);
	if (!cells) return;
	var cellSize = size / 7;
	context.fillStyle = color || "#ffffff";
	for (var k = 0; k < cells.length; k++) {
		context.fillRect(cells[k][0] * cellSize, cells[k][1] * cellSize, cellSize, cellSize);
	}
};

DrawTogether.prototype.openCustomBrushesWindow = function openCustomBrushesWindow() {
	var self = this;
	if (!this.gui || typeof this.gui.createWindow !== "function") return;
	var existing = this.gui.container && this.gui.container.querySelector ? this.gui.container.querySelector(".custom-brushes-window") : null;
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Custom brushes" });
	windowDom.classList.add("custom-brushes-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content custom-brushes-content";

	var intro = content.appendChild(document.createElement("p"));
	intro.className = "custom-brushes-intro";
	intro.textContent = "Custom brushes stamp a 7x7 pixel-art tip along Brush, Pressure brush, Eraser and Curve strokes. Saved brushes are stored in this browser and included in your drawings so collaborators see them too.";

	if (!this.isPremium()) {
		var premiumNotice = content.appendChild(document.createElement("div"));
		premiumNotice.className = "custom-emote-premium-notice custom-brushes-premium-notice";
		premiumNotice.appendChild(document.createTextNode("Custom brushes are a Premium feature. "));
		var getPremiumButton = premiumNotice.appendChild(document.createElement("button"));
		getPremiumButton.type = "button";
		getPremiumButton.className = "drawtogether-button";
		getPremiumButton.textContent = "Get Premium";
		getPremiumButton.addEventListener("click", function () {
			if (windowDom.parentNode) windowDom.parentNode.removeChild(windowDom);
			self.openPremiumBuyWindow();
		});
	}

	var status = content.appendChild(document.createElement("div"));
	status.className = "custom-brush-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "custom-brush-status" + (isError ? " error" : "");
	}

	var activeSection = content.appendChild(document.createElement("div"));
	activeSection.className = "custom-brush-active";
	var activeHeading = activeSection.appendChild(document.createElement("h3"));
	activeHeading.textContent = "Active brush";
	var activeRow = activeSection.appendChild(document.createElement("div"));
	activeRow.className = "custom-brush-row custom-brush-active-row";
	var activePreview = activeRow.appendChild(document.createElement("canvas"));
	activePreview.className = "custom-brush-preview";
	activePreview.width = 42;
	activePreview.height = 42;
	activePreview.setAttribute("aria-hidden", "true");
	var activeName = activeRow.appendChild(document.createElement("span"));
	activeName.className = "custom-brush-active-name";
	var clearActiveButton = activeRow.appendChild(document.createElement("button"));
	clearActiveButton.type = "button";
	clearActiveButton.className = "drawtogether-button custom-brush-clear-active";
	clearActiveButton.textContent = "Use round brush";
	clearActiveButton.addEventListener("click", function () {
		self.clearActiveCustomBrush();
		renderActive();
		renderList();
		setStatus("Using the default round brush.", false);
	});

	var listHeading = content.appendChild(document.createElement("h3"));
	listHeading.textContent = "Saved brushes";
	var list = content.appendChild(document.createElement("div"));
	list.className = "custom-brush-list";

	var editor = content.appendChild(document.createElement("div"));
	editor.className = "custom-brush-editor";
	var editorHeading = editor.appendChild(document.createElement("h3"));
	editorHeading.textContent = "Create a brush";
	var nameLabel = editor.appendChild(document.createElement("label"));
	nameLabel.textContent = "Brush name";
	var nameInput = editor.appendChild(document.createElement("input"));
	nameInput.type = "text";
	nameInput.maxLength = 32;
	nameInput.placeholder = "e.g. Starburst";
	nameInput.setAttribute("aria-label", "Custom brush name");
	var grid = editor.appendChild(document.createElement("div"));
	grid.className = "custom-brush-grid";
	grid.setAttribute("role", "grid");
	grid.setAttribute("aria-label", "7 by 7 brush pattern");
	var cellButtons = [];
	for (var row = 0; row < 7; row++) {
		for (var col = 0; col < 7; col++) {
			(function (c, r) {
				var cellButton = grid.appendChild(document.createElement("button"));
				cellButton.type = "button";
				cellButton.className = "custom-brush-cell";
				cellButton.setAttribute("aria-label", "Pixel row " + (r + 1) + " column " + (c + 1));
				cellButton.setAttribute("aria-pressed", "false");
				cellButton.addEventListener("click", function () {
					editorPattern = toggleCustomBrushCell(editorPattern, c, r);
					renderEditor();
				});
				cellButtons.push({ button: cellButton, col: c, row: r });
			})(col, row);
		}
	}
	var editorPreviewRow = editor.appendChild(document.createElement("div"));
	editorPreviewRow.className = "custom-brush-row";
	var editorPreview = editorPreviewRow.appendChild(document.createElement("canvas"));
	editorPreview.className = "custom-brush-preview";
	editorPreview.width = 56;
	editorPreview.height = 56;
	editorPreview.setAttribute("aria-hidden", "true");
	var editorPreviewText = editorPreviewRow.appendChild(document.createElement("span"));
	editorPreviewText.className = "custom-brush-preview-text";
	editorPreviewText.textContent = "Brush preview";

	var editorActions = editor.appendChild(document.createElement("div"));
	editorActions.className = "custom-brush-editor-actions";
	var saveButton = editorActions.appendChild(document.createElement("button"));
	saveButton.type = "button";
	saveButton.className = "drawtogether-button custom-brush-save";
	saveButton.textContent = "Save brush";
	var clearButton = editorActions.appendChild(document.createElement("button"));
	clearButton.type = "button";
	clearButton.className = "drawtogether-button custom-brush-clear";
	clearButton.textContent = "Clear grid";
	var cancelEditButton = editorActions.appendChild(document.createElement("button"));
	cancelEditButton.type = "button";
	cancelEditButton.className = "drawtogether-button custom-brush-cancel-edit";
	cancelEditButton.textContent = "Cancel edit";
	cancelEditButton.style.display = "none";

	var editorPattern = "00000000000000";
	var editingId = null;

	function renderEditor() {
		for (var k = 0; k < cellButtons.length; k++) {
			var cell = cellButtons[k];
			var value = parseInt(editorPattern.substr(cell.row * 2, 2), 16);
			var filled = !!(value & (1 << (6 - cell.col)));
			if (cell.button.classList) cell.button.classList.toggle("is-filled", filled);
			cell.button.setAttribute("aria-pressed", filled ? "true" : "false");
		}
		self.renderCustomBrushPreview(editorPreview, editorPattern, "#ffffff");
		saveButton.textContent = editingId ? "Update brush" : "Save brush";
		cancelEditButton.style.display = editingId ? "" : "none";
	}

	function refreshEditor() {
		renderEditor();
	}

	function renderActive() {
		var active = self.activeCustomBrush;
		if (active) {
			activeName.textContent = active.name + (self.isPremium() ? "" : " (Premium required)");
			self.renderCustomBrushPreview(activePreview, active.pattern, "#5fb3ff");
			clearActiveButton.disabled = false;
		} else {
			activeName.textContent = "Default round brush";
			self.renderCustomBrushPreview(activePreview, "7e7e7e7e7e7e7e", "#c8d6e5");
			clearActiveButton.disabled = true;
		}
	}

	function renderList() {
		while (list.firstChild) list.removeChild(list.firstChild);
		var brushes = self.getCustomBrushPresets().concat(self.loadCustomBrushes().slice());
		var activePattern = self.activeCustomBrush && self.activeCustomBrush.pattern;
		for (var k = 0; k < brushes.length; k++) {
			(function (brush, isPreset) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "custom-brush-row" + (activePattern === brush.pattern ? " is-active" : "");
				row.setAttribute("data-brush-id", brush.id);
				var preview = row.appendChild(document.createElement("canvas"));
				preview.className = "custom-brush-preview";
				preview.width = 42;
				preview.height = 42;
				preview.setAttribute("aria-hidden", "true");
				self.renderCustomBrushPreview(preview, brush.pattern, "#ffffff");
				var name = row.appendChild(document.createElement("span"));
				name.className = "custom-brush-name";
				name.textContent = brush.name;
				var useButton = row.appendChild(document.createElement("button"));
				useButton.type = "button";
				useButton.className = "drawtogether-button custom-brush-use";
				useButton.textContent = activePattern === brush.pattern ? "Active" : "Use";
				useButton.disabled = activePattern === brush.pattern;
				useButton.addEventListener("click", function () {
					if (!self.applyCustomBrush(brush.pattern, brush.name)) {
						setStatus("Custom brushes require Premium.", true);
						return;
					}
					renderActive();
					renderList();
					setStatus("Now drawing with " + brush.name + ".", false);
				});
				var copyButton = row.appendChild(document.createElement("button"));
				copyButton.type = "button";
				copyButton.className = "drawtogether-button custom-brush-edit";
				copyButton.textContent = isPreset ? "Copy" : "Edit";
				copyButton.addEventListener("click", function () {
					if (!self.isPremium()) {
						setStatus("Custom brushes require Premium.", true);
						return;
					}
					editorPattern = brush.pattern;
					editingId = isPreset ? null : brush.id;
					nameInput.value = isPreset ? (brush.name + " copy") : brush.name;
					renderEditor();
					setStatus(isPreset ? "Copied preset into the editor." : "Editing " + brush.name + ".", false);
					if (nameInput.focus) nameInput.focus();
				});
				if (!isPreset) {
					var deleteButton = row.appendChild(document.createElement("button"));
					deleteButton.type = "button";
					deleteButton.className = "drawtogether-button custom-brush-delete";
					deleteButton.textContent = "Delete";
					deleteButton.addEventListener("click", function () {
						if (self.deleteCustomBrush(brush.id)) {
							renderActive();
							renderList();
							setStatus("Deleted " + brush.name + ".", false);
						}
					});
				}
			})(brushes[k], k < self.getCustomBrushPresets().length);
		}
	}

	saveButton.addEventListener("click", function () {
		if (!self.isPremium()) {
			setStatus("Custom brushes require Premium.", true);
			return;
		}
		var result = self.saveCustomBrush(nameInput.value, editorPattern, editingId);
		if (result.error) {
			setStatus(result.error, true);
			return;
		}
		editingId = null;
		editorPattern = result.brush.pattern;
		nameInput.value = result.brush.name;
		renderList();
		renderEditor();
		setStatus("Saved " + result.brush.name + ". Choose Use to draw with it.", false);
	});
	clearButton.addEventListener("click", function () {
		editorPattern = "00000000000000";
		editingId = null;
		nameInput.value = "";
		renderEditor();
		setStatus("Editor cleared.", false);
	});
	cancelEditButton.addEventListener("click", function () {
		editorPattern = "00000000000000";
		editingId = null;
		nameInput.value = "";
		renderEditor();
		setStatus("Edit cancelled.", false);
	});

	renderActive();
	renderList();
	refreshEditor();
};

DrawTogether.prototype.openCustomEmoteWindow = function openCustomEmoteWindow() {
	var self = this;
	if (!this.account.uKey) {
		this.openAccountWindow();
		return;
	}

	var existing = this.gui.container.querySelector(".custom-emote-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "My custom emote" });
	windowDom.classList.add("custom-emote-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content custom-emote-content";

	var intro = content.appendChild(document.createElement("p"));
	intro.className = "custom-emote-intro";
	intro.textContent = "Premium members can have one custom emote. An admin must approve it before it appears in chat. Static PNG or animated GIF, up to 256x256 and 2 MB.";

	if (!this.isPremium()) {
		var premiumNotice = content.appendChild(document.createElement("div"));
		premiumNotice.className = "custom-emote-premium-notice";
		premiumNotice.appendChild(document.createTextNode("Custom emotes are a Premium feature. "));
		var getPremiumButton = premiumNotice.appendChild(document.createElement("button"));
		getPremiumButton.type = "button";
		getPremiumButton.className = "drawtogether-button";
		getPremiumButton.textContent = "Get Premium";
		getPremiumButton.addEventListener("click", function () {
			windowDom.parentNode.removeChild(windowDom);
			self.openPremiumBuyWindow();
		});
	}

	var status = content.appendChild(document.createElement("div"));
	status.className = "custom-emote-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var current = content.appendChild(document.createElement("div"));
	current.className = "custom-emote-current";

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "custom-emote-status" + (isError ? " error" : "");
	}

	function renderCurrent(emote) {
		current.textContent = "";
		if (!emote) {
			var none = current.appendChild(document.createElement("p"));
			none.textContent = "You have no custom emote yet.";
			return;
		}

		var preview = current.appendChild(document.createElement("img"));
		preview.className = "emote-preview";
		preview.src = self.account.getCustomEmoteImageUrl(emote.imageId, emote.mediaType);
		preview.alt = emote.name;

		var info = current.appendChild(document.createElement("div"));
		info.className = "emote-preview-info";

		var nameLine = info.appendChild(document.createElement("strong"));
		nameLine.textContent = emote.name;

		var stateLine = info.appendChild(document.createElement("div"));
		stateLine.className = "emote-status-line emote-status-" + emote.status;
		var statusLabels = { pending: "Pending admin review", approved: "Approved", rejected: "Rejected" };
		stateLine.textContent = statusLabels[emote.status] || emote.status;

		var details = info.appendChild(document.createElement("div"));
		details.className = "emote-details";
		details.textContent = self.formatCustomEmoteDetails(emote);

		if (emote.status === "rejected" && emote.rejectionReason) {
			var rejection = info.appendChild(document.createElement("div"));
			rejection.className = "emote-rejection-reason";
			rejection.textContent = "Reason: " + emote.rejectionReason;
		}

		self.appendCustomEmoteWarnings(info, emote.warnings);
	}

	function refresh() {
		self.account.getMyCustomEmote(function (err, data) {
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load your custom emote.", true);
				return;
			}
			renderCurrent(data.emote);
		});
	}

	var form = content.appendChild(document.createElement("div"));
	form.className = "custom-emote-form";

	var nameLabel = form.appendChild(document.createElement("label"));
	nameLabel.textContent = "Emote name";
	var nameInput = form.appendChild(document.createElement("input"));
	nameInput.type = "text";
	nameInput.maxLength = 24;
	nameInput.placeholder = "e.g. PartyCat";
	nameInput.setAttribute("aria-label", "Emote name");

	var help = form.appendChild(document.createElement("div"));
	help.className = "emote-help-text";
	help.textContent = "2-24 letters, numbers or underscores. Built-in emote names are reserved. Typing the name in chat shows the emote.";

	var fileLabel = form.appendChild(document.createElement("label"));
	fileLabel.textContent = "Image (PNG or GIF)";
	var fileInput = form.appendChild(document.createElement("input"));
	fileInput.type = "file";
	fileInput.accept = "image/png,image/gif";
	fileInput.setAttribute("aria-label", "Emote image");

	var uploadPreview = form.appendChild(document.createElement("img"));
	uploadPreview.className = "emote-preview emote-upload-preview";
	uploadPreview.alt = "Selected emote preview";
	uploadPreview.style.display = "none";

	fileInput.addEventListener("change", function () {
		if (!fileInput.files || !fileInput.files[0]) {
			uploadPreview.style.display = "none";
			return;
		}
		uploadPreview.src = URL.createObjectURL(fileInput.files[0]);
		uploadPreview.style.display = "";
		setStatus("", false);
	});

	var submit = form.appendChild(document.createElement("button"));
	submit.type = "button";
	submit.className = "drawtogether-button";
	submit.textContent = "Submit for review";

	submit.addEventListener("click", function () {
		if (submit.disabled) return;
		if (!self.isPremium()) {
			setStatus("Custom emotes are a Premium feature.", true);
			return;
		}

		var name = nameInput.value.trim();
		if (!/^[A-Za-z0-9_]{2,24}$/.test(name)) {
			setStatus("Emote names must be 2-24 characters using letters, numbers or underscores.", true);
			return;
		}
		if (!fileInput.files || !fileInput.files[0]) {
			setStatus("Select a PNG or GIF image first.", true);
			return;
		}
		var file = fileInput.files[0];
		if (file.type !== "image/png" && file.type !== "image/gif") {
			setStatus("Only PNG and GIF images are supported.", true);
			return;
		}
		if (file.size > 2 * 1024 * 1024) {
			setStatus("Emote images must be at most 2048 KB.", true);
			return;
		}

		submit.disabled = true;
		setStatus("Uploading...", false);
		var reader = new FileReader();
		reader.onerror = function () {
			submit.disabled = false;
			setStatus("Could not read that file.", true);
		};
		reader.onload = function () {
			self.account.saveCustomEmote(name, reader.result, function (err, data) {
				submit.disabled = false;
				if (err || !data || data.error) {
					setStatus(err || (data && data.error) || "Could not save custom emote.", true);
					return;
				}
				setStatus("Emote submitted for admin review.", false);
				fileInput.value = "";
				uploadPreview.style.display = "none";
				if (data.emote) renderCurrent(data.emote);
				self.refreshCustomEmotes();
			});
		};
		reader.readAsDataURL(file);
	});

	refresh();
};

DrawTogether.prototype.openEmoteAdminWindow = function openEmoteAdminWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".emote-admin-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Custom emote review" });
	windowDom.classList.add("emote-admin-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content emote-admin-content";

	var status = content.appendChild(document.createElement("div"));
	status.className = "emote-admin-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var list = content.appendChild(document.createElement("div"));
	list.className = "emote-admin-list";

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "emote-admin-status" + (isError ? " error" : "");
	}

	function renderRows(emotes) {
		list.textContent = "";
		if (!emotes.length) {
			var empty = list.appendChild(document.createElement("div"));
			empty.className = "emote-admin-empty";
			empty.textContent = "No custom emotes yet.";
			return;
		}

		for (var k = 0; k < emotes.length; k++) {
			(function (emote) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "emote-admin-row emote-admin-status-" + emote.status;

				var preview = row.appendChild(document.createElement("img"));
				preview.className = "emote-preview emote-admin-preview";
				preview.src = self.account.getCustomEmoteImageUrl(emote.imageId, emote.mediaType);
				preview.alt = emote.name;

				var info = row.appendChild(document.createElement("div"));
				info.className = "emote-admin-info";

				var heading = info.appendChild(document.createElement("div"));
				heading.className = "emote-admin-heading";
				heading.textContent = emote.ownerName + " (#" + emote.userid + ") \u2014 " + emote.name;

				var state = info.appendChild(document.createElement("div"));
				state.className = "emote-status-line emote-status-" + emote.status;
				state.textContent = emote.status + (emote.rejectionReason ? " (" + emote.rejectionReason + ")" : "");

				var details = info.appendChild(document.createElement("div"));
				details.className = "emote-details";
				details.textContent = self.formatCustomEmoteDetails(emote);

				self.appendCustomEmoteWarnings(info, emote.warnings);

				var controls = info.appendChild(document.createElement("div"));
				controls.className = "emote-admin-controls";

				var nameInput = controls.appendChild(document.createElement("input"));
				nameInput.type = "text";
				nameInput.maxLength = 24;
				nameInput.value = emote.name;
				nameInput.className = "emote-admin-name";
				nameInput.setAttribute("aria-label", "Emote name for " + emote.ownerName);

				function disableRow(disabled) {
					var inputs = controls.querySelectorAll("input, button");
					for (var i = 0; i < inputs.length; i++) inputs[i].disabled = disabled;
				}

				function runAction(action, options, successMessage) {
					disableRow(true);
					self.account.adminReviewCustomEmote(emote.userid, action, options, function (err, data) {
						disableRow(false);
						if (err || !data || data.error) {
							setStatus(err || (data && data.error) || "Could not update custom emote.", true);
							return;
						}
						setStatus(successMessage, false);
						self.refreshCustomEmotes();
						load();
					});
				}

				var renameButton = controls.appendChild(document.createElement("button"));
				renameButton.type = "button";
				renameButton.className = "drawtogether-button";
				renameButton.textContent = "Save name";
				renameButton.addEventListener("click", function () {
					runAction("rename", { name: nameInput.value.trim() }, "Emote renamed.");
				});

				var reasonInput = controls.appendChild(document.createElement("input"));
				reasonInput.type = "text";
				reasonInput.maxLength = 255;
				reasonInput.placeholder = "Rejection reason (optional)";
				reasonInput.className = "emote-admin-reason";
				reasonInput.setAttribute("aria-label", "Rejection reason for " + emote.ownerName);

				var approveButton = controls.appendChild(document.createElement("button"));
				approveButton.type = "button";
				approveButton.className = "drawtogether-button emote-approve-button";
				approveButton.textContent = emote.status === "approved" ? "Approved" : "Approve";
				approveButton.disabled = emote.status === "approved";
				approveButton.addEventListener("click", function () {
					runAction("approve", {}, "Emote approved.");
				});

				var rejectButton = controls.appendChild(document.createElement("button"));
				rejectButton.type = "button";
				rejectButton.className = "drawtogether-button emote-reject-button";
				rejectButton.textContent = "Reject";
				rejectButton.addEventListener("click", function () {
					runAction("reject", { reason: reasonInput.value.trim() }, "Emote rejected.");
				});
			})(emotes[k]);
		}
	}

	function load() {
		self.account.getAdminCustomEmotes(function (err, data) {
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load custom emotes.", true);
				return;
			}
			renderRows(data.emotes || []);
		});
	}

	load();
};

DrawTogether.prototype.openPostModerationWindow = function openPostModerationWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".post-moderation-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Reported posts" });
	windowDom.classList.add("post-moderation-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content post-moderation-content";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "post-moderation-toolbar";
	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button post-moderation-refresh";
	refreshButton.textContent = "Refresh reports";

	var status = content.appendChild(document.createElement("div"));
	status.className = "post-moderation-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var list = content.appendChild(document.createElement("div"));
	list.className = "post-moderation-list";

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "post-moderation-status" + (isError ? " error" : "");
	}

	function formatDate(value) {
		if (!value) return "Unknown time";
		var date = new Date(value);
		if (isNaN(date.getTime())) return "Unknown time";
		return date.toLocaleString();
	}

	function renderPosts(posts) {
		list.textContent = "";
		if (!posts.length) {
			var empty = list.appendChild(document.createElement("div"));
			empty.className = "post-moderation-empty";
			empty.textContent = "No open reports.";
			return;
		}

		for (var k = 0; k < posts.length; k++) {
			(function (post) {
				var card = list.appendChild(document.createElement("div"));
				card.className = "post-moderation-card";

				var heading = card.appendChild(document.createElement("div"));
				heading.className = "post-moderation-heading";
				heading.textContent = "Post #" + post.postid + " by " + (post.username || ("User " + post.userid));

				var meta = card.appendChild(document.createElement("div"));
				meta.className = "post-moderation-meta";
				meta.textContent = "Created " + formatDate(post.created) +
					" \u00b7 NSFW: " + (post.nsfw ? "yes" : "no") +
					" \u00b7 Searchable: " + (post.search_indexable ? "yes" : "no") +
					" \u00b7 Reports: " + post.reportCount;

				if (post.image) {
					var image = card.appendChild(document.createElement("img"));
					image.className = "post-moderation-image";
					image.src = self.account.server + "/userimage?id=" + encodeURIComponent(post.image);
					image.alt = "Reported drawing by " + (post.username || ("User " + post.userid));
				}

				if (post.story) {
					var story = card.appendChild(document.createElement("div"));
					story.className = "post-moderation-story";
					story.textContent = post.story.length > 500 ? post.story.slice(0, 497) + "..." : post.story;
				}

				var reports = card.appendChild(document.createElement("ul"));
				reports.className = "post-moderation-reports";
				var postReports = post.reports || [];
				for (var r = 0; r < postReports.length; r++) {
					var report = postReports[r];
					var reportItem = reports.appendChild(document.createElement("li"));
					reportItem.textContent = (report.username || ("User " + report.userid)) +
						" reported " + formatDate(report.created) +
						(report.reason ? ": " + report.reason : " (no reason given)");
				}

				var resolvedReports = post.resolvedReports || [];
				if (resolvedReports.length) {
					var history = card.appendChild(document.createElement("div"));
					history.className = "post-moderation-history";
					var historyHeading = history.appendChild(document.createElement("div"));
					historyHeading.className = "post-moderation-history-heading";
					historyHeading.textContent = "Previous reports (" + resolvedReports.length + ")";
					var historyList = history.appendChild(document.createElement("ul"));
					historyList.className = "post-moderation-history-list";
					for (var h = 0; h < resolvedReports.length; h++) {
						var previous = resolvedReports[h];
						var previousItem = historyList.appendChild(document.createElement("li"));
						previousItem.textContent = (previous.username || ("User " + previous.userid)) +
							" reported " + formatDate(previous.created) +
							(previous.reason ? ": " + previous.reason : " (no reason given)") +
							" \u2014 resolved " + formatDate(previous.resolvedAt) +
							(previous.resolvedByName ? " by " + previous.resolvedByName : "");
					}
				}

				var controls = card.appendChild(document.createElement("div"));
				controls.className = "post-moderation-controls";

				function disableControls(disabled) {
					var buttons = controls.querySelectorAll("button");
					for (var i = 0; i < buttons.length; i++) buttons[i].disabled = disabled;
				}

				function runAction(action, successMessage) {
					if (action === "delete") {
						var confirmed = typeof window.confirm !== "function" || window.confirm("Delete post #" + post.postid + "?");
						if (!confirmed) return;
					}
					disableControls(true);
					self.account.adminModeratePost(post.postid, action, function (err, data) {
						if (err || !data || data.error) {
							disableControls(false);
							setStatus(err || (data && data.error) || "Could not moderate post.", true);
							return;
						}
						setStatus(successMessage, false);
						load();
					});
				}

				function addActionButton(label, action, className, successMessage) {
					var button = controls.appendChild(document.createElement("button"));
					button.type = "button";
					button.className = "drawtogether-button " + (className || "");
					button.textContent = label;
					button.addEventListener("click", function () {
						runAction(action, successMessage);
					});
					return button;
				}

				addActionButton("Approve / searchable", "approve", "post-moderation-approve", "Post #" + post.postid + " approved and visible in search.");
				addActionButton("Mark NSFW", "nsfw", "post-moderation-nsfw", "Post #" + post.postid + " marked NSFW and hidden from search.");
				addActionButton("Hide from search", "hide", "post-moderation-hide", "Post #" + post.postid + " hidden from search.");
				addActionButton("Delete post", "delete", "post-moderation-delete", "Post #" + post.postid + " deleted.");
			})(posts[k]);
		}
	}

	function load() {
		setStatus("Loading reports...", false);
		self.account.getPostReports(function (err, data) {
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load reports.", true);
				return;
			}
			renderPosts(data.posts || []);
			setStatus("", false);
		});
	}

	refreshButton.addEventListener("click", load);
	load();
};

DrawTogether.prototype.openBanAdminWindow = function openBanAdminWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".ban-admin-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Bans and appeals" });
	windowDom.classList.add("ban-admin-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content ban-admin-content";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "ban-admin-toolbar";

	var filterSelect = toolbar.appendChild(document.createElement("select"));
	filterSelect.className = "ban-admin-filter";
	filterSelect.setAttribute("aria-label", "Filter bans");
	var filterOptions = [
		["all", "All bans"],
		["open_appeals", "Open appeals"],
		["appeals", "All appeals"],
		["active", "Active bans"],
		["lifted", "Lifted bans"]
	];
	for (var f = 0; f < filterOptions.length; f++) {
		var option = filterSelect.appendChild(document.createElement("option"));
		option.value = filterOptions[f][0];
		option.textContent = filterOptions[f][1];
	}

	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button ban-admin-refresh";
	refreshButton.textContent = "Refresh";

	var status = content.appendChild(document.createElement("div"));
	status.className = "ban-admin-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var list = content.appendChild(document.createElement("div"));
	list.className = "ban-admin-list";

	var pager = content.appendChild(document.createElement("div"));
	pager.className = "ban-admin-pager";
	var prevButton = pager.appendChild(document.createElement("button"));
	prevButton.type = "button";
	prevButton.className = "drawtogether-button ban-admin-prev";
	prevButton.textContent = "Previous";
	var pageLabel = pager.appendChild(document.createElement("span"));
	pageLabel.className = "ban-admin-page";
	var nextButton = pager.appendChild(document.createElement("button"));
	nextButton.type = "button";
	nextButton.className = "drawtogether-button ban-admin-next";
	nextButton.textContent = "Next";

	var currentPage = 1;
	var currentFilter = "all";
	var hasNextPage = false;

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "ban-admin-status" + (isError ? " error" : "");
	}

	function formatDate(value) {
		if (!value) return "Unknown time";
		var date = new Date(value);
		if (isNaN(date.getTime())) return "Unknown time";
		return date.toLocaleString();
	}

	function addDetail(parent, label, value) {
		var detail = parent.appendChild(document.createElement("div"));
		detail.className = "ban-admin-detail";
		var labelSpan = detail.appendChild(document.createElement("span"));
		labelSpan.className = "ban-admin-detail-label";
		labelSpan.textContent = label + ": ";
		var valueSpan = detail.appendChild(document.createElement("span"));
		valueSpan.textContent = value;
		return detail;
	}

	function banStateLabel(ban) {
		if (ban.liftedAt) return "lifted " + formatDate(ban.liftedAt) + (ban.liftedByName ? " by " + ban.liftedByName : "");
		if (ban.active) return "active";
		return "expired";
	}

	function updatePager() {
		pageLabel.textContent = "Page " + currentPage;
		prevButton.disabled = currentPage <= 1;
		nextButton.disabled = !hasNextPage;
	}

	function renderBans(bans) {
		list.textContent = "";
		if (!bans.length) {
			var empty = list.appendChild(document.createElement("div"));
			empty.className = "ban-admin-empty";
			empty.textContent = "No bans match this filter.";
			return;
		}

		for (var k = 0; k < bans.length; k++) {
			(function (ban) {
				var card = list.appendChild(document.createElement("div"));
				card.className = "ban-admin-card ban-admin-state-" + (ban.liftedAt ? "lifted" : (ban.active ? "active" : "expired"));

				var heading = card.appendChild(document.createElement("div"));
				heading.className = "ban-admin-heading";
				var typeLabel = ban.banType === "ip" ? "IP ban" : "Account ban";
				var target = ban.targetName || "Unknown target";
				if (ban.targetUserId) target += " (#" + ban.targetUserId + ")";
				if (ban.banType === "ip" && ban.ip) target += " — IP " + ban.ip;
				heading.textContent = typeLabel + " #" + ban.banId + " — " + target;

				var meta = card.appendChild(document.createElement("div"));
				meta.className = "ban-admin-meta";
				meta.textContent = "Status: " + banStateLabel(ban) +
					" · Banned by " + (ban.bannedByName || "Unknown") +
					" · Start " + formatDate(ban.startdate) +
					" · End " + formatDate(ban.enddate) +
					(ban.room ? " · Room " + ban.room : "");

				addDetail(card, "Reason", ban.reason || "No reason given");

				var evidenceRow = card.appendChild(document.createElement("div"));
				evidenceRow.className = "ban-admin-detail ban-admin-evidence";
				var evidenceLabel = evidenceRow.appendChild(document.createElement("span"));
				evidenceLabel.className = "ban-admin-detail-label";
				evidenceLabel.textContent = "Evidence: ";
				if (ban.evidence && /^https?:\/\/\S+$/i.test(ban.evidence)) {
					var evidenceLink = evidenceRow.appendChild(document.createElement("a"));
					evidenceLink.href = ban.evidence;
					evidenceLink.target = "_blank";
					evidenceLink.rel = "noopener noreferrer";
					evidenceLink.textContent = ban.evidence;
				} else {
					evidenceRow.appendChild(document.createTextNode(ban.evidence ? "Invalid evidence URL" : "None attached"));
				}

				if (ban.appeal) {
					var appealBox = card.appendChild(document.createElement("div"));
					appealBox.className = "ban-admin-appeal";
					var appealHeading = appealBox.appendChild(document.createElement("div"));
					appealHeading.className = "ban-admin-appeal-heading";
					appealHeading.textContent = "Appeal #" + ban.appeal.id + " (" + ban.appeal.status + ") — submitted " + formatDate(ban.appeal.created);
					var appealMessage = appealBox.appendChild(document.createElement("div"));
					appealMessage.className = "ban-admin-appeal-message";
					appealMessage.textContent = ban.appeal.message || "";
					if (ban.appeal.resolvedAt) {
						var resolution = appealBox.appendChild(document.createElement("div"));
						resolution.className = "ban-admin-appeal-resolution";
						resolution.textContent = "Resolved " + formatDate(ban.appeal.resolvedAt) +
							(ban.appeal.resolvedByName ? " by " + ban.appeal.resolvedByName : "") +
							(ban.appeal.resolution ? ": " + ban.appeal.resolution : "");
					}
				}

				var controls = card.appendChild(document.createElement("div"));
				controls.className = "ban-admin-controls";

				var resolutionInput = controls.appendChild(document.createElement("input"));
				resolutionInput.type = "text";
				resolutionInput.maxLength = 1000;
				resolutionInput.placeholder = "Resolution / lift note (optional)";
				resolutionInput.className = "ban-admin-resolution";
				resolutionInput.setAttribute("aria-label", "Resolution for ban #" + ban.banId);

				var evidenceInput = controls.appendChild(document.createElement("input"));
				evidenceInput.type = "url";
				evidenceInput.maxLength = 1000;
				evidenceInput.placeholder = "Evidence image URL";
				evidenceInput.value = ban.evidence || "";
				evidenceInput.className = "ban-admin-evidence-input";
				evidenceInput.setAttribute("aria-label", "Evidence image URL for ban #" + ban.banId);

				function disableControls(disabled) {
					var inputs = controls.querySelectorAll("input, button");
					for (var i = 0; i < inputs.length; i++) inputs[i].disabled = disabled;
				}

				function runAction(action, successMessage) {
					disableControls(true);
					action(function (err, data) {
						disableControls(false);
						if (err || !data || data.error) {
							setStatus(err || (data && data.error) || "Could not update ban.", true);
							return;
						}
						setStatus(successMessage, false);
						load();
					});
				}

				if (ban.appeal && ban.appeal.status === "open") {
					var acceptButton = controls.appendChild(document.createElement("button"));
					acceptButton.type = "button";
					acceptButton.className = "drawtogether-button ban-admin-accept";
					acceptButton.textContent = "Accept and lift ban";
					acceptButton.addEventListener("click", function () {
						runAction(function (callback) {
							self.account.adminResolveBanAppeal(ban.appeal.id, "lift", resolutionInput.value.trim(), callback);
						}, "Appeal #" + ban.appeal.id + " accepted and ban lifted.");
					});

					var rejectButton = controls.appendChild(document.createElement("button"));
					rejectButton.type = "button";
					rejectButton.className = "drawtogether-button ban-admin-reject";
					rejectButton.textContent = "Reject appeal";
					rejectButton.addEventListener("click", function () {
						runAction(function (callback) {
							self.account.adminResolveBanAppeal(ban.appeal.id, "reject", resolutionInput.value.trim(), callback);
						}, "Appeal #" + ban.appeal.id + " rejected.");
					});
				}

				if (!ban.liftedAt) {
					var liftButton = controls.appendChild(document.createElement("button"));
					liftButton.type = "button";
					liftButton.className = "drawtogether-button ban-admin-lift";
					liftButton.textContent = "Lift ban";
					liftButton.addEventListener("click", function () {
						runAction(function (callback) {
							self.account.adminLiftBan(ban.banType, ban.banId, resolutionInput.value.trim(), callback);
						}, "Ban #" + ban.banId + " lifted.");
					});
				}

				var evidenceButton = controls.appendChild(document.createElement("button"));
				evidenceButton.type = "button";
				evidenceButton.className = "drawtogether-button ban-admin-save-evidence";
				evidenceButton.textContent = "Save evidence";
				evidenceButton.addEventListener("click", function () {
					var evidence = evidenceInput.value.trim();
					if (!/^https?:\/\/\S+$/i.test(evidence)) {
						setStatus("Enter a full http(s) evidence URL.", true);
						return;
					}
					if (evidence === (ban.evidence || "")) {
						setStatus("Evidence is already set to that URL.", false);
						return;
					}
					runAction(function (callback) {
						self.account.setBanEvidence(ban.banType, ban.banId, evidence, callback);
					}, "Evidence saved for ban #" + ban.banId + ".");
				});
			})(bans[k]);
		}
	}

	function load() {
		setStatus("Loading bans...", false);
		updatePager();
		self.account.adminListBans({
			page: currentPage,
			limit: 50,
			filter: currentFilter
		}, function (err, data) {
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load bans.", true);
				return;
			}
			hasNextPage = !!data.hasMore;
			renderBans(data.bans || []);
			updatePager();
			if (!(data.bans || []).length) {
				setStatus("", false);
			} else if (typeof data.openAppeals === "number" && data.openAppeals > 0) {
				setStatus(data.openAppeals + " open appeal" + (data.openAppeals === 1 ? "" : "s") + ".", false);
			} else {
				setStatus("", false);
			}
		});
	}

	filterSelect.addEventListener("change", function () {
		currentFilter = filterSelect.value;
		currentPage = 1;
		load();
	});
	refreshButton.addEventListener("click", load);
	prevButton.addEventListener("click", function () {
		if (currentPage <= 1) return;
		currentPage--;
		load();
	});
	nextButton.addEventListener("click", function () {
		if (!hasNextPage) return;
		currentPage++;
		load();
	});

	load();
};

DrawTogether.prototype.openAnalyticsWindow = function openAnalyticsWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".analytics-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var days = 30;
	var windowDom = this.gui.createWindow({ title: "Analytics" });
	windowDom.classList.add("analytics-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content analytics-content";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "analytics-toolbar";
	var rangeLabel = toolbar.appendChild(document.createElement("label"));
	rangeLabel.className = "analytics-range";
	var rangeText = rangeLabel.appendChild(document.createElement("span"));
	rangeText.textContent = "Range";
	var rangeSelect = rangeLabel.appendChild(document.createElement("select"));
	rangeSelect.className = "analytics-range-select";
	var ranges = [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"], [365, "Last 365 days"]];
	for (var r = 0; r < ranges.length; r++) {
		var option = rangeSelect.appendChild(document.createElement("option"));
		option.value = String(ranges[r][0]);
		option.textContent = ranges[r][1];
		if (ranges[r][0] === days) option.selected = true;
	}
	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button analytics-refresh";
	refreshButton.textContent = "Refresh analytics";
	var updatedLabel = toolbar.appendChild(document.createElement("span"));
	updatedLabel.className = "analytics-updated";

	var status = content.appendChild(document.createElement("div"));
	status.className = "analytics-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var body = content.appendChild(document.createElement("div"));
	body.className = "analytics-body";

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "analytics-status" + (isError ? " error" : "");
	}

	function formatNumber(value) {
		var number = Number(value);
		if (!isFinite(number)) return "0";
		return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	}

	function formatTimestamp(value) {
		var number = Number(value);
		if (!isFinite(number) || number <= 0) return "-";
		var date = new Date(number);
		if (isNaN(date.getTime())) return "-";
		return date.toISOString().slice(0, 19).replace("T", " ") + " UTC";
	}

	function formatText(value, maxLength) {
		var text = typeof value === "string" ? value : "";
		if (text.length > maxLength) return text.slice(0, maxLength - 1) + "…";
		return text;
	}

	function formatAccounts(accounts) {
		if (!accounts || !accounts.length) return "-";
		var names = [];
		var limit = Math.min(accounts.length, 4);
		for (var k = 0; k < limit; k++) {
			var account = accounts[k] || {};
			var label = account.name ? account.name : "account";
			if (account.id) label += " (#" + account.id + ")";
			names.push(label);
		}
		if (accounts.length > limit) names.push("+" + (accounts.length - limit) + " more");
		return names.join(", ");
	}

	function formatRooms(rooms) {
		if (!rooms || !rooms.length) return "-";
		var names = [];
		var limit = Math.min(rooms.length, 4);
		for (var k = 0; k < limit; k++) {
			var room = rooms[k] || {};
			if (!room.room) continue;
			names.push(room.room + (room.connections ? " (" + room.connections + ")" : ""));
		}
		if (rooms.length > limit) names.push("+" + (rooms.length - limit) + " more");
		return names.length ? names.join(", ") : "-";
	}

	function createSection(title) {
		var section = body.appendChild(document.createElement("div"));
		section.className = "analytics-section";
		var heading = section.appendChild(document.createElement("h3"));
		heading.textContent = title;
		return section;
	}

	function addStat(container, label, value) {
		var card = container.appendChild(document.createElement("div"));
		card.className = "analytics-stat";
		var number = card.appendChild(document.createElement("strong"));
		number.textContent = formatNumber(value);
		var caption = card.appendChild(document.createElement("span"));
		caption.textContent = label;
	}

	function addEmpty(section, text) {
		var empty = section.appendChild(document.createElement("p"));
		empty.className = "analytics-empty";
		empty.textContent = text;
		return empty;
	}

	function addNote(section, text) {
		var note = section.appendChild(document.createElement("p"));
		note.className = "analytics-note";
		note.textContent = text;
		return note;
	}

	function addTable(section, headers, rows) {
		if (!rows.length) {
			addEmpty(section, "No data yet.");
			return;
		}
		var wrap = section.appendChild(document.createElement("div"));
		wrap.className = "analytics-table-wrap";
		var table = wrap.appendChild(document.createElement("table"));
		table.className = "analytics-table";
		var head = table.appendChild(document.createElement("thead"));
		var headRow = head.appendChild(document.createElement("tr"));
		for (var h = 0; h < headers.length; h++) {
			var th = headRow.appendChild(document.createElement("th"));
			th.textContent = headers[h];
		}
		var tbody = table.appendChild(document.createElement("tbody"));
		for (var k = 0; k < rows.length; k++) {
			var tr = tbody.appendChild(document.createElement("tr"));
			for (var c = 0; c < rows[k].length; c++) {
				var td = tr.appendChild(document.createElement("td"));
				td.textContent = String(rows[k][c]);
			}
		}
	}

	function renderChart(section, series) {
		if (!series.length) {
			addEmpty(section, "No daily activity recorded in this range.");
			return;
		}
		var svgNS = "http://www.w3.org/2000/svg";
		var width = 640;
		var height = 190;
		var padLeft = 46;
		var padRight = 14;
		var padTop = 18;
		var padBottom = 28;
		var plotWidth = width - padLeft - padRight;
		var plotHeight = height - padTop - padBottom;
		var metrics = [
			{ key: "pageviews", label: "Pageviews", color: "#2f6fab" },
			{ key: "events", label: "Events", color: "#c06b1d" },
			{ key: "conversions", label: "Conversions", color: "#2e7d4f" }
		];
		var maxValue = 0;
		for (var s = 0; s < series.length; s++) {
			for (var m = 0; m < metrics.length; m++) {
				maxValue = Math.max(maxValue, Number(series[s][metrics[m].key]) || 0);
			}
		}
		if (maxValue <= 0) {
			addEmpty(section, "No daily activity recorded in this range.");
			return;
		}
		var chart = section.appendChild(document.createElement("div"));
		chart.className = "analytics-chart";
		var svg = document.createElementNS(svgNS, "svg");
		svg.setAttribute("viewBox", "0 0 " + width + " " + height);
		svg.setAttribute("role", "img");
		svg.setAttribute("aria-label", "Daily pageviews, events and conversions");
		chart.appendChild(svg);

		function addSvg(name, attrs, text) {
			var node = document.createElementNS(svgNS, name);
			for (var key in attrs) {
				if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
			}
			if (text !== undefined) node.textContent = text;
			svg.appendChild(node);
			return node;
		}

		for (var g = 0; g <= 4; g++) {
			var gy = padTop + (plotHeight / 4) * g;
			addSvg("line", {
				x1: padLeft, y1: gy, x2: padLeft + plotWidth, y2: gy,
				stroke: "#e3ebf1", "stroke-width": 1
			});
			addSvg("text", {
				x: padLeft - 6, y: gy + 4, "text-anchor": "end",
				"font-size": 10, fill: "#526475"
			}, formatNumber(Math.round(maxValue * (4 - g) / 4)));
		}

		for (var p = 0; p < metrics.length; p++) {
			var metric = metrics[p];
			var points = [];
			for (var d = 0; d < series.length; d++) {
				var value = Number(series[d][metric.key]) || 0;
				var x = series.length === 1 ? padLeft + plotWidth / 2 : padLeft + (plotWidth * d) / (series.length - 1);
				var y = padTop + plotHeight - (plotHeight * value) / maxValue;
				points.push(x.toFixed(1) + "," + y.toFixed(1));
			}
			addSvg("polyline", {
				points: points.join(" "),
				fill: "none",
				stroke: metric.color,
				"stroke-width": 2,
				"stroke-linejoin": "round",
				"stroke-linecap": "round"
			});
		}

		addSvg("text", {
			x: padLeft, y: height - 8, "font-size": 10, fill: "#526475"
		}, series[0].day);
		addSvg("text", {
			x: padLeft + plotWidth, y: height - 8, "text-anchor": "end",
			"font-size": 10, fill: "#526475"
		}, series[series.length - 1].day);

		var legend = section.appendChild(document.createElement("div"));
		legend.className = "analytics-legend";
		for (var l = 0; l < metrics.length; l++) {
			var item = legend.appendChild(document.createElement("span"));
			item.className = "analytics-legend-item";
			var swatch = item.appendChild(document.createElement("span"));
			swatch.className = "analytics-legend-swatch";
			swatch.style.backgroundColor = metrics[l].color;
			item.appendChild(document.createTextNode(metrics[l].label));
		}
	}

	function renderData(data) {
		body.textContent = "";
		var totals = data.totals || {};
		var site = data.site || null;
		var live = data.live || {};
		var livePlayer = live.playerServer || {};
		var liveRealtime = live.realtime || {};
		var liveTotals = liveRealtime.totals || {};
		var rangeDays = Number(data.days) || days;

		var liveSection = createSection("Live overview");
		var liveSummary = liveSection.appendChild(document.createElement("div"));
		liveSummary.className = "analytics-summary";
		addStat(liveSummary, "Realtime sockets", liveTotals.activeSockets);
		addStat(liveSummary, "Unique IPs online", live.uniqueIps);
		addStat(liveSummary, "Accounts online", live.uniqueAccounts);
		addStat(liveSummary, "Active sessions", livePlayer.onlineSessions);
		addStat(liveSummary, "Logged-in accounts", livePlayer.onlineAccounts);
		addStat(liveSummary, "Active rooms", liveTotals.activeRooms);
		addStat(liveSummary, "Healthy realtime servers", liveRealtime.healthyServers);

		var siteSection = createSection("Site and drawings");
		var siteSummary = siteSection.appendChild(document.createElement("div"));
		siteSummary.className = "analytics-summary";
		if (site) {
			addStat(siteSummary, "Registered accounts", site.totalAccounts);
			addStat(siteSummary, "Active accounts (30d)", site.activeAccounts30d);
			addStat(siteSummary, "Published drawings", site.publishedDrawings);
			addStat(siteSummary, "New drawings (30d)", site.newDrawings30d);
			addStat(siteSummary, "Contest entries", site.contestEntries);
			addStat(siteSummary, "Stored sessions", site.storedSessions);
			addStat(siteSummary, "Sessions seen (30d)", site.sessionsSeen30d);
		} else {
			addEmpty(siteSection, "Site statistics are unavailable.");
		}

		var periodSection = createSection("Last " + rangeDays + " days");
		var summary = periodSection.appendChild(document.createElement("div"));
		summary.className = "analytics-summary";
		addStat(summary, "Pageviews", totals.pageviews);
		addStat(summary, "Conversions", totals.conversions);
		addStat(summary, "Events", totals.events);

		var liveErrors = live.errors || [];
		if (liveErrors.length) {
			addNote(liveSection, "Some live data could not be loaded: " + liveErrors.join(" "));
		}

		var ipSection = createSection("Connected IPs");
		var ipRows = (live.ips || []).map(function (entry) {
			return [
				entry.ip || "-",
				formatNumber(entry.sockets),
				formatNumber(entry.sessions),
				formatAccounts(entry.accounts),
				formatRooms(entry.rooms),
				formatTimestamp(entry.lastSeenAt)
			];
		});
		if (!ipRows.length) {
			addEmpty(ipSection, "No active realtime connections or logged-in sessions reported.");
		} else {
			if (ipRows.length >= 200) addNote(ipSection, "Showing the first 200 connected IPs.");
			addTable(ipSection, ["IP", "Sockets", "Sessions", "Accounts", "Rooms", "Last seen"], ipRows);
		}

		var sessionsSection = createSection("Logged-in sessions");
		var sessionRows = (live.sessions || []).map(function (session) {
			return [
				session.username || "(unnamed)",
				session.userId ? "#" + session.userId : "-",
				session.ip || "-",
				formatTimestamp(session.lastSeenAt),
				formatTimestamp(session.createdAt),
				formatText(session.userAgent || "-", 72)
			];
		});
		if (!sessionRows.length) {
			addEmpty(sessionsSection, "No active player-server sessions reported.");
		} else {
			if (sessionRows.length >= 200) addNote(sessionsSection, "Showing the most recent 200 active sessions.");
			addTable(sessionsSection, ["Account", "User", "IP", "Last seen", "Started", "Client"], sessionRows);
		}

		var roomsSection = createSection("Active rooms");
		var roomRows = (liveRealtime.rooms || []).map(function (room) {
			return [
				room.room || "-",
				formatNumber(room.sockets),
				formatNumber(room.accounts),
				formatNumber(room.guests),
				formatNumber(room.uniqueIps)
			];
		});
		if (!roomRows.length) {
			addEmpty(roomsSection, liveRealtime.ok ? "No active rooms reported." : "Realtime room data is unavailable.");
		} else {
			addTable(roomsSection, ["Room", "Sockets", "Accounts", "Guests", "Unique IPs"], roomRows);
		}

		var serverSection = createSection("Realtime servers");
		var serverRows = (liveRealtime.servers || []).map(function (server) {
			if (!server.ok) {
				return [server.url || "-", "Unavailable", "-", "-", "-", "-", server.error || "-"];
			}
			return [
				server.url || "-",
				"OK",
				formatNumber(server.activeSockets),
				formatNumber(server.activeRooms),
				formatNumber(server.uniqueIps),
				formatNumber(server.uniqueAccounts),
				formatNumber(server.connectionsTotal)
			];
		});
		if (!serverRows.length) {
			addEmpty(serverSection, "No realtime servers reported.");
		} else {
			addTable(serverSection, ["Server", "Status", "Sockets", "Rooms", "Unique IPs", "Accounts", "Connections total"], serverRows);
		}

		var chartSection = createSection("Daily activity (last " + rangeDays + " days)");
		renderChart(chartSection, data.daily || []);

		var rows = data.rows || [];
		function renderTable(title, metric) {
			var allEntries = rows.filter(function (row) {
				return row.metric === metric;
			});
			var total = 0;
			for (var t = 0; t < allEntries.length; t++) total += Number(allEntries[t].count) || 0;
			var entries = allEntries.sort(function (a, b) {
				return (Number(b.count) || 0) - (Number(a.count) || 0);
			}).slice(0, 12);
			var section = createSection(title);
			if (!entries.length) {
				addEmpty(section, "No data yet.");
				return;
			}
			var tableRows = entries.map(function (entry) {
				var count = Number(entry.count) || 0;
				var share = total > 0 ? ((count / total) * 100).toFixed(1) + "%" : "0%";
				return [entry.dimension, formatNumber(count), share];
			});
			addTable(section, ["Name", "Count", "Share"], tableRows);
		}
		renderTable("Top pages", "pageview");
		renderTable("Traffic sources", "traffic_source");
		renderTable("Top events", "event");

		updatedLabel.textContent = data.generatedAt ? "Updated " + new Date(data.generatedAt).toISOString().slice(11, 19) + " UTC" : "";
	}

	function load() {
		setStatus("Loading analytics...", false);
		refreshButton.disabled = true;
		self.account.getAnalyticsSummary(days, function (err, data) {
			refreshButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load analytics.", true);
				return;
			}
			renderData(data);
			var liveErrors = data.live && data.live.errors ? data.live.errors : [];
			if (liveErrors.length) {
				setStatus("Loaded analytics; some live data is unavailable.", false);
			} else {
				setStatus("", false);
			}
		});
	}

	rangeSelect.addEventListener("change", function () {
		days = parseInt(rangeSelect.value, 10) || 30;
		load();
	});
	refreshButton.addEventListener("click", load);
	load();
};

DrawTogether.prototype.openObservabilityWindow = function openObservabilityWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".observability-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Server status" });
	windowDom.classList.add("observability-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content observability-content";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "observability-toolbar";
	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button observability-refresh";
	refreshButton.textContent = "Refresh status";
	var updatedLabel = toolbar.appendChild(document.createElement("span"));
	updatedLabel.className = "observability-updated";

	var status = content.appendChild(document.createElement("div"));
	status.className = "observability-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var body = content.appendChild(document.createElement("div"));
	body.className = "observability-body";

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "observability-status" + (isError ? " error" : "");
	}

	function formatDuration(ms) {
		var value = Number(ms);
		if (!isFinite(value) || value <= 0) return "0ms";
		if (value < 1000) return Math.round(value) + "ms";
		var seconds = Math.floor(value / 1000);
		if (seconds < 60) return seconds + "s";
		var minutes = Math.floor(seconds / 60);
		if (minutes < 60) return minutes + "m " + (seconds % 60) + "s";
		var hours = Math.floor(minutes / 60);
		if (hours < 24) return hours + "h " + (minutes % 60) + "m";
		return Math.floor(hours / 24) + "d " + (hours % 24) + "h";
	}

	function formatBytes(bytes) {
		var value = Number(bytes);
		if (!isFinite(value) || value <= 0) return "0 B";
		if (value < 1024) return Math.round(value) + " B";
		if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
		if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + " MB";
		return (value / 1024 / 1024 / 1024).toFixed(1) + " GB";
	}

	function formatValue(value) {
		if (value === true) return "Yes";
		if (value === false) return "No";
		if (value === null || value === undefined || value === "") return "-";
		return String(value);
	}

	function createBadge(ok, okText, badText) {
		var badge = document.createElement("span");
		badge.className = "observability-badge " + (ok ? "ok" : "degraded");
		badge.textContent = ok ? (okText || "OK") : (badText || "Degraded");
		return badge;
	}

	function createSection(title) {
		var section = body.appendChild(document.createElement("section"));
		section.className = "observability-section";
		var heading = section.appendChild(document.createElement("h3"));
		heading.textContent = title;
		return section;
	}

	function createStats(section, entries) {
		var wrap = section.appendChild(document.createElement("div"));
		wrap.className = "observability-stats";
		for (var k = 0; k < entries.length; k++) {
			var card = wrap.appendChild(document.createElement("div"));
			card.className = "observability-stat";
			var value = card.appendChild(document.createElement("strong"));
			value.textContent = formatValue(entries[k][1]);
			var label = card.appendChild(document.createElement("span"));
			label.textContent = entries[k][0];
		}
	}

	function createGrid(container, pairs) {
		var grid = container.appendChild(document.createElement("div"));
		grid.className = "observability-grid";
		for (var k = 0; k < pairs.length; k++) {
			var label = grid.appendChild(document.createElement("span"));
			label.className = "observability-label";
			label.textContent = pairs[k][0];
			var value = grid.appendChild(document.createElement("span"));
			value.className = "observability-value";
			value.textContent = formatValue(pairs[k][1]);
		}
		return grid;
	}

	function createTable(section, headers, rows) {
		if (!rows.length) {
			var empty = section.appendChild(document.createElement("p"));
			empty.className = "observability-empty";
			empty.textContent = "No data reported.";
			return;
		}
		var table = section.appendChild(document.createElement("table"));
		table.className = "observability-table";
		var head = table.appendChild(document.createElement("thead"));
		var headRow = head.appendChild(document.createElement("tr"));
		for (var h = 0; h < headers.length; h++) {
			var th = headRow.appendChild(document.createElement("th"));
			th.textContent = headers[h];
		}
		var tbody = table.appendChild(document.createElement("tbody"));
		for (var k = 0; k < rows.length; k++) {
			var row = tbody.appendChild(document.createElement("tr"));
			for (var c = 0; c < rows[k].length; c++) {
				var cell = row.appendChild(document.createElement("td"));
				cell.textContent = formatValue(rows[k][c]);
			}
		}
	}

	function roomListText(rooms) {
		var names = Object.keys(rooms || {});
		if (!names.length) return "No rooms";
		names.sort();
		return names.map(function (name) { return name + " (" + rooms[name] + ")"; }).join(", ");
	}

	function renderServiceSummary(services) {
		var section = createSection("Services");
		var player = services.playerServer || {};
		var lb = services.loadBalancer || {};
		var rt = services.realtime || {};
		var image = services.imageServer || {};
		var rows = [
			["Player server", player.ok ? "OK" : "Degraded", "-", "Sessions: " + (player.onlineSessions || 0) + ", accounts: " + (player.onlineAccounts || 0)],
			["Load balancer", lb.ok ? "OK" : "Degraded", lb.ok ? formatDuration(lb.latencyMs) : formatValue(lb.error), lb.ok && lb.data ? String((lb.data.servers || []).length) + " registered server(s)" : formatValue(lb.error)],
			["Realtime", rt.ok ? "OK" : "Degraded", formatDuration(rt.latencyMs), rt.ok ? String(rt.healthyServers) + "/" + String((rt.servers || []).length) + " server(s) healthy" : formatValue(rt.error)],
			["Image server", image.ok ? "OK" : "Degraded", image.ok ? formatDuration(image.latencyMs) : formatValue(image.error), image.ok && image.data ? formatBytes(image.data.chunkCache && image.data.chunkCache.bytes) + " cached" : formatValue(image.error)]
		];
		createTable(section, ["Service", "Status", "Latency", "Summary"], rows);
	}

	function renderLoadBalancer(lb) {
		var section = createSection("Load balancer");
		if (!lb || !lb.ok || !lb.data) {
			var error = section.appendChild(document.createElement("p"));
			error.className = "observability-empty";
			error.textContent = lb && lb.error ? "Load balancer unavailable: " + lb.error : "Load balancer unavailable.";
			return;
		}
		var data = lb.data;
		createStats(section, [
			["Registered servers", (data.servers || []).length],
			["Stale registrations", data.staleRegistrations || 0],
			["Placement requests", data.metrics.placement.requests],
			["Capacity bypass allowed", data.metrics.placement.capacityBypassAllowed]
		]);

		var serverRows = (data.servers || []).map(function (server) {
			return [
				server.url,
				server.players,
				server.roomCount,
				server.load,
				server.overloaded ? "Yes" : "No",
				server.stale ? "Stale" : formatDuration(server.lastHeartbeatAgeMs)
			];
		});
		createTable(section, ["Server", "Players", "Rooms", "Load", "Overloaded", "Heartbeat"], serverRows);

		var roomSection = section.appendChild(document.createElement("div"));
		roomSection.className = "observability-subsection";
		var roomHeading = roomSection.appendChild(document.createElement("h4"));
		roomHeading.textContent = "Room placement";
		for (var s = 0; s < (data.servers || []).length; s++) {
			var server = data.servers[s];
			var serverRow = roomSection.appendChild(document.createElement("div"));
			serverRow.className = "observability-server";
			var serverHead = serverRow.appendChild(document.createElement("strong"));
			serverHead.textContent = server.url;
			var roomText = serverRow.appendChild(document.createElement("div"));
			roomText.className = "observability-rooms";
			roomText.textContent = roomListText(server.rooms);
		}
		if (!(data.servers || []).length) {
			var none = roomSection.appendChild(document.createElement("p"));
			none.className = "observability-empty";
			none.textContent = "No realtime servers registered.";
		}

		var metricsSection = section.appendChild(document.createElement("div"));
		metricsSection.className = "observability-subsection";
		var metricsHeading = metricsSection.appendChild(document.createElement("h4"));
		metricsHeading.textContent = "Placement and entitlement metrics";
		createGrid(metricsSection, [
			["Placement requests", data.metrics.placement.requests],
			["Below soft cap allowed", data.metrics.placement.belowSoftAllowed],
			["Entitlement checks", data.metrics.placement.entitlementChecks],
			["Premium allowed", data.metrics.placement.premiumAllowed],
			["Bypass allowed", data.metrics.placement.capacityBypassAllowed],
			["Room full rejected", data.metrics.placement.roomFullRejected],
			["Entitlement unavailable", data.metrics.placement.entitlementUnavailable],
			["Entitlement cache hits", data.metrics.entitlements.cacheHits],
			["Entitlement cache misses", data.metrics.entitlements.cacheMisses],
			["Entitlement upstream requests", data.metrics.entitlements.upstreamRequests],
			["Entitlement upstream errors", data.metrics.entitlements.upstreamErrors],
			["Entitlement cache entries", data.metrics.entitlements.cacheEntries],
			["Runtime settings loaded", data.metrics.runtimeSettings.loaded],
			["Runtime room caps (soft/hard)", data.metrics.runtimeSettings.settings.roomSoftCap + " / " + data.metrics.runtimeSettings.settings.roomHardCap]
		]);

		var handoffSection = section.appendChild(document.createElement("div"));
		handoffSection.className = "observability-subsection";
		var handoffHeading = handoffSection.appendChild(document.createElement("h4"));
		handoffHeading.textContent = "Rebalance and handoff";
		createGrid(handoffSection, [
			["Rebalance checks", data.metrics.handoff.rebalanceChecks],
			["Rebalances triggered", data.metrics.handoff.rebalancesTriggered],
			["Active rooms skipped", data.metrics.handoff.activeRoomsSkipped],
			["Empty rooms moved", data.metrics.handoff.emptyRoomsRetargeted],
			["Active rooms kept", data.metrics.handoff.activeRoomKeeps],
			["Active close-room skips", data.metrics.handoff.closeRoomActiveSkips],
			["Close-room requests", data.metrics.handoff.closeRoomRequests],
			["Close-room successes", data.metrics.handoff.closeRoomSuccesses],
			["Close-room errors", data.metrics.handoff.closeRoomErrors],
			["Active server leases", data.metrics.registry.activeLeases],
			["Draining servers", data.metrics.registry.drainingServers],
			["Lease lost events", data.metrics.registry.leaseLost],
			["Registry reloaded servers", data.metrics.registry.reloadedServers],
			["Registry persist errors", data.metrics.registry.persistErrors]
		]);

		var eventsSection = section.appendChild(document.createElement("div"));
		eventsSection.className = "observability-subsection";
		var eventsHeading = eventsSection.appendChild(document.createElement("h4"));
		eventsHeading.textContent = "Recent events";
		var events = data.recentEvents || [];
		if (!events.length) {
			var noEvents = eventsSection.appendChild(document.createElement("p"));
			noEvents.className = "observability-empty";
			noEvents.textContent = "No recent events.";
		} else {
			var eventList = eventsSection.appendChild(document.createElement("ul"));
			eventList.className = "observability-events";
			for (var e = events.length - 1; e >= 0; e--) {
				var item = eventList.appendChild(document.createElement("li"));
				var eventTime = events[e].at ? new Date(events[e].at).toISOString().slice(11, 19) : "--:--:--";
				item.textContent = eventTime + " [" + events[e].type + "] " + events[e].message;
			}
		}
	}

	function renderRealtime(realtime) {
		var section = createSection("Realtime");
		if (!realtime || !realtime.ok) {
			var error = section.appendChild(document.createElement("p"));
			error.className = "observability-empty";
			error.textContent = realtime && realtime.error ? "Realtime degraded: " + realtime.error : "Realtime unavailable.";
			if (!realtime || !(realtime.servers || []).length) return;
		}
		var servers = (realtime && realtime.servers) || [];
		if (!servers.length) {
			var empty = section.appendChild(document.createElement("p"));
			empty.className = "observability-empty";
			empty.textContent = "No realtime servers reported.";
			return;
		}
		for (var k = 0; k < servers.length; k++) {
			(function (server) {
				var card = section.appendChild(document.createElement("div"));
				card.className = "observability-server-card";
				var header = card.appendChild(document.createElement("div"));
				header.className = "observability-card-header";
				var title = header.appendChild(document.createElement("strong"));
				title.textContent = server.url;
				header.appendChild(createBadge(server.ok, "OK", "Unreachable"));
				if (!server.ok) {
					var errorText = card.appendChild(document.createElement("p"));
					errorText.className = "observability-empty";
					errorText.textContent = server.error || "Realtime status unavailable.";
					return;
				}
				var metrics = server.metrics || {};
				var overload = metrics.overload || {};
				var lag = metrics.eventLoopLagMs || {};
				var memory = metrics.memoryMB || {};
				var entitlements = metrics.entitlements || {};
				var cleanup = metrics.roomCleanup || {};
				var roomProtection = metrics.roomProtection || {};
				var appliedSettings = metrics.runtimeSettings || {};
				createStats(card, [
					["Active sockets", metrics.activeSockets],
					["Active rooms", metrics.activeRooms],
					["Uptime", formatDuration(metrics.uptimeMs)],
					["Event loop avg", String(lag.avg || 0) + "ms"]
				]);
				createGrid(card, [
					["Overload active", overload.active],
					["Overload reason", overload.reason || "-"],
					["Room limit", overload.roomLimit],
					["Normal room limit", overload.normalRoomLimit],
					["Overload activations", overload.activations],
					["Rejected joins", overload.rejectedJoins],
					["Event loop lag last", String(lag.last || 0) + "ms"],
					["Event loop lag max", String(lag.max || 0) + "ms"],
					["Memory RSS", String(memory.rss || 0) + "MB"],
					["Memory heap used", String(memory.heapUsed || 0) + "MB"],
					["Entitlement checks", entitlements.checks],
					["Entitlement failures", entitlements.failures],
					["Bypass grants", entitlements.capacityBypassGrants],
					["Bypass join allows", entitlements.capacityBypassJoinAllows],
					["Bypass current", entitlements.capacityBypassCurrent],
					["Protected-region failures", roomProtection.failures],
					["Protected-region retries", roomProtection.retries],
					["Pending protected-region retries", roomProtection.pendingRetries],
					["Room cleanup errors", cleanup.errors],
					["Runtime settings loaded", appliedSettings.loaded],
					["Connections total", metrics.connectionsTotal],
					["Disconnections total", metrics.disconnectionsTotal]
				]);
			})(servers[k]);
		}
	}

	function renderImageServer(image) {
		var section = createSection("Image server");
		if (!image || !image.ok || !image.data) {
			var error = section.appendChild(document.createElement("p"));
			error.className = "observability-empty";
			error.textContent = image && image.error ? "Image server unavailable: " + image.error : "Image server unavailable.";
			return;
		}
		var cache = image.data.chunkCache || {};
		createStats(section, [
			["Cache entries", cache.entries],
			["Cache size", formatBytes(cache.bytes)],
			["Cache hits", cache.hits],
			["Cache misses", cache.misses]
		]);
		createGrid(section, [
			["Cache max size", formatBytes(cache.maxBytes)],
			["Cache max entry", formatBytes(cache.maxEntryBytes)],
			["Cache evictions", cache.evictions],
			["Cache invalidations", cache.invalidations],
			["Uptime", formatDuration(image.data.uptimeMs)]
		]);
	}

	function renderPlayerServer(player) {
		var section = createSection("Player server");
		player = player || {};
		createStats(section, [
			["Online sessions", player.onlineSessions || 0],
			["Online accounts", player.onlineAccounts || 0],
			["Uptime", formatDuration(player.uptimeMs)],
			["Memory RSS", String((player.memoryMB && player.memoryMB.rss) || 0) + "MB"]
		]);
		createGrid(section, [
			["Heap used", String((player.memoryMB && player.memoryMB.heapUsed) || 0) + "MB"],
			["Heap total", String((player.memoryMB && player.memoryMB.heapTotal) || 0) + "MB"],
			["External", String((player.memoryMB && player.memoryMB.external) || 0) + "MB"]
		]);
	}

	function renderData(snapshot) {
		body.textContent = "";
		var services = snapshot.services || {};
		var overview = createSection("Overview");
		var header = overview.appendChild(document.createElement("div"));
		header.className = "observability-overall";
		var overallLabel = header.appendChild(document.createElement("strong"));
		overallLabel.textContent = "Overall status";
		header.appendChild(createBadge(snapshot.overall === "ok", "Healthy", "Degraded"));
		var degraded = snapshot.degradedServices || [];
		if (degraded.length) {
			var degradedText = overview.appendChild(document.createElement("p"));
			degradedText.className = "observability-empty";
			degradedText.textContent = "Degraded services: " + degraded.join(", ");
		}
		renderServiceSummary(services);
		renderLoadBalancer(services.loadBalancer);
		renderRealtime(services.realtime);
		renderImageServer(services.imageServer);
		renderPlayerServer(services.playerServer);
		updatedLabel.textContent = snapshot.generatedAt ? "Updated " + new Date(snapshot.generatedAt).toISOString().slice(11, 19) : "";
	}

	function load() {
		setStatus("Loading server status...", false);
		refreshButton.disabled = true;
		self.account.getAdminObservability(function (err, data) {
			refreshButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load server status.", true);
				return;
			}
			renderData(data.snapshot || {});
			setStatus("", false);
		});
	}

	refreshButton.addEventListener("click", load);
	load();
};

DrawTogether.prototype.openAdminSettingsWindow = function openAdminSettingsWindow() {
	var self = this;
	if (!this.account.isAdmin()) {
		this.warnUser("Admin only.");
		return;
	}

	var existing = this.gui.container.querySelector(".admin-settings-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Admin settings" });
	windowDom.classList.add("admin-settings-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content observability-content admin-settings-content";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "observability-toolbar";
	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button admin-settings-refresh";
	refreshButton.textContent = "Refresh settings";
	var updatedLabel = toolbar.appendChild(document.createElement("span"));
	updatedLabel.className = "observability-updated";

	var status = content.appendChild(document.createElement("div"));
	status.className = "observability-status admin-settings-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var body = content.appendChild(document.createElement("div"));
	body.className = "admin-settings-body";

	var settingsSection = body.appendChild(document.createElement("section"));
	settingsSection.className = "observability-section admin-settings-section";
	var settingsHeading = settingsSection.appendChild(document.createElement("h3"));
	settingsHeading.textContent = "Runtime settings";
	var settingsNote = settingsSection.appendChild(document.createElement("p"));
	settingsNote.className = "observability-empty";
	settingsNote.textContent = "Changes apply to the load balancer and realtime servers within about 15 seconds without restarting them. Bypass changes may take up to 15 seconds to reach capacity caches.";
	var settingsRows = settingsSection.appendChild(document.createElement("div"));
	settingsRows.className = "admin-settings-rows";
	var saveRow = settingsSection.appendChild(document.createElement("div"));
	saveRow.className = "admin-settings-save-row";
	var saveReason = saveRow.appendChild(document.createElement("input"));
	saveReason.type = "text";
	saveReason.maxLength = 500;
	saveReason.placeholder = "Reason for settings change (required)";
	saveReason.className = "admin-settings-reason";
	saveReason.setAttribute("aria-label", "Reason for settings change");
	var saveButton = saveRow.appendChild(document.createElement("button"));
	saveButton.type = "button";
	saveButton.className = "drawtogether-button admin-settings-save";
	saveButton.textContent = "Save settings";

	var accountSection = body.appendChild(document.createElement("section"));
	accountSection.className = "observability-section admin-settings-section";
	var accountHeading = accountSection.appendChild(document.createElement("h3"));
	accountHeading.textContent = "Capacity bypass accounts";
	var accountRow = accountSection.appendChild(document.createElement("div"));
	accountRow.className = "admin-settings-account-row";
	var accountQuery = accountRow.appendChild(document.createElement("input"));
	accountQuery.type = "text";
	accountQuery.maxLength = 128;
	accountQuery.placeholder = "Account ID or exact username";
	accountQuery.className = "admin-account-query";
	accountQuery.setAttribute("aria-label", "Account ID or username");
	var lookupButton = accountRow.appendChild(document.createElement("button"));
	lookupButton.type = "button";
	lookupButton.className = "drawtogether-button admin-account-lookup";
	lookupButton.textContent = "Look up account";
	var bypassReason = accountRow.appendChild(document.createElement("input"));
	bypassReason.type = "text";
	bypassReason.maxLength = 500;
	bypassReason.placeholder = "Reason for bypass change (required)";
	bypassReason.className = "admin-bypass-reason";
	bypassReason.setAttribute("aria-label", "Reason for capacity bypass change");
	var accountResult = accountSection.appendChild(document.createElement("div"));
	accountResult.className = "admin-account-result";

	var auditSection = body.appendChild(document.createElement("section"));
	auditSection.className = "observability-section admin-settings-section";
	var auditHeading = auditSection.appendChild(document.createElement("h3"));
	auditHeading.textContent = "Recent admin audit";
	var auditContainer = auditSection.appendChild(document.createElement("div"));
	auditContainer.className = "admin-audit-container";

	var currentInputs = {};

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "observability-status admin-settings-status" + (isError ? " error" : "");
	}

	function formatDate(value) {
		if (!value) return "-";
		var date = new Date(value);
		if (isNaN(date.getTime())) return "-";
		return date.toISOString().replace("T", " ").slice(0, 19) + " UTC";
	}

	function renderSettings(settings) {
		settingsRows.textContent = "";
		currentInputs = {};
		for (var k = 0; k < (settings || []).length; k++) {
			(function (setting) {
				var row = settingsRows.appendChild(document.createElement("div"));
				row.className = "admin-settings-row";
				var label = row.appendChild(document.createElement("label"));
				label.className = "admin-settings-label";
				label.textContent = setting.label + " (" + setting.key + ")";
				var description = row.appendChild(document.createElement("div"));
				description.className = "admin-settings-description";
				description.textContent = setting.description + " Default: " + setting.defaultValue + ", range " + setting.min + "-" + setting.max + ". Source: " + setting.source + ".";
				var input = row.appendChild(document.createElement("input"));
				input.type = "number";
				input.min = String(setting.min);
				input.max = String(setting.max);
				input.step = "1";
				input.value = String(setting.value);
				input.className = "admin-settings-input";
				input.setAttribute("aria-label", setting.label);
				currentInputs[setting.key] = { input: input, setting: setting };
			})(settings[k]);
		}
	}

	function renderAudit(audit) {
		auditContainer.textContent = "";
		if (!audit || !audit.length) {
			var empty = auditContainer.appendChild(document.createElement("p"));
			empty.className = "observability-empty";
			empty.textContent = "No admin audit entries yet.";
			return;
		}
		var table = auditContainer.appendChild(document.createElement("table"));
		table.className = "observability-table admin-audit-table";
		var head = table.appendChild(document.createElement("thead"));
		var headRow = head.appendChild(document.createElement("tr"));
		var headers = ["Time", "Admin", "Action", "Target", "Change", "Reason"];
		for (var h = 0; h < headers.length; h++) {
			var th = headRow.appendChild(document.createElement("th"));
			th.textContent = headers[h];
		}
		var tbody = table.appendChild(document.createElement("tbody"));
		for (var k = 0; k < audit.length; k++) {
			var entry = audit[k];
			var row = tbody.appendChild(document.createElement("tr"));
			var values = [
				formatDate(entry.createdAt),
				entry.actorName + " (#" + entry.actorId + ")",
				entry.action,
				entry.targetType + ":" + (entry.targetId || "-"),
				(entry.oldValue === null || entry.oldValue === undefined ? "-" : entry.oldValue) + " -> " + (entry.newValue === null || entry.newValue === undefined ? "-" : entry.newValue),
				entry.reason || ""
			];
			for (var c = 0; c < values.length; c++) {
				var cell = row.appendChild(document.createElement("td"));
				cell.textContent = String(values[c]);
			}
		}
	}

	function renderAccount(account) {
		accountResult.textContent = "";
		if (!account) return;
		var card = accountResult.appendChild(document.createElement("div"));
		card.className = "admin-account-card";
		var heading = card.appendChild(document.createElement("strong"));
		heading.textContent = "#" + account.id + " " + account.username;
		var details = card.appendChild(document.createElement("div"));
		details.className = "admin-account-details";
		details.textContent = "Role: " + account.role + " | Premium: " + (account.premium ? "yes" : "no") + " | Capacity bypass: " + (account.capacityBypass ? "enabled" : "disabled");
		var button = card.appendChild(document.createElement("button"));
		button.type = "button";
		button.className = "drawtogether-button admin-bypass-action";
		button.textContent = account.capacityBypass ? "Revoke capacity bypass" : "Grant capacity bypass";
		button.addEventListener("click", function () {
			var reason = bypassReason.value.trim();
			if (!reason) {
				setStatus("Enter a reason for the capacity bypass change.", true);
				return;
			}
			button.disabled = true;
			setStatus("Saving capacity bypass...", false);
			self.account.adminSetCapacityBypass(account.id, !account.capacityBypass, reason, function (err, data) {
				button.disabled = false;
				if (err || !data || data.error) {
					setStatus(err || (data && data.error) || "Could not update capacity bypass.", true);
					return;
				}
				var updated = data.result && data.result.account ? data.result.account : account;
				renderAccount(updated);
				setStatus(data.result && data.result.changed ? "Capacity bypass updated for #" + updated.id + "." : "Capacity bypass was already in that state.", false);
				bypassReason.value = "";
				self.account.getAdminSettings(function (auditErr, stateData) {
					if (!auditErr && stateData && !stateData.error) renderAudit(stateData.audit || []);
				});
			});
		});
		accountResult.appendChild(card);
	}

	function saveSettings() {
		var changes = {};
		var changeCount = 0;
		for (var key in currentInputs) {
			if (!Object.prototype.hasOwnProperty.call(currentInputs, key)) continue;
			var entry = currentInputs[key];
			var rawValue = entry.input.value.trim();
			var parsedValue = Number(rawValue);
			if (!rawValue || !isFinite(parsedValue) || Math.floor(parsedValue) !== parsedValue) {
				setStatus("Enter a whole number for " + entry.setting.label + ".", true);
				entry.input.focus();
				return;
			}
			if (parsedValue !== Number(entry.setting.value)) {
				changes[key] = parsedValue;
				changeCount++;
			}
		}
		if (!changeCount) {
			setStatus("No setting values changed.", false);
			return;
		}
		var reason = saveReason.value.trim();
		if (!reason) {
			setStatus("Enter a reason for the settings change.", true);
			return;
		}
		saveButton.disabled = true;
		setStatus("Saving runtime settings...", false);
		self.account.updateAdminSettings(changes, reason, function (err, data) {
			saveButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not save runtime settings.", true);
				return;
			}
			renderSettings(data.settings || []);
			renderAudit(data.audit || []);
			saveReason.value = "";
			setStatus("Saved " + changeCount + " runtime setting(s). Services refresh within about 15 seconds.", false);
		});
	}

	function lookupAccount() {
		var query = accountQuery.value.trim();
		if (!query) {
			setStatus("Enter an account ID or username.", true);
			return;
		}
		lookupButton.disabled = true;
		setStatus("Looking up account...", false);
		self.account.lookupAdminAccount(query, function (err, data) {
			lookupButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not look up account.", true);
				return;
			}
			accountResult.textContent = "";
			var accounts = data.accounts || [];
			if (!accounts.length) {
				setStatus("No matching account found.", true);
				return;
			}
			setStatus("", false);
			for (var k = 0; k < accounts.length; k++) {
				if (accounts.length === 1) {
					renderAccount(accounts[k]);
				} else {
					var row = accountResult.appendChild(document.createElement("div"));
					row.className = "admin-account-choice";
					var button = row.appendChild(document.createElement("button"));
					button.type = "button";
					button.className = "drawtogether-button";
					button.textContent = "#" + accounts[k].id + " " + accounts[k].username;
					button.addEventListener("click", renderAccount.bind(null, accounts[k]));
					row.appendChild(button);
				}
			}
		});
	}

	function load() {
		setStatus("Loading admin settings...", false);
		refreshButton.disabled = true;
		self.account.getAdminSettings(function (err, data) {
			refreshButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load admin settings.", true);
				return;
			}
			renderSettings(data.settings || []);
			renderAudit(data.audit || []);
			updatedLabel.textContent = "Updated " + new Date().toISOString().slice(11, 19);
			setStatus("", false);
		});
	}

	refreshButton.addEventListener("click", load);
	saveButton.addEventListener("click", saveSettings);
	lookupButton.addEventListener("click", lookupAccount);
	accountQuery.addEventListener("keydown", function (event) {
		if (event.key === "Enter") lookupAccount();
	});
	load();
};

DrawTogether.prototype.createRoomWindow = function createRoomWindow() {
	this.roomWindow = this.container.appendChild(document.createElement("div"));
	this.roomWindow.className = "drawtogether-window drawtogether-roomwindow";

	var roomWindowConentContainer = this.roomWindow.appendChild(document.createElement("div"));
	roomWindowConentContainer.className = "drawtogether-roomwindow-content";
	this.createDialogCloseButton(roomWindowConentContainer, "room window", this.closeRoomWindow.bind(this));

	var roomText = roomWindowConentContainer.appendChild(document.createElement("div"));
	roomText.appendChild(document.createTextNode("Public group rooms:"));
	roomText.className = "drawtogether-room-text"

	this.publicRoomsContainer = roomWindowConentContainer.appendChild(document.createElement("div"));
	this.publicRoomsContainer.className = "drawtogether-publicroomscontainer";

	var roomText = roomWindowConentContainer.appendChild(document.createElement("div"));
	roomText.appendChild(document.createTextNode("Manual room:"))

	roomText.className = "drawtogether-room-text"

	this.roomInput = roomWindowConentContainer.appendChild(document.createElement("input"));
	this.roomInput.type = "text";
	this.roomInput.placeholder = "Room name";

	var roomButton = roomWindowConentContainer.appendChild(document.createElement("button"));
	roomButton.type = "button";
	roomButton.appendChild(document.createTextNode("Create public room"));
	roomButton.className = "drawtogether-button";
	roomButton.addEventListener("click", function (event) {
		if (this.roomInput.value == this.current_room)
			this.changeRoom("main", undefined, 0, 0, true);
		else
			this.changeRoom(this.roomInput.value);
		this.closeRoomWindow();
	}.bind(this));

	var roomButton = roomWindowConentContainer.appendChild(document.createElement("button"));
	roomButton.type = "button";
	roomButton.appendChild(document.createTextNode("Create private room"));
	roomButton.className = "drawtogether-button create-private-room";
	roomButton.addEventListener("click", function (event) {
		this.changeRoom("private_" + randomPrivateRoomSuffix(16), undefined, 0, 0, true);
		this.closeRoomWindow();
	}.bind(this));

	this.roomShareContainer = roomWindowConentContainer.appendChild(document.createElement("div"));
	this.roomShareContainer.className = "drawtogether-room-share";
};

DrawTogether.prototype.setupSymmetryPanel = function setupSymmetryPanel() {
	if (this.symmetryPanel || !this.paint || !this.paintContainer || !this.paint.controls || !this.paint.controls.byName) return;
	var byName = this.paint.controls.byName;
	var modeControl = byName["symmetry-mode"];
	var foldsControl = byName["symmetry-folds"];
	var centerControl = byName["symmetry-center"];
	if (!modeControl || !foldsControl || !centerControl) return;

	var panel = this.paintContainer.appendChild(document.createElement("div"));
	panel.className = "drawtogether-symmetry-panel";
	panel.setAttribute("data-symmetry-mode", "off");

	var toggle = panel.appendChild(document.createElement("button"));
	toggle.type = "button";
	toggle.className = "drawtogether-symmetry-toggle";
	toggle.setAttribute("aria-controls", "drawtogether-symmetry-controls");
	toggle.setAttribute("aria-expanded", "false");

	var title = toggle.appendChild(document.createElement("span"));
	title.className = "drawtogether-symmetry-title";
	title.textContent = "Symmetry";

	var state = toggle.appendChild(document.createElement("span"));
	state.className = "drawtogether-symmetry-state";
	state.textContent = "Off";

	var chevron = toggle.appendChild(document.createElement("span"));
	chevron.className = "drawtogether-symmetry-chevron";
	chevron.setAttribute("aria-hidden", "true");

	var controls = panel.appendChild(document.createElement("div"));
	controls.className = "drawtogether-symmetry-controls";
	controls.id = "drawtogether-symmetry-controls";
	controls.hidden = true;
	controls.appendChild(modeControl.containerAppend);
	controls.appendChild(foldsControl.containerAppend);
	controls.appendChild(centerControl.containerAppend);

	this.symmetryPanel = panel;
	this.symmetryPanelToggle = toggle;
	this.symmetryPanelBody = controls;
	this.symmetryPanelState = state;

	toggle.addEventListener("click", function (event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		this.setSymmetryPanelOpen(this.symmetryPanelBody.hidden);
	}.bind(this));

	this._symmetryPanelOutsideHandler = function (event) {
		if (!this.symmetryPanelBody || this.symmetryPanelBody.hidden) return;
		var target = event && event.target;
		if (this.symmetryPanel && this.symmetryPanel.contains && this.symmetryPanel.contains(target)) return;
		this.setSymmetryPanelOpen(false);
	}.bind(this);
	document.addEventListener("click", this._symmetryPanelOutsideHandler);

	this._symmetryPanelKeyHandler = function (event) {
		if (!this.symmetryPanelBody || this.symmetryPanelBody.hidden) return;
		if (!event || (event.key !== "Escape" && event.keyCode !== 27)) return;
		this.setSymmetryPanelOpen(false);
		if (this.symmetryPanelToggle && typeof this.symmetryPanelToggle.focus === "function") {
			this.symmetryPanelToggle.focus();
		}
	}.bind(this);
	document.addEventListener("keydown", this._symmetryPanelKeyHandler);

	if (typeof this.paint.addEventListener === "function" && !this._paintSymmetryListenerBound) {
		this._paintSymmetryListenerBound = true;
		this.paint.addEventListener("symmetrychange", this.updateSymmetryPanel.bind(this));
	}
	this.updateSymmetryPanel();
};

DrawTogether.prototype.setSymmetryPanelOpen = function setSymmetryPanelOpen(open) {
	if (!this.symmetryPanel || !this.symmetryPanelBody) return;
	open = !!open;
	this.symmetryPanelBody.hidden = !open;
	this.symmetryPanel.classList.toggle("is-open", open);
	if (this.symmetryPanelToggle) {
		this.symmetryPanelToggle.setAttribute("aria-expanded", open ? "true" : "false");
	}
};

DrawTogether.prototype.updateSymmetryPanel = function updateSymmetryPanel() {
	if (!this.symmetryPanel || !this.paint) return;
	var mode = typeof this.paint.normalizeSymmetryMode === "function" ?
		this.paint.normalizeSymmetryMode(this.paint.symmetryMode) : (this.paint.symmetryMode || "off");
	var folds = typeof this.paint.normalizeSymmetryFolds === "function" ?
		this.paint.normalizeSymmetryFolds(this.paint.symmetryFolds) : (this.paint.symmetryFolds || 6);
	var label = "Off";
	if (mode === "vertical") label = "Vertical";
	else if (mode === "horizontal") label = "Horizontal";
	else if (mode === "quad") label = "Quad";
	else if (mode === "radial") label = "Radial \u00b7 " + folds;
	this.symmetryPanel.setAttribute("data-symmetry-mode", mode);
	this.symmetryPanel.classList.toggle("is-active", mode !== "off");
	if (this.symmetryPanelState) this.symmetryPanelState.textContent = label;
	if (this.symmetryPanelToggle) {
		this.symmetryPanelToggle.setAttribute("data-tooltip", "Symmetry guides and mirrored drawing: " + label);
	}
};

DrawTogether.prototype.setupPaintToolbarOrder = function setupPaintToolbarOrder() {
	if (!this.paint || !this.paint.controlContainer) return;
	this.setupPaintToolRailBreakpoint();
	this.restorePaintToolRail();
	var container = this.paint.controlContainer;
	var children = Array.prototype.slice.call(container.children);
	var byName = {};
	var k;
	for (k = 0; k < children.length; k++) {
		var name = children[k].getAttribute && children[k].getAttribute("data-control-name");
		if (name) byName[name] = children[k];
	}
	var colorInput = byName["tool-color"];
	var colorReplacer = null;
	if (colorInput && colorInput.nextElementSibling && colorInput.nextElementSibling.classList.contains("sp-replacer"))
		colorReplacer = colorInput.nextElementSibling;

	var ordered = [];
	for (k = 0; k < this.paintToolbarOrder.length; k++) {
		var controlName = this.paintToolbarOrder[k];
		if (!byName[controlName]) continue;
		ordered.push(byName[controlName]);
		if (controlName === "tool-color" && colorReplacer) ordered.push(colorReplacer);
	}
	for (k = 0; k < children.length; k++) {
		if (ordered.indexOf(children[k]) === -1) ordered.push(children[k]);
	}
	for (k = 0; k < ordered.length; k++) container.appendChild(ordered[k]);
	this.applyPaintToolRail();
};

DrawTogether.prototype.setupPaintToolRailBreakpoint = function setupPaintToolRailBreakpoint() {
	if (this._paintToolRailMediaQuery || typeof window === "undefined" || typeof window.matchMedia !== "function") return;
	var self = this;
	this._paintToolRailMediaQuery = window.matchMedia("(min-width: 1025px)");
	this._paintToolRailMediaHandler = function () {
		self.setupPaintToolbarOrder();
	};
	if (this._paintToolRailMediaQuery.addEventListener) {
		this._paintToolRailMediaQuery.addEventListener("change", this._paintToolRailMediaHandler);
	} else if (this._paintToolRailMediaQuery.addListener) {
		this._paintToolRailMediaQuery.addListener(this._paintToolRailMediaHandler);
	}
};

DrawTogether.prototype.usesDesktopPaintToolRail = function usesDesktopPaintToolRail() {
	if (this._paintToolRailMediaQuery) return !!this._paintToolRailMediaQuery.matches;
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
	return !!window.matchMedia("(min-width: 1025px)").matches;
};

DrawTogether.prototype.restorePaintToolRail = function restorePaintToolRail() {
	var container = this.paint && this.paint.controlContainer;
	var byName = this.paint && this.paint.controls && this.paint.controls.byName;
	if (this.paintToolRail && this.paintToolRail.parentNode) this.paintToolRail.parentNode.removeChild(this.paintToolRail);
	if (this.stampMenu && this.stampMenu.parentNode) this.stampMenu.parentNode.removeChild(this.stampMenu);
	if (this.stampPicker && this.stampPicker.parentNode) this.stampPicker.parentNode.removeChild(this.stampPicker);
	if (container && byName) {
		var names = this.paintToolRailOrder.concat(this.paintStampToolNames || []);
		for (var k = 0; k < names.length; k++) {
			var control = byName[names[k]];
			if (control && control.containerAppend && control.containerAppend.parentNode !== container)
				container.appendChild(control.containerAppend);
		}
	}
	if (this._paintStampOutsideHandler) {
		document.removeEventListener("click", this._paintStampOutsideHandler);
		this._paintStampOutsideHandler = null;
	}
	if (this._paintStampKeyHandler) {
		document.removeEventListener("keydown", this._paintStampKeyHandler);
		this._paintStampKeyHandler = null;
	}
	this.paintToolRail = null;
	this.stampPicker = null;
	this.stampMenu = null;
	this.stampTrigger = null;
	if (this.paintContainer) this.paintContainer.classList.remove("drawtogether-has-tool-rail");
};

DrawTogether.prototype.applyPaintToolRail = function applyPaintToolRail() {
	if (!this.usesDesktopPaintToolRail() || !this.paint || !this.paint.controlContainer || !this.paintContainer) return;
	var byName = this.paint.controls && this.paint.controls.byName;
	if (!byName) return;
	var rail = document.createElement("div");
	rail.className = "drawtogether-tool-rail";
	rail.setAttribute("aria-label", "Drawing tools");
	for (var k = 0; k < this.paintToolRailOrder.length; k++) {
		var railName = this.paintToolRailOrder[k];
		var control = byName[railName];
		if (!control || !control.containerAppend) continue;
		if (this.paintToolDescriptions && this.paintToolDescriptions[railName] && control.containerAppend.setAttribute) {
			control.containerAppend.setAttribute("data-tooltip", this.paintToolDescriptions[railName]);
		}
		rail.appendChild(control.containerAppend);
	}
	this.paintToolRail = rail;
	this.paintContainer.appendChild(rail);
	this.setupPaintStampPicker(rail);
	this.paintContainer.classList.add("drawtogether-has-tool-rail");
	if (this.paint && typeof this.paint.addEventListener === "function" && !this._paintStampListenerBound) {
		this._paintStampListenerBound = true;
		this.paint.addEventListener("cursorstatechange", this.updatePaintStampPicker.bind(this));
	}
	this.updatePaintStampPicker();
};

DrawTogether.prototype.setupPaintStampPicker = function setupPaintStampPicker(rail) {
	var byName = this.paint && this.paint.controls && this.paint.controls.byName;
	if (!byName || !rail) return;
	var available = [];
	for (var k = 0; k < this.paintStampToolNames.length; k++) {
		var name = this.paintStampToolNames[k];
		if (byName[name] && byName[name].containerAppend) available.push(name);
	}
	if (!available.length) return;
	var self = this;
	var picker = document.createElement("div");
	picker.className = "drawtogether-stamp-picker";
	var trigger = document.createElement("button");
	trigger.type = "button";
	trigger.className = "control-button drawtogether-stamp-trigger";
	trigger.setAttribute("aria-haspopup", "true");
	trigger.setAttribute("aria-expanded", "false");
	trigger.title = "Stamps";
	trigger.setAttribute("data-tooltip", "Stamps");
	var menu = document.createElement("div");
	menu.className = "drawtogether-stamp-menu";
	menu.setAttribute("role", "menu");
	menu.hidden = true;
	for (var i = 0; i < available.length; i++) {
		var control = byName[available[i]];
		var element = control.containerAppend;
		if (element.getAttribute) {
			element.setAttribute("role", "menuitem");
			if (!element.getAttribute("aria-label") && element.title) element.setAttribute("aria-label", element.title);
		}
		menu.appendChild(element);
	}
	menu.addEventListener("click", function () {
		self.setPaintStampMenuOpen(false);
	});
	trigger.addEventListener("click", function (event) {
		if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		self.setPaintStampMenuOpen(menu.hidden);
	});
	picker.appendChild(trigger);
	picker.appendChild(menu);
	rail.appendChild(picker);
	this.stampPicker = picker;
	this.stampTrigger = trigger;
	this.stampMenu = menu;
	this._paintStampOutsideHandler = function (event) {
		if (!self.stampMenu || self.stampMenu.hidden) return;
		var target = event && event.target;
		if (self.stampPicker && self.stampPicker.contains && self.stampPicker.contains(target)) return;
		if (self.stampMenu.contains && self.stampMenu.contains(target)) return;
		self.setPaintStampMenuOpen(false);
	};
	document.addEventListener("click", this._paintStampOutsideHandler);
	this._paintStampKeyHandler = function (event) {
		if (!self.stampMenu || self.stampMenu.hidden) return;
		if (event && (event.key === "Escape" || event.key === "Esc" || event.keyCode === 27)) {
			self.setPaintStampMenuOpen(false);
			if (self.stampTrigger && typeof self.stampTrigger.focus === "function") self.stampTrigger.focus();
		}
	};
	document.addEventListener("keydown", this._paintStampKeyHandler);
	this.paintContainer.appendChild(menu);
};

DrawTogether.prototype.setPaintStampMenuOpen = function setPaintStampMenuOpen(open) {
	if (!this.stampMenu || !this.stampTrigger) return;
	this.stampMenu.hidden = !open;
	this.stampTrigger.setAttribute("aria-expanded", open ? "true" : "false");
	if (!open) return;
	this.stampMenu.style.position = "fixed";
	var rect = this.stampTrigger.getBoundingClientRect();
	var menuWidth = this.stampMenu.offsetWidth || 160;
	var menuHeight = this.stampMenu.offsetHeight || 180;
	var left = rect.right + 6;
	var top = rect.top;
	if (typeof window !== "undefined") {
		if (top + menuHeight > window.innerHeight - 8) top = Math.max(8, window.innerHeight - menuHeight - 8);
		if (left + menuWidth > window.innerWidth - 8) left = Math.max(8, rect.left - menuWidth - 6);
	}
	this.stampMenu.style.left = left + "px";
	this.stampMenu.style.top = top + "px";
};

DrawTogether.prototype.updatePaintStampPicker = function updatePaintStampPicker() {
	if (!this.stampTrigger || !this.paint) return;
	var names = this.paintStampToolNames || [];
	var current = this.paint.current_tool;
	var isStamp = names.indexOf(current) !== -1;
	if (isStamp) this.selectedPaintStamp = current;
	if (!this.selectedPaintStamp || names.indexOf(this.selectedPaintStamp) === -1) this.selectedPaintStamp = names[0];
	var control = this.paint.controls && this.paint.controls.byName && this.paint.controls.byName[this.selectedPaintStamp];
	if (control && control.input) {
		var icon = control.input.textContent || "";
		if (this.stampTrigger.textContent !== icon) this.stampTrigger.textContent = icon;
		var stampName = control.input.title || "Stamp";
		var title = isStamp ? "Stamps (current: " + stampName + ")" : "Choose a stamp tool";
		this.stampTrigger.title = title;
		this.stampTrigger.setAttribute("aria-label", title);
		this.stampTrigger.setAttribute("data-tooltip", title);
		if (this.stampTrigger.classList) this.stampTrigger.classList.toggle("paint-selected-tool", isStamp);
	}
	for (var k = 0; k < names.length; k++) {
		var option = this.paint.controls && this.paint.controls.byName && this.paint.controls.byName[names[k]];
		if (option && option.input && option.input.classList) {
			option.input.classList.toggle("drawtogether-stamp-active", names[k] === this.selectedPaintStamp);
		}
	}
};

DrawTogether.prototype.createControls = function createControls() {
	var controlContainer = this.container.appendChild(document.createElement("div"));
	controlContainer.className = "drawtogether-control-container";
	this.controls = new Controls(controlContainer, this.createControlArray());
	this.controls.byName.name.input.maxLength = 32;
};

DrawTogether.prototype.formLogin = function formLogin() {
	// Login using the data of the account form
	var email = this.emailInput.value;
	var pass = this.passInput.value;
	var rememberMe = !!(this.rememberInput && this.rememberInput.checked);

	this.accountError(undefined); // Reset account error	
	if (!email || !pass) {
		this.accountError("Please enter your email and password.");
		return;
	}

	this.account.login(email, pass, function (err) {
		if (err) {
			this.accountError("Couldn't login: " + err);
			return;
		}

		this.network.socket.emit("uKey", this.account.uKey, this.isAutomaticName());
		this.createAccountWindow();
		this.getFavorites();
	}.bind(this), rememberMe);
};

DrawTogether.prototype.formRegister = function formRegister() {
	var email = this.emailInput.value;
	var pass = this.passInput.value;
	var rememberMe = !!(this.rememberInput && this.rememberInput.checked);

	this.accountError(undefined); // Reset account error	
	if (!email || !pass) {
		this.accountError("Please enter an email and password.");
		return;
	}

	this.account.register(email, pass, function (err) {
		if (err) {
			this.accountError("Couldn't register: " + err);
			return;
		}

		ga("send", "event", "conversion", "register");
		this.network.socket.emit("uKey", this.account.uKey, this.isAutomaticName());
		this.createAccountWindow();
		this.getFavorites();
	}.bind(this), rememberMe);
};

DrawTogether.prototype.accountError = function accountError(msg) {
	while (this.loginMessage.firstChild)
		this.loginMessage.removeChild(this.loginMessage.firstChild);

	if (!msg) return;

	var err = this.loginMessage.appendChild(document.createElement("div"));
	err.className = "drawtogether-error drawtogether-login-error";
	err.appendChild(document.createTextNode(msg));
};

DrawTogether.prototype.accountSuccess = function accountSuccess(success) {
	while (this.loginMessage.firstChild)
		this.loginMessage.removeChild(this.loginMessage.firstChild);

	if (!success) return;

	var msg = this.loginMessage.appendChild(document.createElement("div"));
	msg.className = "drawtogether-success drawtogether-login-success";
	msg.appendChild(document.createTextNode(success));
};

DrawTogether.prototype.uploadImage = function uploadImage(album) {
	// Remove the previous url
	while (this.imgurUrl.firstChild) {
		this.imgurUrl.removeChild(this.imgurUrl.firstChild);
	}
	if (!album) album = "main";
	this.showShareMessage("Uploading...");
	// Let the server upload the drawing to imgur and give us the url back
	this.network.socket.emit("uploadimage", this.preview.toDataURL().split(",")[1], album, function (data) {
		if (data.error) {
			this.showShareError(data.error);
			return;
		}

		this.showImgurUrl(data.url);
	}.bind(this));
};

DrawTogether.prototype.uploadBanImage = function uploadBanImage(callback) {
	var album = "ban";
	var snapshot = this.lastBanSnapshot;
	callback = typeof callback === "function" ? callback : function () {};

	if (!snapshot || snapshot.indexOf(",") === -1) {
		callback("No ban snapshot available.");
		return;
	}

	this.network.socket.emit("uploadimage", snapshot.split(",")[1], album, function (data) {
		data = data || {};
		if (data.error) {
			console.log("ban image error", data.error);
			callback(data.error);
			return;
		}
		console.log("ban image url", data.url);
		callback(null, data.url);
	}.bind(this));
};

DrawTogether.prototype.saveBanEvidence = function saveBanEvidence(banRecords, evidenceUrl) {
	if (!this.account || typeof this.account.setBanEvidence !== "function") return;
	if (!Array.isArray(banRecords) || !evidenceUrl) return;
	for (var k = 0; k < banRecords.length; k++) {
		var record = banRecords[k];
		if (!record || !record.banId || !record.banType) continue;
		this.account.setBanEvidence(record.banType, record.banId, evidenceUrl, function (err) {
			if (err) console.log("ban evidence save error", err);
		});
	}
};

DrawTogether.prototype.showShareError = function showShareError(error) {
	while (this.shareError.firstChild) {
		this.shareError.removeChild(this.shareError.firstChild);
	}

	var errorMessage = this.shareError.appendChild(document.createElement("div"));
	errorMessage.appendChild(document.createTextNode(error));
	errorMessage.className = "drawtogether-error drawtogether-share-error";
};

DrawTogether.prototype.showShareMessage = function showShareMessage(msg) {
	while (this.imgurUrl.firstChild) {
		this.imgurUrl.removeChild(this.imgurUrl.firstChild);
	}

	var urlMessage = this.imgurUrl.appendChild(document.createElement("div"));
	urlMessage.appendChild(document.createTextNode(msg));
	urlMessage.className = "drawtogether-share-url";
};

DrawTogether.prototype.showImgurUrl = function showImgurUrl(url) {
	while (this.imgurUrl.firstChild) {
		this.imgurUrl.removeChild(this.imgurUrl.firstChild);
	}

	var safeUrl = null;
	if (typeof url === "string" && !/[\u0000-\u001f\u007f]/.test(url)) {
		try {
			var parsedUrl = new URL(url);
			if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") safeUrl = parsedUrl.toString();
		} catch (e) {
			safeUrl = null;
		}
	}

	var urlMessage = this.imgurUrl.appendChild(document.createElement("div"));
	urlMessage.appendChild(document.createTextNode("Uploaded on imgur: "));
	if (safeUrl) {
		var urlLink = urlMessage.appendChild(document.createElement("a"));
		urlLink.href = safeUrl;
		urlLink.target = "_blank";
		urlLink.rel = "noopener noreferrer";
		urlLink.appendChild(document.createTextNode(safeUrl));
	} else {
		urlMessage.appendChild(document.createTextNode(String(url || "")));
	}
	urlMessage.className = "drawtogether-share-url";

	if (safeUrl) {
		this.shareToRedditButton.target = "_blank";
		this.shareToRedditButton.rel = "noopener noreferrer";
		this.shareToRedditButton.href = "https://www.reddit.com/r/anondraw/submit?url=" + encodeURIComponent(safeUrl);
	}
};

DrawTogether.prototype.toggleFollow = function toggleFollow() {
	this._autoMoveScreen = !this._autoMoveScreen;

	if (this._autoMoveScreen)
		this.displayMessage("Your screen will now move around automatically.");
	else {
		this.displayMessage("You now have to move the camera manually.");
		this.moveQueue.length = 0;
	}
};

DrawTogether.prototype.createShareWindow = function createShareWindow() {
	var shareWindow = this.container.appendChild(document.createElement("div"));
	shareWindow.className = "drawtogether-sharewindow";
	this.shareWindow = shareWindow;

	var h1 = shareWindow.appendChild(document.createElement("h1"));
	h1.appendChild(document.createTextNode("A new way of sharing"));

	var preview = shareWindow.appendChild(document.createElement("img"));
	preview.className = "drawtogether-preview-canvas";
	preview.alt = "Preview of sharing a drawing";
	preview.src = "images/tutorial/share.gif";

	var close = shareWindow.appendChild(document.createElement("button"));
	close.type = "button";
	close.appendChild(document.createTextNode("Try it out"));
	close.className = "drawtogether-button drawtogether-close-button";
	close.addEventListener("click", this.closeShareWindow.bind(this));
};

DrawTogether.prototype.createModeSelector = function createModeSelector() {
	var selectWindow = this.container.appendChild(document.createElement("div"));
	selectWindow.className = "drawtogether-selectwindow";
	this.selectWindow = selectWindow;

	var title = selectWindow.appendChild(document.createElement("h2"));
	title.className = "drawtogether-selectwindow-title";
	title.textContent = "Where do you want to draw?";

	var subtitle = selectWindow.appendChild(document.createElement("p"));
	subtitle.className = "drawtogether-selectwindow-subtitle";
	subtitle.textContent = "Pick a shared canvas, a private room, or a drawing game.";

	var spawnNote = selectWindow.appendChild(document.createElement("p"));
	spawnNote.className = "drawtogether-selectwindow-spawn-note";
	spawnNote.textContent = "Simple tools are on by default — click All tools in the top bar to show the full toolbar. Public rooms open at the shared spawn; look around first or use the random-spot button to jump to a free drawing spot.";

	var buttonContainer = selectWindow.appendChild(document.createElement("div"));
	buttonContainer.className = "drawtogether-buttoncontainer";

	function createModeButton (imageSrc, titleText, descriptionText, action, options) {
		options = options || {};
		var button = buttonContainer.appendChild(document.createElement("button"));
		button.type = "button";
		button.className = "drawtogether-modeselect-button" + (options.recommended ? " drawtogether-modeselect-primary" : "");
		button.setAttribute("aria-label", titleText + ". " + descriptionText);

		if (options.recommended) {
			var badge = button.appendChild(document.createElement("span"));
			badge.className = "drawtogether-modeselect-badge";
			badge.textContent = "Quick start";
		}

		var image = button.appendChild(document.createElement("img"));
		image.src = imageSrc;
		image.alt = titleText;

		var label = button.appendChild(document.createElement("span"));
		label.className = "drawtogether-modeselect-title";
		label.textContent = titleText;

		var description = button.appendChild(document.createElement("span"));
		description.className = "drawtogether-modeselect-description";
		description.textContent = descriptionText;

		button.addEventListener("click", action);
		return button;
	}

	createModeButton("images/multi.png", "Draw with everyone", "Join the shared public canvas", function () {
		this.changeRoom("main");
		ga("send", "event", "modeselector", "strangers");
		this.selectWindow.style.display = "";
	}.bind(this), { recommended: true });

	createModeButton("images/invite.png", "Sketch alone or with friends", "Create a private room", function () {
		this.settings.room = "private_" + randomPrivateRoomSuffix(16);
		this.changeRoom(this.settings.room, undefined, 0, 0, true);
		ga("send", "event", "modeselector", "private");
		this.selectWindow.style.display = "";
	}.bind(this));

	createModeButton("images/game.png", "Play guess word", "Take turns drawing and guessing", function () {
		this.gui.prompt("With whom would you like to play?", ["Join strangers", "Create private room", "Cancel"], function (whom) {
			if (whom == "Cancel") this.openModeSelector();
			else if (whom == "Join strangers") this.joinGame();
			else if (whom == "Create private room") this.createPrivateGame();
		}.bind(this));
		ga("send", "event", "modeselector", "game");
		this.selectWindow.style.display = "";
	}.bind(this));
};

DrawTogether.prototype.openDiscordWindow = function openDiscordWindow() {
	var discordWindow = this.gui.createWindow({ title: "Voice chat: Discord" });

	var container = discordWindow.appendChild(document.createElement("div"));
	container.innerHTML = '<iframe src="https://discordapp.com/widget?id=187008981837938689&theme=dark" width="350" height="500" allowtransparency="true" frameborder="0"></iframe>';
};

DrawTogether.prototype.openGithub = function openGithub() {
	window.open("https://github.com/Squarific/anondraw");
	ga('send', 'event', 'githubcollab', 'open');
};

DrawTogether.prototype.describeSessionUserAgent = function describeSessionUserAgent(userAgent) {
	if (!userAgent) return "Unknown device";
	var ua = String(userAgent);
	var browser = "Browser";
	if (/Edg\//i.test(ua)) browser = "Edge";
	else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
	else if (/Firefox\//i.test(ua)) browser = "Firefox";
	else if (/Chrome\//i.test(ua)) browser = "Chrome";
	else if (/Safari\//i.test(ua)) browser = "Safari";
	var os = "";
	if (/Windows/i.test(ua)) os = "Windows";
	else if (/Android/i.test(ua)) os = "Android";
	else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
	else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
	else if (/Linux/i.test(ua)) os = "Linux";
	return browser + (os ? " on " + os : "");
};

DrawTogether.prototype.openSessionsWindow = function openSessionsWindow() {
	var self = this;
	if (!this.account || !this.account.uKey) {
		this.openAccountWindow();
		return;
	}

	var existing = this.gui.container.querySelector(".sessions-window");
	if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

	var windowDom = this.gui.createWindow({ title: "Active sessions" });
	windowDom.classList.add("sessions-window");
	var content = windowDom.appendChild(document.createElement("div"));
	content.className = "content sessions-content";

	var intro = content.appendChild(document.createElement("p"));
	intro.className = "sessions-intro";
	intro.textContent = "Devices signed in to your account. Remembered sessions stay signed in for up to 30 days of activity. Revoke any session you do not recognize.";

	var toolbar = content.appendChild(document.createElement("div"));
	toolbar.className = "sessions-toolbar";
	var refreshButton = toolbar.appendChild(document.createElement("button"));
	refreshButton.type = "button";
	refreshButton.className = "drawtogether-button";
	refreshButton.textContent = "Refresh";
	var revokeOthersButton = toolbar.appendChild(document.createElement("button"));
	revokeOthersButton.type = "button";
	revokeOthersButton.className = "drawtogether-button sessions-revoke-others";
	revokeOthersButton.textContent = "Log out other sessions";

	var status = content.appendChild(document.createElement("div"));
	status.className = "sessions-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var list = content.appendChild(document.createElement("div"));
	list.className = "sessions-list";

	function formatTime(value) {
		if (!value) return "Unknown";
		try {
			var date = new Date(Number(value));
			return isNaN(date.getTime()) ? String(value) : date.toLocaleString();
		} catch (e) {
			return String(value);
		}
	}

	function setStatus(message, isError) {
		status.textContent = message || "";
		status.className = "sessions-status" + (isError ? " error" : "");
	}

	function addBadge(container, text, className) {
		var badge = container.appendChild(document.createElement("span"));
		badge.className = "sessions-badge" + (className ? " " + className : "");
		badge.textContent = text;
	}

	function renderSessions(sessions) {
		while (list.firstChild) list.removeChild(list.firstChild);
		if (!sessions || !sessions.length) {
			var empty = list.appendChild(document.createElement("p"));
			empty.className = "sessions-empty";
			empty.textContent = "No active sessions found.";
			return;
		}
		var ordered = sessions.slice().sort(function (a, b) {
			if (!!b.current !== !!a.current) return b.current ? 1 : -1;
			return (Number(b.lastSeenAt) || 0) - (Number(a.lastSeenAt) || 0);
		});
		for (var k = 0; k < ordered.length; k++) {
			(function (session) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "sessions-row" + (session.current ? " sessions-current" : "");
				if (session.userAgent) row.title = session.userAgent;

				var header = row.appendChild(document.createElement("div"));
				header.className = "sessions-row-header";
				var device = header.appendChild(document.createElement("strong"));
				device.className = "sessions-device";
				device.textContent = self.describeSessionUserAgent(session.userAgent);
				var badges = header.appendChild(document.createElement("span"));
				badges.className = "sessions-badges";
				if (session.current) addBadge(badges, "This device", "sessions-badge-current");
				if (session.rememberMe) addBadge(badges, "Remembered 30 days", "sessions-badge-remembered");
				else addBadge(badges, "Short session");

				var meta = row.appendChild(document.createElement("div"));
				meta.className = "sessions-meta";
				var parts = [
					"Last active " + formatTime(session.lastSeenAt),
					"Created " + formatTime(session.createdAt)
				];
				if (session.rememberMe && session.rememberExpiresAt) {
					parts.push("Remembered until " + formatTime(session.rememberExpiresAt));
				} else if (session.expiresAt) {
					parts.push("Session expires " + formatTime(session.expiresAt));
				}
				meta.textContent = parts.join(" \u00b7 ");

				var details = row.appendChild(document.createElement("div"));
				details.className = "sessions-details";
				details.textContent = "IP: " + (session.ip || "Unknown");

				var actions = row.appendChild(document.createElement("div"));
				actions.className = "sessions-actions";
				if (session.current) {
					var currentNote = actions.appendChild(document.createElement("span"));
					currentNote.className = "sessions-current-note";
					currentNote.textContent = "You are using this session";
				} else {
					var revokeButton = actions.appendChild(document.createElement("button"));
					revokeButton.type = "button";
					revokeButton.className = "drawtogether-button sessions-revoke";
					revokeButton.textContent = "Revoke";
					revokeButton.addEventListener("click", function () {
						if (revokeButton.disabled) return;
						revokeButton.disabled = true;
						setStatus("Revoking session...", false);
						self.account.revokeSession(session.id, function (err, data) {
							if (err || !data) {
								revokeButton.disabled = false;
								setStatus(err || "Could not revoke session.", true);
								return;
							}
							loadSessions("Session revoked.", false);
						});
					});
				}
			})(ordered[k]);
		}
	}

	function loadSessions(message, isError) {
		setStatus(message || "Loading sessions...", !!isError);
		self.account.getSessions(function (err, data) {
			if (err || !data) {
				setStatus(err || "Could not load sessions.", true);
				return;
			}
			renderSessions(data.sessions || []);
			setStatus(message || "", !!isError);
		});
	}

	refreshButton.addEventListener("click", function () {
		loadSessions("", false);
	});

	revokeOthersButton.addEventListener("click", function () {
		if (revokeOthersButton.disabled) return;
		revokeOthersButton.disabled = true;
		setStatus("Logging out other sessions...", false);
		self.account.revokeOtherSessions(function (err, data) {
			revokeOthersButton.disabled = false;
			if (err || !data) {
				setStatus(err || "Could not log out other sessions.", true);
				return;
			}
			var count = Number(data.revoked) || 0;
			loadSessions(
				count > 0
					? "Logged out " + count + " other session" + (count === 1 ? "" : "s") + "."
					: "No other sessions to log out.",
				false
			);
		});
	});

	loadSessions("", false);
};

DrawTogether.prototype.openReferralWindow = function openReferralWindow() {
	var referralWindow = this.gui.createWindow({ title: "Referrals" });

	var container = referralWindow.appendChild(document.createElement("div"))
	container.className = "content";

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Referral program"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Want to earn some extra rep and goodies? Why not get your friends to join?"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("If someone registers via your link they will be marked as your referral. Then if they get 10 rep they will become confirmed and you will get a reward."));

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Rewards"));

	var ol = container.appendChild(document.createElement("ol"));

	var features = ["1: You get an extra rep per confirmed referral (always)", "10: you get a nice referral icon to show off", "50: you'll get an anondraw tshirt (no delivery to the moon)", "100: TBA"];
	for (var k = 0; k < features.length; k++) {
		var li = ol.appendChild(document.createElement("li"));
		li.appendChild(document.createTextNode(features[k]));
	}

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("If one of your referrals gets premium, you get it too! (Already have premium? Then you get 10 rep)"));

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Link"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Your link is: "));

	var link = p.appendChild(document.createElement("a"));
	link.appendChild(document.createTextNode("https://www.anondraw.com/?ref=" + this.account.id));
	link.href = "https://www.anondraw.com/?ref=" + this.account.id;
	link.alt = "Your referral link";
	link.title = "Your referral link";
};

DrawTogether.prototype.outlineProtectedRegion = function outlineProtectedRegion(region, ignoreTimeout) {
	//Visible protected areas.
	if (typeof this.outlineRegionTimeout !== "undefined" && !ignoreTimeout) {
		clearTimeout(this.outlineRegionTimeout);
	}
	var startTime = Date.now();
	var loop = function loop() {
		if (Date.now() < startTime + 2000) {
			var width = region.maxX - region.minX;
			var height = region.maxY - region.minY;
			var lefttop = [region.minX, region.minY]

			anondraw.collab.paint.previewGrid(lefttop, 1, width, height, 0);
			this.outlineRegionTimeout = setTimeout(loop.bind(this), 10);
		}
		else {
			anondraw.collab.paint.previewGrid([0, 0], 0, 0, 0, 0);
		}
	};
	loop.apply(this);

};

DrawTogether.prototype.normalizeGridGutter = function normalizeGridGutter(from, to, squares, gutter) {
	squares = parseInt(squares, 10);
	gutter = Number(gutter);
	if (!isFinite(gutter) || gutter < 0) gutter = 0;
	if (!isFinite(squares) || squares <= 1) return 0;
	var maxgutter = Math.ceil((Math.abs(to[0] - from[0]) - squares * 2) / (squares - 1));
	if (maxgutter < 0) maxgutter = 0;
	return Math.min(gutter, maxgutter);
};

DrawTogether.prototype.updateGeneratedGridPreview = function updateGeneratedGridPreview(generationSettings, from, to) {
	if (generationSettings == "Clear Grid Preview") {
		this.paint.previewGrid([0, 0], 0, 0, 0, 0);
		return;
	}
	var squares = generationSettings.getRangeValue("Squares");
	var gutter = this.normalizeGridGutter(from, to, squares, generationSettings.getRangeValue("Gutter"));

	var guttertotal = gutter * (squares - 1);
	var totalWidth = Math.floor(Math.abs(to[0] - from[0] - guttertotal) / (squares)) * squares + guttertotal;

	var leftMargin = Math.floor((Math.abs(to[0] - from[0]) - totalWidth) / 2);

	var sqwidth = (totalWidth - gutter * (squares - 1)) / squares;
	var sqheight = Math.abs(to[1] - from[1]);

	var leftTop = [Math.min(from[0], to[0]) + leftMargin, Math.min(from[1], to[1])];

	this.paint.previewGrid(
		leftTop,
		squares,
		sqwidth,
		sqheight,
		gutter
	);
};

DrawTogether.prototype.createGridInSelection = function createGridInSelection(from, to) {
	var generationSettings = QuickSettings.create(50, 50, "Grid settings");
	generationSettings.addControl({
		type: "range",
		title: "Squares",
		min: 1,
		max: 50,
		value: 5,
		step: 1,
		callback: this.updateGeneratedGridPreview.bind(this, generationSettings, from, to)
	});

	generationSettings.addControl({
		type: "range",
		title: "Gutter",
		min: 0,
		max: 200,
		value: 0,
		step: 1,
		callback: this.updateGeneratedGridPreview.bind(this, generationSettings, from, to)
	});
	generationSettings.addButton("Save for animation manager", function () {
		var squares = generationSettings.getRangeValue("Squares");
		var gutter = this.normalizeGridGutter(from, to, squares, generationSettings.getRangeValue("Gutter"));

		var guttertotal = gutter * (squares - 1);
		var totalWidth = Math.floor(Math.abs(to[0] - from[0] - guttertotal) / (squares)) * squares + guttertotal;

		var leftMargin = Math.floor((Math.abs(to[0] - from[0]) - totalWidth) / 2);

		var sqwidth = (totalWidth - gutter * (squares - 1)) / squares;
		var sqheight = Math.abs(to[1] - from[1]);

		var leftTop = [Math.min(from[0], to[0]) + leftMargin, Math.min(from[1], to[1])];
		this.myAnimations.push({
			name: null,
			fps: 16,
			leftTop: leftTop,
			squares: squares,
			sqwidth: sqwidth,
			sqheight: sqheight,
			gutter: gutter,
			bufferFrames: {}
		});
		this.updateAnimationsCookie();
		this.updateAnimationManager();
		//
	}.bind(this));

	generationSettings.addButton("Generate", function () {
		var squares = generationSettings.getRangeValue("Squares");
		var gutter = this.normalizeGridGutter(from, to, squares, generationSettings.getRangeValue("Gutter"));

		var guttertotal = gutter * (squares - 1);
		var totalWidth = Math.floor(Math.abs(to[0] - from[0] - guttertotal) / (squares)) * squares + guttertotal;

		var leftMargin = Math.floor((Math.abs(to[0] - from[0]) - totalWidth) / 2);

		var sqwidth = (totalWidth - gutter * (squares - 1)) / squares;
		var sqheight = Math.abs(to[1] - from[1]);

		var leftTop = [Math.min(from[0], to[0]) + leftMargin, Math.min(from[1], to[1])];

		if (this.reputation >= this.GRID_MIN_REP || (totalWidth <= 1000 && sqwidth <= 200 && sqheight <= 200)) {
			console.log("Generating grid", squares, sqwidth, sqheight);
			this.paint.generateGrid(
				leftTop,
				squares,
				sqwidth,
				sqheight,
				gutter
			);
		} else {
			this.warnUser("Grids wider than 1000 pixels, taller than 200 pixels or with squares wider than 200 pixels require " + this.GRID_MIN_REP + "+ reputation.");
		}
	}.bind(this));

	generationSettings.addButton("Cancel", function () {
		clearTimeout(this.updateGridPreviewTimeout);
		generationSettings._panel.parentNode.removeChild(generationSettings._panel);
		this.updateGeneratedGridPreview("Clear Grid Preview");
	}.bind(this));

	var loop = function loop() {
		this.updateGeneratedGridPreview(generationSettings, from, to);
		this.updateGridPreviewTimeout = setTimeout(loop.bind(this), 300);
	};
	loop.apply(this);
};

DrawTogether.prototype.openGenerateGridWindow = function openGenerateGridWindow() {
	var generationSettings = QuickSettings.create(50, 50, "Generate grid");

	generationSettings.addInfo("How to use", "The size of the lines is determined by your brush size. The color by the brush color.");
	generationSettings.addInfo("Sizes", "The width and height are per square.");

	generationSettings.addText("Left top x", Math.round(this.paint.public.leftTopX));
	generationSettings.addText("Left top y", Math.round(this.paint.public.leftTopY));

	generationSettings.addRange("Squares", 1, 30, 5, 1);
	generationSettings.addRange("Width", 1, 500, 100, 1);
	generationSettings.addRange("Height", 1, 500, 100, 1);

	generationSettings.addControl({
		type: "range",
		title: "Gutter",
		min: 0,
		max: 200,
		value: 0,
		step: 1
	});

	generationSettings.addButton("Generate", function () {
		var squares = generationSettings.getRangeValue("Squares");
		var sqwidth = generationSettings.getRangeValue("Width");
		var sqheight = generationSettings.getRangeValue("Height");

		if (this.reputation >= this.GRID_MIN_REP || (squares <= 5 && sqwidth <= 200 && sqheight <= 200)) {
			console.log("Generating grid", squares, sqwidth, sqheight);
			this.paint.generateGrid(
				[parseInt(generationSettings.getText("Left top x")), parseInt(generationSettings.getText("Left top y"))],
				squares,
				sqwidth,
				sqheight,
				generationSettings.getRangeValue("Gutter")
			);
		} else {
			this.warnUser("Grids with more than 5 squares or squares larger than 200 pixels require " + this.GRID_MIN_REP + "+ reputation.");
		}
	}.bind(this));

	this.addQuickSettingsCloseButton(generationSettings, "grid settings", function () {
		if (generationSettings._panel && generationSettings._panel.parentNode) {
			generationSettings._panel.parentNode.removeChild(generationSettings._panel);
		}
	});
};

DrawTogether.prototype.openPremiumBuyWindow = function openPremiumBuyWindow() {
	var existingWindow = this.gui && this.gui.container ? this.gui.container.querySelector(".premiumwindow") : null;
	if (existingWindow) {
		if (existingWindow.parentNode) existingWindow.parentNode.appendChild(existingWindow);
		return;
	}

	var premiumBuyWindow = this.gui.createWindow({ title: "Anondraw Premium" });
	premiumBuyWindow.classList.add("premiumwindow");

	var container = premiumBuyWindow.appendChild(document.createElement("div"));
	container.className = "content premium-content";

	var hero = container.appendChild(document.createElement("div"));
	hero.className = "premium-hero";
	var heroText = hero.appendChild(document.createElement("div"));
	heroText.className = "premium-hero-text";
	var title = heroText.appendChild(document.createElement("h2"));
	title.textContent = "Anondraw Premium";
	var subtitle = heroText.appendChild(document.createElement("p"));
	subtitle.textContent = "Support Anondraw and unlock extra tools with one payment. Premium stays on your account forever.";
	var priceTag = hero.appendChild(document.createElement("div"));
	priceTag.className = "premium-price-tag";
	var price = priceTag.appendChild(document.createElement("strong"));
	price.textContent = "20 euro";
	var priceNote = priceTag.appendChild(document.createElement("span"));
	priceNote.textContent = "one time \u00b7 lifetime";

	var featuresTitle = container.appendChild(document.createElement("h3"));
	featuresTitle.className = "premium-section-title";
	featuresTitle.textContent = "Everything included";

	var features = [
		{ icon: "star", feature: "Icon and rainbow name" },
		{ icon: "emote", feature: "Your own custom emote" },
		{ icon: "reputation", feature: "Get 20 reputations" },
		{ icon: "give", feature: "Give up to 5 reputation to anyone, regardless of rep" },
		{ icon: "discover", feature: "Jump to a random drawing" },
		{ icon: "region", feature: "Unlimited regions" },
		{ icon: "locations", feature: "Unlimited locations" },
		{ icon: "buttons", feature: "Unlimited buttons" },
		{ icon: "map", feature: "Access to a minimap" },
		{ icon: "ink", feature: "No ink usage" },
		{ icon: "advanced", feature: "Rotate and mirror the canvas" },
		{ icon: "pressure", feature: "Pressure support" },
		{ icon: "redo", feature: "Redo feature" },
		{ icon: "import", feature: "Import tool" },
		{ icon: "copy", feature: "Copy paste" },
		{ icon: "layers", feature: "Layers" },
		{ icon: "brush", feature: "Custom brush" },
		{ icon: "noads", feature: "No more random ads" }
	];

	var featureList = container.appendChild(document.createElement("ul"));
	featureList.className = "premium-feature-grid";
	for (var k = 0; k < features.length; k++) {
		var item = featureList.appendChild(document.createElement("li"));
		item.className = "premium-feature-card" + (features[k].soon ? " premium-feature-soon" : "");
		var img = item.appendChild(document.createElement("img"));
		img.src = "images/icons/premium/" + features[k].icon + ".png";
		img.alt = "";
		img.setAttribute("aria-hidden", "true");
		var featureName = item.appendChild(document.createElement("span"));
		featureName.className = "premium-feature-name";
		featureName.textContent = features[k].feature;
		if (features[k].soon) {
			var badge = item.appendChild(document.createElement("span"));
			badge.className = "premium-feature-badge";
			badge.textContent = "Soon";
			item.title = "Coming in a future update";
		}
	}

	var purchase = container.appendChild(document.createElement("div"));
	purchase.className = "premium-purchase";
	var summary = purchase.appendChild(document.createElement("div"));
	summary.className = "premium-purchase-summary";
	var summaryTitle = summary.appendChild(document.createElement("h3"));
	summaryTitle.textContent = "Lifetime access";
	var summaryText = summary.appendChild(document.createElement("p"));
	summaryText.textContent = "One payment, no subscription.";

	function addDetailRow(label, value) {
		var row = summary.appendChild(document.createElement("div"));
		row.className = "premium-detail-row";
		var labelSpan = row.appendChild(document.createElement("span"));
		labelSpan.textContent = label;
		var valueStrong = row.appendChild(document.createElement("strong"));
		valueStrong.textContent = value;
	}

	addDetailRow("Account", this.account.uKey ? (this.account.mail || "Logged in") : "Not logged in");
	addDetailRow("Price", "20 euro");
	addDetailRow("Duration", "Forever");
	addDetailRow("Activation", "Usually within 12 hours");

	var contact = summary.appendChild(document.createElement("p"));
	contact.className = "premium-contact";
	contact.appendChild(document.createTextNode("Taking longer? Contact "));
	var contactLink = contact.appendChild(document.createElement("a"));
	contactLink.href = "mailto:premium@anondraw.com";
	contactLink.textContent = "premium@anondraw.com";
	contact.appendChild(document.createTextNode("."));

	var checkout = purchase.appendChild(document.createElement("div"));
	checkout.className = "premium-checkout";
	var checkoutTitle = checkout.appendChild(document.createElement("h3"));
	checkoutTitle.textContent = "Get Premium";

	if (this.isPremium()) {
		var activeNotice = checkout.appendChild(document.createElement("div"));
		activeNotice.className = "premium-notice premium-notice-active";
		activeNotice.textContent = "You already have Premium \u2014 thank you for supporting Anondraw!";
	} else if (!this.account.uKey) {
		var loginNotice = checkout.appendChild(document.createElement("div"));
		loginNotice.className = "premium-notice";
		loginNotice.textContent = "Log in first to purchase Premium and link it to your account.";
	} else {
		var paypalForm = document.createElement("form");
		paypalForm.action = "https://www.paypal.com/cgi-bin/webscr";
		paypalForm.method = "post";
		paypalForm.target = "_top";
		paypalForm.className = "premium-paypal-form";

		function addHiddenInput(name, value) {
			var input = document.createElement("input");
			input.type = "hidden";
			input.name = name;
			input.value = value;
			paypalForm.appendChild(input);
		}

		addHiddenInput("cmd", "_s-xclick");
		addHiddenInput("hosted_button_id", "RU7EGGG6RH4AG");

		var hiddenTable = document.createElement("table");
		hiddenTable.style.display = "none";
		var hiddenRow = hiddenTable.appendChild(document.createElement("tbody")).appendChild(document.createElement("tr"));
		var hiddenLabelCell = hiddenRow.appendChild(document.createElement("td"));
		var hiddenLabel = hiddenLabelCell.appendChild(document.createElement("input"));
		hiddenLabel.type = "hidden";
		hiddenLabel.name = "on0";
		hiddenLabel.value = "Account/Email";
		hiddenLabelCell.appendChild(document.createTextNode("Account/Email"));
		var hiddenInputCell = hiddenRow.appendChild(document.createElement("td"));
		var emailInput = hiddenInputCell.appendChild(document.createElement("input"));
		emailInput.type = "text";
		emailInput.name = "os0";
		emailInput.maxLength = 200;
		emailInput.value = this.account.mail || "";
		paypalForm.appendChild(hiddenTable);

		var paypalButton = document.createElement("input");
		paypalButton.type = "image";
		paypalButton.src = "https://www.paypalobjects.com/en_US/BE/i/btn/btn_buynowCC_LG.gif";
		paypalButton.setAttribute("border", "0");
		paypalButton.name = "submit";
		paypalButton.alt = "PayPal - The safer, easier way to pay online!";
		paypalButton.className = "premium-paypal-button";
		paypalForm.appendChild(paypalButton);

		var pixel = document.createElement("img");
		pixel.alt = "";
		pixel.src = "https://www.paypalobjects.com/en_US/i/scr/pixel.gif";
		pixel.width = 1;
		pixel.height = 1;
		paypalForm.appendChild(pixel);

		checkout.appendChild(paypalForm);
		var paypalNote = checkout.appendChild(document.createElement("p"));
		paypalNote.className = "premium-paypal-note";
		paypalNote.textContent = "You'll complete payment securely through PayPal.";
	}
};

DrawTogether.prototype.getWorkspaceSetting = function getWorkspaceSetting(title, fallback) {
	if (this.userSettings && this.userSettings._controls && this.userSettings._controls[title] &&
		typeof this.userSettings.getBoolean === "function") {
		return !!this.userSettings.getBoolean(title);
	}
	var stored = localStorage.getItem("quicksettings-" + title);
	if (stored === "true") return true;
	if (stored === "false") return false;
	return !!fallback;
};

DrawTogether.prototype.setWorkspaceSetting = function setWorkspaceSetting(title, value) {
	value = !!value;
	if (this.userSettings && this.userSettings._controls && this.userSettings._controls[title] &&
		typeof this.userSettings.setBoolean === "function") {
		this.userSettings.setBoolean(title, value, false);
	}
	localStorage.setItem("quicksettings-" + title, value ? "true" : "false");
	if (title === "Show advanced tools") this.setAdvancedToolsEnabled(value);
	else if (title === "Pro drawing layout") this.setProLayoutEnabled(value);
};

DrawTogether.prototype.updateWorkspaceModeButton = function updateWorkspaceModeButton() {
	var control = this.controls && this.controls.byName && this.controls.byName["workspace-mode"];
	if (!control || !control.input) return;
	var enabled = !!this.advancedToolsEnabled;
	var label = enabled ? "Simple tools" : "All tools";
	control.input.textContent = label;
	var title = enabled ? "Switch to simpler drawing tools" : "Show advanced drawing tools";
	control.input.title = title;
	if (typeof control.input.setAttribute === "function") {
		control.input.setAttribute("role", "button");
		control.input.setAttribute("tabindex", "0");
		control.input.setAttribute("aria-label", label + ": " + title);
		control.input.setAttribute("aria-pressed", enabled ? "true" : "false");
	}
	if (!control.input._workspaceModeKeyHandler && typeof control.input.addEventListener === "function") {
		control.input._workspaceModeKeyHandler = function (event) {
			if (!event) return;
			if (event.key === "Enter" || event.key === " " || event.keyCode === 13 || event.keyCode === 32) {
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof control.input.click === "function") control.input.click();
			}
		};
		control.input.addEventListener("keydown", control.input._workspaceModeKeyHandler);
	}
};

DrawTogether.prototype.toggleAdvancedTools = function toggleAdvancedTools() {
	var enabled = !this.advancedToolsEnabled;
	this.setWorkspaceSetting("Show advanced tools", enabled);
	if (typeof ga === "function") {
		ga("send", "event", "workspace", "advanced_tools", enabled ? "on" : "off");
	}
	return enabled;
};

DrawTogether.prototype.setAdvancedToolsEnabled = function setAdvancedToolsEnabled(enabled) {
	enabled = !!enabled;
	this.advancedToolsEnabled = enabled;
	if (this.container)
		this.container.classList.toggle("drawtogether-simple-tools", !enabled);
	if (this.paint && this.paint.setControlVisible) {
		for (var k = 0; k < this.simpleModeHiddenPaintControls.length; k++)
			this.paint.setControlVisible(this.simpleModeHiddenPaintControls[k], enabled);
	}
	if (!enabled && this.paint && this.paint.current_tool &&
		(this.paint.current_tool === "curve" ||
		this.paint.current_tool === "pressure" ||
		this.paint.current_tool === "blend" ||
		this.paint.current_tool === "spray" ||
		this.paint.current_tool === "select" ||
		this.paintStampToolNames.indexOf(this.paint.current_tool) !== -1)) {
		this.paint.changeTool("brush");
	}
	this.updateWorkspaceModeButton();
};

DrawTogether.prototype.setProLayoutEnabled = function setProLayoutEnabled(enabled) {
	enabled = !!enabled;
	this.proLayoutEnabled = enabled;
	if (document.documentElement) document.documentElement.classList.toggle("anondraw-pro-layout", enabled);
	if (this.container) this.container.classList.toggle("drawtogether-pro-layout", enabled);
	if (enabled) this.hideSpawnGuidanceNotice(false);
};

DrawTogether.prototype.hasPriorUserState = function hasPriorUserState() {
	var storedKeys = [
		"newfeaturewindowversion",
		"wasPremium",
		"anondraw-keybindings",
		"anondraw-color-model",
		"chatChimeVolume",
		"chatBeepVolume"
	];
	for (var k = 0; k < storedKeys.length; k++) {
		if (localStorage.getItem(storedKeys[k]) !== null) return true;
	}
	for (var i = 0; i < localStorage.length; i++) {
		var key = localStorage.key(i);
		if (!key) continue;
		if (key.indexOf("quicksettings-") === 0) return true;
		if (key.indexOf("drawtogether-") === 0 &&
			key !== "drawtogether-name" &&
			key !== "drawtogether-name-automatic") return true;
	}
	return false;
};

DrawTogether.prototype.markOnboardingSeen = function markOnboardingSeen() {
	localStorage.setItem(this.ONBOARDING_STORAGE_KEY, String(this.ONBOARDING_VERSION));
};

DrawTogether.prototype.handleRoomEntryNotices = function handleRoomEntryNotices() {
	var onboardingState = localStorage.getItem(this.ONBOARDING_STORAGE_KEY);
	var returningUser = onboardingState === String(this.ONBOARDING_VERSION) || this.hasPriorUserState();

	if (!returningUser) {
		if (!localStorage.getItem("premium_window"))
			localStorage.setItem("premium_window", Date.now());
		this.openWelcomeWindow();
		return;
	}

	if (onboardingState !== String(this.ONBOARDING_VERSION)) this.markOnboardingSeen();
	if (!localStorage.getItem("wasPremium") && (!localStorage.getItem("premium_window")
		|| Date.now() - parseInt(localStorage.getItem("premium_window")) > this.PREMIUM_WINDOW_EVERY)) {
		localStorage.setItem("premium_window", Date.now());
		this.openPremiumBuyWindow();
	}
};

DrawTogether.prototype.openWelcomeWindow = function openWelcomeWindow() {
	if (this.container.querySelector(".welcome-window")) return;
	var self = this;

	var welcomeWindow = this.gui.createWindow({
		title: "Welcome to Anondraw",
		onclose: function () {
			self.markOnboardingSeen();
		}
	});
	welcomeWindow.classList.add("welcome-window");

	var container = welcomeWindow.appendChild(document.createElement("div"));
	container.className = "content welcome-content";

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Start drawing in a few seconds"));

	var intro = container.appendChild(document.createElement("p"));
	intro.className = "welcome-intro";
	intro.appendChild(document.createTextNode("Anondraw is a shared canvas. Pick a room, choose a color, and start drawing. No account is needed to try it out."));

	var steps = container.appendChild(document.createElement("ol"));
	steps.className = "welcome-steps";
	var stepTexts = [
		"Choose a color and brush size at the top of the canvas.",
		"Draw with the brush. Use the eraser or undo if you change your mind.",
		"Chat with the room and share the invite link from the chat panel."
	];
	for (var k = 0; k < stepTexts.length; k++) {
		var step = steps.appendChild(document.createElement("li"));
		step.appendChild(document.createTextNode(stepTexts[k]));
	}

	var options = container.appendChild(document.createElement("div"));
	options.className = "welcome-workspace-options";

	var optionsTitle = options.appendChild(document.createElement("div"));
	optionsTitle.className = "welcome-workspace-title";
	optionsTitle.appendChild(document.createTextNode("Workspace setup"));

	var optionsHelp = options.appendChild(document.createElement("p"));
	optionsHelp.className = "welcome-workspace-help";
	optionsHelp.appendChild(document.createTextNode("Simple tools are on by default. You can change these anytime in Settings or with the All tools button in the top bar."));

	function addWorkspaceOption (titleText, descriptionText, settingTitle) {
		var label = options.appendChild(document.createElement("label"));
		label.className = "welcome-workspace-option";

		var checkbox = label.appendChild(document.createElement("input"));
		checkbox.type = "checkbox";
		checkbox.className = "welcome-workspace-checkbox";
		checkbox.checked = self.getWorkspaceSetting(settingTitle, false);
		checkbox.setAttribute("data-setting", settingTitle);
		checkbox.addEventListener("change", function () {
			self.setWorkspaceSetting(settingTitle, checkbox.checked);
		});

		var copy = label.appendChild(document.createElement("span"));
		copy.className = "welcome-workspace-copy";

		var heading = copy.appendChild(document.createElement("strong"));
		heading.appendChild(document.createTextNode(titleText));

		var description = copy.appendChild(document.createElement("span"));
		description.className = "welcome-workspace-description";
		description.appendChild(document.createTextNode(descriptionText));
		return checkbox;
	}

	addWorkspaceOption(
		"Show advanced tools",
		"Curve, pressure, blend, spray, stamps, text styling, selection, importing and grid tools.",
		"Show advanced tools"
	);
	addWorkspaceOption(
		"Pro drawing layout",
		"Compact toolbars, slim icon-only sidebar and narrower chat panel for more canvas space on desktop.",
		"Pro drawing layout"
	);

	var actions = container.appendChild(document.createElement("div"));
	actions.className = "welcome-actions";

	var startButton = actions.appendChild(document.createElement("button"));
	startButton.type = "button";
	startButton.className = "drawtogether-button welcome-start-button";
	startButton.appendChild(document.createTextNode("Start drawing"));
	startButton.addEventListener("click", function () {
		this.markOnboardingSeen();
		if (welcomeWindow.parentNode) welcomeWindow.parentNode.removeChild(welcomeWindow);
	}.bind(this));

	var tourButton = actions.appendChild(document.createElement("button"));
	tourButton.type = "button";
	tourButton.className = "drawtogether-button welcome-tour-button";
	tourButton.appendChild(document.createTextNode("Take the tour"));
	tourButton.addEventListener("click", function () {
		this.markOnboardingSeen();
		if (welcomeWindow.parentNode) welcomeWindow.parentNode.removeChild(welcomeWindow);
		this.startTutorial();
	}.bind(this));

	var details = container.appendChild(document.createElement("details"));
	details.className = "welcome-details";
	var summary = details.appendChild(document.createElement("summary"));
	summary.appendChild(document.createTextNode("Rules, safety & license"));
	var detailsBody = details.appendChild(document.createElement("div"));
	detailsBody.className = "welcome-details-body";
	var detailsParagraphs = [
		"Anondraw is a website where artists of all skill levels come together to draw. All drawings are allowed so that means this website might contain NSFW (18+) images. If you do not feel comfortable with that, you should not join the public rooms.",
		"License: You give us the non-exclusive, transferable right to display and modify all the content you create using this website. You also give everyone the Creative Commons share alike license for non commercial use.",
		"Lastly we like to create, not destroy. Griefing will result in a ban of up to 10 years."
	];
	for (var p = 0; p < detailsParagraphs.length; p++) {
		var paragraph = detailsBody.appendChild(document.createElement("p"));
		paragraph.appendChild(document.createTextNode(detailsParagraphs[p]));
	}
	var faqLink = detailsBody.appendChild(document.createElement("a"));
	faqLink.href = "/faq";
	faqLink.target = "_blank";
	faqLink.rel = "noopener";
	faqLink.appendChild(document.createTextNode("Read the FAQ"));
};

DrawTogether.prototype.setupTutorialSteps = function setupTutorialSteps() {
	if (!this.controls || !this.paint) return;

	var nameInput = this.controls.byName && this.controls.byName.name && this.controls.byName.name.input;
	if (nameInput) {
		nameInput.setAttribute("data-intro", "Use the top bar to change your name, switch modes or rooms, and open settings.");
		nameInput.setAttribute("data-step", "1");
	}

	var brush = this.paint.controls && this.paint.controls.byName && this.paint.controls.byName.brush;
	if (brush && brush.input) {
		brush.input.setAttribute("data-intro", "Pick a drawing tool here. The brush and eraser are a good place to start.");
		brush.input.setAttribute("data-step", "2");
	}

	var colorControl = this.paint.controls && this.paint.controls.byName && this.paint.controls.byName["tool-color"];
	var colorInput = colorControl && colorControl.input;
	var colorTarget = colorInput && colorInput.parentNode ? colorInput.parentNode.querySelector(".sp-replacer") : null;
	colorTarget = colorTarget || colorInput;
	if (colorTarget) {
		colorTarget.setAttribute("data-intro", "Pick a drawing color here.");
		colorTarget.setAttribute("data-step", "3");
	}

	var undo = this.paint.controls && this.paint.controls.byName && this.paint.controls.byName.undo;
	if (undo && undo.input) {
		undo.input.setAttribute("data-intro", "Made a mistake? Undo your last stroke here.");
		undo.input.setAttribute("data-step", "4");
	}

	var randomButton = this.paint.coordDiv ? this.paint.coordDiv.querySelector(".random-button") : null;
	if (randomButton) {
		randomButton.setAttribute("data-intro", "Since you are new, you are restricted on where you can draw. Use this button to find a spot.");
		randomButton.setAttribute("data-step", "5");
	}
};

DrawTogether.prototype.startTutorial = function startTutorial() {
	if (typeof introJs !== "function") return;
	this.setupTutorialSteps();

	introJs()
		.setOptions({
			tooltipPosition: "auto",
			showProgress: true,
			exitOnOverlayClick: false,
			exitOnEsc: true,
			nextLabel: "Next",
			prevLabel: "Back",
			skipLabel: "Skip",
			doneLabel: "Done"
		})
		.onchange(function () {
			ga("send", "event", "tutorial", "next");
		})
		.onexit(function () {
			ga("send", "event", "tutorial", "exit");
			this.markOnboardingSeen();
		}.bind(this))
		.oncomplete(function () {
			ga("send", "event", "tutorial", "complete");
			this.markOnboardingSeen();
		}.bind(this))
		.start();
};

DrawTogether.prototype.openFeedbackWindow = function openFeedbackWindow() {
	var feedbackWindow = this.gui.createWindow({ title: "Feedback" });
	feedbackWindow.classList.add("feedback-window");

	var container = feedbackWindow.appendChild(document.createElement("div"))
	container.className = "content";

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Feedback"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Hey we would like to ask you a question!"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("What feature would you want before you'd consider becoming a premium user?"));

	var form = container.appendChild(document.createElement("form"));
	var textarea = form.appendChild(document.createElement("textarea"));

	var send = container.appendChild(document.createElement("button"));
	send.type = "button";
	send.appendChild(document.createTextNode("Send"))
	send.className = "drawtogether-button";
	send.addEventListener("click", function () {
		this.account.feedback(textarea);
	}.bind(this));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Regards,"));
	p.appendChild(document.createElement("br"));
	p.appendChild(document.createTextNode("Anondraw Team"));
};

DrawTogether.prototype.openModeratorWelcomeWindow = function openModeratorWelcomeWindow() {
	localStorage.setItem('moderatorwelcomewindowlastopen', Date.now());
	var moderatorWindow = this.gui.createWindow({ title: "Rules and guidelines" });

	moderatorWindow.classList.add("moderator-window");

	var container = moderatorWindow.appendChild(document.createElement("div"))
	container.className = "content";

	var title = container.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Rules and guidelines"));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Questions"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("If you have a question, feel free to mail info@anondraw.com or ask squarifc on discord."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("License"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("You give us the non-exclusive, transferable right to display and modify all the content you create using this website. You also give everyone the Creative Commons share alike license for non commercial use. This is needed so everyone is free to collaborate without having to worry about copyright."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Griefing"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Griefing is not allowed. Do not (try to) destroy drawings that other people made. Do not censor drawings. Do not impose your morals on other peoples drawing. Ask before helping. If no one is around and there are no cloud rules, you may assume that you can improve a drawing. Judgement will be made on a case by case basis."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("What is allowed?"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("There are no content restrictions other than those imposed by the law. Do not share or create anything that would be illegal inside Belgium."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Clouds"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("All users are allowed to claim space as their own cloud. The way to do this is by drawing a background in one color."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("When encountering a background that is colored, i.e. not transparent, you have to assume its a cloud with rules."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Every cloudowner is allowed to enforce their rules. To do so, they FIRST have to clearly indicate what the rules are somewhere on the cloud. Rules can only be enforced if they were there before the drawing. Altough users ought to assume a cloud is governed by rules, marking it in multiple spaces on the cloud is advised in order for there to be less incidents."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("To delete a drawing that is breaking the rules; the cloudowner has to leave a message next to the drawing with 'will be removed on DATE' where the given date is at least a week from now."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("The only exception is when both the owner and the drawer are online, in that case, they should talk with each other. This policy is there to give the drawer time to move over or screenshot their work."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("After the period has elapsed, the owner can remove the offending drawing. When in doubt, send an email to info@anondraw.com or ask squarific on discord. When a dispute arises, it is advised to first ask an admin. Not doing so might be considered a bad faith action later, resulting in a decision against you."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Moderators"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Users, but especially moderators, should assume good faith. They ought to remain calm and have thick skin. Do not use given powers lightly. Give the benefit of the doubt and give yourself a higher standard than what you demand of others."));

	var title = container.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Ban times"));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("When in doubt, start with a short time period of less than a week and contact info@anondraw.com or squarific on discord."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("Try to keep proof. Chat messages are logged, and so is your screen at the time you ban (a before and after is saved). If more proof is needed, send it to banproof@anondraw.com."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("If someone is being annoying, you ought to first use the mute function. This should normally suffice. The only exceptions are when users go around it."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("First talk, in a friendly manner, with the person you want to ban and ask them to undo. A kick of less than a minute is allowed if you fear they won't or it will be too late. Be careful of collatoral damage though."));

	var p = container.appendChild(document.createElement("p"));
	p.appendChild(document.createTextNode("If someone blatantly griefs and does not listen, you may ban for longer time periods. Be sure to include a good description in the reason field."));

};


DrawTogether.prototype.createFAQDom = function createFAQDom() {
	var faq = document.createElement("div");
	faq.className = "drawtogether-faq";

	var questions = [{
		question: "What is anondraw?",
		answer: "It's a website where you can draw or doodle in group with friends or strangers. Join one of the rooms and start drawing and collaborating with the group. The interactive drawing works on the iPad and other android tablets. You can also doodle on phones."
	}, {
		question: "How do I chat?",
		answer: "There is a chat to the right or if you are on mobile you can click on the chat button."
	}, {
		question: "Can I make animations?",
		answer: 'Yes you can, for more info on how making these animations work, you can watch <a href="https://www.youtube.com/watch?v=wZ47oOPqNAQ">this video</a>'
	}, {
		question: "How big is the canvas?",
		answer: "The interactive canvas has an infinite size. You could move as far away from the center as you'd like."
	}, {
		question: "I want to draw privately with some people, is that possible?",
		answer: "Yes, in the home screen click on draw with friends and then share the invite url printed in the chat. If you are already in a room, simply click on the room button and then click create private room after giving it a name."
	}, {
		question: "How do you play the game?",
		answer: "It's a drawsomething pictionairy like game. You play the game by drawing the word you get. Then other people have to guess what you draw. The person that guessed the drawing and the drawer get a point."
	}, {
		question: "Why can't I draw? How do I regain Ink?",
		answer: "You probably don't have any ink left. You can get more ink by waiting 30 seconds. If you still don't get enough ink try making an account, the more reputation you have the more ink you get."
	}, {
		question: "What is that number with an R behind peoples names?",
		answer: "That is the amount of reputation someone has. The more they have the more benefits they get."
	}, {
		question: "What are those points behind some peoples names?",
		answer: "If you play the gamemode you can earn points by guessing what other people are drawing."
	}, {
		question: "Are 3d party programs allowed?",
		answer: 'They are as long as they are reasonable. So be cool about it. An example of drawing bots:' +
			' <a href="http://anonbots.bitballoon.com/" alt="Anondraw bot">http://anonbots.bitballoon.com</a>'
	}, {
		question: "What benefits does reputation give you?",
		answer: DrawTogether.getReputationBenefitsText()
	}, {
		question: "How do I get reputation?",
		answer: "Other people have to give you an upvote. Every upvote is worth one reputation, or up to 5 from a Premium member."
	}, {
		question: "Am I allowed to destroy doodles or drawings?",
		answer: "The goal is to let people draw together. You should never be afraid to help or change a drawing. However griefing on purpose is not allowed."
	}, {
		question: "I want to draw in group but I don't want people to destroy my drawing/doodle.",
		answer: "Move away from the center where there are less people then get some reputation from your drawings and use the member rooms."
	}, {
		question: "So this is basicly a ms paint multiplayer app?",
		answer: "You could call it that yea, it's a draw pad where you can draw something online."
	}, {
		question: "How long will my sketches be saved?",
		answer: "Your sketches should remain forever. All drawings are saved on the pads every 6 hours, after this period they should be permanent."
	}, {
		question: "Can I play this like draw something but online?",
		answer: "Yes, there is a gamemode where you get words and other people have to guess what you just drew."
	}, {
		question: "I'd like to donate, is that possible?",
		answer: "Yea it is, the best way would be to buy premium, that way you get something in return. If you feel like just throwing money in but don't want premium for some reaosn, you can also always use <a href=\"http://www.paypal.me/anondraw\">http://www.paypal.me/anondraw</a>"
	}];

	for (var qKey = 0; qKey < questions.length; qKey++) {
		var question = faq.appendChild(document.createElement("div"));
		question.className = "drawtogether-question";

		var qhead = question.appendChild(document.createElement("h2"));
		qhead.className = "drawtogether-question-question";
		qhead.innerHTML = questions[qKey].question;

		var qText = question.appendChild(document.createElement("div"));
		qText.className = "drawtogether-question-answer";

		var answerLines = questions[qKey].answer.split("\n");
		for (var k = 0; k < answerLines.length; k++) {
			var answerLine = qText.appendChild(document.createElement("div"));
			answerLine.innerHTML = answerLines[k];
		}
	}

	return faq;
};

DrawTogether.prototype.createControlArray = function createControlArray() {
	var buttonList = [{
		name: "name",
		type: "text",
		text: "Username",
		value: localStorage.getItem("drawtogether-name") || "",
		title: "Change your name",
		action: this.changeNameDelayed.bind(this)/*,
		data: {
			intro: "This is your current guest name. Change this to something you like!"
		}*/
	}, {
		name: "home-button",
		type: "button",
		value: "",
		text: "Modes",
		title: "Go to the mode selector",
		action: this.openModeSelector.bind(this)
	}, {
		name: "room-button",
		type: "button",
		text: "Rooms",
		title: "Browse public rooms or create a room",
		action: this.openRoomWindow.bind(this)
	}, {
		name: "workspace-mode",
		type: "button",
		text: this.advancedToolsEnabled ? "Simple tools" : "All tools",
		title: this.advancedToolsEnabled ? "Switch to simpler drawing tools" : "Show advanced drawing tools",
		action: this.toggleAdvancedTools.bind(this)
	}, {
		name: "settings",
		type: "button",
		text: "Settings",
		title: "Open settings",
		action: this.openSettingsWindow.bind(this)
	}];

	if (location.toString().indexOf("kongregate") == -1) {
		buttonList.push({
			name: "account",
			type: "button",
			text: "Account",
			title: "Open account options",
			action: this.openAccountWindow.bind(this)
		});
	}

	buttonList.push({
		name: "premium",
		type: "button",
		text: "Premium",
		title: "See premium features",
		action: this.openPremiumBuyWindow.bind(this)
	});

	buttonList.push({
		name: "discord",
		type: "button",
		text: "Discord chat",
		title: "Open the Discord voice chat",
		action: this.openDiscordWindow.bind(this)
	});

	buttonList.push({
		name: "github",
		type: "button",
		text: "Github",
		title: "Open the GitHub repository",
		action: this.openGithub.bind(this)
	});

	buttonList.push({
		name: "mods",
		type: "button",
		text: "Mods",
		title: "Open the mod store",
		action: this.mods.openStore.bind(this.mods)
	});

	return buttonList;
};

// Utility functions, should be kept small
DrawTogether.prototype.utils = {
	copy: function (object) {
		// Returns a deep copy of the object
		var copied_object = {};
		for (var key in object) {
			if (typeof object[key] == "object") {
				copied_object[key] = this.copy(object[key]);
			} else {
				copied_object[key] = object[key];
			}
		}
		return copied_object;
	},
	merge: function (targetobject, object) {
		// All undefined keys from targetobject will be filled
		// by those of object (goes deep)
		if (typeof targetobject != "object") {
			targetobject = {};
		}

		for (var key in object) {
			if (typeof object[key] == "object") {
				targetobject[key] = this.merge(targetobject[key], object[key]);
			} else if (typeof targetobject[key] == "undefined") {
				targetobject[key] = object[key];
			}
		}

		return targetobject;
	},
	distance: function (x1, y1, x2, y2) {
		// Returns the distance between (x1, y1) and (x2, y2)
		var xDis = x1 - x2,
			yDis = y1 - y2;
		return Math.sqrt(xDis * xDis + yDis * yDis);
	}
};
