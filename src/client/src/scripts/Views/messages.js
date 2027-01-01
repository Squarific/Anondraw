Anondraw.prototype.createMessagePage = function createMessagePage (params) {
	var self = this;
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());
	
	var messages = container.appendChild(document.createElement("main"));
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

			var conversationData = data.list.slice();
			var target = 0;
			/* Add the conversation of the params if they aren't in the list yet */
			if (params) {
				var found = false;
				for (var k = 0; k < conversationData.length; k++) {
					if (conversationData[k].partner == params.id) {
						found = true;
						target = k;
						break;
					}
				}
				
				if (!found) {
					var paramsUsername = params.username || "";
					try {
						paramsUsername = decodeURIComponent(paramsUsername);
					} catch (e) {
						paramsUsername = String(paramsUsername);
					}
					conversationData.unshift({
						partner: params.id,
						last_username: paramsUsername
					});
					target = 0;
				}
			}
			
			var conversations = messages.appendChild(document.createElement("nav"));
			conversations.className = "conversations";
			conversations.setAttribute("aria-label", "Conversations");

			var sidebarHeader = conversations.appendChild(document.createElement("div"));
			sidebarHeader.className = "messages-sidebar-header";
			var title = sidebarHeader.appendChild(document.createElement("h1"));
			title.className = "messages-title";
			title.textContent = "Messages";
			var markAllButton = sidebarHeader.appendChild(document.createElement("button"));
			markAllButton.type = "button";
			markAllButton.className = "messages-mark-read-button";
			markAllButton.textContent = "Mark all read";
			markAllButton.setAttribute("aria-label", "Mark all conversations as read");
			markAllButton.style.display = "none";

			var statusMessage = conversations.appendChild(document.createElement("p"));
			statusMessage.className = "messages-status";
			statusMessage.setAttribute("role", "status");
			statusMessage.setAttribute("aria-live", "polite");
			statusMessage.style.display = "none";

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

			var conversationContainer = messages.appendChild(document.createElement("section"));
			conversationContainer.className = "conversationContainer empty";
			conversationContainer.setAttribute("aria-label", "Conversation");
			var placeholder = conversationContainer.appendChild(document.createElement("div"));
			placeholder.className = "conversation-placeholder";
			placeholder.textContent = "Select a conversation to start messaging.";

			var conversationEntries = [];
			var lastSelected;
			var activeConversationToken = 0;

			function showStatus (text, isError) {
				statusMessage.textContent = text;
				if (isError) statusMessage.classList.add("error");
				else statusMessage.classList.remove("error");
				statusMessage.style.display = text ? "" : "none";
			}

			function normalizePreview (message) {
				return String(message || "").replace(/\s+/g, " ").trim();
			}

			function isItemUnread (item) {
				return item && (item.isRead === false || item.isRead === 0 || item.isRead === "0");
			}

			function findEntry (conversation) {
				for (var i = 0; i < conversationEntries.length; i++) {
					if (conversationEntries[i].conversation === conversation) return conversationEntries[i];
				}
				return null;
			}

			function setConversationLabel (entry) {
				if (!entry) return;
				var preview = entry.conversation.querySelector(".conversation-preview");
				var previewText = preview ? preview.textContent : "";
				var unread = entry.conversation.classList.contains("unread");
				entry.conversation.setAttribute(
					"aria-label",
					entry.name + (unread ? " (unread)" : "") + (previewText ? ": " + previewText : "")
				);
			}

			function updateUnreadControls () {
				var unread = 0;
				for (var i = 0; i < conversationEntries.length; i++) {
					if (conversationEntries[i].conversation.classList.contains("unread")) unread++;
				}
				markAllButton.style.display = unread > 0 ? "" : "none";
			}

			function markConversationUnread (conversation, unread) {
				var entry = findEntry(conversation);
				if (unread) conversation.classList.add("unread");
				else conversation.classList.remove("unread");
				if (entry) {
					entry.item.isRead = !unread;
					setConversationLabel(entry);
				}
				updateUnreadControls();
			}

			function markAllAsRead () {
				if (typeof self.messages.markAllMessagesRead !== "function") return;
				markAllButton.disabled = true;
				showStatus("Marking all messages as read...", false);
				self.messages.markAllMessagesRead(function (err) {
					markAllButton.disabled = false;
					if (err) {
						showStatus(err || "Could not mark messages as read. Please try again.", true);
						return;
					}
					for (var i = 0; i < conversationEntries.length; i++) {
						conversationEntries[i].conversation.classList.remove("unread");
						conversationEntries[i].item.isRead = true;
						setConversationLabel(conversationEntries[i]);
					}
					updateUnreadControls();
					showStatus("All messages marked as read.", false);
				});
			}
			markAllButton.addEventListener("click", markAllAsRead);

			function applyConversationFilter () {
				var query = conversationSearch.value.trim().toLowerCase();
				var visible = 0;
				for (var f = 0; f < conversationEntries.length; f++) {
					var conversation = conversationEntries[f].conversation;
					var haystack = String(conversation.textContent || "").toLowerCase();
					var matches = !query || haystack.indexOf(query) !== -1;
					conversation.style.display = matches ? "" : "none";
					if (matches) visible++;
				}
				filteredEmpty.style.display = query && visible === 0 ? "" : "none";
			}
			conversationSearch.addEventListener("input", applyConversationFilter);

			function setConversationPreview (conversation, text, isEmpty) {
				var preview = conversation.querySelector(".conversation-preview");
				if (!preview) return;
				preview.textContent = text;
				if (isEmpty) preview.classList.add("empty");
				else preview.classList.remove("empty");
			}

			function updateConversationAfterSend (conversation, partnerName, text) {
				var previewText = normalizePreview(text);
				setConversationPreview(conversation, "You: " + previewText, false);
				var entry = findEntry(conversation);
				if (entry) {
					entry.name = partnerName || entry.name;
					entry.item.isRead = true;
					entry.item.lastMessage = text;
					entry.item.lastFromSelf = true;
					entry.item.lastSend = Date.now();
				}
				conversation.classList.remove("unread");
				if (conversationList.firstChild !== conversation) {
					conversationList.insertBefore(conversation, conversationList.firstChild);
				}
				setConversationLabel(entry);
				updateUnreadControls();
				applyConversationFilter();
			}

			function formatMessageTime (value) {
				var date = new Date(value);
				if (isNaN(date.getTime())) return "";
				return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			}

			function formatConversationTime (value) {
				if (value === undefined || value === null || value === "") return "";
				var date = new Date(value);
				if (isNaN(date.getTime())) return "";
				var today = new Date();
				var sameDay = date.getFullYear() === today.getFullYear() &&
					date.getMonth() === today.getMonth() &&
					date.getDate() === today.getDate();
				if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
				if (date.getFullYear() === today.getFullYear())
					return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
				return date.toLocaleDateString(undefined, { year: "2-digit", month: "numeric", day: "numeric" });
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

			function createConversationItem (item) {
				var conversation = document.createElement("button");
				conversation.type = "button";
				conversation.className = "conversation-item";
				conversation.setAttribute("aria-pressed", "false");

				var top = conversation.appendChild(document.createElement("span"));
				top.className = "conversation-top";

				var name = top.appendChild(document.createElement("span"));
				name.className = "conversation-name";
				name.textContent = item.last_username || ("User " + item.partner);

				var presence = top.appendChild(document.createElement("span"));
				presence.className = "conversation-presence" + (item.online ? " online" : "");
				presence.textContent = item.online ? "Online" : "Offline";
				presence.style.display = item.online ? "" : "none";

				var timeText = formatConversationTime(item.lastSend);
				if (timeText) {
					var time = top.appendChild(document.createElement("span"));
					time.className = "conversation-time";
					time.textContent = timeText;
				}

				var preview = conversation.appendChild(document.createElement("span"));
				preview.className = "conversation-preview";
				var previewText = normalizePreview(item.lastMessage);
				if (previewText) {
					preview.textContent = (item.lastFromSelf ? "You: " : "") + previewText;
				} else {
					preview.textContent = "No messages yet";
					preview.classList.add("empty");
				}

				var entry = {
					item: item,
					conversation: conversation,
					name: item.last_username || ("User " + item.partner)
				};
				conversationEntries.push(entry);
				conversation.addEventListener("click", function () {
					showConversation(entry.item.partner, entry.conversation, entry.name);
				});
				return conversation;
			}

			function showConversation (partner, conversation, partnerName) {
				if (lastSelected) {
					lastSelected.classList.remove("selected");
					lastSelected.setAttribute("aria-pressed", "false");
				}
				conversation.classList.add("selected");
				conversation.setAttribute("aria-pressed", "true");
				markConversationUnread(conversation, false);
				lastSelected = conversation;

				var displayName = partnerName || ("User " + partner);
				var token = ++activeConversationToken;

				conversationContainer.classList.remove("empty");
				while (conversationContainer.firstChild) conversationContainer.removeChild(conversationContainer.firstChild);
				var conversationHeader = conversationContainer.appendChild(document.createElement("div"));
				conversationHeader.className = "conversation-header";
				var profileLink = UserProfileLink.create(
					partner,
					displayName,
					self.router,
					"conversation-profile-link fa fa-user"
				);
				profileLink.appendChild(document.createTextNode(" " + displayName));
				conversationHeader.appendChild(profileLink);
				var conversationEntry = findEntry(conversation);
				if (conversationEntry && conversationEntry.item.online) {
					var onlineStatus = conversationHeader.appendChild(document.createElement("span"));
					onlineStatus.className = "conversation-online-status";
					onlineStatus.textContent = "Online";
				}

				var messageContainer = conversationContainer.appendChild(document.createElement("div"));
				messageContainer.className = "messageContainer";
				messageContainer.setAttribute("role", "log");
				messageContainer.setAttribute("aria-live", "polite");
				messageContainer.setAttribute("aria-label", "Messages with " + displayName);

				var historyLoader = messageContainer.appendChild(document.createElement("div"));
				historyLoader.className = "message-history-loader";
				historyLoader.style.display = "none";
				var historyButton = historyLoader.appendChild(document.createElement("button"));
				historyButton.type = "button";
				historyButton.className = "message-history-load-button";
				historyButton.textContent = "Load earlier messages";
				var historyEnd = historyLoader.appendChild(document.createElement("span"));
				historyEnd.className = "message-history-end";
				historyEnd.textContent = "Beginning of conversation";
				historyEnd.style.display = "none";

				var messageList = messageContainer.appendChild(document.createElement("div"));
				messageList.className = "message-list";

				var loadedMessages = [];
				var oldestId = null;
				var hasMore = false;
				var historyLoading = false;
				var historyError = false;
				var historyPagesLoaded = 0;

				function normalizeMessage (raw) {
					return {
						id: raw && raw.id != null ? raw.id : null,
						message: raw && raw.message != null ? String(raw.message) : "",
						send: raw ? raw.send : null,
						fromPartner: !!raw && raw.fromId == partner,
						isError: false
					};
				}

				function findOldestId (entries) {
					for (var i = 0; i < entries.length; i++) {
						if (entries[i] && entries[i].id != null && entries[i].id !== "") return entries[i].id;
					}
					return null;
				}

				function renderMessages () {
					while (messageList.firstChild) messageList.removeChild(messageList.firstChild);
					var lastDayKey = null;
					for (var i = 0; i < loadedMessages.length; i++) {
						var entry = loadedMessages[i];
						if (entry.isError) {
							var errorBubble = messageList.appendChild(document.createElement("div"));
							errorBubble.className = "message error";
							var errorContent = errorBubble.appendChild(document.createElement("span"));
							errorContent.className = "message-text";
							errorContent.textContent = entry.message;
							continue;
						}

						var date = new Date(entry.send);
						if (!isNaN(date.getTime())) {
							var dayKey = date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
							if (lastDayKey !== dayKey) {
								lastDayKey = dayKey;
								var separator = messageList.appendChild(document.createElement("div"));
								separator.className = "message-day-separator";
								separator.setAttribute("role", "separator");
								separator.textContent = formatMessageDay(entry.send);
							}
						}

						var message = messageList.appendChild(document.createElement("div"));
						message.className = "message" + (entry.fromPartner ? " fromPartner" : "");
						var content = message.appendChild(document.createElement("span"));
						content.className = "message-text";
						content.textContent = entry.message;
						var time = message.appendChild(document.createElement("span"));
						time.className = "message-time";
						time.textContent = formatMessageTime(entry.send);
						if (entry.send) message.title = new Date(entry.send).toLocaleString();
					}
				}

				function scrollToBottom () {
					messageContainer.scrollTop = messageContainer.scrollHeight - messageContainer.getBoundingClientRect().height;
				}

				function updateHistoryUi () {
					historyButton.disabled = false;
					historyButton.style.display = "";
					historyEnd.style.display = "none";
					historyLoader.style.display = "none";
					messageContainer.setAttribute("aria-busy", historyLoading ? "true" : "false");

					if (historyLoading) {
						historyLoader.style.display = "";
						historyButton.disabled = true;
						historyButton.textContent = "Loading earlier messages...";
						return;
					}
					if (hasMore && oldestId != null) {
						historyLoader.style.display = "";
						historyButton.textContent = historyError
							? "Could not load earlier messages - retry"
							: "Load earlier messages";
						return;
					}
					if (historyPagesLoaded > 0 && loadedMessages.length) {
						historyLoader.style.display = "";
						historyButton.style.display = "none";
						historyEnd.style.display = "";
					}
				}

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
				sendButton.setAttribute("aria-label", "Send message");
				messageInput.disabled = true;
				sendButton.disabled = true;
				messageInput.focus();

				function setComposerEnabled (enabled) {
					messageInput.disabled = !enabled;
					sendButton.disabled = !enabled;
				}

				function showConversationError (message, retry) {
					while (messageList.firstChild) messageList.removeChild(messageList.firstChild);
					var error = messageList.appendChild(document.createElement("div"));
					error.className = "error-state";
					error.setAttribute("role", "alert");
					var errorText = error.appendChild(document.createElement("p"));
					errorText.textContent = message || "Could not load this conversation. Please try again.";
					var actions = error.appendChild(document.createElement("div"));
					actions.className = "state-actions";
					var retryButton = actions.appendChild(document.createElement("button"));
					retryButton.type = "button";
					retryButton.className = "button";
					retryButton.textContent = "Try again";
					retryButton.addEventListener("click", retry);
					updateHistoryUi();
				}

				function appendLocalMessage (text, isError) {
					loadedMessages.push({
						id: null,
						message: text,
						send: Date.now(),
						fromPartner: false,
						isError: !!isError
					});
					renderMessages();
					scrollToBottom();
				}

				function sendCurrentMessage () {
					if (sendButton.disabled) return;
					var text = messageInput.value.trim();
					if (!text) return;
					messageInput.value = "";
					sendButton.disabled = true;
					self.messages.sendMessage(partner, text, function (err) {
						if (token === activeConversationToken) sendButton.disabled = false;
						if (err) {
							if (!messageInput.value) messageInput.value = text;
							appendLocalMessage("Could not send message: " + err, true);
							return;
						}

						appendLocalMessage(text, false);
						updateConversationAfterSend(conversation, displayName, text);
					});
				}

				messageInput.addEventListener("keydown", function (event) {
					if (event.keyCode != 13 && event.key !== "Enter") return;
					event.preventDefault();
					sendCurrentMessage();
				});
				sendButton.addEventListener("click", sendCurrentMessage);

				function loadInitialMessages () {
					historyLoading = true;
					historyError = false;
					hasMore = false;
					oldestId = null;
					historyPagesLoaded = 0;
					loadedMessages = [];
					setComposerEnabled(false);
					while (messageList.firstChild) messageList.removeChild(messageList.firstChild);
					var loading = messageList.appendChild(document.createElement("div"));
					loading.className = "empty-state";
					loading.textContent = "Loading conversation...";
					updateHistoryUi();

					self.messages.getMessages(partner, undefined, function (err, data) {
						if (token !== activeConversationToken) return;
						historyLoading = false;
						while (messageList.firstChild) messageList.removeChild(messageList.firstChild);
						if (err) {
							showConversationError(err, loadInitialMessages);
							return;
						}
						if (!data || !Array.isArray(data.messages)) {
							showConversationError("Could not load this conversation. Please try again.", loadInitialMessages);
							return;
						}

						for (var i = 0; i < data.messages.length; i++) {
							loadedMessages.push(normalizeMessage(data.messages[i]));
						}
						oldestId = findOldestId(loadedMessages);
						hasMore = !!data.hasMore && oldestId != null;
						setComposerEnabled(true);

						if (!loadedMessages.length) {
							hasMore = false;
							var empty = messageList.appendChild(document.createElement("div"));
							empty.className = "empty-state";
							empty.textContent = "No messages yet. Say hello!";
							updateHistoryUi();
							return;
						}

						renderMessages();
						updateHistoryUi();
						scrollToBottom();
					});
				}

				function loadOlderMessages () {
					if (historyLoading || !hasMore || oldestId == null) return;
					historyLoading = true;
					historyError = false;
					var oldScrollHeight = messageContainer.scrollHeight || 0;
					var oldScrollTop = messageContainer.scrollTop || 0;
					updateHistoryUi();

					self.messages.getMessages(partner, oldestId, function (err, data) {
						if (token !== activeConversationToken) return;
						historyLoading = false;
						if (err || !data || !Array.isArray(data.messages)) {
							historyError = true;
							updateHistoryUi();
							return;
						}

						var older = [];
						for (var i = 0; i < data.messages.length; i++) {
							older.push(normalizeMessage(data.messages[i]));
						}

						var seen = Object.create(null);
						for (var s = 0; s < loadedMessages.length; s++) {
							if (loadedMessages[s].id != null) seen["id:" + loadedMessages[s].id] = true;
						}
						var filtered = [];
						for (var o = 0; o < older.length; o++) {
							if (older[o].id != null && seen["id:" + older[o].id]) continue;
							if (older[o].id != null) seen["id:" + older[o].id] = true;
							filtered.push(older[o]);
						}

						var previousOldestId = oldestId;
						var nextOldest = findOldestId(filtered);
						var progressed = nextOldest != null && nextOldest !== previousOldestId;
						if (filtered.length) {
							loadedMessages = filtered.concat(loadedMessages);
							if (progressed) oldestId = nextOldest;
							historyPagesLoaded++;
							renderMessages();
							var newScrollHeight = messageContainer.scrollHeight || 0;
							var addedHeight = Math.max(0, newScrollHeight - oldScrollHeight);
							messageContainer.scrollTop = oldScrollTop + addedHeight;
						}
						hasMore = !!data.hasMore && filtered.length > 0 && progressed;
						updateHistoryUi();
					});
				}

				historyButton.addEventListener("click", loadOlderMessages);
				messageContainer.addEventListener("scroll", function () {
					if (historyLoading || historyError || !hasMore) return;
					if (messageContainer.scrollHeight <= messageContainer.clientHeight + 20) return;
					if (messageContainer.scrollTop <= 40) loadOlderMessages();
				});

				loadInitialMessages();
			}
			
			if (conversationData.length == 0) {
				var emptyConversations = conversationList.appendChild(document.createElement("div"));
				emptyConversations.className = "empty-state";
				emptyConversations.textContent = "No conversations yet. Start a chat from the collab player list or a profile.";
			}
			
			for (var c = 0; c < conversationData.length; c++) {
				var item = conversationData[c];
				var conversation = conversationList.appendChild(createConversationItem(item));
				if (isItemUnread(item)) conversation.classList.add("unread");
				var entry = conversationEntries[conversationEntries.length - 1];
				setConversationLabel(entry);
			}
			updateUnreadControls();

			if (conversationEntries.length) {
				var targetEntry = conversationEntries[target];
				if (targetEntry) showConversation(targetEntry.item.partner, targetEntry.conversation, targetEntry.name);
			}
		});
	}

	checkLogin();
	return container;
};
