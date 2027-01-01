Anondraw.prototype.createMessagePage = function createMessagePage (params) {
	var self = this;
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());
	
	var messages = container.appendChild(document.createElement("div"));
	messages.className = "card messagecard";
	
	function clearMessages () {
		while (messages.firstChild) messages.removeChild(messages.firstChild);
		messages.className = "card messagecard";
		messages.setAttribute("aria-busy", "false");
	}

	function showError (message, retry) {
		clearMessages();
		var error = messages.appendChild(document.createElement("div"));
		error.className = "error-state";
		error.setAttribute("role", "alert");
		var text = error.appendChild(document.createElement("p"));
		text.textContent = message || "Something went wrong. Please try again.";
		if (typeof retry === "function") {
			var actions = error.appendChild(document.createElement("div"));
			actions.className = "state-actions";
			var retryButton = actions.appendChild(document.createElement("button"));
			retryButton.type = "button";
			retryButton.className = "button";
			retryButton.textContent = "Try again";
			retryButton.addEventListener("click", retry);
		}
	}

	function checkLogin () {
		messages.setAttribute("aria-busy", "true");
		var loading = messages.appendChild(document.createElement("span"));
		loading.className = "loading-state";
		loading.textContent = "Loading messages...";

		self.account.isLoggedIn(function (err, loggedIn) {
			clearMessages();
			if (err) {
				showError(err, checkLogin);
				return;
			}
			if (!loggedIn) {
				var notice = messages.appendChild(document.createElement("div"));
				notice.className = "error-state";
				var noticeText = notice.appendChild(document.createElement("p"));
				noticeText.appendChild(document.createTextNode("You need to be logged in to access your messages. "));
				var loginLink = noticeText.appendChild(document.createElement("a"));
				loginLink.href = "/login";
				loginLink.appendChild(document.createTextNode("Log in"));
				loginLink.setAttribute("data-navigo", "");
				if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
				return;
			}
			loadConversations();
		});
	}

	function loadConversations () {
		messages.setAttribute("aria-busy", "true");
		var loading = messages.appendChild(document.createElement("span"));
		loading.className = "loading-state";
		loading.textContent = "Loading messages...";

		self.messages.getMessageList(function (err, data) {
			clearMessages();
			if (err) {
				showError(err, loadConversations);
				return;
			}
			if (!data || !Array.isArray(data.list)) {
				showError("Could not load your conversations. Please try again.", loadConversations);
				return;
			}
			
			var target = 0;
			/* Add the conversation of the params if they aren't in the list yet */
			if (params) {
				var found = false;
				for (var k = 0; k < data.list.length; k++) {
					if (data.list[k].partner == params.id) {
						found = true;
						target = k;
					}
				}
				
				if (!found) {
					var paramsUsername = params.username || "";
					try {
						paramsUsername = decodeURIComponent(paramsUsername);
					} catch (e) {
						paramsUsername = String(paramsUsername);
					}
					data.list.unshift({
						partner: params.id,
						last_username: paramsUsername
					});
				}
			}
			
			var conversations = messages.appendChild(document.createElement("div"));
			conversations.className = "conversations";
			conversations.setAttribute("role", "navigation");
			conversations.setAttribute("aria-label", "Conversations");

			var searchWrap = conversations.appendChild(document.createElement("div"));
			searchWrap.className = "conversation-search-wrapper";
			var conversationSearch = searchWrap.appendChild(document.createElement("input"));
			conversationSearch.type = "search";
			conversationSearch.className = "conversation-search";
			conversationSearch.placeholder = "Search conversations...";
			conversationSearch.setAttribute("aria-label", "Search conversations");

			var conversationList = conversations.appendChild(document.createElement("div"));
			conversationList.className = "conversation-list";
			var filteredEmpty = conversations.appendChild(document.createElement("div"));
			filteredEmpty.className = "empty-state conversation-filter-empty";
			filteredEmpty.textContent = "No conversations match your search.";
			filteredEmpty.style.display = "none";

			function applyConversationFilter () {
				var query = conversationSearch.value.trim().toLowerCase();
				var items = conversationList.querySelectorAll(".conversation-item");
				var visible = 0;
				for (var f = 0; f < items.length; f++) {
					var haystack = String(items[f].textContent || "").toLowerCase();
					var matches = !query || haystack.indexOf(query) !== -1;
					items[f].style.display = matches ? "" : "none";
					if (matches) visible++;
				}
				filteredEmpty.style.display = query && visible === 0 ? "" : "none";
			}
			conversationSearch.addEventListener("input", applyConversationFilter);
			
			var conversationContainer = messages.appendChild(document.createElement("div"));
			conversationContainer.className = "conversationContainer";
			
			var lastSelected;

			function normalizePreview (message) {
				return String(message || "").replace(/\s+/g, " ").trim();
			}

			function setConversationPreview (conversation, text, isEmpty) {
				var preview = conversation.querySelector(".conversation-preview");
				if (!preview) return;
				preview.textContent = text;
				preview.classList.toggle("empty", !!isEmpty);
			}

			function updateConversationAfterSend (conversation, partnerName, text) {
				var previewText = normalizePreview(text);
				setConversationPreview(conversation, "You: " + previewText, false);
				conversation.classList.remove("unread");
				if (conversationList.firstChild !== conversation) {
					conversationList.insertBefore(conversation, conversationList.firstChild);
				}
				conversation.setAttribute("aria-label", partnerName + ": " + previewText);
				applyConversationFilter();
			}

			function createConversationItem (item) {
				var conversation = document.createElement("button");
				conversation.type = "button";
				conversation.className = "conversation-item";
				conversation.setAttribute("aria-pressed", "false");

				var name = conversation.appendChild(document.createElement("span"));
				name.className = "conversation-name";
				name.textContent = item.last_username || ("User " + item.partner);

				var preview = conversation.appendChild(document.createElement("span"));
				preview.className = "conversation-preview";
				var previewText = normalizePreview(item.lastMessage);
				if (previewText) {
					preview.textContent = (item.lastFromSelf ? "You: " : "") + previewText;
				} else {
					preview.textContent = "No messages yet";
					preview.classList.add("empty");
				}

				return conversation;
			}

			function formatMessageTime (value) {
				var date = new Date(value);
				if (isNaN(date.getTime())) return "";
				return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			}

			function formatMessageDay (value) {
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
			}

			function appendMessage (messageContainer, text, fromPartner, sendDate, state) {
				var date = new Date(sendDate);
				if (!isNaN(date.getTime())) {
					var dayKey = date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
					if (state && state.lastDayKey !== dayKey) {
						state.lastDayKey = dayKey;
						var separator = messageContainer.appendChild(document.createElement("div"));
						separator.className = "message-day-separator";
						separator.setAttribute("role", "separator");
						separator.textContent = formatMessageDay(sendDate);
					}
				}
				var message = messageContainer.appendChild(document.createElement("div"));
				message.className = "message" + (fromPartner ? " fromPartner" : "");
				var content = message.appendChild(document.createElement("span"));
				content.className = "message-text";
				content.appendChild(document.createTextNode(text));
				var time = message.appendChild(document.createElement("span"));
				time.className = "message-time";
				time.textContent = formatMessageTime(sendDate);
				if (sendDate) message.title = new Date(sendDate).toLocaleString();
				return message;
			}

			function showConversation (partner, conversation, partnerName) {
				if (lastSelected) {
					lastSelected.classList.remove("selected");
					lastSelected.setAttribute("aria-pressed", "false");
				}
				conversation.classList.add("selected");
				conversation.setAttribute("aria-pressed", "true");
				conversation.classList.remove("unread");
				if (partnerName) {
					var previewLabel = conversation.querySelector(".conversation-preview");
					conversation.setAttribute("aria-label", partnerName + (previewLabel ? ": " + previewLabel.textContent : ""));
				}
				lastSelected = conversation;
				
				while (conversationContainer.firstChild) conversationContainer.removeChild(conversationContainer.firstChild);
				var conversationHeader = conversationContainer.appendChild(document.createElement("div"));
				conversationHeader.className = "conversation-header";
				var profileLink = UserProfileLink.create(
					partner,
					partnerName || ("User " + partner),
					self.router,
					"conversation-profile-link fa fa-user"
				);
				profileLink.appendChild(document.createTextNode(" " + (partnerName || ("User " + partner))));
				conversationHeader.appendChild(profileLink);
				var messageContainer = conversationContainer.appendChild(document.createElement("div"));
				messageContainer.className = "messageContainer";
				messageContainer.setAttribute("role", "log");
				messageContainer.setAttribute("aria-live", "polite");
				messageContainer.setAttribute("aria-label", "Messages with " + (partnerName || partner));
				var messageState = { lastDayKey: null };
				
				var inputRow = conversationContainer.appendChild(document.createElement("div"));
				inputRow.className = "conversation-input-row";
				var messageInput = inputRow.appendChild(document.createElement("input"));
				messageInput.type = "text";
				messageInput.placeholder = "Type a message...";
				messageInput.setAttribute("aria-label", "Message");
				messageInput.setAttribute("enterkeyhint", "send");
				messageInput.maxLength = 1024;
				var sendButton = inputRow.appendChild(document.createElement("button"));
				sendButton.type = "button";
				sendButton.className = "conversation-send-button";
				sendButton.textContent = "Send";
				messageInput.focus();

				function sendCurrentMessage () {
					var text = messageInput.value.trim();
					if (!text) return;
					messageInput.value = "";
					sendButton.disabled = true;
					self.messages.sendMessage(partner, text, function (err) {
						sendButton.disabled = false;
						if (err) {
							if (!messageInput.value) messageInput.value = text;
							appendMessage(messageContainer, "Could not send message: " + err, false, Date.now(), messageState).classList.add("error");
							messageContainer.scrollTop = messageContainer.scrollHeight - messageContainer.getBoundingClientRect().height;
							return;
						}

						appendMessage(messageContainer, text, false, Date.now(), messageState);
						messageContainer.scrollTop = messageContainer.scrollHeight - messageContainer.getBoundingClientRect().height;
						updateConversationAfterSend(conversation, partnerName || partner, text);
					});
				}

				messageInput.addEventListener("keydown", function (event) {
					if (event.keyCode != 13) return;
					event.preventDefault();
					sendCurrentMessage();
				});
				sendButton.addEventListener("click", sendCurrentMessage);

				function loadConversationMessages () {
					while (messageContainer.firstChild) messageContainer.removeChild(messageContainer.firstChild);
					var loading = messageContainer.appendChild(document.createElement("div"));
					loading.className = "empty-state";
					loading.textContent = "Loading conversation...";

					self.messages.getMessages(partner, undefined, function (err, data) {
						while (messageContainer.firstChild) messageContainer.removeChild(messageContainer.firstChild);
						if (err) {
							var error = messageContainer.appendChild(document.createElement("div"));
							error.className = "error-state";
							error.setAttribute("role", "alert");
							var errorText = error.appendChild(document.createElement("p"));
							errorText.textContent = err;
							var actions = error.appendChild(document.createElement("div"));
							actions.className = "state-actions";
							var retry = actions.appendChild(document.createElement("button"));
							retry.type = "button";
							retry.className = "button";
							retry.textContent = "Try again";
							retry.addEventListener("click", loadConversationMessages);
							return;
						}
						
						if (!data || !Array.isArray(data.messages)) {
							var invalid = messageContainer.appendChild(document.createElement("div"));
							invalid.className = "error-state";
							invalid.setAttribute("role", "alert");
							invalid.textContent = "Could not load this conversation. Please try again.";
							return;
						}

						if (!data.messages.length) {
							var empty = messageContainer.appendChild(document.createElement("div"));
							empty.className = "empty-state";
							empty.textContent = "No messages yet. Say hello!";
							return;
						}
						
						for (var k = 0; k < data.messages.length; k++) {
							appendMessage(messageContainer, data.messages[k].message, data.messages[k].fromId == partner, data.messages[k].send, messageState);
						}
						
						messageContainer.scrollTop = messageContainer.scrollHeight - messageContainer.getBoundingClientRect().height;
					});
				}

				loadConversationMessages();
			}
			
			if (data.list.length == 0) {
				var emptyConversations = conversationList.appendChild(document.createElement("div"));
				emptyConversations.className = "empty-state";
				emptyConversations.textContent = "No conversations yet. Start a chat from the collab player list or a profile.";
			}
			
			for (var k = 0; k < data.list.length; k++) {
				var item = data.list[k];
				var conversation = conversationList.appendChild(createConversationItem(item));
				var unread = !item.isRead;
				conversation.addEventListener("click", showConversation.bind(self, item.partner, conversation, item.last_username));
				if (unread) {
					conversation.classList.add("unread");
					conversation.setAttribute("aria-label", (item.last_username || ("User " + item.partner)) + " (unread)");
				} else {
					var previewLabel = conversation.querySelector(".conversation-preview");
					conversation.setAttribute("aria-label", (item.last_username || ("User " + item.partner)) + (previewLabel ? ": " + previewLabel.textContent : ""));
				}
				if (k == target) showConversation.call(self, data.list[target].partner, conversation, data.list[target].last_username);
			}
		});
	}

	checkLogin();
	return container;
};
