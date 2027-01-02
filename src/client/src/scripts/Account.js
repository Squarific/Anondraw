/*
	Events:
		change=the status of the ukey changed (logout, register, login, failed check, ...)
*/

function Account(server, uKey) {
	this.uKey = uKey || localStorage.getItem("drawtogether-uKey") || "";
	this.role = "user";
	this.mail = localStorage.getItem("drawtogether-mail");
	this.lastLoginCheck; //Date.now() that we last checked if we were logged in
	this.server = server;
	setInterval(this.checkLogin.bind(this), 30 * 60 * 1000);

	this.requestJWT();
	this.addEventListener("change", function () {
		this.requestJWT();
	}.bind(this));
}

// Amount of time that we will assume we are logged in
Account.prototype.loginCheckTimeout = 45 * 60 * 1000;

// Same as checkLogin but caches result for loginCheckTimeout milliseconds
Account.prototype.isLoggedIn = function (callback) {
	if (Date.now() - this.lastLoginCheck < this.loginCheckTimeout) {
		callback(null, !!this.uKey);
		return;
	}

	this.checkLogin(callback);
};

Account.prototype.requestJWT = function requestJWT() {
	if (!this.uKey) {
		var hadJWT = !!this.JWT;
		this.JWT = null;
		if (hadJWT) this.dispatchEvent({ type: "JWT_CHANGED" });
		return;
	}
	this.request("/getJWT", { uKey: this.uKey }, this.parseData.bind(this, function (err, data) {
		if (err)
			return console.error(err);
		this.JWT = data && data.jwt;
		this.dispatchEvent({ type: "JWT_CHANGED" });
	}.bind(this)));
};

// Callback (err)
Account.prototype.login = function login(email, unhashedPass, callback, rememberMe) {
	this.loginNoHash(email, unhashedPass, callback, rememberMe);
};

Account.prototype.clearLocalSession = function clearLocalSession() {
	localStorage.removeItem("drawtogether-uKey");
	localStorage.removeItem("drawtogether-mail");
	localStorage.removeItem("drawtogether-pass");
	localStorage.removeItem("drawtogether-remember-token");
	delete this.uKey;
	delete this.mail;
	delete this.id;
	this.role = "user";
};

Account.prototype.applyAuthResponse = function applyAuthResponse(data, email) {
	if (!data || !data.uKey) return;
	this.uKey = data.uKey;
	this.id = data.id;
	this.role = data.role || "user";
	if (email) {
		this.mail = email;
		localStorage.setItem("drawtogether-mail", email);
	} else if (!this.mail) {
		this.mail = localStorage.getItem("drawtogether-mail");
	}
	this.lastLoginCheck = Date.now();
	localStorage.setItem("drawtogether-uKey", data.uKey);
	localStorage.removeItem("drawtogether-pass");
	if (data.rememberToken) {
		localStorage.setItem("drawtogether-remember-token", data.rememberToken);
	} else {
		localStorage.removeItem("drawtogether-remember-token");
	}
};

Account.prototype.tryRememberLogin = function tryRememberLogin(callback) {
	var rememberToken = localStorage.getItem("drawtogether-remember-token");
	if (!rememberToken) {
		setTimeout(function () {
			callback(null, false);
		}, 0);
		return;
	}
	this.postJSON("/remember", { rememberToken: rememberToken }, function (err, data) {
		if (err || !data || !data.uKey) {
			if (err === "Remember me token is invalid or expired.") {
				if (localStorage.getItem("drawtogether-remember-token") === rememberToken) {
					localStorage.removeItem("drawtogether-remember-token");
				}
				callback(null, false);
				return;
			}
			callback(err || "Invalid response from remember server.", false);
			return;
		}
		this.applyAuthResponse(data, null);
		this.dispatchEvent({ type: "change" });
		callback(null, true);
	}.bind(this));
};

Account.prototype.postJSON = function postJSON(path, payload, callback) {
	var req = new XMLHttpRequest();
	req.addEventListener("readystatechange", function () {
		if (req.readyState !== 4) return;
		var data = null;
		try {
			data = JSON.parse(req.responseText);
		} catch (e) {
			data = null;
		}
		if (data && (data.error || data.err)) {
			callback(data.error || data.err);
			return;
		}
		if (req.status === 200 && data && typeof data === "object") {
			callback(null, data);
			return;
		}
		callback("Connection error, status code: " + req.status);
	});
	req.open("POST", this.server + path);
	req.setRequestHeader("Content-Type", "application/json");
	req.send(JSON.stringify(payload || {}));
};

/*
	Returned data looks like: 
	{
		profile: {
			id: 1,
			last_username: "Squarific",
			bio: "Some bio \n lol testing \n\n Wow so cool",
			reputation: 20,
			last_online: "2017-08-31 11:58",
			registered: "2016-05-24 22:31",
			headerImage: "8vnoasv5brglxc6fzoi6uwf761r7m4jcjsjelga54mgpdarp",
			profileImage: "epcmqd6fwffvrex2uvozsc5f8thgcfs7t4pxmd8fs9xx1uz1",
			stories: [
				{
					image: "someid",
					story: "Some story \n lol testing \n\n Wow so cool",
					last_username: "Squarific"
				}, ...
			]
		}
	}
*/
Account.prototype.getProfileData = function getProfileData(id, callback) {
	this.request("/getprofiledata", { id: id, uKey: this.uKey }, this.parseData.bind(this, callback));
};

Account.prototype.getContest = function getContest(callback) {
	this.request("/getContest", {}, this.parseData.bind(this, callback));
};

Account.prototype.getContestEntries = function getContestEntries(callback) {
	this.request("/getContestEntries", {
		uKey: this.uKey
	},
		this.parseData.bind(this, callback));
};

Account.prototype.searchUsers = function searchUsers(query, callback, options) {
	var params = {
		uKey: this.uKey,
		query: query
	};
	if (typeof options === "number") {
		params.limit = options;
	} else if (options && typeof options === "object") {
		if (options.limit) params.limit = options.limit;
		if (options.offset) params.offset = options.offset;
	}
	this.request("/searchusers", params, this.parseData.bind(this, callback));
};

Account.prototype.getTeammateSuggestions = function getTeammateSuggestions(callback, limit) {
	var params = {
		uKey: this.uKey
	};
	if (limit) params.limit = limit;
	this.request("/teammatesuggestions", params, this.parseData.bind(this, callback));
};

Account.prototype.getAllEntries = function getAllEntries(params, callback) {
	console.log(params, callback)
	this.request("/getFullEntries", {
		month: params.month,
		year: params.year
	},
		this.parseData.bind(this, callback));
};

Account.prototype.vote = function vote(image, callback) {
	this.request("/vote", {
		uKey: this.uKey,
		image: image
	},
		this.parseData.bind(this, callback));
};

Account.prototype.setBio = function setBio(bio, callback) {
	this.request("/setbio", {
		uKey: this.uKey,
		bio: bio
	},
		this.parseData.bind(this, callback));
};

Account.prototype.getRegionHistory = function getRegionHistory(regionId, callback) {
	this.request("/getregionhistory", {
		uKey: this.uKey,
		regionId: regionId
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPictureStories = function getPictureStories(callback) {
	this.request("/getpicturestories", {}, this.parseData.bind(this, callback));
};

Account.prototype.enterContest = function enterContest(image, team, callback) {
	var names = [], socials = [], memberUserIds = [], memberUserSocials = [];

	if (Array.isArray(team)) {
		for (var k = 0; k < team.length; k++) {
			names.push(team[k].name);
			socials.push(team[k].social);
		}
		this.request("/entercontest", {
			uKey: this.uKey,
			names: names,
			socials: socials
		}, image, this.parseData.bind(this, callback));
		return;
	}

	var members = team.members || [];
	for (var k = 0; k < members.length; k++) {
		memberUserIds.push(members[k].userId);
		memberUserSocials.push(members[k].social || "");
	}

	var external = team.external || [];
	for (var e = 0; e < external.length; e++) {
		names.push(external[e].name);
		socials.push(external[e].social || "");
	}

	this.request("/entercontest", {
		uKey: this.uKey,
		ownerSocial: team.ownerSocial || "",
		memberUserIds: memberUserIds,
		memberUserSocials: memberUserSocials,
		names: names,
		socials: socials
	}, image, this.parseData.bind(this, callback));
};

// Takes in a base64 image and story, calls back with an id
// Types: "profile", "header", "story"
// If type is profile or header, our profile or header will be updated
Account.prototype.sharePicture = function sharePicture(image, story, type, callback) {
	if (typeof type == "function") {
		callback = type;
		type = "story";
	}
	if (typeof callback !== "function") callback = function () {};
	this.request("/sharepicture", {
		uKey: this.uKey,
		story: story,
		type: type
	}, image, this.parseData.bind(this, callback));
};

Account.prototype.getFeed = function getFeed(options, callback) {
	options = options || {};
	this.request("/getfeed", {
		uKey: this.uKey,
		scope: options.scope || "public",
		userid: options.userid || "",
		offset: options.offset || 0,
		limit: options.limit || 10
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPost = function getPost(postid, callback) {
	this.request("/getpost", {
		id: postid
	}, this.parseData.bind(this, callback));
};

Account.prototype.reportPost = function reportPost(postid, reason, callback) {
	this.request("/reportpost", {
		uKey: this.uKey,
		postid: postid,
		reason: reason || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPostReports = function getPostReports(callback) {
	this.request("/adminlistreports", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminModeratePost = function adminModeratePost(postid, action, callback) {
	this.request("/adminmoderatepost", {
		uKey: this.uKey,
		postid: postid,
		action: action
	}, this.parseData.bind(this, callback));
};

Account.prototype.getBanAppealInfo = function getBanAppealInfo(token, callback) {
	this.request("/appealinfo", {
		token: token
	}, this.parseData.bind(this, callback));
};

Account.prototype.submitBanAppeal = function submitBanAppeal(token, message, callback) {
	this.request("/appealban", {
		token: token,
		message: message
	}, this.parseData.bind(this, callback));
};

Account.prototype.setBanEvidence = function setBanEvidence(banType, banId, evidence, callback) {
	this.request("/setbanevidence", {
		uKey: this.uKey,
		bantype: banType,
		banid: banId,
		evidence: evidence
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminListBans = function adminListBans(options, callback) {
	options = options || {};
	this.request("/adminlistbans", {
		uKey: this.uKey,
		page: options.page || 1,
		limit: options.limit || 50,
		filter: options.filter || "all"
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminResolveBanAppeal = function adminResolveBanAppeal(appealId, action, resolution, callback) {
	this.request("/adminresolveappeal", {
		uKey: this.uKey,
		appealid: appealId,
		action: action,
		resolution: resolution || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminLiftBan = function adminLiftBan(banType, banId, reason, callback) {
	this.request("/adminliftban", {
		uKey: this.uKey,
		bantype: banType,
		banid: banId,
		reason: reason || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.getAnalyticsSummary = function getAnalyticsSummary(days, callback) {
	this.request("/adminanalytics", {
		uKey: this.uKey,
		days: days || 30
	}, this.parseData.bind(this, callback));
};

Account.prototype.getAdminObservability = function getAdminObservability(callback) {
	this.request("/adminobservability", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.getAdminSettings = function getAdminSettings(callback) {
	this.request("/adminsettings", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.updateAdminSettings = function updateAdminSettings(changes, reason, callback) {
	this.postJSON("/adminsettings?uKey=" + encodeURIComponent(this.uKey), {
		changes: changes,
		reason: reason
	}, callback);
};

Account.prototype.lookupAdminAccount = function lookupAdminAccount(query, callback) {
	this.request("/adminaccount", {
		uKey: this.uKey,
		query: query
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminSetCapacityBypass = function adminSetCapacityBypass(userid, enabled, reason, callback) {
	this.postJSON("/admincapacitybypass?uKey=" + encodeURIComponent(this.uKey), {
		userid: userid,
		enabled: !!enabled,
		reason: reason
	}, callback);
};

Account.prototype.createPost = function createPost(story, callback) {
	this.request("/createpost", {
		uKey: this.uKey
	}, story, this.parseData.bind(this, callback));
};

Account.prototype.getFeedback = function getFeedback(options, callback) {
	options = options || {};
	this.request("/getfeedback", {
		uKey: this.uKey,
		offset: options.offset || 0,
		limit: options.limit || 20
	}, this.parseData.bind(this, callback));
};

Account.prototype.createFeedback = function createFeedback(options, callback) {
	options = options || {};
	this.request("/createfeedback", {
		uKey: this.uKey
	}, JSON.stringify({
		title: options.title || "",
		body: options.body || "",
		category: options.category || "general"
	}), this.parseData.bind(this, callback));
};

Account.prototype.deleteFeedback = function deleteFeedback(feedbackid, callback) {
	this.request("/deletefeedback", {
		uKey: this.uKey,
		feedbackid: feedbackid
	}, this.parseData.bind(this, callback));
};

Account.prototype.getDiscordLink = function getDiscordLink(callback) {
	this.request("/getdiscordlink", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.unlinkDiscord = function unlinkDiscord(callback) {
	this.request("/unlinkdiscord", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.setDiscordProfileBadge = function setDiscordProfileBadge(show, callback) {
	this.request("/setdiscordprofilebadge", {
		uKey: this.uKey,
		show: show ? 1 : 0
	}, this.parseData.bind(this, callback));
};

Account.prototype.editPost = function editPost(postid, story, callback) {
	this.request("/editpost", {
		uKey: this.uKey,
		postid: postid
	}, story, this.parseData.bind(this, callback));
};

Account.prototype.deletePost = function deletePost(postid, callback) {
	this.request("/deletepost", {
		uKey: this.uKey,
		postid: postid
	}, this.parseData.bind(this, callback));
};

Account.prototype.togglePostLike = function togglePostLike(postid, callback) {
	this.request("/togglepostlike", {
		uKey: this.uKey,
		postid: postid
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPostComments = function getPostComments(postid, offset, limit, callback) {
	this.request("/getpostcomments", {
		uKey: this.uKey,
		postid: postid,
		offset: offset || 0,
		limit: limit || 10
	}, this.parseData.bind(this, callback));
};

Account.prototype.addComment = function addComment(postid, story, options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	options = options || {};
	var params = {
		uKey: this.uKey,
		postid: postid
	};
	var parentid = options.parentid || options.parentId;
	if (parentid) params.parentid = parentid;
	this.request("/addcomment", params, story, this.parseData.bind(this, callback));
};

Account.prototype.toggleCommentLike = function toggleCommentLike(commentid, callback) {
	this.request("/togglecommentlike", {
		uKey: this.uKey,
		commentid: commentid
	}, this.parseData.bind(this, callback));
};

Account.prototype.editComment = function editComment(commentid, story, callback) {
	this.request("/editcomment", {
		uKey: this.uKey,
		commentid: commentid
	}, story, this.parseData.bind(this, callback));
};

Account.prototype.deleteComment = function deleteComment(commentid, callback) {
	this.request("/deletecomment", {
		uKey: this.uKey,
		commentid: commentid
	}, this.parseData.bind(this, callback));
};

Account.prototype.addFriend = function addFriend(friendid, callback) {
	this.request("/addfriend", {
		uKey: this.uKey,
		friendid: friendid
	}, this.parseData.bind(this, callback));
};

Account.prototype.removeFriend = function removeFriend(friendid, callback) {
	this.request("/removefriend", {
		uKey: this.uKey,
		friendid: friendid
	}, this.parseData.bind(this, callback));
};

Account.prototype.acceptFriendRequest = function acceptFriendRequest(friendid, callback) {
	this.request("/acceptfriendrequest", {
		uKey: this.uKey,
		friendid: friendid
	}, this.parseData.bind(this, callback));
};

Account.prototype.declineFriendRequest = function declineFriendRequest(friendid, callback) {
	this.request("/declinefriendrequest", {
		uKey: this.uKey,
		friendid: friendid
	}, this.parseData.bind(this, callback));
};

Account.prototype.cancelFriendRequest = function cancelFriendRequest(friendid, callback) {
	this.request("/cancelfriendrequest", {
		uKey: this.uKey,
		friendid: friendid
	}, this.parseData.bind(this, callback));
};

Account.prototype.getFriendRequests = function getFriendRequests(callback) {
	this.request("/getfriendrequests", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.getFriendList = function getFriendList(callback) {
	this.request("/friendlist", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.getFriendSuggestions = function getFriendSuggestions (limit, callback) {
	if (typeof limit === "function") {
		callback = limit;
		limit = null;
	}
	var params = { uKey: this.uKey };
	if (limit) params.limit = limit;
	this.request("/friendsuggestions", params, this.parseData.bind(this, callback));
};

Account.prototype.getNotifications = function getNotifications (options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	options = options || {};
	this.request("/getnotifications", {
		uKey: this.uKey,
		offset: options.offset || 0,
		limit: options.limit || 20
	}, this.parseData.bind(this, callback));
};

Account.prototype.getNotificationCount = function getNotificationCount (callback) {
	this.request("/getnotificationcount", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.markNotificationsRead = function markNotificationsRead (options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	if (typeof options === "number") options = { id: options };
	options = options || {};
	var params = { uKey: this.uKey };
	if (options.id) params.id = options.id;
	this.request("/marknotificationsread", params, this.parseData.bind(this, callback));
};

Account.prototype.getProfileActivity = function getProfileActivity (userid, options, callback) {
	if (typeof options === "function") {
		callback = options;
		options = {};
	}
	options = options || {};
	this.request("/getprofileactivity", {
		uKey: this.uKey,
		userid: userid,
		offset: options.offset || 0,
		limit: options.limit || 10
	}, this.parseData.bind(this, callback));
};

Account.prototype.setProfileLinks = function setProfileLinks (links, callback) {
	links = links || {};
	this.request("/setprofilelinks", {
		uKey: this.uKey,
		website: links.website || "",
		github: links.github || "",
		x: links.x || "",
		discord: links.discord || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPrivacySettings = function getPrivacySettings (callback) {
	this.request("/getprivacysettings", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.setPrivacySettings = function setPrivacySettings (settings, callback) {
	settings = settings || {};
	this.request("/setprivacysettings", {
		uKey: this.uKey,
		allowMessages: settings.allowMessages || "everyone",
		allowComments: settings.allowComments || "everyone",
		showOnline: settings.showOnline === false ? 0 : 1
	}, this.parseData.bind(this, callback));
};

Account.prototype.blockUser = function blockUser (userid, callback) {
	this.request("/blockuser", { uKey: this.uKey, userid: userid }, this.parseData.bind(this, callback));
};

Account.prototype.unblockUser = function unblockUser (userid, callback) {
	this.request("/unblockuser", { uKey: this.uKey, userid: userid }, this.parseData.bind(this, callback));
};

Account.prototype.muteUser = function muteUser (userid, callback) {
	this.request("/muteuser", { uKey: this.uKey, userid: userid }, this.parseData.bind(this, callback));
};

Account.prototype.unmuteUser = function unmuteUser (userid, callback) {
	this.request("/unmuteuser", { uKey: this.uKey, userid: userid }, this.parseData.bind(this, callback));
};

Account.prototype.reportUser = function reportUser (userid, reason, callback) {
	if (typeof reason === "function") {
		callback = reason;
		reason = "";
	}
	this.request("/reportuser", {
		uKey: this.uKey,
		userid: userid,
		reason: reason || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.isAdmin = function isAdmin() {
	return this.role === "admin";
};

Account.prototype.getCustomEmotes = function getCustomEmotes(callback) {
	this.request("/getcustomemotes", {}, this.parseData.bind(this, callback));
};

Account.prototype.getMyCustomEmote = function getMyCustomEmote(callback) {
	this.request("/getmyemote", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.saveCustomEmote = function saveCustomEmote(name, imageDataUrl, callback) {
	this.request("/saveemote", {
		uKey: this.uKey,
		name: name
	}, imageDataUrl, this.parseData.bind(this, callback));
};

Account.prototype.getAdminCustomEmotes = function getAdminCustomEmotes(callback) {
	this.request("/adminlistemotes", {
		uKey: this.uKey
	}, this.parseData.bind(this, callback));
};

Account.prototype.adminReviewCustomEmote = function adminReviewCustomEmote(ownerid, action, options, callback) {
	options = options || {};
	this.request("/adminreviewemote", {
		uKey: this.uKey,
		ownerid: ownerid,
		action: action,
		name: options.name || "",
		reason: options.reason || ""
	}, this.parseData.bind(this, callback));
};

Account.prototype.getCustomEmoteImageUrl = function getCustomEmoteImageUrl(imageId, mediaType) {
	var type = mediaType === "image/gif" ? "gif" : "png";
	return this.server + "/emoteimage?id=" + encodeURIComponent(imageId) + "&type=" + type;
};

Account.prototype.setCoordFavorite = function (newX, newY, x, y, name, room, callback) {
	this.request("/setcoordfavorite", {
		uKey: this.uKey,
		room: room,
		newX: newX,
		newY: newY,
		x: x,
		y: y,
		name: name
	}, this.parseData.bind(this, callback));
};

Account.prototype.removeFavorite = function (x, y, name, room, callback) {
	this.request("/removefavorite", {
		uKey: this.uKey,
		room: room,
		x: x,
		y: y,
		name: name
	}, this.parseData.bind(this, callback));
};

Account.prototype.renameFavorite = function (x, y, name, room, callback) {
	this.request("/renamefavorite", {
		uKey: this.uKey,
		room: room,
		x: x,
		y: y,
		name: name
	}, this.parseData.bind(this, callback));
};

Account.prototype.createFavorite = function (x, y, name, room, callback) {
	this.request("/createfavorite", {
		uKey: this.uKey,
		room: room,
		x: x,
		y: y,
		name: name
	}, this.parseData.bind(this, callback));
};

Account.prototype.getFavorites = function (room, callback) {
	this.request("/getfavorites", {
		uKey: this.uKey,
		room: room
	}, this.parseData.bind(this, callback));
};

Account.prototype.setFavoritePublic = function (x, y, name, room, isPublic, callback) {
	this.request("/setfavoritepublic", {
		uKey: this.uKey,
		room: room,
		x: x,
		y: y,
		name: name,
		isPublic: isPublic ? 1 : 0
	}, this.parseData.bind(this, callback));
};

Account.prototype.getPublicFavorites = function (room, callback) {
	this.request("/getpublicfavorites", {
		room: room
	}, this.parseData.bind(this, callback));
};

Account.prototype.forgot = function (email, callback) {
	this.postJSON("/forgot", { email: email }, callback);
};

/*
	Resets the pass for the given code
	Also logs us in with the new pass
	Callback (err, data) where data: {id, email, uKey}
*/
Account.prototype.reset = function (code, unhashedPass, callback, rememberMe) {
	if (!unhashedPass) {
		callback("Password cannot be empty.");
		return;
	}
	this.postJSON("/reset", {
		code: code,
		pass: unhashedPass,
		rememberMe: !!rememberMe
	}, function (err, data) {
		if (err || !data) {
			callback(err || "Invalid response from reset server.");
			return;
		}

		this.applyAuthResponse(data, data.email);
		this.dispatchEvent({ type: "change" });

		callback(null, data);
	}.bind(this));
};

// Callback (err)
Account.prototype.loginNoHash = function loginNoHash(email, pass, callback, rememberMe) {
	this.postJSON("/login", {
		email: email,
		pass: pass,
		rememberMe: !!rememberMe
	}, function (err, data) {
		if (err || !data) {
			callback(err || "Invalid response from login server.");
			return;
		}

		this.applyAuthResponse(data, email);
		this.dispatchEvent({ type: "change" });
		setTimeout(callback, 0);
	}.bind(this));
};

// Callback(err)
Account.prototype.register = function register(email, pass, callback, rememberMe) {
	var ref = localStorage.getItem("drawtogether-referrer");
	this.postJSON("/register", {
		email: email,
		pass: pass,
		referral: ref,
		rememberMe: !!rememberMe
	}, function (err, data) {
		if (err || !data) {
			callback(err || "Invalid response from registration server.");
			return;
		}

		this.applyAuthResponse(data, email);
		setTimeout(callback, 0);
		this.dispatchEvent({ type: "change" });
	}.bind(this));
};

Account.prototype.logout = function logout(callback) {
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function (event) {
		if (req.status == 200 && req.readyState == 4) {
			var data;
			try {
				data = JSON.parse(req.responseText);
			} catch (e) {
				callback("Invalid response from logout server.");
				return;
			}
			if (!data || typeof data !== "object") {
				callback("Invalid response from logout server.");
				return;
			}

			if (data.error) {
				callback("There was an error trying to logout: " + data.error)
				return;
			}

			this.clearLocalSession();
			this.dispatchEvent({ type: "change" });

			setTimeout(function () {
				callback(null, true)
			}, 0);
		} else if (req.readyState == 4) {
			callback("Connection error, status code: " + req.status);
		}
	}.bind(this));

	var storedKey = localStorage.getItem("drawtogether-uKey");
	var logoutKey = storedKey || this.uKey;
	req.open("GET", this.server + "/logout?uKey=" + encodeURIComponent(logoutKey));
	req.send();
};

// Check to see if we have an active session
// If we don't have one, try to login using old data
// if we could log in returns (null, true)
// if that fails returns (err, false)
// if there is no email/pass stored returns (null, false)
// Callback (err, loggedIn)
Account.prototype.checkLogin = function checkLogin(callback) {
	callback = callback || function () { };

	if (!this.uKey) {
		this.tryRememberLogin(function (rememberErr, restored) {
			if (rememberErr) {
				callback(rememberErr, false);
				return;
			}
			callback(null, !!restored);
		});
		return;
	}

	var requestKey = this.uKey;
	var req = new XMLHttpRequest();

	req.addEventListener("readystatechange", function (event) {
		if (req.status == 200 && req.readyState == 4) {
			var data;
			try {
				data = JSON.parse(req.responseText);
			} catch (e) {
				callback("Invalid response from login check.");
				return;
			}
			if (!data || typeof data !== "object") {
				callback("Invalid response from login check.");
				return;
			}

			if (data.error) {
				if (data.error == "Not logged in.") {
					// Read the shared key before removing it: another tab may have
					// already restored or replaced this expired session.
					var storedKey = localStorage.getItem("drawtogether-uKey");
					if (storedKey && storedKey !== requestKey) {
						this.uKey = storedKey;
						this.checkLogin(callback);
						return;
					}

					delete this.uKey;
					delete this.id;
					this.role = "user";
					localStorage.removeItem("drawtogether-uKey");
					localStorage.removeItem("drawtogether-pass");

					this.tryRememberLogin(function (rememberErr, restored) {
						if (rememberErr) {
							callback(rememberErr, false);
							return;
						}
						if (restored) {
							callback(null, true);
							return;
						}
						callback(null, false);
						this.dispatchEvent({ type: "change" });
					}.bind(this));
					return;
				}
				callback(data.error);
				return;
			}

			this.id = data.id;
			this.role = data.role || "user";
			this.lastLoginCheck = Date.now();

			// Our uKey is still valid
			setTimeout(function () {
				callback(null, true)
			}, 0);
		} else if (req.readyState == 4) {
			callback("Connection error: Status code: " + req.status);
		}
	}.bind(this));

	req.open("GET", this.server + "/checklogin?uKey=" + encodeURIComponent(requestKey));
	req.send();
};

Account.prototype.getSessions = function getSessions(callback) {
	this.request("/getsessions", { uKey: this.uKey }, this.parseData.bind(this, callback));
};

Account.prototype.revokeSession = function revokeSession(sessionId, callback) {
	this.postJSON("/revokesession?uKey=" + encodeURIComponent(this.uKey), {
		sessionId: sessionId
	}, callback);
};

Account.prototype.revokeOtherSessions = function revokeOtherSessions(callback) {
	this.postJSON("/revokeothersessions?uKey=" + encodeURIComponent(this.uKey), {}, callback);
};

// Gets the reputation list (aka friend list)
// Callback gives (err, data) where err is a string with an http error  or
// the error returned by the server in the parsed data object (data.error || data.err)
// data = the parsed json response text
Account.prototype.getReputationList = function getReputationList(callback) {
	this.request("/getreputationlist", {}, this.parseData.bind(this, function (err, data) {
		if (err || !data || data.error || data.err) {
			callback(err || (data && (data.error || data.err)), data);
			return;
		}

		callback(null, data);
	}));
};

// Make a get request to the account server to the given path with the given options
// Options will be appended with {uKey: "The current ukey"}
// Callback returns (err, request) with error being a string with the http error (human readable)
// Request is the XMLHttpRequest with readyState == 4
// Two valid calls: request(path, options, callback) or request(path, options, body, callback)
// where callback has to be a function
Account.prototype.request = function request(path, options, body, callback) {
	if (!callback && typeof body == "function") {
		callback = body;
		body = null;
	}

	var req = new XMLHttpRequest();

	// Build the get parameter string
	var optionString = "?";

	// Add options to the string, uri encoded
	for (var k in options) {
		optionString += this.encodeURIValue(k, options[k]);
	}

	// Remove trailing &
	optionString = optionString.slice(0, optionString.length - 1);

	req.addEventListener("readystatechange", function (event) {
		if (req.readyState == 4) {
			var err;

			if (req.status !== 200) {
				err = "Http error: " + req.status + " are you connected to the internet?";
			}

			callback(err, req);
		}
	});

	req.open(body ? "POST" : "GET", this.server + path + optionString);
	req.send(body);
};

// Returns "key=value&" or for arrays "key=value1&key=value2&"
Account.prototype.encodeURIValue = function encodeURIValue(key, value) {
	if (Array.isArray(value)) {
		var returnString = "";
		for (var k = 0; k < value.length; k++)
			returnString += encodeURIComponent(key) + "=" + encodeURIComponent(value[k]) + "&";
		return returnString;
	} else {
		return encodeURIComponent(key) + "=" + encodeURIComponent(value) + "&";
	}
};

// Parses the server returned data as a JSON object
// Callback gives err if err was already defined or if the JSON parsing failed
// Callback (err, data)
Account.prototype.parseData = function parseData(callback, err, request) {
	if (err) {
		callback(err);
		return;
	}

	try {
		var data = JSON.parse(request.responseText);
	} catch (e) {
		err = "JSON Parse error. Server response was: " + request.responseText;
	}

	if (data && data.error) {
		callback(data.error);
		return;
	}

	if (data && data.err) {
		callback(data.err);
		return;
	}

	callback(err, data);
};

/**
 * Event dispatcher
 * License mit
 * https://github.com/mrdoob/eventdispatcher.js
 * @author mrdoob / http://mrdoob.com/
 */

var EventDispatcher = function () { }

EventDispatcher.prototype = {

	constructor: EventDispatcher,

	apply: function (object) {

		object.addEventListener = EventDispatcher.prototype.addEventListener;
		object.hasEventListener = EventDispatcher.prototype.hasEventListener;
		object.removeEventListener = EventDispatcher.prototype.removeEventListener;
		object.dispatchEvent = EventDispatcher.prototype.dispatchEvent;

	},

	addEventListener: function (type, listener) {

		if (this._listeners === undefined) this._listeners = {};

		var listeners = this._listeners;

		if (listeners[type] === undefined) {

			listeners[type] = [];

		}

		if (listeners[type].indexOf(listener) === - 1) {

			listeners[type].push(listener);

		}

	},

	hasEventListener: function (type, listener) {

		if (this._listeners === undefined) return false;

		var listeners = this._listeners;

		if (listeners[type] !== undefined && listeners[type].indexOf(listener) !== - 1) {

			return true;

		}

		return false;

	},

	removeEventListener: function (type, listener) {

		if (this._listeners === undefined) return;

		var listeners = this._listeners;
		var listenerArray = listeners[type];

		if (listenerArray !== undefined) {

			var index = listenerArray.indexOf(listener);

			if (index !== - 1) {

				listenerArray.splice(index, 1);

			}

		}

	},

	dispatchEvent: function (event) {

		if (this._listeners === undefined) return;

		var listeners = this._listeners;
		var listenerArray = listeners[event.type];

		if (listenerArray !== undefined) {

			event.target = this;

			var array = [];
			var length = listenerArray.length;

			for (var i = 0; i < length; i++) {

				array[i] = listenerArray[i];

			}

			for (var i = 0; i < length; i++) {

				array[i].call(this, event);

			}

		}

	}

};

EventDispatcher.prototype.apply(Account.prototype);