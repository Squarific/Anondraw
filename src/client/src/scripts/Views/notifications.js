Anondraw.prototype.createNotificationsPage = function createNotificationsPage () {
	var self = this;
	var container = document.createElement("div");
	container.className = "notifications-page-container";

	container.appendChild(this.createTopBar());

	var main = container.appendChild(document.createElement("main"));
	main.className = "notifications-page";
	main.setAttribute("aria-labelledby", "notifications-heading");

	var header = main.appendChild(document.createElement("div"));
	header.className = "notifications-header";

	var title = header.appendChild(document.createElement("h1"));
	title.id = "notifications-heading";
	title.textContent = "Notifications";

	var markAllButton = header.appendChild(document.createElement("button"));
	markAllButton.type = "button";
	markAllButton.className = "button notifications-mark-all";
	markAllButton.textContent = "Mark all read";
	markAllButton.hidden = true;

	var status = main.appendChild(document.createElement("p"));
	status.className = "notifications-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	if (!this.account.uKey) {
		var notice = main.appendChild(document.createElement("div"));
		notice.className = "empty-state notifications-login";
		var noticeText = notice.appendChild(document.createElement("p"));
		noticeText.appendChild(document.createTextNode("Log in to see your notifications. "));
		var loginLink = noticeText.appendChild(document.createElement("a"));
		loginLink.href = "/login";
		loginLink.textContent = "Log in";
		loginLink.setAttribute("data-navigo", "");
		if (this.router && typeof this.router.updatePageLinks === "function") this.router.updatePageLinks();
		return container;
	}

	var list = main.appendChild(document.createElement("div"));
	list.className = "notifications-list";

	var footer = main.appendChild(document.createElement("div"));
	footer.className = "notifications-footer";

	var loadMoreButton = footer.appendChild(document.createElement("button"));
	loadMoreButton.type = "button";
	loadMoreButton.className = "button notifications-load-more";
	loadMoreButton.textContent = "Load more";
	loadMoreButton.hidden = true;

	var offset = 0;
	var hasMore = false;
	var loading = false;
	var unreadCount = 0;
	var items = [];

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "notifications-status" + (isError ? " error" : "");
	}

	function updateHeader () {
		markAllButton.hidden = unreadCount <= 0;
		markAllButton.disabled = unreadCount <= 0;
		loadMoreButton.hidden = !hasMore;
	}

	function actionLabel (type) {
		switch (type) {
			case "post_like": return "liked your post";
			case "comment_like": return "liked your comment";
			case "post_comment": return "commented on your post";
			case "comment_reply": return "replied to your comment";
			case "comment_mention": return "mentioned you in a comment";
			case "post_mention": return "mentioned you in a post";
			case "friend_request": return "sent you a friend request";
			case "friend_accept": return "accepted your friend request";
			case "message": return "sent you a private message";
			default: return "interacted with you";
		}
	}

	function actionIcon (type) {
		switch (type) {
			case "post_like":
			case "comment_like": return "fa-heart";
			case "post_comment":
			case "comment_reply":
			case "comment_mention":
			case "post_mention": return "fa-comment";
			case "friend_request":
			case "friend_accept": return "fa-user-plus";
			case "message": return "fa-envelope";
			default: return "fa-bell";
		}
	}

	function notificationHref (item) {
		if (item.type === "message" && item.actorId) {
			return "/messages/" + encodeURIComponent(item.actorId) + "/" + encodeURIComponent(item.actorName || ("User " + item.actorId));
		}
		if ((item.type === "friend_request" || item.type === "friend_accept") && item.actorId) {
			return "/profile/" + encodeURIComponent(item.actorId);
		}
		if (item.postId) return "/post/" + encodeURIComponent(item.postId);
		if (item.actorId) return "/profile/" + encodeURIComponent(item.actorId);
		return "/notifications";
	}

	function markRead (item) {
		if (item.isRead || typeof self.account.markNotificationsRead !== "function") return;
		item.isRead = true;
		if (item.node) {
			item.node.classList.remove("unread");
			if (item.readButton) item.readButton.hidden = true;
		}
		if (unreadCount > 0) unreadCount--;
		updateHeader();
		self.account.markNotificationsRead({ id: item.id }, function (err, data) {
			if (!err && data && typeof data.unreadCount !== "undefined") {
				unreadCount = Number(data.unreadCount) || 0;
				updateHeader();
			}
			if (typeof self.refreshNotificationBadges === "function") self.refreshNotificationBadges();
		});
	}

	function renderItem (item) {
		var node = document.createElement("article");
		node.className = "notification-item" + (item.isRead ? "" : " unread");
		node.setAttribute("data-notification-id", item.id);
		item.node = node;

		var icon = node.appendChild(document.createElement("span"));
		icon.className = "notification-icon";
		icon.setAttribute("aria-hidden", "true");
		var iconGlyph = icon.appendChild(document.createElement("i"));
		iconGlyph.className = "fa " + actionIcon(item.type);

		var body = node.appendChild(document.createElement("div"));
		body.className = "notification-body";

		var link = body.appendChild(document.createElement("a"));
		link.className = "notification-link";
		link.href = notificationHref(item);
		link.setAttribute("data-navigo", "");
		var actor = link.appendChild(document.createElement("strong"));
		actor.className = "notification-actor";
		actor.textContent = item.actorName || "Someone";
		link.appendChild(document.createTextNode(" " + actionLabel(item.type)));
		link.addEventListener("click", function () {
			markRead(item);
		});

		if (item.preview) {
			var preview = body.appendChild(document.createElement("p"));
			preview.className = "notification-preview";
			preview.textContent = item.preview;
		}

		var meta = body.appendChild(document.createElement("div"));
		meta.className = "notification-meta";
		var time = meta.appendChild(document.createElement("span"));
		time.className = "notification-time";
		time.textContent = item.created ? new Date(item.created).toLocaleString() : "";

		var readButton = meta.appendChild(document.createElement("button"));
		readButton.type = "button";
		readButton.className = "notification-mark-read";
		readButton.textContent = "Mark read";
		readButton.hidden = !!item.isRead;
		readButton.addEventListener("click", function (event) {
			if (event && event.preventDefault) event.preventDefault();
			markRead(item);
		});
		item.readButton = readButton;

		list.appendChild(node);
		items.push(item);
	}

	function load (reset) {
		if (loading) return;
		if (reset) {
			offset = 0;
			hasMore = false;
			items = [];
			while (list.firstChild) list.removeChild(list.firstChild);
			loadMoreButton.hidden = true;
		}
		loading = true;
		loadMoreButton.disabled = true;
		setStatus("Loading notifications...", false);

		self.account.getNotifications({ limit: 20, offset: offset }, function (err, data) {
			loading = false;
			loadMoreButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not load notifications. Please try again.", true);
				return;
			}

			var notifications = data.notifications || [];
			for (var k = 0; k < notifications.length; k++) renderItem(notifications[k]);
			offset += notifications.length;
			hasMore = !!data.hasMore;
			unreadCount = Number(data.unreadCount) || unreadCount;
			updateHeader();
			if (offset === 0 && !data.hasMore) setStatus("No notifications yet.", false);
			else setStatus("", false);
			if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
		});
	}

	markAllButton.addEventListener("click", function () {
		if (markAllButton.disabled) return;
		markAllButton.disabled = true;
		setStatus("Marking notifications as read...", false);
		self.account.markNotificationsRead({}, function (err, data) {
			markAllButton.disabled = false;
			if (err || !data || data.error) {
				setStatus(err || (data && data.error) || "Could not mark notifications as read.", true);
				return;
			}
			unreadCount = 0;
			for (var k = 0; k < items.length; k++) {
				items[k].isRead = true;
				if (items[k].node) items[k].node.classList.remove("unread");
				if (items[k].readButton) items[k].readButton.hidden = true;
			}
			updateHeader();
			setStatus("All notifications marked as read.", false);
			if (typeof self.refreshNotificationBadges === "function") self.refreshNotificationBadges();
		});
	});

	loadMoreButton.addEventListener("click", function () {
		load(false);
	});

	load(true);
	return container;
};
