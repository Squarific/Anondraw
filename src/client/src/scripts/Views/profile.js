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
Anondraw.prototype.createProfile = function createProfile (userid, content) {
	this.account.getProfileData(userid, function (err, data) {
		if (err || data.error || data.err) {
			content.appendChild(document.createTextNode(err || data.error || data.err));
			content.classList.add("error");
			return;
		}

		data.profile.id = userid;
		this.createProfileWithData(data.profile, content);
	}.bind(this));
};

/*
	Setup the profile dom with the profile data
*/
Anondraw.prototype.createProfileWithData = function createProfileWithData (data, container) {
	this.createProfileHeaderImage(data, container);
	this.createProfilePicture(data, container);

	var contentContainer = container.appendChild(document.createElement("div"));
	contentContainer.className = "contentcontainer";

	this.createProfileColumn(data, contentContainer);
	this.createProfileFeed(data, contentContainer);
};

Anondraw.prototype.createProfileHeaderImage = function createProfileHeaderImage (data, container) {
	var img = container.appendChild(document.createElement("img"));

	if (!data.headerImage) {
		img.src = "images/profile/header.png";
	} else {
		img.src = this.getUserImageUrl(data.headerImage);
	}

	img.alt = data.last_username + " header";
	img.className = "header";
};

Anondraw.prototype.createProfilePicture = function createProfilePicture (data, container) {
	var profilePicContainer = container.appendChild(document.createElement("div"));
	profilePicContainer.className = "profilepiccontainer";

	if (this.account.id == data.id) {
		this.createProfileEditButton(data, profilePicContainer);
	}

	var img = profilePicContainer.appendChild(document.createElement("img"));

	if (!data.profileImage) {
		img.src = "images/profile/profile.png";
	} else {
		img.src = this.getUserImageUrl(data.profileImage);
	}

	img.alt = data.last_username + " profile picture";
	img.className = "profilepic";

	var username = profilePicContainer.appendChild(document.createElement("h1"));
	username.appendChild(document.createTextNode(data.last_username));
};

Anondraw.prototype.createProfileEditButton = function createProfileEditButton (data, container) {
	var edit = container.appendChild(document.createElement("button"));
	edit.type = "button";
	edit.className = "edit fa fa-pencil";
	edit.setAttribute("aria-label", "Edit profile");
	edit.title = "Edit profile";
	edit.addEventListener("click", this.openProfileEditWindow.bind(this, data));
};

Anondraw.prototype.openProfileEditWindow = function openProfileEditWindow (data) {
	var editWindow = this.gui.createWindow({ title: "Edit profile"});
	var content = editWindow.appendChild(document.createElement("div"));
	content.className = "content editwindow";

	this.createProfilePictureInput(content);
	this.createProfileHeaderInput(content);
	this.createProfileBioInput(data, content);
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
				// Force the page to refresh
				this.router.navigate("/404");
				this.router.navigate("/profile");
			}
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfilePictureInput = function createProfilePictureInput (content) {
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

				// Force the page to refresh
				this.router.navigate("/404");
				this.router.navigate("/profile");
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfileHeaderInput = function createProfileHeaderInput (content) {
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

				// Force the page to refresh
				this.router.navigate("/404");
				this.router.navigate("/profile");
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createProfileColumn = function createProfileColumn (data, container) {
	var column = container.appendChild(document.createElement("div"));
	column.className = "column";

	this.createProfileBio(data, column);
	this.createProfileFriendAction(data, column);
	this.createSendMessage(data, column);
	this.createGeneralInfo(data, column);
};

Anondraw.prototype.createProfileFriendAction = function createProfileFriendAction (data, container) {
	if (!this.account.uKey || this.account.id == data.id) return;

	var button = container.appendChild(document.createElement("button"));
	button.type = "button";
	button.className = "button sendmessage friendbutton";

	var status = container.appendChild(document.createElement("span"));
	status.className = "friendstatus";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");

	function updateButton () {
		button.textContent = data.isFriend ? "Remove friend" : "Add friend";
	}

	updateButton();

	button.addEventListener("click", function () {
		if (button.classList.contains("friendbutton-busy")) return;

		button.classList.add("friendbutton-busy");
		button.disabled = true;
		status.className = "friendstatus";
		status.textContent = "";

		var action = data.isFriend ? "removeFriend" : "addFriend";
		this.account[action](data.id, function (err, response) {
			button.classList.remove("friendbutton-busy");
			button.disabled = false;

			if (err || !response || response.error) {
				status.className = "friendstatus error";
				status.textContent = err || (response && response.error) || "Could not update friend.";
				return;
			}

			data.isFriend = !data.isFriend;
			data.friendCount = Math.max(0, (data.friendCount || 0) + (data.isFriend ? 1 : -1));
			updateButton();

			var countNode = document.querySelector(".profile .friend-count-value");
			if (countNode) countNode.textContent = data.friendCount;
			status.textContent = data.isFriend ? "Friend added." : "Friend removed.";
		}.bind(this));
	}.bind(this));
};

Anondraw.prototype.createSendMessage = function createSendMessage (data, container) {
	var a = container.appendChild(document.createElement("a"));
	a.className = "button sendmessage";
	a.appendChild(document.createTextNode("Send Message"));
	a.href = "messages/" + data.id + "/" + data.last_username;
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
	bio.className = "bio";

	var h2 = bio.appendChild(document.createElement("h2"));
	h2.appendChild(document.createTextNode("Bio"));

	if (!data.bio) return;

	var splitBio = data.bio.split("\n");
	for (var k = 0; k < splitBio.length; k++) {
		bio.appendChild(document.createTextNode(splitBio[k]));
		bio.appendChild(document.createElement("br"));
	}
};

Anondraw.prototype.createProfileFeed = function createProfileFeed (data, container) {
	var feed = container.appendChild(document.createElement("div"));
	feed.className = "feed";

	this.createFeedList(feed, {
		scope: "profile",
		userid: data.id,
		limit: 10
	});
};

