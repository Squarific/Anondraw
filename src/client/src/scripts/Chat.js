function Chat (container, onmessage, userSettings, emotesHash) {
	this.messagesDom = container.appendChild(document.createElement("div"));
	this.messagesDom.classList.add("messagecontainer");
	this.messagesDom.setAttribute("role", "log");
	this.messagesDom.setAttribute("aria-label", "Room chat");
	this.messagesDom.setAttribute("aria-live", "polite");

	this.userSettings = userSettings;

	this.inputContainerDom = container.appendChild(document.createElement("div"));
	this.inputContainerDom.classList.add("inputcontainer");

	this.input = this.inputContainerDom.appendChild(document.createElement("input"));
	this.input.placeholder = "Chatmessage here...";
	this.input.className = "drawtogheter-chat-input";
	this.input.setAttribute("aria-label", "Chat message");
	this.lastSentAt = 0;
	this.lastWarningAt = 0;
	this.input.addEventListener("keydown", function (event) {
		if (event.keyCode == 13 || event.key === "Enter") {
			event.preventDefault();
			this.sendChat();
		}
	}.bind(this));
	this.input.addEventListener("input", this.updateEmoteAutocomplete.bind(this));
	this.input.addEventListener("keydown", function (event) {
		if (event.keyCode === 27 && this.isEmotePickerOpen()) {
			event.preventDefault();
			this.closeEmotePicker();
		}
	}.bind(this));
	this.input.maxLength = 1024;
	this.input.setAttribute("data-snap-ignore", "true");

	this.emotePickerButton = this.inputContainerDom.appendChild(document.createElement("button"));
	this.emotePickerButton.type = "button";
	this.emotePickerButton.className = "chat-emote-toggle";
	this.emotePickerButton.title = "Insert emote";
	this.emotePickerButton.setAttribute("aria-label", "Insert emote");
	this.emotePickerButton.setAttribute("data-snap-ignore", "true");
	this.emotePickerButton.appendChild(document.createTextNode("\u263a"));
	this.emotePickerButton.addEventListener("click", function (event) {
		event.stopPropagation();
		this.toggleEmotePicker();
	}.bind(this));

	var sendButton = this.inputContainerDom.appendChild(document.createElement("button"));
	sendButton.type = "button";
	sendButton.classList.add("button-small", "drawtogheter-chat-send");
	sendButton.setAttribute("data-snap-ignore", "true");
	sendButton.setAttribute("aria-label", "Send chat message");
	sendButton.appendChild(document.createTextNode("Send"));
	sendButton.addEventListener("click", this.sendChat.bind(this));

	this.onMessage = onmessage || function () {};
	this.onMessageAdded = null;
	this.onMention = null;
	this.messageSound = new Audio("sounds/message.wav");
	this.banSound = new Audio("sounds/whip.wav");

	this.builtinEmotesHash = emotesHash || {};
	this.customEmotesHash = {};
	this.emotesHash = this.builtinEmotesHash;
	this.ownName = localStorage.getItem("drawtogether-name") || "";
	this.lastMessageMeta = null;
	this.seenMessageKeys = Object.create(null);
	this.seenMessageKeyOrder = [];
	this.historyRoom = null;
	this.historyHasMore = false;
	this.historyLoading = false;
	this.historyLoader = null;
	this.historyLoaderButton = null;
	this.historyMarker = null;
	this.historyAnchor = null;
	this.oldestHistoryId = null;
	this.onLoadHistory = null;
	this.historyProgrammaticScroll = false;

	this.messagesDom.addEventListener("scroll", function () {
		if (this.jumpButton && this.isChatNearBottom()) this.hideJumpToLatest();
		if (this.historyProgrammaticScroll) return;
		if (this.messagesDom.scrollHeight <= this.messagesDom.clientHeight + 20) return;
		if (this.messagesDom.scrollTop <= 20) this.loadOlderHistory();
	}.bind(this));

	var jumpButton = container.appendChild(document.createElement("button"));
	jumpButton.type = "button";
	jumpButton.className = "chat-jump-latest";
	jumpButton.textContent = "New messages \u2193";
	jumpButton.style.display = "none";
	jumpButton.addEventListener("click", function () {
		this.scrollChat();
		this.hideJumpToLatest();
	}.bind(this));
	this.jumpButton = jumpButton;

	this.createEmotePicker(container);
	document.addEventListener("click", function (event) {
		if (!this.isEmotePickerOpen()) return;
		if (this.inputContainerDom.contains(event.target) || this.emotePickerDom.contains(event.target)) return;
		this.closeEmotePicker();
	}.bind(this));

	//Visibility compatibility 
	// Set the name of the hidden property and the change event for visibility
	//var this.hidden, this.visibilityChange; 
	if (typeof document.hidden !== "undefined") { // Opera 12.10 and Firefox 18 and later support 
		this.hidden = "hidden";
		this.visibilityChange = "visibilitychange";
	} else if (typeof document.msHidden !== "undefined") {
		this.hidden = "msHidden";
		this.visibilityChange = "msvisibilitychange";
	} else if (typeof document.webkitHidden !== "undefined") {
		this.hidden = "webkitHidden";
		this.visibilityChange = "webkitvisibilitychange";
	}
}

Chat.prototype.HISTORY_PAGE_SIZE = 50;

Chat.prototype.string2Color = function string2Color (str) {
    var h = 2348;
    var s = 0.9;
    var l = 0.4;
    
    for(var j = Math.max(str.length - 1, 2); j >= 0; j--)
        for(var i = str.length-1; i >= 0; i--) {
            h = ((h << 5) - h) + ~ str.charCodeAt(i);
        }
    
    if(h < 0) {
        h = -h;
        l = 0.35;
    }
    
    if(h > 360) {
        var c = parseInt(h / 360.0);
        h -= c * 360;
        
        if(c % 3 === 0) {
            s = 1;
        } else if(c % 2 === 0) {
            s = 0.95;
        }
    }
    
    return "hsl("+ h +", "+ s*100 +"%, "+ l*70 +"%)";
};

Chat.prototype.urlRegex = /(((http|ftp)s?):\/\/)?([\d\w]+\.)+[\d\w]{2,}(\/\S+)?/;
Chat.prototype.strictMatch1 = '(?:^|\\W)(';
Chat.prototype.strictMatch2 = ')(?:$|\\W)';
//(?:^|\W)(int)(?:$|\W) 
// matches:
// int, hey
Chat.prototype.matchSearchMode = 'gi';
Chat.prototype.coordinateRegex = /(http[\S]*)?([-]?\d\d*)(?:[\s*{0,4}]?,[\s*{0,4}]?)([-]?\d\d*)/gi;
// matches:
// 4444, 5555
// (4444,5555)
// 4444 ,5555
// 4444.5555
// 5555 , 55554

Chat.prototype.setCustomEmotes = function setCustomEmotes (customMap) {
	this.customEmotesHash = customMap || {};
	var merged = {};
	var key;
	for (key in this.builtinEmotesHash) {
		if (Object.prototype.hasOwnProperty.call(this.builtinEmotesHash, key))
			merged[key] = this.builtinEmotesHash[key];
	}
	for (key in this.customEmotesHash) {
		if (Object.prototype.hasOwnProperty.call(this.customEmotesHash, key) &&
			!Object.prototype.hasOwnProperty.call(merged, key)) {
			merged[key] = this.customEmotesHash[key];
		}
	}
	this.emotesHash = merged;
	if (this.isEmotePickerOpen()) {
		if (this.emotePickerMode === "picker")
			this.renderEmotePicker(this.emoteSearchInput.value);
		else
			this.updateEmoteAutocomplete();
	}
};

Chat.prototype.setOwnName = function setOwnName (name) {
	this.ownName = String(name || "").trim();
};

Chat.prototype.getAllEmoteEntries = function getAllEmoteEntries () {
	var entries = [];
	var key;
	var customKeys = Object.keys(this.customEmotesHash).sort();
	var builtinKeys = Object.keys(this.builtinEmotesHash).sort();
	for (var k = 0; k < customKeys.length; k++) {
		key = customKeys[k];
		entries.push({ name: key, url: this.customEmotesHash[key], custom: true });
	}
	for (var b = 0; b < builtinKeys.length; b++) {
		key = builtinKeys[b];
		entries.push({ name: key, url: this.builtinEmotesHash[key], custom: false });
	}
	return entries;
};

Chat.prototype.createEmotePicker = function createEmotePicker (container) {
	var picker = container.appendChild(document.createElement("div"));
	picker.className = "chat-emote-picker";
	picker.style.display = "none";
	picker.setAttribute("data-snap-ignore", "true");

	var search = picker.appendChild(document.createElement("input"));
	search.type = "text";
	search.className = "chat-emote-search";
	search.placeholder = "Search emotes...";
	search.setAttribute("aria-label", "Search emotes");
	search.addEventListener("input", function () {
		this.renderEmotePicker(search.value);
	}.bind(this));
	search.addEventListener("keydown", function (event) {
		var key = event.keyCode;
		if (key === 27 || event.key === "Escape") {
			event.preventDefault();
			this.closeEmotePicker();
			this.input.focus();
		} else if (key === 40 || event.key === "ArrowDown") {
			var first = this.getEmoteOptionButtons()[0];
			if (first) {
				event.preventDefault();
				first.focus();
			}
		}
	}.bind(this));

	var list = picker.appendChild(document.createElement("div"));
	list.className = "chat-emote-list";
	list.setAttribute("role", "listbox");
	list.setAttribute("aria-label", "Emotes");
	list.addEventListener("keydown", function (event) {
		var key = event.keyCode;
		var options = this.getEmoteOptionButtons();
		if (!options.length) return;
		var index = options.indexOf(event.target);
		if (key === 27 || event.key === "Escape") {
			event.preventDefault();
			this.closeEmotePicker();
			this.input.focus();
		} else if (key === 40 || event.key === "ArrowDown") {
			event.preventDefault();
			options[(index + 1) % options.length].focus();
		} else if (key === 38 || event.key === "ArrowUp") {
			event.preventDefault();
			options[(index - 1 + options.length) % options.length].focus();
		} else if (key === 36 || event.key === "Home") {
			event.preventDefault();
			options[0].focus();
		} else if (key === 35 || event.key === "End") {
			event.preventDefault();
			options[options.length - 1].focus();
		}
	}.bind(this));

	this.emotePickerDom = picker;
	this.emoteSearchInput = search;
	this.emotePickerList = list;
	this.emotePickerMode = "picker";
	this.emoteAutocompletePrefix = "";
};

Chat.prototype.isEmotePickerOpen = function isEmotePickerOpen () {
	return !!(this.emotePickerDom && this.emotePickerDom.style.display !== "none");
};

Chat.prototype.getEmoteOptionButtons = function getEmoteOptionButtons () {
	var buttons = [];
	var children = this.emotePickerList && this.emotePickerList.children;
	if (!children) return buttons;
	for (var k = 0; k < children.length; k++) {
		if (children[k] && String(children[k].tagName).toUpperCase() === "BUTTON") buttons.push(children[k]);
	}
	return buttons;
};

Chat.prototype.isChatNearBottom = function isChatNearBottom () {
	var viewportHeight = typeof this.messagesDom.clientHeight === "number" ?
		this.messagesDom.clientHeight :
		(this.messagesDom.getBoundingClientRect ? this.messagesDom.getBoundingClientRect().height : 0);
	return this.messagesDom.scrollHeight - this.messagesDom.scrollTop - viewportHeight <= 40;
};

Chat.prototype.showJumpToLatest = function showJumpToLatest () {
	if (this.jumpButton) this.jumpButton.style.display = "";
};

Chat.prototype.hideJumpToLatest = function hideJumpToLatest () {
	if (this.jumpButton) this.jumpButton.style.display = "none";
};

Chat.prototype.openEmotePicker = function openEmotePicker () {
	if (!this.emotePickerDom) return;
	this.emotePickerMode = "picker";
	this.emoteAutocompletePrefix = "";
	this.emoteSearchInput.style.display = "";
	this.emoteSearchInput.value = "";
	this.emotePickerDom.style.display = "block";
	this.renderEmotePicker("");
	this.emoteSearchInput.focus();
};

Chat.prototype.closeEmotePicker = function closeEmotePicker () {
	if (!this.emotePickerDom) return;
	this.emotePickerDom.style.display = "none";
	this.emotePickerMode = "picker";
	this.emoteAutocompletePrefix = "";
};

Chat.prototype.toggleEmotePicker = function toggleEmotePicker () {
	if (this.isEmotePickerOpen() && this.emotePickerMode === "picker") {
		this.closeEmotePicker();
		return;
	}
	this.openEmotePicker();
};

Chat.prototype.renderEmotePickerEntries = function renderEmotePickerEntries (entries) {
	if (!this.emotePickerList) return;
	var self = this;
	this.emotePickerList.textContent = "";

	if (!entries.length) {
		var empty = this.emotePickerList.appendChild(document.createElement("div"));
		empty.className = "chat-emote-empty";
		empty.textContent = "No emotes found.";
		return;
	}

	var fragment = document.createDocumentFragment();
	var limit = Math.min(entries.length, 300);
	for (var k = 0; k < limit; k++) {
		(function (entry) {
			var button = fragment.appendChild(document.createElement("button"));
			button.type = "button";
			button.className = "chat-emote-option" + (entry.custom ? " chat-emote-custom" : "");
			button.title = entry.name + (entry.custom ? " (custom)" : "");
			button.setAttribute("role", "option");
			button.setAttribute("aria-label", entry.name);
			button.setAttribute("aria-selected", "false");
			button.addEventListener("focus", function (focusedButton) {
				var options = self.getEmoteOptionButtons();
				for (var o = 0; o < options.length; o++) {
					options[o].setAttribute("aria-selected", options[o] === focusedButton ? "true" : "false");
				}
			}.bind(null, button));
			var img = button.appendChild(document.createElement("img"));
			img.src = entry.url;
			img.alt = entry.name;
			img.loading = "lazy";
			img.draggable = false;
			var label = button.appendChild(document.createElement("span"));
			label.textContent = entry.name;
			button.addEventListener("click", function (event) {
				event.stopPropagation();
				if (self.emotePickerMode === "autocomplete") {
					self.applyEmoteAutocomplete(entry);
				} else {
					self.insertEmoteTokenAtCursor(entry.name);
					self.closeEmotePicker();
				}
			});
		})(entries[k]);
	}

	this.emotePickerList.appendChild(fragment);
};

Chat.prototype.renderEmotePicker = function renderEmotePicker (query) {
	var entries = this.getAllEmoteEntries();
	var lowerQuery = String(query || "").toLowerCase();
	if (lowerQuery) {
		entries = entries.filter(function (entry) {
			return entry.name.toLowerCase().indexOf(lowerQuery) !== -1;
		});
	}
	this.renderEmotePickerEntries(entries);
};

Chat.prototype.insertEmoteTokenAtCursor = function insertEmoteTokenAtCursor (name) {
	var input = this.input;
	var start = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
	var end = typeof input.selectionEnd === "number" ? input.selectionEnd : start;
	var before = input.value.slice(0, start);
	var after = input.value.slice(end);
	var insert = name;
	if (before && !/\s$/.test(before)) insert = " " + insert;
	if (!after || !/^\s/.test(after)) insert += " ";
	input.value = before + insert + after;
	var position = (before + insert).length;
	input.focus();
	if (input.setSelectionRange) input.setSelectionRange(position, position);
};

Chat.prototype.updateEmoteAutocomplete = function updateEmoteAutocomplete () {
	if (!this.emotePickerDom) return;
	var cursor = typeof this.input.selectionStart === "number" ? this.input.selectionStart : this.input.value.length;
	var before = this.input.value.slice(0, cursor);
	var match = /(?:^|\s)([A-Za-z0-9_]{2,24})$/.exec(before);
	if (!match) {
		if (this.isEmotePickerOpen() && this.emotePickerMode === "autocomplete")
			this.closeEmotePicker();
		return;
	}

	var prefix = match[1];
	var entries = this.getAllEmoteEntries().filter(function (entry) {
		return entry.name !== prefix && entry.name.indexOf(prefix) === 0;
	}).slice(0, 12);
	if (!entries.length) {
		if (this.isEmotePickerOpen() && this.emotePickerMode === "autocomplete")
			this.closeEmotePicker();
		return;
	}

	this.emotePickerMode = "autocomplete";
	this.emoteAutocompletePrefix = prefix;
	this.emoteSearchInput.style.display = "none";
	this.emotePickerDom.style.display = "block";
	this.renderEmotePickerEntries(entries);
};

Chat.prototype.applyEmoteAutocomplete = function applyEmoteAutocomplete (entry) {
	var input = this.input;
	var cursor = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
	var before = input.value.slice(0, cursor);
	var after = input.value.slice(cursor);
	var prefix = this.emoteAutocompletePrefix || "";
	if (prefix && before.slice(-prefix.length) === prefix)
		before = before.slice(0, -prefix.length);
	after = after.replace(/^\s+/, "");
	input.value = before + entry.name + " " + after;
	var position = (before + entry.name + " ").length;
	this.closeEmotePicker();
	input.focus();
	if (input.setSelectionRange) input.setSelectionRange(position, position);
};

Chat.prototype.mentionsOwnName = function mentionsOwnName (message) {
	if (!this.ownName) return false;
	var lowerMessage = String(message || "").toLowerCase();
	var needle = "@" + this.ownName.toLowerCase();
	var index = lowerMessage.indexOf(needle);
	while (index !== -1) {
		var before = index === 0 ? "" : lowerMessage.charAt(index - 1);
		var after = lowerMessage.charAt(index + needle.length);
		if ((!before || /[\s.,!?;:]/.test(before)) &&
			(!after || /[\s.,!?;:]/.test(after))) {
			return true;
		}
		index = lowerMessage.indexOf(needle, index + 1);
	}
	return false;
};

Chat.prototype.encodeMentions = function encodeMentions (message) {
	if (!this.ownName) return message;
	var escapedName = this.ownName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
	return String(message).replace(new RegExp("@" + escapedName, "gi"), function (match) {
		return "@" + match.slice(1).replace(/\s+/g, "\u0001");
	});
};

Chat.prototype.addMessage = function addMessage (user, message, userid, socketid, skipSound, timestamp, isHistory, insertBeforeNode) {
	var hasUser = typeof message !== "undefined";
	if (typeof timestamp === "number" && isFinite(timestamp)) {
		var messageKey = timestamp + "\u0000" + user + "\u0000" + (hasUser ? message : user);
		if (this.seenMessageKeys[messageKey]) return;
		this.seenMessageKeys[messageKey] = true;
		this.seenMessageKeyOrder.push(messageKey);
		if (this.seenMessageKeyOrder.length > 1000) {
			delete this.seenMessageKeys[this.seenMessageKeyOrder.shift()];
		}
	}

	var messageDom = document.createElement("div");
	messageDom.classList.add("chat-message");
	if (insertBeforeNode && insertBeforeNode.parentNode === this.messagesDom) {
		this.messagesDom.insertBefore(messageDom, insertBeforeNode);
	} else {
		this.messagesDom.appendChild(messageDom);
	}

	var now = new Date();
	if (typeof timestamp === "number" && isFinite(timestamp)) {
		now = new Date(timestamp);
	}
	var time = ("0" + now.getHours()).slice(-2) + ":"
	     + ("0" + now.getMinutes()).slice(-2) + ":"
	     + ("0" + now.getSeconds()).slice(-2);
	var shortTime = time.slice(0, 5);
	var nowMs = now.getTime();
	var isUserMessage = hasUser && user !== "SERVER" && user !== "CLIENT" && user !== "GAME";
	var isGrouped = isUserMessage && this.lastMessageMeta &&
		this.lastMessageMeta.user === user &&
		this.lastMessageMeta.userid === userid &&
		nowMs - this.lastMessageMeta.at <= 5 * 60 * 1000;

	// Make it possible to call this function without user
	if (!hasUser) {
		message = user;
	} else if (!isGrouped) {
		var userSpan = messageDom.appendChild(document.createElement("span"));
		userSpan.className = "chat-message-user";
		userSpan.appendChild(document.createTextNode(user + ": "));
		userSpan.style.color = this.string2Color(user);
	} else {
		messageDom.classList.add("chat-message-continuation");
	}

	var mentioned = hasUser && this.mentionsOwnName(message);
	if (mentioned) messageDom.classList.add("chat-message-mentioned");
	if (user === "SERVER" || user === "CLIENT" || user === "GAME")
		messageDom.classList.add("chat-message-system");
	var chatFilterByWordsArr = [];
	var chatFilterByWordsArrStringified = localStorage.getItem("chatFilterByWordsArr");
	if (chatFilterByWordsArrStringified) {
		try {
			var parsedWordFilters = JSON.parse(chatFilterByWordsArrStringified);
			if (Array.isArray(parsedWordFilters)) chatFilterByWordsArr = parsedWordFilters;
		} catch (e) {
			chatFilterByWordsArr = [];
		}
	}

	var overrideMuteAll = false;
	var mute = false;
	var globalNotification = false;
	for (var k = 0; k < chatFilterByWordsArr.length; k++) {
		var wordFilter = chatFilterByWordsArr[k];
		if (!wordFilter || typeof wordFilter !== "object" || typeof wordFilter.inputText !== "string" || wordFilter.inputText.length <= 1) continue;

		var matchContainsWordRegex;
		if (wordFilter.looseMatch) {
			matchContainsWordRegex = wordFilter.inputText;
		} else {
			matchContainsWordRegex = this.strictMatch1 + wordFilter.inputText + this.strictMatch2;
		}

		var messageContainsWord = false;
		try {
			messageContainsWord = new RegExp(matchContainsWordRegex, this.matchSearchMode).test(message);
		} catch (e) {
			messageContainsWord = false;
		}

		if (messageContainsWord) {
			var visibility = Number(wordFilter.visibility);
			if (isFinite(visibility)) messageDom.style.opacity = visibility * 0.01; // 100 to 1.0
			if (visibility === 0) messageDom.style.display = "none";
			if (wordFilter.overrideMute)
				overrideMuteAll = true;
			if (wordFilter.mute)
				mute = true;
			if (wordFilter.globalNotification)
				globalNotification = true;
		}
	}

	var chatFilterByPlayerArr = [];
	var chatFilterByPlayerArrStringified = localStorage.getItem("chatFilterByPlayerArr");
	if (chatFilterByPlayerArrStringified) {
		try {
			var parsedPlayerFilters = JSON.parse(chatFilterByPlayerArrStringified);
			if (Array.isArray(parsedPlayerFilters)) chatFilterByPlayerArr = parsedPlayerFilters;
		} catch (e) {
			chatFilterByPlayerArr = [];
		}
	}
	for (var k = 0; k < chatFilterByPlayerArr.length; k++) {
		var playerFilter = chatFilterByPlayerArr[k];
		if (!playerFilter || typeof playerFilter !== "object") continue;
		var socketidMatches = playerFilter.socketid && playerFilter.socketid == socketid;
		var useridMatches = playerFilter.userid != null && playerFilter.userid == userid;
		if (useridMatches || socketidMatches) {
			var playerVisibility = Number(playerFilter.visibility);
			if (isFinite(playerVisibility)) messageDom.style.opacity = playerVisibility * 0.01; // 100 to 1.0
			if (playerVisibility === 0)
				messageDom.style.display = "none";
			if (playerFilter.overrideMute)
				overrideMuteAll = true;
			if (playerFilter.mute)
				mute = true;
			if (playerFilter.globalNotification)
				globalNotification = true;
		}
	}

	this.addMessageToDom(messageDom, message, !!(isHistory || insertBeforeNode));
	if (!isHistory && !insertBeforeNode && this.jumpButton && !this.isChatNearBottom()) {
		this.showJumpToLatest();
	}
	var timeSpan = messageDom.appendChild(document.createElement("span"));
	timeSpan.className = "chat-message-time";
	timeSpan.textContent = shortTime;
	timeSpan.title = time;
	messageDom.title = time;
	messageDom.alt = time;

	if (isUserMessage) {
		this.lastMessageMeta = { user: user, userid: userid, at: nowMs };
	} else {
		this.lastMessageMeta = null;
	}

	// Only play audio if it was a normal message
	if (!skipSound && user !== message && ( !this.userSettings.getBoolean("Mute chat") || overrideMuteAll ) && !mute){
		this.playChime();
	}
	if (mentioned && !isHistory && typeof this.onMention === "function") this.onMention(user, message);
	if (globalNotification && !isHistory && typeof Notification !== "undefined") {
		if (Notification.permission !== "granted")
			Notification.requestPermission();
		else if (document[this.hidden]) {
			new Notification(user + ":", {
				icon: 'https://www.anondraw.com/favicon.ico',
				body: message
			});
		}
	}

	if (!isHistory && typeof this.onMessageAdded === "function") this.onMessageAdded();
	return messageDom;
};

Chat.prototype.addHistoryMessage = function addHistoryMessage (user, message, userid, socketid, timestamp, insertBeforeNode) {
	return this.addMessage(user, message, userid, socketid, true, timestamp, true, insertBeforeNode);
};

Chat.prototype.addJoinMarker = function addJoinMarker (room, loadHistory) {
	if (this.historyLoader) {
		this.historyLoader.style.display = "none";
	}
	if (this.historyLoaderButton) {
		this.historyLoaderButton.disabled = true;
	}

	this.historyRoom = room;
	this.onLoadHistory = typeof loadHistory === "function" ? loadHistory : null;
	this.historyHasMore = true;
	this.historyLoading = false;
	this.oldestHistoryId = null;

	var loader = document.createElement("div");
	loader.className = "chat-history-loader";
	var button = document.createElement("button");
	button.type = "button";
	button.className = "chat-history-load-button";
	button.textContent = "Load earlier messages";
	button.addEventListener("click", this.loadOlderHistory.bind(this));
	loader.appendChild(button);
	this.messagesDom.appendChild(loader);

	var marker = document.createElement("div");
	marker.className = "chat-join-marker";
	marker.setAttribute("role", "separator");
	marker.appendChild(document.createTextNode("You joined here"));
	this.messagesDom.appendChild(marker);

	this.historyLoader = loader;
	this.historyLoaderButton = button;
	this.historyMarker = marker;
	this.historyAnchor = marker;
	this.scrollChat();
};

Chat.prototype.loadOlderHistory = function loadOlderHistory () {
	if (this.historyLoading || !this.historyHasMore || !this.historyRoom || typeof this.onLoadHistory !== "function") return;

	this.historyLoading = true;
	var self = this;
	var room = this.historyRoom;
	var loader = this.historyLoader;
	var button = this.historyLoaderButton;
	var pageSize = this.HISTORY_PAGE_SIZE;

	if (loader) loader.classList.add("loading");
	if (button) {
		button.disabled = true;
		button.textContent = "Loading earlier messages...";
	}

	this.onLoadHistory(this.oldestHistoryId, pageSize, function (err, data) {
		if (self.historyRoom !== room) return;
		self.historyLoading = false;
		if (loader) loader.classList.remove("loading");
		if (button) button.disabled = false;

		if (err || !data || data.error) {
			if (button) button.textContent = "Could not load earlier messages - retry";
			return;
		}

		var messages = Array.isArray(data.messages) ? data.messages : [];
		var hasMore = !!data.hasMore;

		if (messages.length) {
			var oldTop = self.messagesDom.scrollTop;
			var previousMeta = self.lastMessageMeta;
			self.lastMessageMeta = null;
			var firstInserted = null;
			var oldestId = null;

			for (var k = 0; k < messages.length; k++) {
				var entry = messages[k];
				if (!entry || typeof entry.message !== "string") continue;

				var node;
				if (entry.type === "emote") {
					node = self.addHistoryMessage(entry.user + " " + entry.message, undefined, undefined, undefined, entry.timestamp, self.historyAnchor);
				} else {
					node = self.addHistoryMessage(entry.user, entry.message, entry.userid, entry.id, entry.timestamp, self.historyAnchor);
				}
				if (node && !firstInserted) firstInserted = node;
				if (entry.historyId != null) {
					var historyId = Number(entry.historyId);
					if (isFinite(historyId) && (oldestId === null || historyId < oldestId)) {
						oldestId = historyId;
					}
				}
			}

			self.lastMessageMeta = previousMeta;
			if (firstInserted) self.historyAnchor = firstInserted;
			if (oldestId !== null) self.oldestHistoryId = oldestId;

			self.historyProgrammaticScroll = true;
			self.messagesDom.scrollTop = oldTop;
			setTimeout(function () {
				self.historyProgrammaticScroll = false;
			}, 100);
		}

		self.historyHasMore = hasMore;
		if (button) {
			if (hasMore) {
				button.textContent = "Load earlier messages";
			} else if (messages.length || self.historyAnchor !== self.historyMarker) {
				button.textContent = "No earlier messages";
				button.disabled = true;
			} else if (loader) {
				loader.style.display = "none";
			}
		}
	});
};

Chat.prototype.scrollChat = function scrollChat() {
	this.messagesDom.scrollTop = this.messagesDom.scrollHeight - this.messagesDom.getBoundingClientRect().height;
	this.hideJumpToLatest();
};

Chat.prototype.addElementAsMessage = function addElementAsMessage (elem, className) {
	var max_scroll = Math.floor(this.messagesDom.scrollHeight - this.messagesDom.getBoundingClientRect().height);
	var old_scroll = Math.ceil(this.messagesDom.scrollTop);
	
	var messageDom = this.messagesDom.appendChild(document.createElement("div"));
	messageDom.classList.add("chat-message");
	if (className)
		messageDom.classList.add(className);

	messageDom.appendChild(elem);

	if (max_scroll - elem.getBoundingClientRect().height <= old_scroll) { // is scrolled all the way down minus elem height
		this.scrollChat();
	}
};

Chat.prototype.addMessageToDom = function addMessageToDom (messageDom, message, skipScroll) {
	message = this.encodeMentions(message);
	//message = message.replace(this.coordinateRegex, " $2,$3 "); // removes spaces from between coordinates so it can be split below
	var messages = message.split(" ");
	var temp;
	var result;

	for (var k = 0; k < messages.length; k++) {
		// Replace if url
		if (this.urlRegex.test(messages[k])){
			messages[k] = { url: messages[k] };
			continue;
		}
		// Replace if coordinate
		this.coordinateRegex.lastIndex = 0;
		if(this.coordinateRegex.test(messages[k])){
			var first = messages[k].match(/[-]?\d*/)[0]; //first number
			var last = messages[k].match(/[-]?\d*$/)[0]; // last number	
			messages[k] = { coordinate: messages[k], x: first, y: last };
			continue;
		}
	}

	this.addMessageList(messageDom, messages, skipScroll);
};

// messages = ["a", "space", "splitted", "array", "with", "urls:", {url: "http://wwww.google.com"}]
// Replaces emotes with image
Chat.prototype.addMessageList = function addMessageList (messageDom, messages, skipScroll) {
	var max_scroll = Math.floor(this.messagesDom.scrollHeight - this.messagesDom.getBoundingClientRect().height);
	var old_scroll = Math.ceil(this.messagesDom.scrollTop);
	
	for (var k = 0; k < messages.length; k++) {
		if (typeof messages[k] === "string" && messages[k].indexOf("\u0001") !== -1) {
			var mention = document.createElement("span");
			mention.className = "chat-mention";
			mention.textContent = messages[k].replace(/\u0001/g, " ");
			messageDom.appendChild(mention);
			messageDom.appendChild(document.createTextNode('\u00A0'));
			continue;
		}

		var emoteKey = typeof messages[k] === "string" ? messages[k] : null;
		var emoteUrl = emoteKey !== null && Object.prototype.hasOwnProperty.call(this.emotesHash, emoteKey) ? this.emotesHash[emoteKey] : null;

		if (emoteUrl) {
			messageDom.appendChild(this.createEmote(emoteKey, emoteUrl));
			messageDom.appendChild(document.createTextNode('\u00A0')); //&nbsp
			continue;
		}

		if (messages[k].url) {
			messageDom.appendChild(this.createUrl(messages[k].url));
			messageDom.appendChild(document.createTextNode('\u00A0')); //&nbsp
			continue;
		}

		if (messages[k].coordinate) {
			messageDom.appendChild(this.createCoordinate(messages[k].coordinate, messages[k].x, messages[k].y));
			messageDom.appendChild(document.createTextNode('\u00A0')); //&nbsp
			continue;
		}

		messageDom.appendChild(document.createTextNode(messages[k] + " "));
	}

	if (!skipScroll && max_scroll - messageDom.getBoundingClientRect().height * 2 <= old_scroll ) {//scrolled all the way down minus new message * 2 to account for margins
		this.scrollChat();
	}
};

Chat.prototype.createUrl = function createUrl (url) {
	var a = document.createElement("a");
	var href = url.indexOf("://") == -1 ? "http://" + url : url;
	var safeHref = "#";
	try {
		var base = (typeof window !== "undefined" && window.location && window.location.href) ? window.location.href : "https://www.anondraw.com/";
		var parsed = new URL(href, base);
		if (parsed.protocol === "http:" || parsed.protocol === "https:") safeHref = parsed.toString();
	} catch (e) {
		safeHref = "#";
	}
	a.href = safeHref;
	a.target = "_blank";
	a.rel = "noopener noreferrer";
	a.appendChild(document.createTextNode(url));
	return a;
};

Chat.prototype.createCoordinate = function createCoordinate (coordinateText, x, y) {
	var a = document.createElement("a");
	a.href = "javascript:void(0);"
	a.addEventListener("click", function (e) { // dispatch event code from: http://stackoverflow.com/a/33420324
		e.preventDefault();
		if (typeof this.onTeleport === "function") {
			this.onTeleport(parseInt(x, 10), parseInt(y, 10));
			return;
		}

		var doc;
		var node = $(".mouse-coords input:first").val(x)[0];
		if (node.ownerDocument) {
			doc = node.ownerDocument;
		} else if (node.nodeType == 9){
			// the node may be the document itself, nodeType 9 = DOCUMENT_NODE
			doc = node;
		}
		
		var eventName = "input";
		var eventClass = "";
		var event = doc.createEvent('Event');
		event.initEvent(eventName, true, true);

		event.synthetic = true;

		node.dispatchEvent(event, true);
		node = $(".mouse-coords input:last").val(y)[0];
		node.dispatchEvent(event, true);
	}.bind(this));

	a.appendChild(document.createTextNode(coordinateText));
	return a;
};

Chat.prototype.addAnimationMessage = function addAnimationMessage (animation, user, myAnimationsContext) {
	var elem = document.createElement("div");
	
	var validAnimation = function validAnimation(anim){
		return !!anim && typeof anim === "object"
			&& typeof anim.fps == "number" && isFinite(anim.fps)
			&& Array.isArray(anim.leftTop)
			&& typeof anim.leftTop[0] == "number" && isFinite(anim.leftTop[0])
			&& typeof anim.leftTop[1] == "number" && isFinite(anim.leftTop[1])
			&& typeof anim.squares == "number" && isFinite(anim.squares) && anim.squares >= 1
			&& typeof anim.sqwidth == "number" && isFinite(anim.sqwidth)
			&& typeof anim.sqheight == "number" && isFinite(anim.sqheight)
			&& typeof anim.gutter == "number" && isFinite(anim.gutter)
			&& anim.bufferFrames && typeof anim.bufferFrames === "object" && !Array.isArray(anim.bufferFrames);
	};

	function parseAnimation () {
		if (typeof animation !== "string") return null;
		try {
			var parsed = JSON.parse(animation);
			return validAnimation(parsed) ? parsed : null;
		} catch (e) {
			return null;
		}
	}
	
	var userSpan = elem.appendChild(document.createElement("span"));
		userSpan.appendChild(document.createTextNode(user + "'s animation: "));
		userSpan.style.color = this.string2Color(user);
	
	var aAdd = document.createElement("a");
	aAdd.href = "javascript:void(0);"
	aAdd.addEventListener("click", function (e) { // dispatch event code from: http://stackoverflow.com/a/33420324
		e.preventDefault();
		var anim = parseAnimation();
		if(anim){
			myAnimationsContext.myAnimations.push(anim);
			
			myAnimationsContext.updateAnimationManager();
			myAnimationsContext.updateAnimationsCookieDelay();
		}
	
	}.bind(this));

	aAdd.appendChild(document.createTextNode("Add to animation manager"));
	
	elem.appendChild(aAdd);
	elem.appendChild(document.createTextNode(", "));
	
	var aRender = document.createElement("a");
	aRender.href = "javascript:void(0);"
	aRender.addEventListener("click", function (e) { 
		e.preventDefault();
		var anim = parseAnimation();
		if(anim){
			var previousX = myAnimationsContext.paint.public.leftTopX;
			var previousY = myAnimationsContext.paint.public.leftTopY;
			this.addElementAsMessage(this.createCoordinate("click to go back to where you were before preview.", previousX, previousY));
			//myAnimationsContext.handleGotoAndCenter(anim.leftTop[0] + (anim.sqwidth * anim.squares), anim.leftTop[0]);
			myAnimationsContext.handleGotoAndCenter(anim.leftTop[0] , anim.leftTop[1]);
			
			myAnimationsContext.videoExportSettings._controls.framerate.control.value = anim.fps;
			var chunkSize = myAnimationsContext.paint.background.settings.chunkSize;
			var zoom = myAnimationsContext.paint.background.zoom;
			
			var lastFrame = anim.squares -1;
			var toOffsetX = anim.sqwidth * lastFrame;
			toOffsetX += anim.gutter * lastFrame - 1;
			var to = [anim.leftTop[0] + toOffsetX, anim.leftTop[1] + anim.sqheight];
			
			var startChunkX = Math.floor(anim.leftTop[0] / chunkSize),
				endChunkX   = Math.ceil(to[0] / chunkSize),
				startChunkY = Math.floor(anim.leftTop[1] / chunkSize),
				endChunkY   = Math.ceil(to[1] / chunkSize);
			
			for (var chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
				for (var chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
					myAnimationsContext.paint.background.drawChunk(chunkX, chunkY);
				}
			}
			
			myAnimationsContext.renderMyAnimation(anim);	
		}
		
	}.bind(this));

	aRender.appendChild(document.createTextNode("Preview"));
	
	elem.appendChild(aRender);
	
	this.addElementAsMessage(elem);
	
}; 

Chat.prototype.createEmote = function createEmote (name, url) {
	var img = document.createElement("img");

	img.title = name;
	img.alt = name;
	img.src = url;

	img.className = "drawtogether-emote";
	var max_scroll = Math.floor(this.messagesDom.scrollHeight - this.messagesDom.getBoundingClientRect().height);
	var old_scroll = Math.ceil(this.messagesDom.scrollTop);
	img.onload = function() {
		
		img.onload = null;
		if (max_scroll - img.parentNode.getBoundingClientRect().height * 2 <= old_scroll ) 
			this.scrollChat();
	}.bind(this);

	return img;
};

Chat.prototype.getSoundVolume = function getSoundVolume () {
	var storedVolume = localStorage.getItem("chatChimeVolume");
	if (storedVolume === null) storedVolume = localStorage.getItem("chatBeepVolume");
	var volume = parseFloat(storedVolume);
	if (!isFinite(volume)) volume = 1;
	return Math.max(0, Math.min(1, volume));
};

Chat.prototype.playChime = function playChime () {
	this.messageSound.volume = this.getSoundVolume();
	try {
		var playPromise = this.messageSound.play();
		if (playPromise && typeof playPromise.catch === "function") playPromise.catch(function () {});
	} catch (e) {}
};

Chat.prototype.playJoinChime = function playJoinChime () {
	if (this.userSettings.getBoolean("Mute chat") || this.userSettings.getBoolean("Mute join/leave chime"))
		return;
	this.playChime();
};

Chat.prototype.playBanSound = function playBanSound () {
	if (this.userSettings.getBoolean("Mute chat") || this.userSettings.getBoolean("Mute ban sound"))
		return;

	this.banSound.volume = this.getSoundVolume();
	try {
		this.banSound.currentTime = 0;
		var playPromise = this.banSound.play();
		if (playPromise && typeof playPromise.catch === "function") playPromise.catch(function () {});
	} catch (e) {}
};

Chat.prototype.addBanMessage = function addBanMessage (message) {
	this.addMessage("SERVER", message, undefined, undefined, true);
	this.playBanSound();
};

Chat.prototype.setShowJoinLeaveMessages = function setShowJoinLeaveMessages (show) {
	this.messagesDom.classList.toggle("hide-join-leave-messages", !show);
};

Chat.prototype.sendChat = function sendChat () {
	var text = this.input.value;
	if (!text || !text.trim()) {
		this.input.value = "";
		return;
	}

	var now = Date.now();
	if (this.lastSentAt && now - this.lastSentAt < 600) {
		if (!this.lastWarningAt || now - this.lastWarningAt >= 2000) {
			this.lastWarningAt = now;
			this.addMessage("SERVER", "You are chatting too fast. Please wait a moment before sending another message.", undefined, undefined, true);
		}
		return;
	}

	this.lastSentAt = now;
	this.input.value = "";
	this.closeEmotePicker();
	this.onMessage(text);
};
