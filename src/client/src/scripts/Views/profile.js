Anondraw.prototype.createProfilePage = function createProfilePage (userid) {
	var container = document.createElement("div");
	container.className = "profilecontainer";

	container.appendChild(this.createTopBar());

	var content = container.appendChild(document.createElement("div"));
	content.className = "profile";

	this.createProfile(userid, content);

	return container;
};

/*
	Gets the profile data
*/
Anondraw.prototype.createProfile = function createProfile (userid, content, callback) {
	this.account.getProfileData(userid, function (err, data) {
		if (err || !data || data.error || data.err || !data.profile) {
			var card = content.appendChild(document.createElement("div"));
			card.className = "card profile-status-card error-state";
			card.setAttribute("role", "alert");
			var message = card.appendChild(document.createElement("p"));
			message.textContent = err || (data && (data.error || data.err)) || "Profile not found.";
			var actions = card.appendChild(document.createElement("div"));
			actions.className = "state-actions";
			var home = actions.appendChild(document.createElement("a"));
			home.className = "button";
			home.href = "/";
			home.textContent = "Go home";
			home.setAttribute("data-navigo", "");
			var search = actions.appendChild(document.createElement("a"));
			search.className = "button secondary";
			search.href = "/search";
			search.textContent = "Find people";
			search.setAttribute("data-navigo", "");
			if (this.router && typeof this.router.updatePageLinks === "function") this.router.updatePageLinks();
			if (typeof callback === "function") callback();
			return;
		}

		data.profile.id = userid;
		this.createProfileWithData(data.profile, content);
		if (typeof callback === "function") callback();
	}.bind(this));
};

Anondraw.prototype.refreshProfileView = function refreshProfileView (userid) {
	var content = null;
	if (this.sideMenu && this.sideMenu.content && typeof this.sideMenu.content.querySelector === "function") {
		content = this.sideMenu.content.querySelector(".profile");
	} else if (typeof document.querySelector === "function") {
		content = document.querySelector(".profile");
	}
	if (!content) {
		if (this.router && typeof this.router.navigate === "function") {
			this.router.navigate("/profile/" + encodeURIComponent(userid));
		}
		return;
	}
	var scrollHost = this.sideMenu && this.sideMenu.content;
	var scrollTop = scrollHost ? scrollHost.scrollTop : 0;
	content.classList.remove("error");
	while (content.firstChild) content.removeChild(content.firstChild);
	this.createProfile(userid, content, function () {
		if (scrollHost) scrollHost.scrollTop = scrollTop;
	}.bind(this));
};

/*
	Setup the profile dom with the profile data
*/
Anondraw.prototype.createProfileWithData = function createProfileWithData (data, container) {
	if (typeof Seo !== "undefined" && typeof location !== "undefined") {
		Seo.setProfile(location.pathname, data);
	}
	this.createProfileHero(data, container);
	this.createProfileActions(data, container);

	var layout = container.appendChild(document.createElement("div"));
	layout.className = "profile-layout";

	var sidebar = layout.appendChild(document.createElement("div"));
	sidebar.className = "profile-sidebar";
	this.createProfileColumn(data, sidebar);

	var main = layout.appendChild(document.createElement("div"));
	main.className = "profile-main";
	this.createProfileFeed(data, main);
	this.createProfileActivity(data, main);
};

Anondraw.prototype.formatProfileNumber = function formatProfileNumber (value) {
	var number = Number(value);
	if (!isFinite(number)) return "0";
	return number.toLocaleString();
};

Anondraw.prototype.formatProfileDate = function formatProfileDate (value, includeDay) {
	if (!value) return "Unknown";
	var date = new Date(value);
	if (isNaN(date.getTime())) return "Unknown";
	return date.toLocaleDateString(undefined, includeDay
		? { year: "numeric", month: "short", day: "numeric" }
		: { year: "numeric", month: "short" });
};

Anondraw.prototype.formatProfileLastSeen = function formatProfileLastSeen (value) {
	if (!value) return { text: "Last seen unknown", title: "", recent: false };
	var date = new Date(value);
	if (isNaN(date.getTime())) return { text: "Last seen unknown", title: "", recent: false };
	var full = date.toLocaleString();
	var minutes = Math.floor(Math.max(0, Date.now() - date.getTime()) / 60000);
	var text;
	if (minutes < 1) text = "Last seen just now";
	else if (minutes < 60) text = "Last seen " + minutes + "m ago";
	else if (minutes < 24 * 60) text = "Last seen " + Math.floor(minutes / 60) + "h ago";
	else if (minutes < 30 * 24 * 60) text = "Last seen " + Math.floor(minutes / (24 * 60)) + "d ago";
	else text = "Last seen " + this.formatProfileDate(value, true);
	return { text: text, title: "Last online: " + full, recent: minutes <= 10 };
};

Anondraw.prototype.createProfileHero = function createProfileHero (data, container) {
	var displayName = data.last_username || ("User " + data.id);
	var hero = container.appendChild(document.createElement("div"));
	hero.className = "profile-hero";

	var cover = hero.appendChild(document.createElement("div"));
	cover.className = "profile-cover";

	var header = cover.appendChild(document.createElement("img"));
	header.src = data.headerImage ? this.getUserImageUrl(data.headerImage) : "images/profile/header.png";
	header.alt = displayName + " header";
	header.className = "profile-cover-image";

	var identity = hero.appendChild(document.createElement("div"));
	identity.className = "profile-identity";

	var avatarWrap = identity.appendChild(document.createElement("div"));
	avatarWrap.className = "profile-avatar-wrap";

	var avatar = avatarWrap.appendChild(document.createElement("img"));
	avatar.src = data.profileImage ? this.getUserImageUrl(data.profileImage) : "images/profile/profile.png";
	avatar.alt = displayName + " profile picture";
	avatar.className = "profile-avatar";

	var details = identity.appendChild(document.createElement("div"));
	details.className = "profile-details";

	var nameRow = details.appendChild(document.createElement("div"));
	nameRow.className = "profile-name-row";

	var name = nameRow.appendChild(document.createElement("h1"));
	name.textContent = displayName;

	var lastSeen = this.formatProfileLastSeen(data.last_online);
	var presence = nameRow.appendChild(document.createElement("span"));
	if (data.presenceHidden) {
		presence.className = "profile-presence";
		presence.textContent = "Online status hidden";
	} else if (data.online) {
		presence.className = "profile-presence online";
		presence.textContent = "Online";
		presence.title = "Online now";
	} else {
		presence.className = "profile-presence" + (lastSeen.recent ? " recent" : "");
		presence.textContent = lastSeen.text;
		if (lastSeen.title) presence.title = lastSeen.title;
	}

	if (data.discordBadge) {
		var discordBadge = nameRow.appendChild(document.createElement("span"));
		discordBadge.className = "profile-badge profile-discord-badge";
		discordBadge.textContent = "Discord linked";
		discordBadge.title = "This artist linked their Discord account";
	}

	var meta = details.appendChild(document.createElement("div"));
	meta.className = "profile-meta";

	function addStat (label, value, valueClass, title) {
		var stat = meta.appendChild(document.createElement("div"));
		stat.className = "profile-stat";
		if (title) stat.title = title;
		var statLabel = stat.appendChild(document.createElement("span"));
		statLabel.className = "profile-stat-label";
		statLabel.textContent = label;
		var statValue = stat.appendChild(document.createElement("span"));
		statValue.className = "profile-stat-value" + (valueClass ? " " + valueClass : "");
		statValue.textContent = value;
	}

	addStat("Reputation", this.formatProfileNumber(data.reputation) + " R", "profile-reputation-value");
	addStat("Friends", this.formatProfileNumber(data.friendCount || 0), "friend-count-value");
	addStat("Joined", data.registered ? this.formatProfileDate(data.registered, false) : "Since the beginning",
		"profile-joined-value", data.registered ? new Date(data.registered).toLocaleString() : "");
};

Anondraw.prototype.createProfileActions = function createProfileActions (data, container) {
	var actions = container.appendChild(document.createElement("div"));
	actions.className = "profile-actions";

	if (data.isSelf || this.account.id == data.id) {
		var edit = actions.appendChild(document.createElement("button"));
		edit.type = "button";
		edit.className = "button profile-edit-button";
		var icon = edit.appendChild(document.createElement("span"));
		icon.className = "fa fa-pencil";
		icon.setAttribute("aria-hidden", "true");
		edit.appendChild(document.createTextNode(" Edit profile"));
		edit.addEventListener("click", this.openProfileEditWindow.bind(this, data));
	} else {
		this.createSendMessage(data, actions);
		this.createProfileFriendAction(data, actions);
		if (this.account.uKey) this.createProfileSafetyActions(data, actions);
	}

	if (typeof ShareLinks !== "undefined" && ShareLinks && typeof ShareLinks.createRow === "function") {
		var displayName = data.last_username || ("User " + data.id);
		actions.appendChild(ShareLinks.createRow({
			url: ShareLinks.profileUrl(data.id),
			text: "Check out " + displayName + "'s drawings on AnonDraw",
			className: "profile-share",
			shareEvent: "profile"
		}));
	}
};

Anondraw.prototype.openProfileEditWindow = function openProfileEditWindow (data) {
	var editWindow = this.gui.createWindow({ title: "Edit profile"});
	var content = editWindow.appendChild(document.createElement("div"));
	content.className = "content editwindow";

	this.createProfilePictureInput(content, data.id);
	this.createProfileHeaderInput(content, data.id);
	this.createProfileBioInput(data, content);
	this.createProfileLinksInput(data, content);
	this.createPrivacySettingsInput(content);
};

Anondraw.prototype.prepareProfileImageFile = function prepareProfileImageFile (file, targetWidth, targetHeight, callback) {
	if (!file) {
		callback("Please select an image first.");
		return;
	}

	if (file.type && file.type.indexOf("image/") !== 0) {
		callback("Please select an image file.");
		return;
	}

	if (file.size > 10 * 1024 * 1024) {
		callback("Image is too large (max 10MB).");
		return;
	}

	var reader = new FileReader();
	reader.onerror = function () {
		callback("Could not read that image.");
	};
	reader.onload = function () {
		var img = new Image();
		img.onerror = function () {
			callback("Could not load that image.");
		};
		img.onload = function () {
			try {
				var sourceWidth = img.naturalWidth || img.width;
				var sourceHeight = img.naturalHeight || img.height;
				if (!sourceWidth || !sourceHeight) {
					callback("Could not load that image.");
					return;
				}

				var targetRatio = targetWidth / targetHeight;
				var sourceRatio = sourceWidth / sourceHeight;
				var cropWidth, cropHeight, sx, sy;

				if (sourceRatio > targetRatio) {
					cropHeight = sourceHeight;
					cropWidth = cropHeight * targetRatio;
					sx = (sourceWidth - cropWidth) / 2;
					sy = 0;
				} else {
					cropWidth = sourceWidth;
					cropHeight = cropWidth / targetRatio;
					sx = 0;
					sy = (sourceHeight - cropHeight) / 2;
				}

				var canvas = document.createElement("canvas");
				canvas.width = targetWidth;
				canvas.height = targetHeight;
				var ctx = canvas.getContext("2d");
				ctx.imageSmoothingEnabled = true;
				ctx.drawImage(img, sx, sy, cropWidth, cropHeight, 0, 0, targetWidth, targetHeight);

				var dataUrl = canvas.toDataURL("image/png");
				if (dataUrl.length > 8 * 1024 * 1024) {
					callback("Processed image is too large.");
					return;
				}

				callback(null, dataUrl);
			} catch (e) {
				callback("Could not process that image.");
			}
		};
		img.src = reader.result;
	};
	reader.readAsDataURL(file);
};

Anondraw.prototype.createProfileBioInput = function createProfileBioInput (data, content) {
	var title = content.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Change profile bio"));

	var status = content.appendChild(document.createElement("span"));
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var textarea = content.appendChild(document.createElement("textarea"));
	textarea.maxLength = 4096;
	textarea.placeholder = "Tell people about yourself...";
	textarea.setAttribute("aria-label", "Profile bio");
	textarea.value = data.bio || "";

	var a = content.appendChild(document.createElement("button"));
	a.type = "button";
	a.className = "button";
	a.appendChild(document.createTextNode("Update"));
	a.addEventListener("click", function () {
		if (a.disabled) return;
		a.disabled = true;
		status.classList.add("disabled");
		while (status.firstChild) status.removeChild(status.firstChild);
		status.classList.remove("error");

		this.account.setBio(textarea.value, function (err, data) {
			a.disabled = false;
			status.classList.remove("disabled");

			if (err || !data || data.err || data.error) {
				status.appendChild(document.createTextNode(err || (data && (data.err || data.error)) || "Could not update bio."));
				status.classList.add("error");
			} else {
				status.appendChild(document.createTextNode("Bio updated!"));
				this.refreshProfileView(data.id);
			}
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfilePictureInput = function createProfilePictureInput (content, profileId) {
	var title = content.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Change profile picture (cropped to 1:1, 512x512)"));

	var status = content.appendChild(document.createElement("span"));
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var input = content.appendChild(document.createElement("input"));
	input.type = "file";
	input.accept = "image/*";
	input.setAttribute("aria-label", "Profile picture");

	var preview = content.appendChild(document.createElement("img"));
	preview.className = "profile-upload-preview profile-upload-preview-square";
	preview.alt = "Selected profile picture preview";
	preview.style.display = "none";
	input.addEventListener("change", function () {
		if (!input.files[0]) {
			preview.style.display = "none";
			return;
		}
		preview.src = URL.createObjectURL(input.files[0]);
		preview.style.display = "block";
	});

	var a = content.appendChild(document.createElement("button"));
	a.type = "button";
	a.className = "button";
	a.appendChild(document.createTextNode("Upload"));

	a.addEventListener("click", function () {
		if (a.disabled) return;
		status.classList.add("disabled");
		while (status.firstChild) status.removeChild(status.firstChild);
		status.classList.remove("error");

		if (!input.files[0]) {
			status.classList.remove("disabled");
			status.appendChild(document.createTextNode("Please select an image first."));
			status.classList.add("error");
			return;
		}

		a.disabled = true;
		this.prepareProfileImageFile(input.files[0], 512, 512, function (prepareErr, dataUrl) {
			if (prepareErr) {
				a.disabled = false;
				status.classList.remove("disabled");
				status.appendChild(document.createTextNode(prepareErr));
				status.classList.add("error");
				return;
			}

			this.account.sharePicture(dataUrl, "New profile picture.", "profile", function (err, data) {
				a.disabled = false;
				status.classList.remove("disabled");
				if (err || !data || data.err || data.error) {
					status.appendChild(document.createTextNode(err || (data && (data.err || data.error)) || "Could not update profile picture."));
					status.classList.add("error");
					return;
				}

				status.appendChild(document.createTextNode("Profile picture updated!"));
				this.refreshProfileView(profileId != null ? profileId : this.account.id);
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfileHeaderInput = function createProfileHeaderInput (content, profileId) {
	var title = content.appendChild(document.createElement("h3"));
	title.appendChild(document.createTextNode("Change profile header (cropped to 4:1, 1200x300)"));

	var status = content.appendChild(document.createElement("span"));
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var input = content.appendChild(document.createElement("input"));
	input.type = "file";
	input.accept = "image/*";
	input.setAttribute("aria-label", "Profile header image");

	var preview = content.appendChild(document.createElement("img"));
	preview.className = "profile-upload-preview profile-upload-preview-wide";
	preview.alt = "Selected profile header preview";
	preview.style.display = "none";
	input.addEventListener("change", function () {
		if (!input.files[0]) {
			preview.style.display = "none";
			return;
		}
		preview.src = URL.createObjectURL(input.files[0]);
		preview.style.display = "block";
	});

	var a = content.appendChild(document.createElement("button"));
	a.type = "button";
	a.className = "button";
	a.appendChild(document.createTextNode("Upload"));
	a.addEventListener("click", function () {
		if (a.disabled) return;
		status.classList.add("disabled");
		while (status.firstChild) status.removeChild(status.firstChild);
		status.classList.remove("error");

		if (!input.files[0]) {
			status.classList.remove("disabled");
			status.appendChild(document.createTextNode("Please select an image first."));
			status.classList.add("error");
			return;
		}

		a.disabled = true;
		this.prepareProfileImageFile(input.files[0], 1200, 300, function (prepareErr, dataUrl) {
			if (prepareErr) {
				a.disabled = false;
				status.classList.remove("disabled");
				status.appendChild(document.createTextNode(prepareErr));
				status.classList.add("error");
				return;
			}

			this.account.sharePicture(dataUrl, "New header image.", "header", function (err, data) {
				a.disabled = false;
				status.classList.remove("disabled");
				if (err || !data || data.err || data.error) {
					status.appendChild(document.createTextNode(err || (data && (data.err || data.error)) || "Could not update header image."));
					status.classList.add("error");
					return;
				}

				status.appendChild(document.createTextNode("Header image updated!"));
				this.refreshProfileView(profileId != null ? profileId : this.account.id);
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfileColumn = function createProfileColumn (data, container) {
	this.createProfileBio(data, container);
	this.createProfileLinks(data, container);
	this.createProfileFriendRequests(data, container);
	this.createProfileFriends(data, container);
};

Anondraw.prototype.createProfileLinks = function createProfileLinks (data, container) {
	var entries = [];
	if (data.website) entries.push({ label: "Website", url: data.website });
	if (data.github) entries.push({ label: "GitHub", url: data.github });
	if (data.x) entries.push({ label: "X / Twitter", url: data.x });
	if (data.discord) entries.push({ label: "Discord", url: data.discord });
	var valid = entries.filter(function (entry) { return /^https?:\/\//i.test(String(entry.url || "")); });
	if (!valid.length) return;

	var card = container.appendChild(document.createElement("div"));
	card.className = "bio profile-card profile-links-card";
	var heading = card.appendChild(document.createElement("h2"));
	heading.textContent = "Links";
	var list = card.appendChild(document.createElement("ul"));
	list.className = "profile-links";
	for (var k = 0; k < valid.length; k++) {
		var item = list.appendChild(document.createElement("li"));
		var link = item.appendChild(document.createElement("a"));
		link.className = "profile-link";
		link.href = valid[k].url;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		link.textContent = valid[k].label;
		link.title = valid[k].url;
	}
};

Anondraw.prototype.createProfileFriendRequests = function createProfileFriendRequests (data, container) {
	if (!this.account.uKey || (!data.isSelf && this.account.id != data.id)) return;

	var self = this;
	var panel = container.appendChild(document.createElement("div"));
	panel.className = "bio friend-requests";

	var title = panel.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Friend requests"));

	var status = panel.appendChild(document.createElement("span"));
	status.className = "friend-requests-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var lists = panel.appendChild(document.createElement("div"));
	lists.className = "friend-requests-lists";

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "friend-requests-status" + (isError ? " error" : "");
	}

	function updateOwnFriendCount (delta) {
		var countNode = document.querySelector(".profile .friend-count-value");
		if (countNode) {
			var current = parseInt(countNode.textContent, 10);
			if (!isNaN(current)) countNode.textContent = Math.max(0, current + delta);
		}
		if (delta > 0 && typeof self.refreshProfileFriends === "function") self.refreshProfileFriends();
	}

	function createRequestRow (item, kind, onChanged) {
		var row = document.createElement("div");
		row.className = "friend-request-item";

		var link = row.appendChild(document.createElement("a"));
		link.className = "friend-request-name";
		link.href = "/profile/" + encodeURIComponent(item.id);
		link.setAttribute("data-navigo", "");
		link.textContent = item.last_username || ("User " + item.id);

		var actions = row.appendChild(document.createElement("div"));
		actions.className = "friend-request-actions";

		function addAction (label, method, successMessage, delta) {
			var button = actions.appendChild(document.createElement("button"));
			button.type = "button";
			button.className = "button friend-request-action";
			button.textContent = label;
			button.addEventListener("click", function () {
				if (button.disabled) return;
				var buttons = actions.querySelectorAll("button");
				for (var k = 0; k < buttons.length; k++) buttons[k].disabled = true;
				setStatus("", false);

				self.account[method](item.id, function (err, response) {
					for (var k = 0; k < buttons.length; k++) buttons[k].disabled = false;

					if (err || !response || response.error) {
						setStatus(err || (response && response.error) || "Could not update friend request.", true);
						return;
					}

					if (delta) updateOwnFriendCount(delta);
					setStatus(successMessage, false);
					onChanged();
				});
			});
		}

		if (kind === "incoming") {
			addAction("Accept", "acceptFriendRequest", "Friend request accepted.", 1);
			addAction("Decline", "declineFriendRequest", "Friend request declined.", 0);
		} else {
			addAction("Cancel", "cancelFriendRequest", "Friend request canceled.", 0);
		}

		return row;
	}

	function render (result) {
		lists.textContent = "";
		var incoming = (result && result.incoming) || [];
		var outgoing = (result && result.outgoing) || [];

		if (!incoming.length && !outgoing.length) {
			var empty = lists.appendChild(document.createElement("div"));
			empty.className = "friend-request-empty";
			empty.textContent = "No pending friend requests.";
			return;
		}

		function renderGroup (headingText, items, kind) {
			if (!items.length) return;
			var group = lists.appendChild(document.createElement("div"));
			group.className = "friend-request-group";
			var heading = group.appendChild(document.createElement("h3"));
			heading.textContent = headingText + " (" + items.length + ")";
			for (var k = 0; k < items.length; k++) group.appendChild(createRequestRow(items[k], kind, load));
		}

		renderGroup("Incoming", incoming, "incoming");
		renderGroup("Outgoing", outgoing, "outgoing");
		if (self.router && self.router.updatePageLinks) self.router.updatePageLinks();
	}

	function load () {
		self.account.getFriendRequests(function (err, result) {
			if (err || !result || result.error) {
				setStatus(err || (result && result.error) || "Could not load friend requests.", true);
				return;
			}
			render(result);
		});
	}

	load();
};

Anondraw.prototype.createProfileFriends = function createProfileFriends (data, container) {
	if (!this.account.uKey || (!data.isSelf && this.account.id != data.id)) return;

	var self = this;
	var panel = container.appendChild(document.createElement("div"));
	panel.className = "bio profile-friends";

	var title = panel.appendChild(document.createElement("h2"));
	title.appendChild(document.createTextNode("Friends"));

	var status = panel.appendChild(document.createElement("span"));
	status.className = "profile-friends-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var list = panel.appendChild(document.createElement("div"));
	list.className = "profile-friends-list";

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "profile-friends-status" + (isError ? " error" : "");
	}

	function updateOwnFriendCount (delta) {
		var countNode = document.querySelector(".profile .friend-count-value");
		if (!countNode) return;
		var current = parseInt(countNode.textContent, 10);
		if (!isNaN(current)) countNode.textContent = Math.max(0, current + delta);
	}

	function render (friends) {
		list.textContent = "";
		if (!friends.length) {
			var empty = list.appendChild(document.createElement("div"));
			empty.className = "profile-friends-empty";
			empty.textContent = "No friends yet.";
			return;
		}

		for (var k = 0; k < friends.length; k++) {
			(function (friend) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "profile-friend-item";

				var link = row.appendChild(document.createElement("a"));
				link.className = "profile-friend-name";
				link.href = "/profile/" + encodeURIComponent(friend.id);
				link.setAttribute("data-navigo", "");
				link.textContent = friend.last_username || ("User " + friend.id);
				if (friend.online) link.title = "Online now";
				else if (friend.last_online) link.title = "Last online: " + new Date(friend.last_online).toLocaleString();
				if (friend.online) {
					var onlineDot = row.appendChild(document.createElement("span"));
					onlineDot.className = "profile-friend-online";
					onlineDot.title = "Online now";
					onlineDot.setAttribute("aria-label", "Online now");
				}

				var actions = row.appendChild(document.createElement("div"));
				actions.className = "profile-friend-actions";

				var removeButton = actions.appendChild(document.createElement("button"));
				removeButton.type = "button";
				removeButton.className = "profile-friend-remove";
				removeButton.textContent = "Remove";
				removeButton.addEventListener("click", function () {
					if (removeButton.disabled) return;
					var friendName = friend.last_username || ("User " + friend.id);
					var message = "Remove " + friendName + " from your friends?";
					function removeFriend () {
						if (removeButton.disabled) return;
						removeButton.disabled = true;
						setStatus("", false);
						self.account.removeFriend(friend.id, function (err, response) {
							removeButton.disabled = false;
							if (err || !response || response.error) {
								setStatus(err || (response && response.error) || "Could not remove friend.", true);
								return;
							}
							updateOwnFriendCount(-1);
							setStatus("Friend removed.", false);
							load();
						});
					}
					if (typeof self.confirmAction === "function") {
						self.confirmAction(message, "Remove", removeFriend);
					} else if (typeof window.confirm !== "function" || window.confirm(message)) {
						removeFriend();
					}
				});
			})(friends[k]);
		}

		if (self.router && self.router.updatePageLinks) self.router.updatePageLinks();
	}

	function load () {
		self.account.getFriendList(function (err, result) {
			if (err || !result || result.error) {
				setStatus(err || (result && result.error) || "Could not load friends.", true);
				return;
			}
			render(result.friendlist || []);
		});
	}

	this.refreshProfileFriends = load;
	load();
};

Anondraw.prototype.createProfileFriendAction = function createProfileFriendAction (data, container) {
	if (!this.account.uKey || data.isSelf || this.account.id == data.id) return;

	var actions = container.appendChild(document.createElement("div"));
	actions.className = "friend-action-buttons";

	var button = actions.appendChild(document.createElement("button"));
	button.type = "button";
	button.className = "button sendmessage friendbutton";

	var declineButton = actions.appendChild(document.createElement("button"));
	declineButton.type = "button";
	declineButton.className = "button sendmessage frienddeclinebutton";
	declineButton.textContent = "Decline";

	var status = container.appendChild(document.createElement("span"));
	status.className = "friendstatus";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	status.setAttribute("aria-atomic", "true");

	function setStatus (message, isError) {
		status.className = "friendstatus" + (isError ? " error" : "");
		status.textContent = message || "";
	}

	function updateActions () {
		declineButton.style.display = "none";
		if (data.isFriend) {
			button.textContent = "Remove friend";
		} else if (data.friendRequestIncoming) {
			button.textContent = "Accept friend request";
			declineButton.style.display = "";
		} else if (data.friendRequestOutgoing) {
			button.textContent = "Cancel request";
		} else {
			button.textContent = "Add friend";
		}
	}

	function updateFriendCount (delta) {
		data.friendCount = Math.max(0, (data.friendCount || 0) + delta);
		var countNode = document.querySelector(".profile .friend-count-value");
		if (countNode) countNode.textContent = data.friendCount;
	}

	function setBusy (busy) {
		button.classList.toggle("friendbutton-busy", busy);
		button.disabled = busy;
		declineButton.disabled = busy;
		button.setAttribute("aria-busy", busy ? "true" : "false");
	}

	function callAction (method, callback) {
		if (button.classList.contains("friendbutton-busy")) return;
		setBusy(true);
		setStatus("", false);

		this.account[method](data.id, function (err, response) {
			setBusy(false);

			if (err || !response || response.error) {
				setStatus(err || (response && response.error) || "Could not update friend.", true);
				return;
			}

			callback(response);
		}.bind(this));
	}

	updateActions();
	if (!data.isFriend && data.friendRequestIncoming) {
		setStatus("This user sent you a friend request.", false);
	} else if (!data.isFriend && data.friendRequestOutgoing) {
		setStatus("Request sent.", false);
	}

	function removeFriend () {
		callAction.call(this, "removeFriend", function () {
			data.isFriend = false;
			data.friendRequestIncoming = false;
			data.friendRequestOutgoing = false;
			updateFriendCount(-1);
			updateActions();
			setStatus("Friend removed.", false);
		});
	}

	button.addEventListener("click", function () {
		if (data.isFriend) {
			var displayName = data.last_username || ("User " + data.id);
			var message = "Remove " + displayName + " from your friends?";
			if (typeof this.confirmAction === "function") {
				this.confirmAction(message, "Remove", removeFriend.bind(this));
			} else if (typeof window.confirm !== "function" || window.confirm(message)) {
				removeFriend.call(this);
			}
		} else if (data.friendRequestIncoming) {
			callAction.call(this, "acceptFriendRequest", function () {
				data.isFriend = true;
				data.friendRequestIncoming = false;
				data.friendRequestOutgoing = false;
				updateFriendCount(1);
				updateActions();
				setStatus("Friend request accepted.", false);
			});
		} else if (data.friendRequestOutgoing) {
			callAction.call(this, "cancelFriendRequest", function () {
				data.friendRequestOutgoing = false;
				updateActions();
				setStatus("Friend request canceled.", false);
			});
		} else {
			callAction.call(this, "addFriend", function (response) {
				if (response.status === "friends") {
					data.isFriend = true;
					data.friendRequestIncoming = false;
					data.friendRequestOutgoing = false;
					updateFriendCount(1);
					updateActions();
					setStatus("Friend added.", false);
				} else {
					data.friendRequestOutgoing = true;
					updateActions();
					setStatus("Friend request sent.", false);
				}
			});
		}
	}.bind(this));

	declineButton.addEventListener("click", function () {
		callAction.call(this, "declineFriendRequest", function () {
			data.friendRequestIncoming = false;
			updateActions();
			setStatus("Friend request declined.", false);
		});
	}.bind(this));
};

Anondraw.prototype.createProfileSafetyActions = function createProfileSafetyActions (data, container) {
	if (!this.account.uKey || data.isSelf || this.account.id == data.id) return;
	var self = this;
	var wrap = container.appendChild(document.createElement("div"));
	wrap.className = "profile-safety-actions";

	var blockButton = wrap.appendChild(document.createElement("button"));
	blockButton.type = "button";
	blockButton.className = "button profile-safety-button";

	var muteButton = wrap.appendChild(document.createElement("button"));
	muteButton.type = "button";
	muteButton.className = "button profile-safety-button";

	var reportButton = wrap.appendChild(document.createElement("button"));
	reportButton.type = "button";
	reportButton.className = "button profile-safety-button";
	reportButton.textContent = "Report";

	var status = container.appendChild(document.createElement("span"));
	status.className = "profile-safety-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var reportForm = container.appendChild(document.createElement("div"));
	reportForm.className = "profile-report-form";
	reportForm.style.display = "none";

	var reportInput = reportForm.appendChild(document.createElement("input"));
	reportInput.type = "text";
	reportInput.maxLength = 255;
	reportInput.className = "profile-report-reason";
	reportInput.placeholder = "Optional reason (max 255 characters)";
	reportInput.setAttribute("aria-label", "Reason for reporting this user");

	var reportSubmit = reportForm.appendChild(document.createElement("button"));
	reportSubmit.type = "button";
	reportSubmit.className = "button profile-report-submit";
	reportSubmit.textContent = "Send report";

	var reportCancel = reportForm.appendChild(document.createElement("button"));
	reportCancel.type = "button";
	reportCancel.className = "button profile-report-cancel";
	reportCancel.textContent = "Cancel";

	var blocked = !!data.viewerHasBlocked;
	var muted = !!data.viewerHasMuted;

	function setStatus (message, isError) {
		status.textContent = message || "";
		status.className = "profile-safety-status" + (isError ? " error" : "");
	}

	function updateButtons () {
		blockButton.textContent = blocked ? "Unblock" : "Block";
		muteButton.textContent = muted ? "Unmute" : "Mute";
	}

	function confirmSafety (message, actionLabel, action) {
		if (typeof self.confirmAction === "function") {
			self.confirmAction(message, actionLabel, action);
		} else if (typeof window === "undefined" || typeof window.confirm !== "function" || window.confirm(message)) {
			action();
		}
	}

	blockButton.addEventListener("click", function () {
		if (blockButton.disabled) return;
		var next = !blocked;
		function apply () {
			var method = next ? "blockUser" : "unblockUser";
			if (typeof self.account[method] !== "function") {
				setStatus("Blocking is not available right now.", true);
				return;
			}
			blockButton.disabled = true;
			setStatus(next ? "Blocking..." : "Unblocking...", false);
			self.account[method](data.id, function (err, response) {
				blockButton.disabled = false;
				if (err || !response || response.error) {
					setStatus(err || (response && response.error) || "Could not update block.", true);
					return;
				}
				blocked = !!response.blocked;
				data.viewerHasBlocked = blocked;
				updateButtons();
				setStatus(blocked ? "User blocked. Their posts are hidden from your feeds." : "User unblocked.", false);
			});
		}
		if (next) {
			confirmSafety("Block this user? They will not be able to message or comment on your posts, and their posts will be hidden from your feeds.", "Block", apply);
		} else {
			apply();
		}
	});

	muteButton.addEventListener("click", function () {
		if (muteButton.disabled) return;
		var method = muted ? "unmuteUser" : "muteUser";
		if (typeof self.account[method] !== "function") {
			setStatus("Muting is not available right now.", true);
			return;
		}
		muteButton.disabled = true;
		setStatus(muted ? "Unmuting..." : "Muting...", false);
		self.account[method](data.id, function (err, response) {
			muteButton.disabled = false;
			if (err || !response || response.error) {
				setStatus(err || (response && response.error) || "Could not update mute.", true);
				return;
			}
			muted = !!response.muted;
			data.viewerHasMuted = muted;
			updateButtons();
			setStatus(muted ? "User muted. Their posts are hidden from your feed." : "User unmuted.", false);
		});
	});

	reportButton.addEventListener("click", function () {
		setStatus("", false);
		reportForm.style.display = "block";
		reportButton.style.display = "none";
		if (reportInput.focus) reportInput.focus();
	});

	reportCancel.addEventListener("click", function () {
		reportForm.style.display = "none";
		reportButton.style.display = "";
		setStatus("", false);
	});

	reportSubmit.addEventListener("click", function () {
		if (reportSubmit.disabled) return;
		if (typeof self.account.reportUser !== "function") {
			setStatus("Reporting is not available right now.", true);
			return;
		}
		reportSubmit.disabled = true;
		setStatus("Sending report...", false);
		self.account.reportUser(data.id, reportInput.value.trim(), function (err, response) {
			reportSubmit.disabled = false;
			if (err || !response || response.error) {
				setStatus(err || (response && response.error) || "Could not send report.", true);
				return;
			}
			reportForm.style.display = "none";
			reportButton.style.display = "";
			reportButton.textContent = "Reported";
			reportButton.disabled = true;
			setStatus("Thanks. The report was sent to the moderators.", false);
		});
	});

	updateButtons();
};

Anondraw.prototype.createProfileLinksInput = function createProfileLinksInput (data, content) {
	var self = this;
	if (!data) data = {};
	var title = content.appendChild(document.createElement("h3"));
	title.textContent = "Profile links";

	var status = content.appendChild(document.createElement("span"));
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	var fields = [
		{ key: "website", label: "Website" },
		{ key: "github", label: "GitHub" },
		{ key: "x", label: "X / Twitter" },
		{ key: "discord", label: "Discord" }
	];
	var inputs = {};
	for (var k = 0; k < fields.length; k++) {
		var field = fields[k];
		var input = content.appendChild(document.createElement("input"));
		input.type = "url";
		input.maxLength = 255;
		input.className = "profile-link-input";
		input.placeholder = field.label + " (https://...)";
		input.setAttribute("aria-label", field.label + " URL");
		input.value = data[field.key] || "";
		inputs[field.key] = input;
	}

	var save = content.appendChild(document.createElement("button"));
	save.type = "button";
	save.className = "button";
	save.textContent = "Save links";
	save.addEventListener("click", function () {
		if (save.disabled) return;
		if (typeof self.account.setProfileLinks !== "function") {
			status.textContent = "Profile links are not available right now.";
			status.classList.add("error");
			return;
		}
		save.disabled = true;
		status.classList.remove("error");
		status.textContent = "Saving links...";
		var links = {
			website: inputs.website.value.trim(),
			github: inputs.github.value.trim(),
			x: inputs.x.value.trim(),
			discord: inputs.discord.value.trim()
		};
		self.account.setProfileLinks(links, function (err, response) {
			save.disabled = false;
			if (err || !response || response.error) {
				status.textContent = err || (response && response.error) || "Could not save profile links.";
				status.classList.add("error");
				return;
			}
			data.website = links.website;
			data.github = links.github;
			data.x = links.x;
			data.discord = links.discord;
			status.textContent = "Profile links updated!";
			if (typeof self.refreshProfileView === "function") self.refreshProfileView(data.id || self.account.id);
		});
	});
};

Anondraw.prototype.createPrivacySettingsInput = function createPrivacySettingsInput (content) {
	var self = this;
	var title = content.appendChild(document.createElement("h3"));
	title.textContent = "Privacy & safety";

	var status = content.appendChild(document.createElement("span"));
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	function addSelect (labelText, className) {
		var label = content.appendChild(document.createElement("label"));
		label.className = "profile-privacy-field";
		label.appendChild(document.createTextNode(labelText + " "));
		var select = label.appendChild(document.createElement("select"));
		select.className = "profile-privacy-select " + className;
		var options = [
			{ value: "everyone", label: "Everyone" },
			{ value: "friends", label: "Friends only" },
			{ value: "nobody", label: "Nobody" }
		];
		for (var k = 0; k < options.length; k++) {
			var option = select.appendChild(document.createElement("option"));
			option.value = options[k].value;
			option.textContent = options[k].label;
		}
		return select;
	}

	var messageSelect = addSelect("Who can message me:", "privacy-allow-messages");
	var commentSelect = addSelect("Who can comment on my posts:", "privacy-allow-comments");

	var onlineLabel = content.appendChild(document.createElement("label"));
	onlineLabel.className = "profile-privacy-field profile-privacy-checkbox";
	var onlineInput = onlineLabel.appendChild(document.createElement("input"));
	onlineInput.type = "checkbox";
	onlineInput.className = "privacy-show-online";
	onlineLabel.appendChild(document.createTextNode(" Show when I am online"));
	onlineInput.checked = true;

	var save = content.appendChild(document.createElement("button"));
	save.type = "button";
	save.className = "button";
	save.textContent = "Save privacy settings";

	if (typeof this.account.getPrivacySettings === "function") {
		this.account.getPrivacySettings(function (err, response) {
			if (err || !response || !response.settings) return;
			var settings = response.settings;
			if (settings.allowMessages) messageSelect.value = settings.allowMessages;
			if (settings.allowComments) commentSelect.value = settings.allowComments;
			onlineInput.checked = settings.showOnline !== false;
		});
	}

	save.addEventListener("click", function () {
		if (save.disabled) return;
		if (typeof self.account.setPrivacySettings !== "function") {
			status.textContent = "Privacy settings are not available right now.";
			status.classList.add("error");
			return;
		}
		save.disabled = true;
		status.classList.remove("error");
		status.textContent = "Saving privacy settings...";
		self.account.setPrivacySettings({
			allowMessages: messageSelect.value || "everyone",
			allowComments: commentSelect.value || "everyone",
			showOnline: !!onlineInput.checked
		}, function (err, response) {
			save.disabled = false;
			if (err || !response || response.error) {
				status.textContent = err || (response && response.error) || "Could not save privacy settings.";
				status.classList.add("error");
				return;
			}
			status.textContent = "Privacy settings updated!";
			if (typeof self.refreshProfileView === "function") self.refreshProfileView(self.account.id);
		});
	});
};

Anondraw.prototype.createProfileActivity = function createProfileActivity (data, container) {
	if (typeof this.account.getProfileActivity !== "function") return;
	var self = this;
	var section = container.appendChild(document.createElement("div"));
	section.className = "profile-activity-section";
	var heading = section.appendChild(document.createElement("h2"));
	heading.className = "profile-section-heading";
	heading.textContent = "Recent activity";

	var status = section.appendChild(document.createElement("p"));
	status.className = "profile-activity-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	status.textContent = "Loading recent activity...";

	var list = section.appendChild(document.createElement("div"));
	list.className = "profile-activity-list";

	this.account.getProfileActivity(data.id, { limit: 5 }, function (err, result) {
		if (err || !result || result.error) {
			status.textContent = "";
			return;
		}
		var activity = result.activity || [];
		if (!activity.length) {
			status.textContent = "No recent activity yet.";
			return;
		}
		status.textContent = "";
		for (var k = 0; k < activity.length; k++) {
			(function (item) {
				var row = list.appendChild(document.createElement("div"));
				row.className = "profile-activity-item";
				var link = row.appendChild(document.createElement("a"));
				link.href = "/post/" + encodeURIComponent(item.postId);
				link.setAttribute("data-navigo", "");
				link.className = "profile-activity-link";
				link.textContent = "Commented on " + (item.postAuthorName || ("User " + item.postAuthorId)) + "'s post";
				if (item.preview) {
					var preview = row.appendChild(document.createElement("p"));
					preview.className = "profile-activity-preview";
					preview.textContent = item.preview;
				}
				var time = row.appendChild(document.createElement("span"));
				time.className = "profile-activity-time";
				time.textContent = item.created ? new Date(item.created).toLocaleString() : "";
			})(activity[k]);
		}
		if (self.router && typeof self.router.updatePageLinks === "function") self.router.updatePageLinks();
	});
};

Anondraw.prototype.createSendMessage = function createSendMessage (data, container) {
	if (data.isSelf || this.account.id == data.id) return;

	var a = container.appendChild(document.createElement("a"));
	a.className = "button sendmessage profile-send-button";
	a.appendChild(document.createTextNode("Send Message"));
	a.href = "messages/" + encodeURIComponent(data.id) + "/" + encodeURIComponent(data.last_username || ("User " + data.id));
	a.setAttribute("data-navigo", "");

	this.router.updatePageLinks();
};

Anondraw.prototype.createGeneralInfo = function createGeneralInfo (data, container) {
	var bio = container.appendChild(document.createElement("div"));
	bio.className = "bio";

	var h2 = bio.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode("General Info"));

	var h3 = bio.appendChild(document.createElement("h3"));
	h3.appendChild(document.createTextNode("Friends"));

	var friendCount = bio.appendChild(document.createElement("span"));
	friendCount.className = "friend-count-value";
	friendCount.appendChild(document.createTextNode(data.friendCount || 0));

	var h3 = bio.appendChild(document.createElement("h3"));
	h3.appendChild(document.createTextNode("Reputation"));

	var reputation = bio.appendChild(document.createElement("span"));
	reputation.appendChild(document.createTextNode(data.reputation));

	var h3 = bio.appendChild(document.createElement("h3"));
	h3.appendChild(document.createTextNode("Last Online"));

	var lastonline = bio.appendChild(document.createElement("span"));
	lastonline.appendChild(document.createTextNode((new Date(data.last_online)).toLocaleString()));

	var h3 = bio.appendChild(document.createElement("h3"));
	h3.appendChild(document.createTextNode("Registered"));

	var registered = bio.appendChild(document.createElement("span"));
	if (!data.registered) registered.appendChild(document.createTextNode("Since the beginning of time"));
	else registered.appendChild(document.createTextNode((new Date(data.registered)).toLocaleString()));
};

Anondraw.prototype.createProfileBio = function createProfileBio (data, container) {
	var bio = container.appendChild(document.createElement("div"));
	bio.className = "bio profile-card";

	var h2 = bio.appendChild(document.createElement("h2"));
	h2.textContent = "About";

	if (!data.bio) {
		var empty = bio.appendChild(document.createElement("p"));
		empty.className = "profile-bio-empty";
		empty.textContent = data.isSelf ? "No bio yet. Use Edit profile to tell people about yourself." : "No bio yet.";
		return;
	}

	var content = bio.appendChild(document.createElement("div"));
	content.className = "profile-bio-text";
	var splitBio = data.bio.split("\n");
	for (var k = 0; k < splitBio.length; k++) {
		content.appendChild(document.createTextNode(splitBio[k]));
		if (k < splitBio.length - 1) content.appendChild(document.createElement("br"));
	}
};

Anondraw.prototype.createProfileFeed = function createProfileFeed (data, container) {
	var section = container.appendChild(document.createElement("div"));
	section.className = "profile-feed-section";

	var heading = section.appendChild(document.createElement("h2"));
	heading.className = "profile-section-heading";
	heading.textContent = "Recent posts";

	var feed = section.appendChild(document.createElement("div"));
	feed.className = "feed";

	this.createFeedList(feed, {
		scope: "profile",
		userid: data.id,
		limit: 10
	});
};

