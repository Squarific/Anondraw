Anondraw.prototype.refreshNotificationBadges = function refreshNotificationBadges () {
	if (typeof document === "undefined") return;
	var queryAll = typeof document.querySelectorAll === "function"
		? document.querySelectorAll.bind(document)
		: (document.body && typeof document.body.querySelectorAll === "function" ? document.body.querySelectorAll.bind(document.body) : null);
	if (!queryAll) return;
	var badges = queryAll(".notification-badge");
	if (!badges || !badges.length) return;
	function setBadges (count) {
		var label = count > 99 ? "99+" : String(count);
		for (var k = 0; k < badges.length; k++) {
			badges[k].textContent = label;
			badges[k].hidden = !count;
		}
	}
	if (!this.account || !this.account.uKey || typeof this.account.getNotificationCount !== "function") {
		setBadges(0);
		return;
	}
	this.account.getNotificationCount(function (err, data) {
		if (err || !data) {
			setBadges(0);
			return;
		}
		setBadges(Number(data.unreadCount) || 0);
	});
};

Anondraw.prototype.createTopBar = function createTopBar () {
	/*
		Top bar
	*/
	
	var topBar = document.createElement("div");
	topBar.className = "topbar";
	
	var logo = topBar.appendChild(document.createElement("a"));
	logo.appendChild(document.createTextNode("Anondraw"));
	logo.className = "logo";
	logo.href = "/";
	logo.setAttribute("data-navigo", "");
	
	var actions = topBar.appendChild(document.createElement("div"));
	actions.className = "topbar-actions";
	
	var renderedLoggedIn = null;
	function renderActions (isLoggedIn) {
		isLoggedIn = !!isLoggedIn;
		if (renderedLoggedIn === isLoggedIn) return;
		renderedLoggedIn = isLoggedIn;
		while (actions.firstChild) actions.removeChild(actions.firstChild);
		
		if (isLoggedIn) {
			var notificationsButton = actions.appendChild(document.createElement("a"));
			notificationsButton.className = "button topbar-notifications notification-link";
			notificationsButton.href = "/notifications";
			notificationsButton.setAttribute("data-navigo", "");
			notificationsButton.setAttribute("aria-label", "Notifications");
			var bell = notificationsButton.appendChild(document.createElement("i"));
			bell.className = "fa fa-bell";
			bell.setAttribute("aria-hidden", "true");
			var notificationLabel = notificationsButton.appendChild(document.createElement("span"));
			notificationLabel.className = "notification-link-label";
			notificationLabel.textContent = "Notifications";
			var notificationBadge = notificationsButton.appendChild(document.createElement("span"));
			notificationBadge.className = "notification-badge";
			notificationBadge.hidden = true;

			var collabButton = actions.appendChild(document.createElement("a"));
			collabButton.className = "button signup";
			collabButton.href = "/collab";
			collabButton.appendChild(document.createTextNode("Open Collab App"));
			collabButton.setAttribute("data-navigo", "");
		} else {
			var registerButton = actions.appendChild(document.createElement("a"));
			registerButton.className = "button signup";
			registerButton.href = "/register";
			registerButton.appendChild(document.createTextNode("Sign up"));
			registerButton.setAttribute("data-navigo", "");
			
			var loginButton = actions.appendChild(document.createElement("a"));
			loginButton.className = "button login";
			loginButton.href = "/login";
			loginButton.appendChild(document.createTextNode("Log in"));
			loginButton.setAttribute("data-navigo", "");
		}
		if (this.router && typeof this.router.updatePageLinks === "function") {
			this.router.updatePageLinks();
		}
		if (typeof this.refreshNotificationBadges === "function") {
			this.refreshNotificationBadges();
		}
	}
	
	// Render from the locally cached session first so authenticated pages do not
	// flash Sign up/Log in before the background login check resolves.
	renderActions.call(this, !!this.account.uKey);
	
	this.account.isLoggedIn(function (err, isLoggedIn) {
		if (err) return;
		renderActions.call(this, isLoggedIn);
	}.bind(this));
	
	return topBar;
};
