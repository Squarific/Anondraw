function PrivateChats (container, server, account, messages) {
	this.container = container;
	this.account = account;
	this.messages = messages;
	this.onNewMessage = null;
	this.onAccountChange = null;
	this.router = null;
	
	this.gui = new Gui(this.container);
	this.socket = io(server, { transports: ['websocket'] });
	this.bindSocketListeners();

	this.windows = {};
	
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

/*
	Binds the eventhandlers for the socket
	Also registers us to listen to new messages
	message fromId, toId, send, text
*/
PrivateChats.prototype.bindSocketListeners = function bindSocketListeners () {
	this.socket.on("message", function (fromId, toId, sendDate, message) {
		console.log("Message received", fromId, toId, sendDate, message);
		
		if (this.isUserBlocked(fromId)) {
			console.log("Private message from " + fromId + " was blocked.");
			return;
		}
	
		this.addMessage(fromId, true, sendDate, message);
		if (typeof this.onNewMessage === "function") this.onNewMessage(fromId, message);

		if (typeof Notification !== "undefined") {
			if (Notification.permission !== "granted")
				Notification.requestPermission();
			else {
				new Notification("PM: ", {
					icon: 'https://www.anondraw.com/favicon.ico',
					body: message
				});
			}
		}
	}.bind(this));
	
	this.socket.emit("listen", this.account.uKey);
	this.account.addEventListener("change", function () {
		this.socket.emit("listen", this.account.uKey);
		if (typeof this.onAccountChange === "function") this.onAccountChange();
	}.bind(this));
};

PrivateChats.prototype.getUnreadCount = function getUnreadCount (callback) {
	if (typeof callback !== "function") callback = function () {};
	if (!this.account || !this.account.uKey) {
		callback(null, 0);
		return;
	}

	this.messages.getMessageList(function (err, data) {
		if (err || !data || !Array.isArray(data.list)) {
			callback(err || "Could not check unread private messages.", 0);
			return;
		}

		var count = 0;
		for (var k = 0; k < data.list.length; k++) {
			if (!data.list[k].isRead) count++;
		}
		callback(null, count);
	});
};

/*
	Creates a chat window if one does not exist yet for the
	given userid
*/
PrivateChats.prototype.createChatWindow = function createChatWindow (userId, name) {
	if (!userId) { console.log("No userId provided when creating chat window"); return; }
	if (this.windows[userId] && this.windows[userId].parentNode) {
		console.log("A window for user " + userId + " was already open.");
		return;
	}
	
	var win = this.windows[userId] = this.gui.createWindow({ title: "Chat with " + (name ? name : userId)});
	var titleContainer = win.children && win.children[0];
	if (titleContainer) {
		win.profileLink = UserProfileLink.create(
			userId,
			name || ("User " + userId),
			this.router,
			"pm-profile-link fa fa-user"
		);
		titleContainer.appendChild(win.profileLink);
	}
	
	this.setupChatWindow(userId);
	
	if (!name)
		this.messages.getName(userId, function (err, data) {
			if (err || !data || !data.name) return;
			var win = this.windows[userId];
			if (!win || !win.parentNode) return;
			var titleNode = win.children[0] && win.children[0].children[0];
			if (!titleNode) return;
			while (titleNode.firstChild) titleNode.removeChild(titleNode.firstChild);
			titleNode.appendChild(document.createTextNode("Chat with " + data.name));
			if (win.profileLink) win.profileLink.setAttribute("aria-label", "Open profile for " + data.name);
		}.bind(this));
};

/*
	Returns if user is blocked given userid
*/
PrivateChats.prototype.isUserBlocked = function isUserBlocked (userId) {
	var chatFilterByPlayerArrStringified = localStorage.getItem("chatFilterByPlayerArr");
	var chatFilterByPlayerArr = null;
	if (chatFilterByPlayerArrStringified) {
		try {
			chatFilterByPlayerArr = JSON.parse(chatFilterByPlayerArrStringified);
		} catch (e) {
			chatFilterByPlayerArr = null;
		}
	}
	if (Array.isArray(chatFilterByPlayerArr))
		for (var k = 0; k < chatFilterByPlayerArr.length; k++) {
			var filter = chatFilterByPlayerArr[k];
			if (!filter || typeof filter !== "object") continue;
			if (filter.userid && filter.userid == userId)
				if (Number(filter.visibility) === 0)
					return true;
		}
	return false;
};

/*
	Creates the dom elements in the given userid window
*/
PrivateChats.prototype.setupChatWindow = function setupChatWindow (userId) {
	this.setupMessages(userId);
	this.setupInput(userId);	
};

PrivateChats.prototype.setupMessages = function setupMessages (userId) {
	// Container for the messages
	var messageContainer = this.windows[userId].appendChild(document.createElement("div"));
	messageContainer.className = "pmwindowcontent";
	messageContainer.setAttribute("role", "log");
	messageContainer.setAttribute("aria-live", "polite");
	messageContainer.setAttribute("aria-label", "Chat messages");
	
	this.windows[userId].messageContainer = messageContainer;
};

PrivateChats.prototype.setupInput = function setupInput (userId) {
	var row = this.windows[userId].appendChild(document.createElement("div"));
	row.className = "pm-input-row";
	var messageInput = row.appendChild(document.createElement("input"));
	messageInput.type = "text";
	messageInput.placeholder = "Type a message...";
	messageInput.setAttribute("aria-label", "Message");
	messageInput.setAttribute("enterkeyhint", "send");
	messageInput.focus();
	messageInput.maxLength = 1024;
	var sendButton = row.appendChild(document.createElement("button"));
	sendButton.type = "button";
	sendButton.className = "pm-send-button";
	sendButton.textContent = "Send";
	sendButton.setAttribute("aria-label", "Send private message");

	function sendCurrentMessage () {
		if (sendButton.disabled) return;
		var text = messageInput.value.trim();
		if (!text) return;
		messageInput.value = "";
		sendButton.disabled = true;
		this.messages.sendMessage(userId, text, function (err, data) {
			sendButton.disabled = false;
			if (err) {
				this.addError(userId, "Could not send message: " + err);
				if (!messageInput.value) messageInput.value = text;
				return;
			}
			this.addMessage(userId, false, Date.now(), text);
		}.bind(this));
	}

	messageInput.addEventListener("keydown", function (event) {
		if (event.keyCode != 13) return;
		event.preventDefault();
		sendCurrentMessage.call(this);
	}.bind(this));
	sendButton.addEventListener("click", sendCurrentMessage.bind(this));
};

PrivateChats.prototype.formatMessageDay = function formatMessageDay (value) {
	var date = new Date(value);
	if (isNaN(date.getTime())) return "Earlier";
	var today = new Date();
	var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
	var sameDay = function (a, b) {
		return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
	};
	if (sameDay(date, today)) return "Today";
	if (sameDay(date, yesterday)) return "Yesterday";
	return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

/*
	Adds a message to the given window
*/
PrivateChats.prototype.addMessage = function addMessage (userId, partner, sendDate, text) {
	if (!this.windows[userId] || !this.windows[userId].parentNode) this.createChatWindow(userId);
	
	var sentAt = new Date(sendDate);
	if (!isNaN(sentAt.getTime())) {
		var dayKey = sentAt.getFullYear() + "-" + sentAt.getMonth() + "-" + sentAt.getDate();
		if (this.windows[userId].lastMessageDayKey !== dayKey) {
			this.windows[userId].lastMessageDayKey = dayKey;
			var separator = this.windows[userId].messageContainer.appendChild(document.createElement("div"));
			separator.className = "message-day-separator";
			separator.setAttribute("role", "separator");
			separator.textContent = this.formatMessageDay(sendDate);
		}
	}
	var message = this.windows[userId].messageContainer.appendChild(document.createElement("div"));
	message.className = "message " + (partner ? "fromPartner" : "");
	var content = message.appendChild(document.createElement("span"));
	content.className = "message-text";
	content.appendChild(document.createTextNode(text));
	var time = message.appendChild(document.createElement("span"));
	time.className = "message-time";
	if (!isNaN(sentAt.getTime())) time.textContent = sentAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	message.title = sentAt.toLocaleString();
	
	// Scroll the new message into view
	this.windows[userId].messageContainer.scrollTop =
		this.windows[userId].messageContainer.scrollHeight -
		this.windows[userId].messageContainer.getBoundingClientRect().height;
};

/*
	Adds an error message to the given window
*/
PrivateChats.prototype.addError = function addError (userId, text) {
	if (!this.windows[userId] || !this.windows[userId].parentNode) this.createChatWindow(userId);
	
	var message = this.windows[userId].messageContainer.appendChild(document.createElement("div"));
	message.className = "message error";
	message.appendChild(document.createTextNode(text));
	
	// Scroll the new message into view
	this.windows[userId].messageContainer.scrollTop =
		this.windows[userId].messageContainer.scrollHeight -
		this.windows[userId].messageContainer.getBoundingClientRect().height;
};