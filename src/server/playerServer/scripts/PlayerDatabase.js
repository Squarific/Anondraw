var crypto = require("crypto");
var Analytics = require("./Analytics.js");

// Hardcoded list of ids of the people allowed to give unlimited reputation
// Will be removed once the title system is in place
var MULTIPLE_REP_GIVE = [1, 27, 87, 1529, 2028, 2659, 5866]; // Avery, Lukas, Nyrrti, Corro, Sonny, intOrFloat
var MODERATE_REGION_MIN_REP = 100;
var UPVOTE_MIN_REP = 7;
var DEFAULT_MIN_REGION_REP = 2000000000;
var REFERRAL_CONFIRMED_REP = 9;
var REPORT_UNLIST_THRESHOLD = 3;
var SCRYPT_N = 16384;
var SCRYPT_R = 8;
var SCRYPT_P = 1;
var SCRYPT_KEYLEN = 64;
var SCRYPT_MAXMEM = 64 * 1024 * 1024;
var RESET_CODE_HASH_PREFIX = "sha256:";

function timingSafeStringEqual(left, right) {
	var leftBuffer = Buffer.from(String(left), "utf8");
	var rightBuffer = Buffer.from(String(right), "utf8");
	if (leftBuffer.length !== rightBuffer.length) return false;
	try {
		return crypto.timingSafeEqual(leftBuffer, rightBuffer);
	} catch (e) {
		return false;
	}
}

function sha256Hex(value) {
	return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function sha256Base64(value) {
	return crypto.createHash("sha256").update(String(value), "utf8").digest("base64");
}

function legacyStoredPasswordHash(password) {
	return sha256Hex(sha256Base64(password));
}

function hashPassword(password, callback) {
	var salt = crypto.randomBytes(16);
	crypto.scrypt(String(password), salt, SCRYPT_KEYLEN, {
		N: SCRYPT_N,
		r: SCRYPT_R,
		p: SCRYPT_P,
		maxmem: SCRYPT_MAXMEM
	}, function (err, derivedKey) {
		if (err) {
			callback("Could not hash password.");
			return;
		}
		callback(null, "scrypt$" + SCRYPT_N + "$" + SCRYPT_R + "$" + SCRYPT_P + "$" +
			salt.toString("hex") + "$" + derivedKey.toString("hex"));
	});
}

function verifyPassword(password, storedHash, callback) {
	if (typeof storedHash !== "string" || !storedHash) {
		callback(null, false, false);
		return;
	}
	if (storedHash.indexOf("scrypt$") === 0) {
		var parts = storedHash.split("$");
		if (parts.length !== 6) {
			callback(null, false, false);
			return;
		}
		var n = parseInt(parts[1], 10);
		var r = parseInt(parts[2], 10);
		var p = parseInt(parts[3], 10);
		var salt;
		var expected;
		try {
			salt = Buffer.from(parts[4], "hex");
			expected = Buffer.from(parts[5], "hex");
		} catch (e) {
			callback(null, false, false);
			return;
		}
		if (!isFinite(n) || !isFinite(r) || !isFinite(p) ||
			n < 1024 || n > 1048576 || r < 1 || r > 32 || p < 1 || p > 16 ||
			!salt.length || !expected.length) {
			callback(null, false, false);
			return;
		}
		var maxmem = Math.max(SCRYPT_MAXMEM, 256 * n * r + 1024 * 1024);
		crypto.scrypt(String(password), salt, expected.length, {
			N: n,
			r: r,
			p: p,
			maxmem: maxmem
		}, function (err, derivedKey) {
			if (err) {
				callback("Could not verify password.");
				return;
			}
			var matches = derivedKey.length === expected.length &&
				crypto.timingSafeEqual(derivedKey, expected);
			callback(null, !!matches, false);
		});
		return;
	}
	// Legacy rows may hold several historical SHA-256 variants: the old
	// client-side base64 or hex digest hashed again by the server, or a single
	// SHA-256 of the raw password from early server/manual paths. Old cached
	// clients may still send the base64 digest instead of the raw password;
	// accept those without upgrading a pre-hashed client input into a scrypt row.
	var input = String(password);
	var inputLooksLikeClientDigest = /^[A-Za-z0-9+/]{43}=$/.test(input);
	var rawHashHex = sha256Hex(input);
	var rawHashBase64 = sha256Base64(input);
	var legacyCandidates = [
		{ hash: sha256Hex(rawHashBase64), upgrade: !inputLooksLikeClientDigest },
		{ hash: sha256Hex(rawHashHex), upgrade: !inputLooksLikeClientDigest },
		{ hash: rawHashHex, upgrade: !inputLooksLikeClientDigest },
		{ hash: sha256Hex(rawHashBase64.replace(/=+$/, "")), upgrade: !inputLooksLikeClientDigest },
		{ hash: sha256Hex(Buffer.from(input, "utf8").toString("base64")), upgrade: !inputLooksLikeClientDigest },
		{ hash: sha256Hex(Buffer.from(input, "utf8").toString("hex")), upgrade: !inputLooksLikeClientDigest }
	];
	for (var k = 0; k < legacyCandidates.length; k++) {
		if (timingSafeStringEqual(legacyCandidates[k].hash, storedHash)) {
			callback(null, true, legacyCandidates[k].upgrade);
			return;
		}
	}
	callback(null, false, false);
}

function hashResetCode(code) {
	return RESET_CODE_HASH_PREFIX + crypto.createHash("sha256").update(String(code)).digest("hex");
}

var REPSOURCES = {
	GIVEN: 0,
	PREMIUM: 1,
	REFERRAL: 2,
	BOUNTY: 3
};

function sqlBit(value) {
	if (Buffer.isBuffer(value)) return value.length > 0 && value[0] === 1;
	return !!Number(value);
}

function normalizeSocialLink(value) {
	if (typeof value !== "string") return "";
	value = value.trim();
	if (!value) return "";
	if (value.length > 255) return null;
	if (!/^https?:\/\/[^\s<>"']+$/i.test(value)) return null;
	return value;
}

function notificationPreview(value) {
	var text = String(value || "").replace(/\s+/g, " ").trim();
	if (text.length > 200) text = text.slice(0, 197) + "...";
	return text;
}

function extractMentionNames(text) {
	var names = [];
	var seen = Object.create(null);
	var pattern = /@([A-Za-z0-9_][A-Za-z0-9_.-]{0,31})/g;
	var match;
	while ((match = pattern.exec(String(text || "")))) {
		var name = match[1].replace(/\.+$/, "").toLowerCase();
		if (!name || name.length < 2 || seen[name]) continue;
		seen[name] = true;
		names.push(name);
		if (names.length >= 10) break;
	}
	return names;
}

function insertNotificationRows(queryable, entries, callback) {
	callback = callback || function () {};
	if (!entries || !entries.length) {
		callback(null, 0);
		return;
	}
	var values = [];
	var seen = Object.create(null);
	for (var k = 0; k < entries.length; k++) {
		var entry = entries[k];
		if (!entry || !entry.userid) continue;
		if (entry.actorid && Number(entry.actorid) === Number(entry.userid)) continue;
		var userKey = String(entry.userid);
		if (seen[userKey]) continue;
		seen[userKey] = true;
		values.push([
			entry.userid,
			entry.actorid || null,
			String(entry.type || "activity").slice(0, 32),
			entry.postid || null,
			entry.commentid || null,
			notificationPreview(entry.preview),
			entry.created || new Date(),
			0
		]);
	}
	if (!values.length) {
		callback(null, 0);
		return;
	}
	queryable.query(
		"INSERT INTO social_notifications (userid, actorid, type, postid, commentid, preview, created, isRead) VALUES ?",
		[values],
		function (err, result) {
			if (err) console.log("INSERT NOTIFICATIONS DB ERROR", err);
			callback(err || null, result && result.affectedRows != null ? result.affectedRows : values.length);
		}
	);
}

function PlayerDatabase(database) {
	this.database = database;
}

function getFriendRelationship(queryable, viewerId, targetId, callback) {
	queryable.query(
		"SELECT " +
		"(SELECT COUNT(*) FROM friendlist WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AS isFriend, " +
		"(SELECT COUNT(*) FROM friend_requests WHERE from_id = ? AND to_id = ?) AS outgoingRequest, " +
		"(SELECT COUNT(*) FROM friend_requests WHERE from_id = ? AND to_id = ?) AS incomingRequest",
		[viewerId, targetId, targetId, viewerId, viewerId, targetId, targetId, viewerId],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}

			var row = (rows && rows[0]) || {};
			callback(null, {
				isFriend: Number(row.isFriend) > 0,
				outgoingRequest: Number(row.outgoingRequest) > 0,
				incomingRequest: Number(row.incomingRequest) > 0
			});
		}
	);
}

// Callback(err, banned, {
//	  enddate: enddate,
//    reason: reason
// })
function isBannedHandler(callback, err, rows) {
	if (err) {
		callback(err);
		return;
	}

	if (rows.length == 0) {
		callback(null, false);
		return;
	}

	callback(null, true, {
		banId: rows[0].id === undefined ? null : Number(rows[0].id),
		enddate: rows[0].enddate,
		reason: rows[0].reason,
		appealToken: rows[0].appeal_token || null
	});
}

function createAppealToken() {
	return crypto.randomBytes(24).toString("hex");
}

PlayerDatabase.prototype.getUUID = function getUUID(userid, callback) {
	this.database.query("SELECT BIN_TO_UUID(uuid) AS uuid FROM users WHERE id = ?", [userid], function (err, result) {
		if (err) {
			console.log("GETUUID DB ERROR", err, userid);
			callback("Getting UUID failed");
			return;
		}

		if (!result || !result[0]) {
			callback("User not found.");
			return;
		}

		callback(null, result[0].uuid ? result[0].uuid.toString() : null);
	});
};

PlayerDatabase.prototype.getProfile = function getProfile(userId, callback) {
	this.getProfileData(userId, null, callback);
};

// Callback see isbannedhandler
PlayerDatabase.prototype.isIpBanned = function isIpBanned(ip, callback) {
	this.database.query(
		"SELECT id, enddate, reason, appeal_token FROM ipbans " +
		"WHERE ip = ? AND enddate > ? AND lifted_at IS NULL ORDER BY enddate DESC LIMIT 1",
		[ip, new Date()],
		isBannedHandler.bind(this, callback)
	);
};

// Callback see isbannedhandler
PlayerDatabase.prototype.isIdBanned = function isIdBanned(id, callback) {
	this.database.query(
		"SELECT id, enddate, reason, appeal_token FROM accountbans " +
		"WHERE userid = ? AND enddate > ? AND lifted_at IS NULL ORDER BY enddate DESC LIMIT 1",
		[id, new Date()],
		isBannedHandler.bind(this, callback)
	);
};

PlayerDatabase.prototype.getName = function getName(id, callback) {
	this.database.query("SELECT last_username FROM users WHERE id = ?", [id], function (err, rows) {
		callback(err, rows && rows[0] && rows[0].last_username);
	});
};

PlayerDatabase.prototype.searchUsersPage = function searchUsersPage(query, limit, offset, callback) {
	var parsedLimit = parseInt(limit, 10);
	if (!isFinite(parsedLimit) || parsedLimit < 1) parsedLimit = 10;
	if (parsedLimit > 50) parsedLimit = 50;

	var parsedOffset = parseInt(offset, 10);
	if (!isFinite(parsedOffset) || parsedOffset < 0) parsedOffset = 0;
	if (parsedOffset > 1000) parsedOffset = 1000;

	var sql, args;
	var fetchLimit = parsedLimit + 1;
	if (!query) {
		sql = "SELECT u.id, u.last_username, COALESCE(SUM(r.weight), 0) AS reputation " +
			"FROM users u LEFT JOIN reputations r ON r.to_id = u.id " +
			"WHERE u.last_username IS NOT NULL AND u.last_username <> '' " +
			"GROUP BY u.id, u.last_username " +
			"ORDER BY reputation DESC, u.last_username ASC, u.id ASC LIMIT ? OFFSET ?";
		args = [fetchLimit, parsedOffset];
	} else {
		sql = "SELECT u.id, u.last_username, COALESCE(SUM(r.weight), 0) AS reputation, " +
			"MAX(u.last_online) AS last_online " +
			"FROM users u LEFT JOIN reputations r ON r.to_id = u.id " +
			"WHERE u.last_username IS NOT NULL AND LOCATE(?, u.last_username) > 0 " +
			"GROUP BY u.id, u.last_username " +
			"ORDER BY (u.last_username = ?) DESC, (LOCATE(?, u.last_username) = 1) DESC, " +
			"reputation DESC, (MAX(u.last_online) IS NOT NULL) DESC, MAX(u.last_online) DESC, " +
			"CHAR_LENGTH(u.last_username) ASC, u.last_username ASC, u.id ASC LIMIT ? OFFSET ?";
		args = [query, query, query, fetchLimit, parsedOffset];
	}

	this.database.query(sql, args, function (err, rows) {
		if (err) {
			callback(err);
			return;
		}

		rows = rows || [];
		var hasMore = rows.length > parsedLimit;
		if (hasMore) rows = rows.slice(0, parsedLimit);

		var users = [];
		for (var k = 0; k < rows.length; k++) {
			users.push({
				id: rows[k].id,
				last_username: rows[k].last_username,
				reputation: Number(rows[k].reputation) || 0
			});
		}
		callback(null, { users: users, hasMore: hasMore });
	});
};

PlayerDatabase.prototype.searchUsers = function searchUsers(query, limit, callback) {
	if (typeof limit === "function") {
		callback = limit;
		limit = 10;
	}

	this.searchUsersPage(query, limit, 0, function (err, page) {
		if (err) {
			callback(err);
			return;
		}
		callback(null, page.users);
	});
};

PlayerDatabase.prototype.getUserSearchResult = function getUserSearchResult(userId, callback) {
	var parsedId = parseInt(userId, 10);
	if (!isFinite(parsedId) || parsedId < 1) {
		callback(null, null);
		return;
	}

	this.database.query(
		"SELECT u.id, u.last_username, COALESCE(SUM(r.weight), 0) AS reputation " +
		"FROM users u LEFT JOIN reputations r ON r.to_id = u.id " +
		"WHERE u.id = ? AND u.last_username IS NOT NULL AND u.last_username <> '' " +
		"GROUP BY u.id, u.last_username LIMIT 1",
		[parsedId],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var row = rows && rows[0];
			if (!row) {
				callback(null, null);
				return;
			}
			callback(null, {
				id: row.id,
				last_username: row.last_username,
				reputation: Number(row.reputation) || 0
			});
		}
	);
};

PlayerDatabase.prototype.getTeammateSuggestions = function getTeammateSuggestions(userId, limit, callback) {
	if (typeof limit === "function") {
		callback = limit;
		limit = 8;
	}
	var parsedLimit = parseInt(limit, 10);
	if (!isFinite(parsedLimit) || parsedLimit < 1) parsedLimit = 8;
	if (parsedLimit > 12) parsedLimit = 12;
	var self = this;

	function mapUsers(rows) {
		var users = [];
		rows = rows || [];
		for (var k = 0; k < rows.length; k++) {
			if (!rows[k] || rows[k].id == null) continue;
			users.push({
				id: rows[k].id,
				last_username: rows[k].last_username || ("User " + rows[k].id)
			});
		}
		return users;
	}

	var friendSql =
		"SELECT u.id, u.last_username FROM friendlist f " +
		"JOIN users u ON u.id = f.to_id " +
		"WHERE f.from_id = ? AND u.last_username IS NOT NULL AND u.last_username <> '' " +
		"ORDER BY u.last_online DESC, u.last_username ASC, u.id ASC LIMIT ?";
	var previousSql =
		"SELECT u.id, u.last_username, MAX(t.id) AS latestTeamId " +
		"FROM members me JOIN teams t ON t.id = me.teamid " +
		"JOIN members m ON m.teamid = t.id AND m.userId IS NOT NULL AND m.userId <> ? " +
		"JOIN users u ON u.id = m.userId " +
		"WHERE me.userId = ? AND u.last_username IS NOT NULL AND u.last_username <> '' " +
		"GROUP BY u.id, u.last_username " +
		"ORDER BY latestTeamId DESC, MAX(u.last_online) DESC, u.last_username ASC, u.id ASC LIMIT ?";
	var activeSql =
		"SELECT u.id, u.last_username FROM users u " +
		"WHERE u.id <> ? AND u.last_username IS NOT NULL AND u.last_username <> '' " +
		"AND u.last_online IS NOT NULL " +
		"ORDER BY u.last_online DESC, u.id ASC LIMIT ?";

	this.database.query(friendSql, [userId, parsedLimit], function (friendsErr, friendRows) {
		if (friendsErr) {
			callback(friendsErr);
			return;
		}
		self.database.query(previousSql, [userId, userId, parsedLimit], function (previousErr, previousRows) {
			if (previousErr) {
				callback(previousErr);
				return;
			}
			self.database.query(activeSql, [userId, parsedLimit], function (activeErr, activeRows) {
				if (activeErr) {
					callback(activeErr);
					return;
				}
				callback(null, {
					friends: mapUsers(friendRows),
					previousTeammates: mapUsers(previousRows),
					recentlyActive: mapUsers(activeRows)
				});
			});
		});
	});
};

PlayerDatabase.prototype.getContestUsers = function getContestUsers(userids, callback) {
	if (!userids || !userids.length) {
		callback(null, []);
		return;
	}
	var placeholders = [];
	for (var k = 0; k < userids.length; k++) placeholders.push("?");
	this.database.query(
		"SELECT id, last_username FROM users WHERE id IN (" + placeholders.join(",") + ")",
		userids,
		callback
	);
};

PlayerDatabase.prototype.setBio = function setBio(id, bio, callback) {
	this.database.query("UPDATE users SET bio = ? WHERE id = ?", [bio, id], function (err) {
		if (err) {
			console.log("SETBIO DB ERROR", err, id, bio);
			callback("Database error.");
			return;
		}

		callback(null);
	});
};

PlayerDatabase.prototype.getAllMods = function getAllMods(callback) {
	this.database.query("SELECT * FROM usermods", [], function (err, result) {
		if (err) {
			console.log("GETALLMODS DB ERROR", err);
			callback("Could not get mods. Please contact support.");
			return;
		}

		callback(null, result)
	});
}

PlayerDatabase.prototype.getClickableAreas = function getClickableAreas(room, callback) {
	this.database.query("SELECT * FROM clickableareas WHERE room = ?", [room], function (err, rows) {
		if (err) {
			console.log("GETCLICKABLEAREAS DB ERROR", err, room);
			callback("Could not get clickable areas; DB error");
			return;
		}

		callback(null, rows);
	});
};

PlayerDatabase.prototype.deleteClickableArea = function deleteClickableArea(room, areaId, userId, callback) {
	this.database.query("DELETE FROM clickableareas WHERE room = ? AND id = ? and owner = ?", [room, areaId, userId], function (err, rows) {
		if (err) {
			console.log("GETCLICKABLEAREASDEL DB ERROR", err, room);
			callback("Could not delete clickable area; DB error");
			return;
		}

		callback(null);
	});
};

PlayerDatabase.prototype.createClickableArea = function createClickableArea(userid, room, x, y, width, height, url, callback) {
	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("CREATECLICKABLEAREA CONNECTION DB ERROR", err, userid, room);
			callback("Could not create clickable area");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		function commit() {
			connection.commit(function (err) {
				if (err) {
					console.log("CREATECLICKABLEAREA COMMIT DB ERROR", err, userid, room);
					rollback("Could not create clickable area because of a database issue. Please contact an admin.");
					return;
				}
				connection.release();
				callback(null);
			});
		}

		connection.beginTransaction(function (err) {
			if (err) {
				connection.release();
				console.log("CREATECLICKABLEAREA TRANSACTION DB ERROR", err, userid, room);
				callback("Could not create clickable area because of a database issue. Please contact an admin.");
				return;
			}

			connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [userid], function (err, userRows) {
				if (err || !userRows || !userRows.length) {
					console.log("Createclickablearea db error locking user", err, room, userid);
					rollback("Could not create clickable area");
					return;
				}

				connection.query("SELECT COUNT(*) AS amountOfAreas FROM clickableareas LEFT JOIN premium ON premium.userid = clickableareas.owner WHERE clickableareas.owner = ? AND clickableareas.room = ? AND premium.userid IS NULL", [userid, room], function (err, rows) {
					if (err) {
						console.log("Createclickablearea db error on countcheck", err, room, userid);
						rollback("Could not create clickable area");
						return;
					}

					if (rows[0].amountOfAreas > 0) {
						rollback("Having more than one clickable area is premium only.");
						return;
					}

					connection.query("INSERT INTO clickableareas (owner, x, y, width, height, url, room) VALUES (?, ?, ?, ?, ?, ?, ?)", [userid, x, y, width, height, url, room], function (err) {
						if (err) {
							console.log("CREATECLICKABLEAREA DB ERROR", err, userid, x, y, width, height, url, room);
							rollback("Could not create clickable area because of a database issue. Please contact an admin.");
							return;
						}

						commit();
					});
				});
			});
		});
	});
};

// Don't allow two votes
// Weight with reputation
PlayerDatabase.prototype.vote = function vote(userid, imageid, callback) {
	this.database.query("SELECT 1 FROM teams t LEFT JOIN members m ON m.teamid = t.id WHERE t.image = ? AND (t.owner = ? OR m.userId = ?) LIMIT 1", [imageid, userid, userid], function (err, ownRows) {
		if (err) {
			console.log("VOTE OWNER CHECK DB ERROR", err, userid, imageid);
			callback("Voting failed, a database error occured.");
			return;
		}

		if (ownRows && ownRows.length) {
			callback("You cannot vote for your own drawing.");
			return;
		}

		this.database.query("INSERT INTO votes (SELECT ?, ?, COALESCE(SUM(weight), 0), ? FROM reputations WHERE to_id = ?)", [userid, new Date(), imageid, userid], function (err) {
			if (err) {
				console.log("VOTE DB ERROR", err, userid, imageid);
				callback("Voting failed, did you vote for this image already?");
				return;
			}

			callback(null);
		});
	}.bind(this));
};

PlayerDatabase.prototype.getProfileData = function getProfileData(userid, viewerId, callback) {
	var viewer = viewerId || 0;
	this.database.query(
		"SELECT last_username, bio, last_online, register_datetime as registered, headerImage, profileImage, profile_website, profile_github, profile_x, profile_discord, " +
		"(SELECT COALESCE(SUM(weight),0) FROM reputations WHERE to_id = ?) as reputation, " +
		"(SELECT COUNT(*) FROM friendlist WHERE from_id = users.id) as friendCount, " +
		"EXISTS(SELECT 1 FROM discord_account_links dal WHERE dal.userid = users.id AND dal.show_profile_badge = 1) as discordBadge, " +
		"COALESCE((SELECT show_online FROM user_privacy WHERE userid = users.id), 1) as show_online, " +
		"EXISTS(SELECT 1 FROM user_blocks ub WHERE ub.blockerid = ? AND ub.blockedid = users.id) as viewerHasBlocked, " +
		"EXISTS(SELECT 1 FROM user_mutes um WHERE um.blockerid = ? AND um.blockedid = users.id) as viewerHasMuted " +
		"FROM users WHERE id = ?",
		[userid, viewer, viewer, userid],
		function (err, rows) {
			if (err) {
				console.log("GETPROFILEDATA DB ERROR", err, userid);
				callback("Database error, couldn't get profile.");
				return;
			}

			if (!rows || !rows[0]) {
				callback("Profile not found!");
				return;
			}

			var profile = rows[0];
			profile.discordBadge = !!profile.discordBadge;
			profile.isSelf = !!(viewerId && viewerId == userid);
			profile.isFriend = false;
			profile.friendRequestIncoming = false;
			profile.friendRequestOutgoing = false;
			profile.viewerHasBlocked = sqlBit(profile.viewerHasBlocked);
			profile.viewerHasMuted = sqlBit(profile.viewerHasMuted);
			var showOnline = profile.show_online === undefined ? true : sqlBit(profile.show_online);
			if (!profile.isSelf && !showOnline) {
				profile.presenceHidden = true;
				profile.online = false;
				profile.last_online = null;
			} else {
				profile.presenceHidden = false;
				var lastOnline = profile.last_online ? new Date(profile.last_online).getTime() : NaN;
				var now = Date.now();
				profile.online = isFinite(lastOnline) && now - lastOnline >= 0 && now - lastOnline < 5 * 60 * 1000;
			}
			delete profile.show_online;
			profile.website = profile.profile_website || "";
			profile.github = profile.profile_github || "";
			profile.x = profile.profile_x || "";
			profile.discord = profile.profile_discord || "";
			delete profile.profile_website;
			delete profile.profile_github;
			delete profile.profile_x;
			delete profile.profile_discord;

			if (!viewerId || viewerId == userid) {
				callback(null, profile);
				return;
			}

			getFriendRelationship(this.database, viewerId, userid, function (err, relationship) {
				if (err) {
					console.log("GETPROFILEDATA FRIEND DB ERROR", err, userid, viewerId);
					callback("Database error, couldn't get profile.");
					return;
				}

				profile.isFriend = relationship.isFriend;
				profile.friendRequestOutgoing = relationship.outgoingRequest;
				profile.friendRequestIncoming = relationship.incomingRequest;
				callback(null, profile);
			});
		}.bind(this)
	);
};

PlayerDatabase.prototype.enterContest = function enterContest(userid, imageid, team, callback) {
	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("SAVE TEAM CONNECTION DB ERROR", err, userid, imageid);
			callback("Couldn't save team, a database error occured.");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		connection.beginTransaction(function (err) {
			if (err) {
				connection.release();
				console.log("SAVE TEAM TRANSACTION DB ERROR", err, userid, imageid);
				callback("Couldn't save team, a database error occured.");
				return;
			}

			connection.query("INSERT INTO teams (submittime, image, owner) VALUES (?, ?, ?)", [new Date(), imageid, userid], function (err, result) {
				if (err) {
					console.log("SAVE TEAM DB ERROR", err, userid, imageid, team);
					rollback("Couldn't save team, a database error occured.");
					return;
				}

				var teamId = result.insertId;
				var members = [];
				for (var k = 0; k < team.length; k++) {
					if (!team[k]) continue;
					members.push([teamId, team[k].userId || null, team[k].name, team[k].social]);
				}

				if (!members.length) {
					rollback("Couldn't save team members, a database error occured.");
					return;
				}

				connection.query("INSERT INTO members (teamid, userId, name, social) VALUES ?", [members], function (err) {
					if (err) {
						console.log("SAVE MEMBER DB ERROR", err, userid, imageid, team);
						rollback("Couldn't save members, a database error occured.");
						return;
					}

					connection.commit(function (err) {
						if (err) {
							console.log("SAVE TEAM COMMIT DB ERROR", err, userid, imageid);
							rollback("Couldn't save team, a database error occured.");
							return;
						}
						connection.release();
						callback(null);
					});
				});
			});
		});
	});
};

PlayerDatabase.prototype.sharePicture = function sharePicture(userid, postid, story, type, callback) {
	if (type == "header" || type == "profile") {
		var column = type == "header" ? "headerImage" : "profileImage";
		this.database.query("UPDATE users SET " + column + " = ? WHERE id = ?", [postid, userid], function (err) {
			if (err) {
				console.log("SHAREPICTURE DB ERROR", err, userid, postid, type);
				callback("Couldn't update profile image, a database error occured.");
				return;
			}

			callback(null);
		});
		return;
	}

	this.database.query("INSERT INTO imageposts (userid, image, story, posttype, created) VALUES (?, ?, ?, 'story', ?);", [userid, postid, story, new Date()], function (err, result) {
		if (err) {
			callback("Couldn't share picture, a database error occured.");
			console.log("SHAREPICTURE DB ERROR", err, userid, postid, story);
			return;
		}

		callback(null, result && result.insertId);
	});
};

PlayerDatabase.prototype.getPictureStories = function getPictureStories(callback) {
	this.database.query("SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created FROM imageposts p JOIN users u ON p.userid = u.id WHERE p.posttype = 'story' AND p.deleted_at IS NULL ORDER BY p.created DESC, p.id DESC LIMIT 50", function (err, rows) {
		if (err) {
			callback("Database error #GP1");
			console.log("GETPICTURESSTORIES DB ERR", err);
			return;
		}

		callback(null, rows);
	});
};

PlayerDatabase.prototype.createPost = function createPost(userid, story, callback) {
	var self = this;
	this.database.query("INSERT INTO imageposts (userid, image, story, posttype, created) VALUES (?, NULL, ?, 'story', ?)", [userid, story, new Date()], function (err, result) {
		if (err) {
			console.log("CREATEPOST DB ERROR", err, userid);
			callback("Could not create post, a database error occured.");
			return;
		}

		var postId = result.insertId;
		function finish () {
			callback(null, postId);
		}
		if (typeof self.resolveMentionedUsers !== "function") {
			finish();
			return;
		}
		self.resolveMentionedUsers(story, userid, function (mentionErr, mentioned) {
			if (mentionErr || !mentioned || !mentioned.length) {
				finish();
				return;
			}
			var entries = mentioned.map(function (user) {
				return {
					userid: user.id,
					actorid: userid,
					type: "post_mention",
					postid: postId,
					commentid: null,
					preview: story
				};
			});
			insertNotificationRows(self.database, entries, function () {
				finish();
			});
		});
	});
};

PlayerDatabase.prototype.getFeed = function getFeed(options, callback) {
	var scope = options.scope || "public";
	var viewerId = options.viewerId || null;
	var userid = options.userid || null;
	var limit = parseInt(options.limit, 10);
	if (isNaN(limit) || limit < 1) limit = 20;
	if (limit > 50) limit = 50;
	var offset = parseInt(options.offset, 10);
	if (isNaN(offset) || offset < 0) offset = 0;
	if (offset > 10000) offset = 10000;

	var where = ["p.posttype = 'story'", "p.deleted_at IS NULL"];
	var args = [];

	if (scope == "profile") {
		if (!userid) {
			callback("Profile not found!");
			return;
		}
		where.push("p.userid = ?");
		args.push(userid);
	} else if (scope == "friends") {
		if (!viewerId) {
			callback("You need to be logged in to view the friends feed.");
			return;
		}
		where.push("(p.userid = ? OR p.userid IN (SELECT to_id FROM friendlist WHERE from_id = ?))");
		args.push(viewerId, viewerId);
	} else if (scope != "public") {
		callback("Unknown feed.");
		return;
	}

	if (viewerId) {
		where.push("NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = p.userid) OR (ub.blockerid = p.userid AND ub.blockedid = ?))");
		args.push(viewerId, viewerId);
		where.push("NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.blockerid = ? AND um.blockedid = p.userid)");
		args.push(viewerId);
	}

	var query = "SELECT p.id, p.userid, u.last_username, p.image, p.story, p.posttype, p.created, p.edited_at, " +
		"(SELECT COUNT(*) FROM imagepost_likes l WHERE l.postid = p.id) AS likeCount, " +
		"(SELECT COUNT(*) FROM imagepost_comments c WHERE c.postid = p.id AND c.deleted_at IS NULL) AS commentCount, " +
		"EXISTS(SELECT 1 FROM imagepost_likes l WHERE l.postid = p.id AND l.userid = ?) AS liked " +
		"FROM imageposts p JOIN users u ON p.userid = u.id WHERE " + where.join(" AND ") + " " +
		"ORDER BY p.created DESC, p.id DESC LIMIT " + (limit + 1) + " OFFSET " + offset;

	this.database.query(query, [viewerId || 0].concat(args), function (err, rows) {
		if (err) {
			console.log("GETFEED DB ERROR", err, scope, userid, viewerId);
			callback("Could not load the feed.");
			return;
		}

		rows = rows || [];
		var hasMore = rows.length > limit;
		if (hasMore) rows = rows.slice(0, limit);

		for (var k = 0; k < rows.length; k++) {
			rows[k].liked = !!rows[k].liked;
			rows[k].edited = !!rows[k].edited_at;
			rows[k].isOwner = !!viewerId && rows[k].userid == viewerId;
			delete rows[k].edited_at;
		}

		callback(null, { posts: rows, hasMore: hasMore });
	});
};

PlayerDatabase.prototype.createFeedback = function createFeedback(userid, title, body, category, callback) {
	this.database.query(
		"INSERT INTO feedback_posts (userid, title, body, category, created) VALUES (?, ?, ?, ?, ?)",
		[userid, title, body, category, new Date()],
		function (err, result) {
			if (err) {
				console.log("CREATEFEEDBACK DB ERROR", err, userid);
				callback("Could not create feedback, a database error occured.");
				return;
			}
			callback(null, result.insertId);
		}
	);
};

PlayerDatabase.prototype.getFeedbackById = function getFeedbackById(feedbackid, callback) {
	this.database.query(
		"SELECT f.id, f.userid, u.last_username AS username, f.title, f.body, f.category, f.created, " +
		"f.github_issue_number, f.github_issue_url FROM feedback_posts f JOIN users u ON f.userid = u.id " +
		"WHERE f.id = ? AND f.deleted_at IS NULL",
		[feedbackid],
		function (err, rows) {
			if (err) {
				console.log("GETFEEDBACKBYID DB ERROR", err, feedbackid);
				callback("Could not load feedback.");
				return;
			}
			if (!rows || !rows[0]) {
				callback("Feedback not found.");
				return;
			}
			callback(null, rows[0]);
		}
	);
};

PlayerDatabase.prototype.getFeedbackList = function getFeedbackList(options, callback) {
	options = options || {};
	var limit = parseInt(options.limit, 10);
	if (isNaN(limit) || limit < 1) limit = 20;
	if (limit > 50) limit = 50;
	var offset = parseInt(options.offset, 10);
	if (isNaN(offset) || offset < 0) offset = 0;
	if (offset > 10000) offset = 10000;

	this.database.query(
		"SELECT f.id, f.userid, u.last_username AS username, f.title, f.body, f.category, f.created, " +
		"f.github_issue_number, f.github_issue_url FROM feedback_posts f JOIN users u ON f.userid = u.id " +
		"WHERE f.deleted_at IS NULL ORDER BY f.created DESC, f.id DESC LIMIT " + (limit + 1) + " OFFSET " + offset,
		[],
		function (err, rows) {
			if (err) {
				console.log("GETFEEDBACKLIST DB ERROR", err);
				callback("Could not load feedback.");
				return;
			}
			rows = rows || [];
			var hasMore = rows.length > limit;
			if (hasMore) rows = rows.slice(0, limit);
			callback(null, { feedback: rows, hasMore: hasMore });
		}
	);
};

PlayerDatabase.prototype.updateFeedbackGitHubIssue = function updateFeedbackGitHubIssue(feedbackid, issueNumber, issueUrl, callback) {
	this.database.query(
		"UPDATE feedback_posts SET github_issue_number = ?, github_issue_url = ? WHERE id = ? AND deleted_at IS NULL",
		[issueNumber || null, issueUrl || null, feedbackid],
		function (err) {
			if (err) {
				console.log("UPDATEFEEDBACKISSUE DB ERROR", err, feedbackid);
				callback("Could not update feedback GitHub issue.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.deleteFeedback = function deleteFeedback(feedbackid, userid, isAdmin, callback) {
	this.database.query(
		"UPDATE feedback_posts SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL AND (userid = ? OR ? = 1)",
		[new Date(), feedbackid, userid, isAdmin ? 1 : 0],
		function (err, result) {
			if (err) {
				console.log("DELETEFEEDBACK DB ERROR", err, feedbackid, userid);
				callback("Could not delete feedback, a database error occured.");
				return;
			}
			if (!result || !result.affectedRows) {
				callback("Feedback not found or you cannot delete it.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getImagePost = function getImagePost(postid, callback) {
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.posttype, p.created, p.edited_at, p.nsfw, p.search_indexable, " +
		"(SELECT COUNT(*) FROM imagepost_likes l WHERE l.postid = p.id) AS likeCount, " +
		"(SELECT COUNT(*) FROM imagepost_comments c WHERE c.postid = p.id AND c.deleted_at IS NULL) AS commentCount " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.id = ? AND p.posttype = 'story' AND p.deleted_at IS NULL",
		[postid],
		function (err, rows) {
			if (err) {
				console.log("GETIMAGEPOST DB ERROR", err, postid);
				callback("Could not load post.");
				return;
			}
			if (!rows || !rows[0]) {
				callback("Post not found!");
				return;
			}
			var post = rows[0];
			post.nsfw = !!post.nsfw;
			post.search_indexable = !!post.search_indexable;
			post.edited = !!post.edited_at;
			delete post.edited_at;
			callback(null, post);
		}
	);
};

PlayerDatabase.prototype.countPublicPosts = function countPublicPosts(callback) {
	this.database.query(
		"SELECT COUNT(*) AS count FROM imageposts WHERE posttype = 'story' AND deleted_at IS NULL AND nsfw = 0 AND search_indexable = 1 " +
		"AND ((image IS NOT NULL AND image <> '') OR (story IS NOT NULL AND story <> ''))",
		[],
		function (err, rows) {
			if (err) {
				console.log("COUNT PUBLIC POSTS DB ERROR", err);
				callback("Database error.");
				return;
			}
			callback(null, rows && rows[0] ? parseInt(rows[0].count, 10) || 0 : 0);
		}
	);
};

PlayerDatabase.prototype.getPublicPostsForSitemap = function getPublicPostsForSitemap(limit, offset, callback) {
	limit = parseInt(limit, 10);
	offset = parseInt(offset, 10);
	if (!isFinite(limit) || limit < 1) limit = 5000;
	if (limit > 5000) limit = 5000;
	if (!isFinite(offset) || offset < 0) offset = 0;
	this.database.query(
		"SELECT id, image, story, created FROM imageposts WHERE posttype = 'story' AND deleted_at IS NULL AND nsfw = 0 AND search_indexable = 1 " +
		"AND ((image IS NOT NULL AND image <> '') OR (story IS NOT NULL AND story <> '')) " +
		"ORDER BY id ASC LIMIT ? OFFSET ?",
		[limit, offset],
		function (err, rows) {
			if (err) {
				console.log("GET PUBLIC POSTS FOR SITEMAP DB ERROR", err);
				callback("Database error.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.setPostVisibility = function setPostVisibility(postid, nsfw, searchIndexable, callback) {
	this.database.query(
		"UPDATE imageposts SET nsfw = ?, search_indexable = ? WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL",
		[nsfw ? 1 : 0, searchIndexable ? 1 : 0, postid],
		function (err, result) {
			if (err) {
				console.log("SETPOSTVISIBILITY DB ERROR", err, postid);
				callback("Could not update post visibility.");
				return;
			}
			if (!result || !result.affectedRows) {
				callback("Post not found.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.trackAnalytics = function trackAnalytics(events, callback) {
	var rows = Analytics.aggregateEvents(events, new Date());
	if (!rows.length) {
		callback(null);
		return;
	}
	var values = [];
	for (var k = 0; k < rows.length; k++) {
		values.push([rows[k].day, rows[k].metric, rows[k].dimension, rows[k].count]);
	}
	this.database.query(
		"INSERT INTO analytics_daily (stat_date, metric, dimension, count) VALUES ? " +
		"ON DUPLICATE KEY UPDATE count = count + VALUES(count)",
		[values],
		function (err) {
			if (err) {
				console.log("TRACKANALYTICS DB ERROR", err);
				callback("Could not store analytics.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getAnalyticsSummary = function getAnalyticsSummary(days, callback) {
	days = Analytics.normalizeDays(days, 30);
	var since = Analytics.getSinceDay(days, new Date());
	this.database.query(
		"SELECT metric, dimension, SUM(count) AS count " +
		"FROM analytics_daily WHERE stat_date >= ? " +
		"GROUP BY metric, dimension ORDER BY metric ASC, count DESC LIMIT 500",
		[since],
		function (err, rows) {
			if (err) {
				console.log("GETANALYTICSSUMMARY DB ERROR", err);
				callback("Could not load analytics.");
				return;
			}
			rows = rows || [];
			var result = [];
			for (var k = 0; k < rows.length; k++) {
				result.push({
					metric: rows[k].metric,
					dimension: rows[k].dimension,
					count: Number(rows[k].count) || 0
				});
			}
			callback(null, result);
		}
	);
};

PlayerDatabase.prototype.getAnalyticsDaily = function getAnalyticsDaily(days, callback) {
	days = Analytics.normalizeDays(days, 30);
	var since = Analytics.getSinceDay(days, new Date());
	this.database.query(
		"SELECT DATE_FORMAT(stat_date, '%Y-%m-%d') AS day, metric, dimension, SUM(count) AS count " +
		"FROM analytics_daily WHERE stat_date >= ? " +
		"GROUP BY DATE_FORMAT(stat_date, '%Y-%m-%d'), metric, dimension " +
		"ORDER BY day ASC LIMIT 5000",
		[since],
		function (err, rows) {
			if (err) {
				console.log("GETANALYTICSDAILY DB ERROR", err);
				callback("Could not load daily analytics.");
				return;
			}
			rows = rows || [];
			var result = [];
			for (var k = 0; k < rows.length; k++) {
				result.push({
					day: rows[k].day ? String(rows[k].day).slice(0, 10) : "",
					metric: rows[k].metric,
					dimension: rows[k].dimension,
					count: Number(rows[k].count) || 0
				});
			}
			callback(null, result);
		}
	);
};

PlayerDatabase.prototype.getAnalyticsSiteStats = function getAnalyticsSiteStats(callback) {
	var now = Date.now();
	var monthAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
	this.database.query(
		"SELECT " +
		"(SELECT COUNT(*) FROM users) AS totalAccounts, " +
		"(SELECT COUNT(*) FROM users WHERE last_online IS NOT NULL AND last_online >= ?) AS activeAccounts30d, " +
		"(SELECT COUNT(*) FROM imageposts WHERE posttype = 'story' AND deleted_at IS NULL) AS publishedDrawings, " +
		"(SELECT COUNT(*) FROM imageposts WHERE posttype = 'story' AND deleted_at IS NULL AND created >= ?) AS newDrawings30d, " +
		"(SELECT COUNT(*) FROM teams) AS contestEntries, " +
		"(SELECT COUNT(*) FROM user_sessions) AS storedSessions, " +
		"(SELECT COUNT(*) FROM user_sessions WHERE expires_at > ?) AS activeSessions, " +
		"(SELECT COUNT(DISTINCT user_id) FROM user_sessions WHERE expires_at > ?) AS activeSessionAccounts, " +
		"(SELECT COUNT(*) FROM user_sessions WHERE last_seen_at >= ?) AS sessionsSeen30d, " +
		"(SELECT COUNT(DISTINCT user_id) FROM user_sessions WHERE last_seen_at >= ?) AS accountsSeen30d, " +
		"(SELECT COUNT(DISTINCT ip) FROM user_sessions WHERE expires_at > ? AND ip IS NOT NULL AND ip <> '') AS activeSessionIps",
		[monthAgo, monthAgo, now, now, now - 30 * 24 * 60 * 60 * 1000, now - 30 * 24 * 60 * 60 * 1000, now],
		function (err, rows) {
			if (err) {
				console.log("GETANALYTICSSITESTATS DB ERROR", err);
				callback("Could not load site statistics.");
				return;
			}
			var row = rows && rows[0] ? rows[0] : {};
			callback(null, {
				totalAccounts: Number(row.totalAccounts) || 0,
				activeAccounts30d: Number(row.activeAccounts30d) || 0,
				publishedDrawings: Number(row.publishedDrawings) || 0,
				newDrawings30d: Number(row.newDrawings30d) || 0,
				contestEntries: Number(row.contestEntries) || 0,
				storedSessions: Number(row.storedSessions) || 0,
				activeSessions: Number(row.activeSessions) || 0,
				activeSessionAccounts: Number(row.activeSessionAccounts) || 0,
				sessionsSeen30d: Number(row.sessionsSeen30d) || 0,
				accountsSeen30d: Number(row.accountsSeen30d) || 0,
				activeSessionIps: Number(row.activeSessionIps) || 0
			});
		}
	);
};

PlayerDatabase.prototype.getActiveSessionsWithIps = function getActiveSessionsWithIps(now, callback) {
	if (typeof now === "function") {
		callback = now;
		now = Date.now();
	}
	now = Number(now);
	if (!isFinite(now)) now = Date.now();
	this.database.query(
		"SELECT us.user_id, us.ip, us.user_agent, us.created_at, us.last_seen_at, us.expires_at, " +
		"us.remember_me, u.last_username " +
		"FROM user_sessions us LEFT JOIN users u ON u.id = us.user_id " +
		"WHERE us.expires_at > ? ORDER BY us.last_seen_at DESC LIMIT 500",
		[now],
		function (err, rows) {
			if (err) {
				console.log("GETACTIVESESSIONSWITHIPS DB ERROR", err);
				callback("Could not load active session details.");
				return;
			}
			rows = rows || [];
			var result = [];
			for (var k = 0; k < rows.length; k++) {
				var row = rows[k];
				result.push({
					userId: Number(row.user_id) || 0,
					username: typeof row.last_username === "string" ? row.last_username.slice(0, 64) : "",
					ip: typeof row.ip === "string" ? row.ip.slice(0, 64) : "",
					userAgent: typeof row.user_agent === "string" ? row.user_agent.slice(0, 200) : "",
					createdAt: Number(row.created_at) || 0,
					lastSeenAt: Number(row.last_seen_at) || 0,
					expiresAt: Number(row.expires_at) || 0,
					rememberMe: !!Number(row.remember_me)
				});
			}
			callback(null, result);
		}
	);
};

PlayerDatabase.prototype.reportPost = function reportPost(postid, userid, reason, callback) {
	var self = this;
	this.database.query("SELECT userid FROM imageposts WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL", [postid], function (err, rows) {
		if (err) {
			console.log("REPORTPOST LOOKUP DB ERROR", err, postid);
			callback("Could not report post.");
			return;
		}
		if (!rows || !rows[0]) {
			callback("Post not found.");
			return;
		}
		if (rows[0].userid == userid) {
			callback("You cannot report your own post.");
			return;
		}

		var cleanReason = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 255) : "";
		self.database.query("INSERT INTO imagepost_reports (postid, userid, reason, created) VALUES (?, ?, ?, ?)", [postid, userid, cleanReason, new Date()], function (insertErr) {
			if (insertErr) {
				if (insertErr.code === "ER_DUP_ENTRY") {
					callback("You already reported this post.");
					return;
				}
				console.log("REPORTPOST INSERT DB ERROR", insertErr, postid, userid);
				callback("Could not report post.");
				return;
			}

			self.database.query("SELECT COUNT(*) AS count FROM imagepost_reports WHERE postid = ?", [postid], function (countErr, countRows) {
				if (countErr) {
					console.log("REPORTPOST COUNT DB ERROR", countErr, postid);
					callback("Could not report post.");
					return;
				}
				var reportCount = countRows && countRows[0] ? Number(countRows[0].count) || 0 : 0;
				if (reportCount < REPORT_UNLIST_THRESHOLD) {
					callback(null);
					return;
				}
				self.database.query("UPDATE imageposts SET search_indexable = 0 WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL", [postid], function (updateErr) {
					if (updateErr) {
						console.log("REPORTPOST UPDATE DB ERROR", updateErr, postid);
						callback("Could not update post visibility.");
						return;
					}
					callback(null);
				});
			});
		});
	});
};

PlayerDatabase.prototype.listPostReports = function listPostReports(callback) {
	this.database.query(
		"SELECT r.id AS reportId, r.postid, r.userid AS reporterId, r.reason, r.created AS reportCreated, " +
		"r.resolved_at AS reportResolvedAt, r.resolved_by AS reportResolvedBy, " +
		"reporter.last_username AS reporterName, resolver.last_username AS resolverName, " +
		"p.userid AS postUserid, p.image, p.story, p.created AS postCreated, " +
		"p.nsfw, p.search_indexable, author.last_username AS postUsername " +
		"FROM imagepost_reports r " +
		"JOIN imageposts p ON p.id = r.postid " +
		"JOIN users author ON author.id = p.userid " +
		"JOIN users reporter ON reporter.id = r.userid " +
		"LEFT JOIN users resolver ON resolver.id = r.resolved_by " +
		"WHERE p.deleted_at IS NULL AND p.posttype = 'story' " +
		"AND EXISTS (SELECT 1 FROM imagepost_reports open_report WHERE open_report.postid = r.postid AND open_report.resolved_at IS NULL) " +
		"ORDER BY (r.resolved_at IS NOT NULL), r.created DESC, r.id DESC LIMIT 500",
		[],
		function (err, rows) {
			if (err) {
				console.log("LISTPOSTREPORTS DB ERROR", err);
				callback("Could not load reports.");
				return;
			}
			rows = rows || [];
			var posts = [];
			var byPost = {};
			for (var k = 0; k < rows.length; k++) {
				var row = rows[k];
				var postid = String(row.postid);
				var group = byPost[postid];
				var isResolved = !!row.reportResolvedAt;
				if (!group) {
					if (isResolved) continue;
					group = {
						postid: Number(row.postid),
						userid: Number(row.postUserid),
						username: row.postUsername || "",
						image: row.image || null,
						story: row.story || "",
						created: row.postCreated,
						nsfw: !!row.nsfw,
						search_indexable: !!row.search_indexable,
						reportCount: 0,
						reports: [],
						resolvedReports: []
					};
					byPost[postid] = group;
					posts.push(group);
				}
				var report = {
					id: Number(row.reportId),
					userid: Number(row.reporterId),
					username: row.reporterName || ("User " + row.reporterId),
					reason: row.reason || "",
					created: row.reportCreated
				};
				if (isResolved) {
					report.resolvedAt = row.reportResolvedAt;
					report.resolvedBy = row.reportResolvedBy == null ? null : Number(row.reportResolvedBy);
					report.resolvedByName = row.resolverName || (report.resolvedBy ? "User " + report.resolvedBy : "");
					group.resolvedReports.push(report);
				} else {
					group.reportCount++;
					group.reports.push(report);
				}
			}
			callback(null, posts);
		}
	);
};

PlayerDatabase.prototype.moderatePost = function moderatePost(postid, action, adminId, callback) {
	var self = this;
	var now = new Date();
	var sql;
	var args;
	if (action === "approve") {
		sql = "UPDATE imageposts SET nsfw = 0, search_indexable = 1 WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL";
		args = [postid];
	} else if (action === "nsfw") {
		sql = "UPDATE imageposts SET nsfw = 1, search_indexable = 0 WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL";
		args = [postid];
	} else if (action === "hide") {
		sql = "UPDATE imageposts SET search_indexable = 0 WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL";
		args = [postid];
	} else if (action === "delete") {
		sql = "UPDATE imageposts SET deleted_at = ?, search_indexable = 0 WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL";
		args = [now, postid];
	} else {
		callback("Unknown moderation action.");
		return;
	}

	self.database.query(sql, args, function (err, result) {
		if (err) {
			console.log("MODERATEPOST DB ERROR", err, postid, action);
			callback("Could not moderate post.");
			return;
		}
		if (!result || !result.affectedRows) {
			callback("Post not found.");
			return;
		}
		self.database.query(
			"UPDATE imagepost_reports SET resolved_at = ?, resolved_by = ? WHERE postid = ? AND resolved_at IS NULL",
			[now, adminId, postid],
			function (resolveErr) {
				if (resolveErr) {
					console.log("MODERATEPOST RESOLVE DB ERROR", resolveErr, postid);
					callback("Post updated but reports could not be closed.");
					return;
				}
				callback(null);
			}
		);
	});
};

PlayerDatabase.prototype.editPost = function editPost(postid, userid, story, callback) {
	this.database.query("SELECT story, image FROM imageposts WHERE id = ? AND userid = ? AND posttype = 'story' AND deleted_at IS NULL", [postid, userid], function (err, rows) {
		if (err) {
			console.log("EDITPOST LOOKUP DB ERROR", err, postid, userid);
			callback("Could not edit post, a database error occured.");
			return;
		}

		if (!rows || !rows[0]) {
			callback("Post not found.");
			return;
		}

		if (!story && !rows[0].image) {
			callback("Post text cannot be empty.");
			return;
		}

		if (rows[0].story == story) {
			callback(null);
			return;
		}

		this.database.query("INSERT INTO imagepost_revisions (postid, story, edited_by, archived_at) VALUES (?, ?, ?, ?); UPDATE imageposts SET story = ?, edited_at = ? WHERE id = ? AND userid = ? AND deleted_at IS NULL;", [postid, rows[0].story, userid, new Date(), story, new Date(), postid, userid], function (err) {
			if (err) {
				console.log("EDITPOST DB ERROR", err, postid, userid);
				callback("Could not edit post, a database error occured.");
				return;
			}

			callback(null);
		});
	}.bind(this));
};

PlayerDatabase.prototype.deletePost = function deletePost(postid, userid, callback) {
	this.database.query("UPDATE imageposts SET deleted_at = ? WHERE id = ? AND userid = ? AND posttype = 'story' AND deleted_at IS NULL", [new Date(), postid, userid], function (err, result) {
		if (err) {
			console.log("DELETEPOST DB ERROR", err, postid, userid);
			callback("Could not delete post, a database error occured.");
			return;
		}

		if (!result || !result.affectedRows) {
			callback("Post not found.");
			return;
		}

		callback(null);
	});
};

PlayerDatabase.prototype.getPostComments = function getPostComments(postid, viewerId, limit, offset, callback) {
	limit = parseInt(limit, 10);
	if (isNaN(limit) || limit < 1) limit = 20;
	if (limit > 50) limit = 50;
	offset = parseInt(offset, 10);
	if (isNaN(offset) || offset < 0) offset = 0;
	if (offset > 10000) offset = 10000;

	this.database.query("SELECT id FROM imageposts WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL", [postid], function (err, rows) {
		if (err) {
			console.log("GETPOSTCOMMENTS POST DB ERROR", err, postid);
			callback("Could not load comments, a database error occured.");
			return;
		}

		if (!rows || !rows[0]) {
			callback("Post not found.");
			return;
		}

		var queryArgs = [viewerId || 0, postid];
		var visibility = "";
		if (viewerId) {
			visibility = " AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = c.userid) OR (ub.blockerid = c.userid AND ub.blockedid = ?))" +
				" AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.blockerid = ? AND um.blockedid = c.userid)";
			queryArgs.push(viewerId, viewerId, viewerId);
		}

		var query = "SELECT c.id, c.postid, c.parentid, c.userid, c.story, c.created, c.edited_at, u.last_username, pu.last_username AS parent_username, " +
			"(SELECT COUNT(*) FROM imagepost_comment_likes cl WHERE cl.commentid = c.id) AS likeCount, " +
			"EXISTS(SELECT 1 FROM imagepost_comment_likes cl WHERE cl.commentid = c.id AND cl.userid = ?) AS liked " +
			"FROM imagepost_comments c JOIN users u ON c.userid = u.id " +
			"LEFT JOIN imagepost_comments pc ON pc.id = c.parentid LEFT JOIN users pu ON pu.id = pc.userid " +
			"WHERE c.postid = ? AND c.deleted_at IS NULL" + visibility +
			" ORDER BY c.created DESC, c.id DESC LIMIT " + (limit + 1) + " OFFSET " + offset;

		this.database.query(query, queryArgs, function (err, rows) {
			if (err) {
				console.log("GETPOSTCOMMENTS DB ERROR", err, postid);
				callback("Could not load comments, a database error occured.");
				return;
			}

			rows = rows || [];
			var hasMore = rows.length > limit;
			if (hasMore) rows = rows.slice(0, limit);

			for (var k = 0; k < rows.length; k++) {
				rows[k].liked = !!rows[k].liked;
				rows[k].likeCount = Number(rows[k].likeCount) || 0;
				rows[k].parentid = rows[k].parentid || null;
				rows[k].parent_username = rows[k].parent_username || null;
				rows[k].edited = !!rows[k].edited_at;
				rows[k].isOwner = !!viewerId && rows[k].userid == viewerId;
				delete rows[k].edited_at;
			}

			callback(null, { comments: rows, hasMore: hasMore });
		});
	}.bind(this));
};

PlayerDatabase.prototype.resolveMentionedUsers = function resolveMentionedUsers(text, actorId, callback) {
	var names = extractMentionNames(text);
	if (!names.length) {
		callback(null, []);
		return;
	}
	var placeholders = names.map(function () { return "?"; }).join(",");
	this.database.query(
		"SELECT id, last_username FROM users WHERE LOWER(last_username) IN (" + placeholders + ") AND id <> ? " +
		"AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = users.id) OR (ub.blockerid = users.id AND ub.blockedid = ?))",
		names.concat([actorId, actorId, actorId]),
		function (err, rows) {
			if (err) {
				console.log("RESOLVE MENTIONS DB ERROR", err, actorId);
				callback(null, []);
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.createCommentNotifications = function createCommentNotifications(postid, commentId, actorId, story, ownerId, parentId, parentAuthorId, callback) {
	var self = this;
	var targets = [];
	var seen = Object.create(null);
	function addTarget (uid, type) {
		if (!uid || Number(uid) === Number(actorId) || seen[String(uid)]) return;
		seen[String(uid)] = true;
		targets.push({
			userid: uid,
			actorid: actorId,
			type: type,
			postid: postid,
			commentid: commentId,
			preview: story
		});
	}
	if (parentId && parentAuthorId) addTarget(parentAuthorId, "comment_reply");
	addTarget(ownerId, "post_comment");
	self.resolveMentionedUsers(story, actorId, function (mentionErr, mentioned) {
		if (!mentionErr && mentioned) {
			for (var k = 0; k < mentioned.length; k++) addTarget(mentioned[k].id, "comment_mention");
		}
		if (!targets.length) {
			callback();
			return;
		}
		insertNotificationRows(self.database, targets, function () {
			callback();
		});
	});
};

PlayerDatabase.prototype.addComment = function addComment(postid, userid, story, parentid, callback) {
	if (typeof parentid === "function") {
		callback = parentid;
		parentid = null;
	}
	parentid = parseInt(parentid, 10);
	if (isNaN(parentid) || parentid < 1) parentid = null;
	var self = this;

	this.database.query(
		"SELECT p.userid AS ownerid, COALESCE(pr.allow_comments, 'everyone') AS allowComments, " +
		"EXISTS(SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = p.userid) OR (ub.blockerid = p.userid AND ub.blockedid = ?)) AS blocked, " +
		"EXISTS(SELECT 1 FROM friendlist f WHERE (f.from_id = ? AND f.to_id = p.userid) OR (f.from_id = p.userid AND f.to_id = ?)) AS isFriend " +
		"FROM imageposts p LEFT JOIN user_privacy pr ON pr.userid = p.userid " +
		"WHERE p.id = ? AND p.posttype = 'story' AND p.deleted_at IS NULL",
		[userid, userid, userid, userid, postid],
		function (err, rows) {
			if (err) {
				console.log("ADDCOMMENT POST DB ERROR", err, postid, userid);
				callback("Could not add comment, a database error occured.");
				return;
			}

			if (!rows || !rows[0]) {
				callback("Post not found.");
				return;
			}

			var post = rows[0];
			var ownerId = Number(post.ownerid);
			if (ownerId !== Number(userid)) {
				if (sqlBit(post.blocked)) {
					callback("You cannot comment on this post.");
					return;
				}
				var allow = String(post.allowComments || "everyone");
				if (allow === "nobody") {
					callback("This user is not accepting comments.");
					return;
				}
				if (allow === "friends" && !sqlBit(post.isFriend)) {
					callback("You can only comment if you are friends with this user.");
					return;
				}
			}

			function insert (parentAuthorId, resolvedParentId) {
				var createdAt = new Date();
				self.database.query(
					"INSERT INTO imagepost_comments (postid, userid, parentid, story, created) VALUES (?, ?, ?, ?, ?)",
					[postid, userid, resolvedParentId, story, createdAt],
					function (err, result) {
						if (err) {
							console.log("ADDCOMMENT DB ERROR", err, postid, userid);
							callback("Could not add comment, a database error occured.");
							return;
						}

						var commentId = result.insertId;
						self.getName(userid, function (nameErr, username) {
							if (nameErr) {
								callback("Could not add comment, a database error occured.");
								return;
							}

							self.createCommentNotifications(postid, commentId, userid, story, ownerId, resolvedParentId, parentAuthorId, function () {
								callback(null, {
									id: commentId,
									postid: postid,
									parentid: resolvedParentId,
									userid: userid,
									last_username: username,
									parent_username: null,
									story: story,
									created: createdAt,
									edited: false,
									isOwner: true,
									likeCount: 0,
									liked: false
								});
							});
						});
					}
				);
			}

			if (!parentid) {
				insert(null, null);
				return;
			}

			self.database.query(
				"SELECT id, userid FROM imagepost_comments WHERE id = ? AND postid = ? AND deleted_at IS NULL",
				[parentid, postid],
				function (err, parentRows) {
					if (err) {
						console.log("ADDCOMMENT PARENT DB ERROR", err, parentid, postid);
						callback("Could not add comment, a database error occured.");
						return;
					}
					if (!parentRows || !parentRows[0]) {
						callback("Parent comment not found.");
						return;
					}
					insert(Number(parentRows[0].userid), Number(parentRows[0].id));
				}
			);
		}
	);
};

PlayerDatabase.prototype.editComment = function editComment(commentid, userid, story, callback) {
	this.database.query("SELECT c.story FROM imagepost_comments c JOIN imageposts p ON c.postid = p.id WHERE c.id = ? AND c.userid = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL", [commentid, userid], function (err, rows) {
		if (err) {
			console.log("EDITCOMMENT LOOKUP DB ERROR", err, commentid, userid);
			callback("Could not edit comment, a database error occured.");
			return;
		}

		if (!rows || !rows[0]) {
			callback("Comment not found.");
			return;
		}

		if (rows[0].story == story) {
			callback(null);
			return;
		}

		this.database.query("INSERT INTO imagepost_comment_revisions (commentid, story, edited_by, archived_at) VALUES (?, ?, ?, ?); UPDATE imagepost_comments SET story = ?, edited_at = ? WHERE id = ? AND userid = ? AND deleted_at IS NULL;", [commentid, rows[0].story, userid, new Date(), story, new Date(), commentid, userid], function (err) {
			if (err) {
				console.log("EDITCOMMENT DB ERROR", err, commentid, userid);
				callback("Could not edit comment, a database error occured.");
				return;
			}

			callback(null);
		});
	}.bind(this));
};

PlayerDatabase.prototype.deleteComment = function deleteComment(commentid, userid, callback) {
	var self = this;
	this.database.query("UPDATE imagepost_comments c JOIN imageposts p ON c.postid = p.id SET c.deleted_at = ? WHERE c.id = ? AND c.userid = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL", [new Date(), commentid, userid], function (err, result) {
		if (err) {
			console.log("DELETECOMMENT DB ERROR", err, commentid, userid);
			callback("Could not delete comment, a database error occured.");
			return;
		}

		if (!result || !result.affectedRows) {
			callback("Comment not found.");
			return;
		}

		self.database.query(
			"DELETE FROM social_notifications WHERE commentid = ? AND type IN ('post_comment', 'comment_reply', 'comment_mention', 'comment_like')",
			[commentid],
			function (notifyErr) {
				if (notifyErr) console.log("DELETECOMMENT NOTIFICATIONS DB ERROR", notifyErr, commentid);
				callback(null);
			}
		);
	});
};

PlayerDatabase.prototype.togglePostLike = function togglePostLike(postid, userid, callback) {
	var self = this;
	this.database.query("SELECT id, userid FROM imageposts WHERE id = ? AND posttype = 'story' AND deleted_at IS NULL", [postid], function (err, rows) {
		if (err) {
			console.log("TOGGLEPOSTLIKE POST DB ERROR", err, postid, userid);
			callback("Could not update like, a database error occured.");
			return;
		}

		if (!rows || !rows[0]) {
			callback("Post not found.");
			return;
		}

		var ownerId = Number(rows[0].userid) || 0;
		self.database.query("SELECT 1 FROM imagepost_likes WHERE postid = ? AND userid = ?", [postid, userid], function (err, rows) {
			if (err) {
				console.log("TOGGLEPOSTLIKE LOOKUP DB ERROR", err, postid, userid);
				callback("Could not update like, a database error occured.");
				return;
			}

			var liked = !(rows && rows.length);
			var query = liked ? "INSERT INTO imagepost_likes (postid, userid, created) VALUES (?, ?, ?)" : "DELETE FROM imagepost_likes WHERE postid = ? AND userid = ?";
			var args = liked ? [postid, userid, new Date()] : [postid, userid];

			self.database.query(query, args, function (err) {
				if (err) {
					console.log("TOGGLEPOSTLIKE DB ERROR", err, postid, userid);
					callback("Could not update like, a database error occured.");
					return;
				}

				function countLikes () {
					self.database.query("SELECT COUNT(*) AS likeCount FROM imagepost_likes WHERE postid = ?", [postid], function (err, rows) {
						if (err) {
							console.log("TOGGLEPOSTLIKE COUNT DB ERROR", err, postid);
							callback("Could not update like, a database error occured.");
							return;
						}

						callback(null, { liked: liked, likeCount: rows[0].likeCount });
					});
				}

				if (!ownerId || ownerId === Number(userid)) {
					countLikes();
					return;
				}

				if (liked) {
					self.database.query(
						"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'post_like' AND postid = ?",
						[ownerId, userid, postid],
						function (notifyErr) {
							if (notifyErr) console.log("TOGGLEPOSTLIKE NOTIFICATION DELETE ERROR", notifyErr, postid);
							insertNotificationRows(self.database, [{
								userid: ownerId,
								actorid: userid,
								type: "post_like",
								postid: postid,
								commentid: null,
								preview: ""
							}], function () {
								countLikes();
							});
						}
					);
					return;
				}

				self.database.query(
					"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'post_like' AND postid = ?",
					[ownerId, userid, postid],
					function (notifyErr) {
						if (notifyErr) console.log("TOGGLEPOSTLIKE NOTIFICATION DELETE ERROR", notifyErr, postid);
						countLikes();
					}
				);
			});
		});
	});
};

PlayerDatabase.prototype.toggleCommentLike = function toggleCommentLike(commentid, userid, callback) {
	var self = this;
	this.database.query(
		"SELECT c.id, c.userid, c.postid FROM imagepost_comments c JOIN imageposts p ON p.id = c.postid " +
		"WHERE c.id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL AND p.posttype = 'story'",
		[commentid],
		function (err, rows) {
			if (err) {
				console.log("TOGGLECOMMENTLIKE LOOKUP DB ERROR", err, commentid, userid);
				callback("Could not update comment like, a database error occured.");
				return;
			}
			if (!rows || !rows[0]) {
				callback("Comment not found.");
				return;
			}

			var comment = rows[0];
			var ownerId = Number(comment.userid) || 0;

			self.database.query(
				"SELECT 1 FROM user_blocks WHERE (blockerid = ? AND blockedid = ?) OR (blockerid = ? AND blockedid = ?) LIMIT 1",
				[userid, ownerId, ownerId, userid],
				function (err, blockRows) {
					if (err) {
						console.log("TOGGLECOMMENTLIKE BLOCK DB ERROR", err, commentid, userid);
						callback("Could not update comment like, a database error occured.");
						return;
					}
					if (blockRows && blockRows.length) {
						callback("You cannot like this comment.");
						return;
					}

					self.database.query("SELECT 1 FROM imagepost_comment_likes WHERE commentid = ? AND userid = ?", [commentid, userid], function (err, likeRows) {
						if (err) {
							console.log("TOGGLECOMMENTLIKE LIKE LOOKUP DB ERROR", err, commentid, userid);
							callback("Could not update comment like, a database error occured.");
							return;
						}

						var liked = !(likeRows && likeRows.length);
						var query = liked ? "INSERT INTO imagepost_comment_likes (commentid, userid, created) VALUES (?, ?, ?)" : "DELETE FROM imagepost_comment_likes WHERE commentid = ? AND userid = ?";
						var args = liked ? [commentid, userid, new Date()] : [commentid, userid];

						self.database.query(query, args, function (err) {
							if (err) {
								console.log("TOGGLECOMMENTLIKE DB ERROR", err, commentid, userid);
								callback("Could not update comment like, a database error occured.");
								return;
							}

							function countLikes () {
								self.database.query("SELECT COUNT(*) AS likeCount FROM imagepost_comment_likes WHERE commentid = ?", [commentid], function (err, countRows) {
									if (err) {
										console.log("TOGGLECOMMENTLIKE COUNT DB ERROR", err, commentid);
										callback("Could not update comment like, a database error occured.");
										return;
									}
									callback(null, { liked: liked, likeCount: countRows[0].likeCount });
								});
							}

							if (!ownerId || ownerId === Number(userid)) {
								countLikes();
								return;
							}

							if (liked) {
								self.database.query(
									"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'comment_like' AND commentid = ?",
									[ownerId, userid, commentid],
									function (notifyErr) {
										if (notifyErr) console.log("TOGGLECOMMENTLIKE NOTIFICATION DELETE ERROR", notifyErr, commentid);
										insertNotificationRows(self.database, [{
											userid: ownerId,
											actorid: userid,
											type: "comment_like",
											postid: comment.postid,
											commentid: commentid,
											preview: ""
										}], function () {
											countLikes();
										});
									}
								);
								return;
							}

							self.database.query(
								"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'comment_like' AND commentid = ?",
								[ownerId, userid, commentid],
								function (notifyErr) {
									if (notifyErr) console.log("TOGGLECOMMENTLIKE NOTIFICATION DELETE ERROR", notifyErr, commentid);
									countLikes();
								}
							);
						});
					});
				}
			);
		}
	);
};

PlayerDatabase.prototype.addFriend = function addFriend(userid, friendid, callback) {
	if (userid == friendid) {
		callback("You cannot add yourself as a friend.");
		return;
	}

	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("ADDFRIEND CONNECTION DB ERROR", err, userid, friendid);
			callback("Could not send friend request, a database error occured.");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		function commit(result) {
			connection.commit(function (err) {
				if (err) {
					console.log("ADDFRIEND COMMIT DB ERROR", err, userid, friendid);
					rollback("Could not send friend request, a database error occured.");
					return;
				}

				connection.release();
				callback(null, result);
			});
		}

		function clearPendingRequestNotification(callback) {
			connection.query(
				"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'friend_request'",
				[userid, friendid],
				function (notifyErr) {
					if (notifyErr) console.log("ADDFRIEND NOTIFICATION DELETE ERROR", notifyErr, userid, friendid);
					callback();
				}
			);
		}

		connection.beginTransaction(function (err) {
			if (err) {
				console.log("ADDFRIEND TRANSACTION DB ERROR", err, userid, friendid);
				connection.release();
				callback("Could not send friend request, a database error occured.");
				return;
			}

			connection.query("SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE", [userid, friendid], function (err, userRows) {
				if (err) {
					console.log("ADDFRIEND USER DB ERROR", err, userid, friendid);
					rollback("Could not send friend request, a database error occured.");
					return;
				}

				if (!userRows || userRows.length < 2) {
					rollback("User not found.");
					return;
				}

				connection.query(
					"SELECT 1 FROM user_blocks WHERE (blockerid = ? AND blockedid = ?) OR (blockerid = ? AND blockedid = ?) LIMIT 1",
					[userid, friendid, friendid, userid],
					function (err, blockRows) {
						if (err) {
							console.log("ADDFRIEND BLOCK DB ERROR", err, userid, friendid);
							rollback("Could not send friend request, a database error occured.");
							return;
						}
						if (blockRows && blockRows.length) {
							rollback("You cannot send a friend request to this user.");
							return;
						}

						getFriendRelationship(connection, userid, friendid, function (err, relationship) {
							if (err) {
								console.log("ADDFRIEND RELATIONSHIP DB ERROR", err, userid, friendid);
								rollback("Could not send friend request, a database error occured.");
								return;
							}

							if (relationship.isFriend) {
								rollback("You are already friends with this user.");
								return;
							}

							if (relationship.incomingRequest) {
								connection.query("DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", [userid, friendid, friendid, userid], function (err) {
									if (err) {
										console.log("ADDFRIEND CROSSING DELETE DB ERROR", err, userid, friendid);
										rollback("Could not send friend request, a database error occured.");
										return;
									}

									var now = new Date();
									connection.query("INSERT IGNORE INTO friendlist (from_id, to_id, friendtime) VALUES (?, ?, ?), (?, ?, ?)", [userid, friendid, now, friendid, userid, now], function (err) {
										if (err) {
											console.log("ADDFRIEND CROSSING INSERT DB ERROR", err, userid, friendid);
											rollback("Could not send friend request, a database error occured.");
											return;
										}

										clearPendingRequestNotification(function () {
											insertNotificationRows(connection, [{
												userid: friendid,
												actorid: userid,
												type: "friend_accept",
												preview: ""
											}], function () {
												commit({ status: "friends" });
											});
										});
									});
								});
								return;
							}

							if (relationship.outgoingRequest) {
								rollback("Friend request already sent.");
								return;
							}

							connection.query("INSERT INTO friend_requests (from_id, to_id, created) VALUES (?, ?, ?)", [userid, friendid, new Date()], function (err) {
								if (err) {
									console.log("ADDFRIEND INSERT DB ERROR", err, userid, friendid);
									rollback("Could not send friend request, a database error occured.");
									return;
								}

								insertNotificationRows(connection, [{
									userid: friendid,
									actorid: userid,
									type: "friend_request",
									preview: ""
								}], function () {
									commit({ status: "requested" });
								});
							});
						});
					}
				);
			});
		});
	});
};

PlayerDatabase.prototype.acceptFriendRequest = function acceptFriendRequest(userid, friendid, callback) {
	if (userid == friendid) {
		callback("Friend request not found.");
		return;
	}

	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("ACCEPTFRIEND CONNECTION DB ERROR", err, userid, friendid);
			callback("Could not accept friend request, a database error occured.");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		function finishAccept() {
			connection.query(
				"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'friend_request'",
				[userid, friendid],
				function (notifyErr) {
					if (notifyErr) console.log("ACCEPTFRIEND NOTIFICATION DELETE ERROR", notifyErr, userid, friendid);
					insertNotificationRows(connection, [{
						userid: friendid,
						actorid: userid,
						type: "friend_accept",
						preview: ""
					}], function () {
						connection.commit(function (err) {
							if (err) {
								console.log("ACCEPTFRIEND COMMIT DB ERROR", err, userid, friendid);
								rollback("Could not accept friend request, a database error occured.");
								return;
							}

							connection.release();
							callback(null, { status: "friends" });
						});
					});
				}
			);
		}

		connection.beginTransaction(function (err) {
			if (err) {
				console.log("ACCEPTFRIEND TRANSACTION DB ERROR", err, userid, friendid);
				connection.release();
				callback("Could not accept friend request, a database error occured.");
				return;
			}

			connection.query("SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE", [userid, friendid], function (err, userRows) {
				if (err) {
					console.log("ACCEPTFRIEND USER DB ERROR", err, userid, friendid);
					rollback("Could not accept friend request, a database error occured.");
					return;
				}

				if (!userRows || userRows.length < 2) {
					rollback("Friend request not found.");
					return;
				}

				getFriendRelationship(connection, userid, friendid, function (err, relationship) {
					if (err) {
						console.log("ACCEPTFRIEND RELATIONSHIP DB ERROR", err, userid, friendid);
						rollback("Could not accept friend request, a database error occured.");
						return;
					}

					if (!relationship.incomingRequest && !relationship.isFriend) {
						rollback("Friend request not found.");
						return;
					}

					connection.query("DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", [userid, friendid, friendid, userid], function (err) {
						if (err) {
							console.log("ACCEPTFRIEND DELETE REQUEST DB ERROR", err, userid, friendid);
							rollback("Could not accept friend request, a database error occured.");
							return;
						}

						if (relationship.isFriend) {
							finishAccept();
							return;
						}

						var now = new Date();
						connection.query("INSERT IGNORE INTO friendlist (from_id, to_id, friendtime) VALUES (?, ?, ?), (?, ?, ?)", [userid, friendid, now, friendid, userid, now], function (err) {
							if (err) {
								console.log("ACCEPTFRIEND INSERT FRIEND DB ERROR", err, userid, friendid);
								rollback("Could not accept friend request, a database error occured.");
								return;
							}

							finishAccept();
						});
					});
				});
			});
		});
	});
};

PlayerDatabase.prototype.declineFriendRequest = function declineFriendRequest(userid, friendid, callback) {
	var self = this;
	this.database.query("DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?", [friendid, userid], function (err) {
		if (err) {
			console.log("DECLINEFRIEND DB ERROR", err, userid, friendid);
			callback("Could not decline friend request, a database error occured.");
			return;
		}

		self.database.query(
			"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'friend_request'",
			[userid, friendid],
			function (notifyErr) {
				if (notifyErr) console.log("DECLINEFRIEND NOTIFICATION DELETE ERROR", notifyErr, userid, friendid);
				callback(null, { status: "none" });
			}
		);
	});
};

PlayerDatabase.prototype.cancelFriendRequest = function cancelFriendRequest(userid, friendid, callback) {
	var self = this;
	this.database.query("DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?", [userid, friendid], function (err) {
		if (err) {
			console.log("CANCELFRIEND DB ERROR", err, userid, friendid);
			callback("Could not cancel friend request, a database error occured.");
			return;
		}

		self.database.query(
			"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'friend_request'",
			[friendid, userid],
			function (notifyErr) {
				if (notifyErr) console.log("CANCELFRIEND NOTIFICATION DELETE ERROR", notifyErr, userid, friendid);
				callback(null, { status: "none" });
			}
		);
	});
};

PlayerDatabase.prototype.removeFriend = function removeFriend(userid, friendid, callback) {
	this.database.query("DELETE FROM friendlist WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?); DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?);", [userid, friendid, friendid, userid, userid, friendid, friendid, userid], function (err) {
		if (err) {
			console.log("REMOVEFRIEND DB ERROR", err, userid, friendid);
			callback("Could not remove friend, a database error occured.");
			return;
		}

		callback(null, { status: "none" });
	});
};

PlayerDatabase.prototype.getFriendRequests = function getFriendRequests(userid, callback) {
	var incomingQuery = "SELECT u.id, u.last_username, r.created FROM friend_requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = ? ORDER BY r.created DESC, u.id ASC";
	var outgoingQuery = "SELECT u.id, u.last_username, r.created FROM friend_requests r JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.created DESC, u.id ASC";

	this.database.query(incomingQuery, [userid], function (err, incoming) {
		if (err) {
			console.log("GETFRIENDREQUESTS INCOMING DB ERROR", err, userid);
			callback("Could not load friend requests, a database error occured.");
			return;
		}

		this.database.query(outgoingQuery, [userid], function (err, outgoing) {
			if (err) {
				console.log("GETFRIENDREQUESTS OUTGOING DB ERROR", err, userid);
				callback("Could not load friend requests, a database error occured.");
				return;
			}

			callback(null, {
				incoming: incoming || [],
				outgoing: outgoing || []
			});
		});
	}.bind(this));
};

PlayerDatabase.prototype.forgot = function forgot(email, ip, code, callback) {
	var codeHash = hashResetCode(code);
	this.database.query(
		"INSERT INTO forgotkeys (email, ip, code, created, active) SELECT email, ?, ?, ?, 1 FROM users WHERE email = ? LIMIT 1",
		[ip, codeHash, new Date(), email],
		function (err, result) {
			if (err) console.log("Forgot DB error:", err);
			callback(err ? "Database error" : null, !!(result && result.affectedRows));
		}
	);
};

/*
	Takes an unencrypted password and a forgotkey code and puts the hash as pass
	for the user with the given code

	Callback(err, id, email)
*/
PlayerDatabase.prototype.reset = function reset(code, pass, callback) {
	var self = this;
	hashPassword(pass, function (hashErr, newPasswordHash) {
		if (hashErr) {
			callback("Reset database error #1");
			return;
		}
		self.database.getConnection(function (err, connection) {
			if (err) {
				console.log("[RESET] CONNECTION DB ERROR:", err);
				callback("Reset database error #1");
				return;
			}

			function rollback(message) {
				connection.rollback(function () {
					connection.release();
					callback(message);
				});
			}

			var hashedCode = hashResetCode(code);
			var legacyCode = /^[a-z0-9]{16}$/.test(String(code)) ? String(code) : "";

			connection.beginTransaction(function (err) {
				if (err) {
					connection.release();
					console.log("[RESET] TRANSACTION DB ERROR:", err);
					callback("Reset database error #1");
					return;
				}

				connection.query("SELECT users.id, users.email, forgotkeys.code AS forgot_code FROM users JOIN forgotkeys ON users.email = forgotkeys.email WHERE (forgotkeys.code = ? OR forgotkeys.code = ?) AND forgotkeys.active = 1 AND forgotkeys.created > ? - INTERVAL 1 HOUR FOR UPDATE", [hashedCode, legacyCode, new Date()], function (err, rows) {
					if (err) {
						console.log("[RESET] DB ERROR 1:", err);
						rollback("Reset database error #1");
						return;
					}

					if (!rows || rows.length < 1) {
						rollback("Code does not exist or has already been used!");
						return;
					}

					connection.query("UPDATE forgotkeys SET active = 0 WHERE email = ? AND active = 1", [rows[0].email], function (err) {
						if (err) {
							console.log("[RESET] DB ERROR 2:", err);
							rollback("Reset database error #1");
							return;
						}

						connection.query("UPDATE users SET pass = ? WHERE id = ?", [newPasswordHash, rows[0].id], function (err) {
							if (err) {
								console.log("[RESET] DB ERROR 3:", err);
								rollback("Reset database error #2");
								return;
							}

							connection.commit(function (err) {
								if (err) {
									console.log("[RESET] COMMIT DB ERROR:", err);
									rollback("Reset database error #2");
									return;
								}

								connection.release();
								callback(null, rows[0].id, rows[0].email);
							});
						});
					});
				});
			});
		});
	});
};

/*
	Takes an unencrypted password and puts the hash as the password for the given user
*/
PlayerDatabase.prototype.setPassword = function setPassword(id, pass, callback) {
	var self = this;
	hashPassword(pass, function (err, passwordHash) {
		if (err) {
			callback(err);
			return;
		}
		self.database.query("UPDATE users SET pass = ? WHERE id = ?", [passwordHash, id], callback);
	});
};

PlayerDatabase.prototype.banIp = function banIp(ip, by, minutes, reason, context, callback) {
	if (typeof context === "function") {
		callback = context;
		context = {};
	}
	context = context || {};
	var startdate = new Date();
	var enddate = new Date(Date.now() + parseInt(minutes, 10) * 60 * 1000);
	var appealToken = createAppealToken();
	var room = typeof context.room === "string" ? context.room.slice(0, 255) : null;
	var targetName = typeof context.targetName === "string" ? context.targetName.slice(0, 64) : null;
	var targetUserId = context.targetUserId ? parseInt(context.targetUserId, 10) || null : null;

	this.database.query(
		"INSERT INTO ipbans (ip, banned_by, startdate, enddate, reason, room, target_name, target_userid, appeal_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
		[ip, by, startdate, enddate, reason, room, targetName, targetUserId, appealToken],
		function (err, result) {
			callback(err, err ? null : {
				banType: "ip",
				banId: result && result.insertId ? Number(result.insertId) : null,
				appealToken: appealToken
			});
		}
	);
};

PlayerDatabase.prototype.banId = function banId(id, by, minutes, reason, context, callback) {
	if (typeof context === "function") {
		callback = context;
		context = {};
	}
	context = context || {};
	var startdate = new Date();
	var enddate = new Date(Date.now() + parseInt(minutes, 10) * 60 * 1000);
	var appealToken = createAppealToken();
	var room = typeof context.room === "string" ? context.room.slice(0, 255) : null;
	var targetName = typeof context.targetName === "string" ? context.targetName.slice(0, 64) : null;

	this.database.query(
		"INSERT INTO accountbans (userid, banned_by, startdate, enddate, reason, room, target_name, appeal_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		[id, by, startdate, enddate, reason, room, targetName, appealToken],
		function (err, result) {
			callback(err, err ? null : {
				banType: "account",
				banId: result && result.insertId ? Number(result.insertId) : null,
				appealToken: appealToken
			});
		}
	);
};

PlayerDatabase.prototype.setBanEvidence = function setBanEvidence(banType, banId, evidence, callback) {
	if (banType !== "ip" && banType !== "account") {
		callback("Invalid ban type.");
		return;
	}
	var table = banType === "ip" ? "ipbans" : "accountbans";
	var cleanEvidence = typeof evidence === "string" ? evidence.trim().slice(0, 1000) : "";
	if (!cleanEvidence) {
		callback("Missing evidence URL.");
		return;
	}
	if (!/^https?:\/\/\S+$/i.test(cleanEvidence)) {
		callback("Invalid evidence URL.");
		return;
	}
	this.database.query(
		"UPDATE " + table + " SET evidence = ? WHERE id = ?",
		[cleanEvidence, banId],
		function (err, result) {
			if (err) {
				callback("Could not save ban evidence.");
				return;
			}
			if (!result || !result.affectedRows) {
				callback("Ban record not found or evidence unchanged.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getBanByToken = function getBanByToken(token, callback) {
	if (typeof token !== "string" || !token || token.length > 64) {
		callback("Invalid appeal code.");
		return;
	}
	var sql =
		"SELECT b.id, 'account' AS ban_type, b.startdate, b.enddate, b.reason, b.lifted_at, " +
		"a.id AS appeal_id, a.message AS appeal_message, a.status AS appeal_status, a.created AS appeal_created, " +
		"a.resolved_at AS appeal_resolved_at, a.resolution AS appeal_resolution " +
		"FROM accountbans b LEFT JOIN ban_appeals a ON a.ban_type = 'account' AND a.ban_id = b.id " +
		"WHERE b.appeal_token = ? " +
		"UNION ALL " +
		"SELECT b.id, 'ip' AS ban_type, b.startdate, b.enddate, b.reason, b.lifted_at, " +
		"a.id AS appeal_id, a.message AS appeal_message, a.status AS appeal_status, a.created AS appeal_created, " +
		"a.resolved_at AS appeal_resolved_at, a.resolution AS appeal_resolution " +
		"FROM ipbans b LEFT JOIN ban_appeals a ON a.ban_type = 'ip' AND a.ban_id = b.id " +
		"WHERE b.appeal_token = ? LIMIT 1";
	this.database.query(sql, [token, token], function (err, rows) {
		if (err) {
			callback("Could not load ban information.");
			return;
		}
		if (!rows || !rows[0]) {
			callback("Invalid appeal code.");
			return;
		}
		var row = rows[0];
		var result = {
			banType: row.ban_type,
			banId: Number(row.id),
			startdate: row.startdate,
			enddate: row.enddate,
			reason: row.reason || "",
			lifted: !!row.lifted_at,
			active: !row.lifted_at && new Date(row.enddate) > new Date(),
			appeal: row.appeal_id ? {
				id: Number(row.appeal_id),
				message: row.appeal_message || "",
				status: row.appeal_status || "open",
				created: row.appeal_created,
				resolvedAt: row.appeal_resolved_at,
				resolution: row.appeal_resolution || ""
			} : null
		};
		callback(null, result);
	});
};

PlayerDatabase.prototype.createBanAppeal = function createBanAppeal(token, message, callback) {
	var cleanMessage = typeof message === "string" ? message.trim().slice(0, 2000) : "";
	if (!cleanMessage) {
		callback("Please write an appeal message.");
		return;
	}
	var self = this;
	this.getBanByToken(token, function (err, ban) {
		if (err) {
			callback(err);
			return;
		}
		if (ban.lifted) {
			callback("This ban has already been lifted.");
			return;
		}
		if (!ban.active) {
			callback("This ban has expired and can no longer be appealed.");
			return;
		}
		if (ban.appeal) {
			callback("An appeal was already submitted for this ban.");
			return;
		}
		self.database.query(
			"INSERT INTO ban_appeals (ban_type, ban_id, message, created) VALUES (?, ?, ?, ?)",
			[ban.banType, ban.banId, cleanMessage, new Date()],
			function (insertErr) {
				if (insertErr) {
					if (insertErr.code === "ER_DUP_ENTRY") {
						callback("An appeal was already submitted for this ban.");
						return;
					}
					console.log("CREATEBANAPPEAL DB ERROR", insertErr, ban.banType, ban.banId);
					callback("Could not submit appeal.");
					return;
				}
				callback(null);
			}
		);
	});
};

PlayerDatabase.prototype.listBansForAdmin = function listBansForAdmin(options, callback) {
	options = options || {};
	var limit = parseInt(options.limit, 10);
	if (!isFinite(limit) || limit < 1) limit = 50;
	if (limit > 100) limit = 100;
	var page = parseInt(options.page, 10);
	if (!isFinite(page) || page < 1) page = 1;
	var offset = (page - 1) * limit;
	var filter = options.filter || "all";

	var baseSql =
		"SELECT 'account' AS ban_type, b.id, b.userid AS target_userid, " +
		"COALESCE(NULLIF(b.target_name, ''), tu.last_username, CONCAT('User #', b.userid)) AS target_name, NULL AS ip, " +
		"b.banned_by, moderator.last_username AS banned_by_name, b.startdate, b.enddate, b.reason, b.evidence, b.room, " +
		"b.lifted_at, lifter.last_username AS lifted_by_name, " +
		"a.id AS appeal_id, a.message AS appeal_message, a.status AS appeal_status, a.created AS appeal_created, " +
		"a.resolved_at AS appeal_resolved_at, resolver.last_username AS appeal_resolved_by_name, a.resolution AS appeal_resolution " +
		"FROM accountbans b " +
		"LEFT JOIN users tu ON tu.id = b.userid " +
		"LEFT JOIN users moderator ON moderator.id = b.banned_by " +
		"LEFT JOIN users lifter ON lifter.id = b.lifted_by " +
		"LEFT JOIN ban_appeals a ON a.ban_type = 'account' AND a.ban_id = b.id " +
		"LEFT JOIN users resolver ON resolver.id = a.resolved_by " +
		"UNION ALL " +
		"SELECT 'ip' AS ban_type, b.id, b.target_userid, " +
		"COALESCE(NULLIF(b.target_name, ''), tu.last_username, 'IP ban') AS target_name, b.ip, " +
		"b.banned_by, moderator.last_username AS banned_by_name, b.startdate, b.enddate, b.reason, b.evidence, b.room, " +
		"b.lifted_at, lifter.last_username AS lifted_by_name, " +
		"a.id AS appeal_id, a.message AS appeal_message, a.status AS appeal_status, a.created AS appeal_created, " +
		"a.resolved_at AS appeal_resolved_at, resolver.last_username AS appeal_resolved_by_name, a.resolution AS appeal_resolution " +
		"FROM ipbans b " +
		"LEFT JOIN users tu ON tu.id = b.target_userid " +
		"LEFT JOIN users moderator ON moderator.id = b.banned_by " +
		"LEFT JOIN users lifter ON lifter.id = b.lifted_by " +
		"LEFT JOIN ban_appeals a ON a.ban_type = 'ip' AND a.ban_id = b.id " +
		"LEFT JOIN users resolver ON resolver.id = a.resolved_by";

	var where = "";
	var orderBy = " ORDER BY startdate DESC, id DESC";
	if (filter === "open_appeals") {
		where = " WHERE appeal_status = 'open'";
		orderBy = " ORDER BY appeal_created DESC, startdate DESC, id DESC";
	} else if (filter === "appeals") {
		where = " WHERE appeal_id IS NOT NULL";
		orderBy = " ORDER BY (appeal_status = 'open') DESC, appeal_created DESC, startdate DESC, id DESC";
	} else if (filter === "active") {
		where = " WHERE lifted_at IS NULL AND enddate > NOW()";
	} else if (filter === "lifted") {
		where = " WHERE lifted_at IS NOT NULL";
	}
	var sql = "SELECT * FROM (" + baseSql + ") bans" + where + orderBy + " LIMIT ? OFFSET ?";
	var self = this;
	this.database.query(sql, [limit + 1, offset], function (err, rows) {
		if (err) {
			console.log("LISTBANSFORADMIN DB ERROR", err);
			callback("Could not load bans.");
			return;
		}
		rows = rows || [];
		var hasMore = rows.length > limit;
		if (hasMore) rows = rows.slice(0, limit);
		var bans = [];
		for (var k = 0; k < rows.length; k++) {
			var row = rows[k];
			var lifted = !!row.lifted_at;
			bans.push({
				banType: row.ban_type,
				banId: Number(row.id),
				targetUserId: row.target_userid == null ? null : Number(row.target_userid),
				targetName: row.target_name || "",
				ip: row.ip || null,
				bannedBy: row.banned_by == null ? null : Number(row.banned_by),
				bannedByName: row.banned_by_name || (row.banned_by ? "User #" + row.banned_by : "Unknown"),
				startdate: row.startdate,
				enddate: row.enddate,
				reason: row.reason || "",
				evidence: row.evidence || "",
				room: row.room || "",
				liftedAt: row.lifted_at || null,
				liftedByName: row.lifted_by_name || "",
				active: !lifted && new Date(row.enddate) > new Date(),
				appeal: row.appeal_id ? {
					id: Number(row.appeal_id),
					message: row.appeal_message || "",
					status: row.appeal_status || "open",
					created: row.appeal_created,
					resolvedAt: row.appeal_resolved_at || null,
					resolvedByName: row.appeal_resolved_by_name || "",
					resolution: row.appeal_resolution || ""
				} : null
			});
		}
		self.database.query(
			"SELECT COUNT(*) AS count FROM ban_appeals WHERE status = 'open'",
			function (countErr, countRows) {
				callback(null, {
					bans: bans,
					page: page,
					limit: limit,
					hasMore: hasMore,
					openAppeals: countErr ? null : Number(((countRows && countRows[0]) || {}).count || 0)
				});
			}
		);
	});
};

PlayerDatabase.prototype.liftBan = function liftBan(banType, banId, adminId, reason, callback) {
	if (banType !== "ip" && banType !== "account") {
		callback("Invalid ban type.");
		return;
	}
	var table = banType === "ip" ? "ipbans" : "accountbans";
	var now = new Date();
	var cleanReason = typeof reason === "string" ? reason.trim().slice(0, 1000) : "";
	this.database.query(
		"UPDATE " + table + " SET lifted_at = ?, lifted_by = ? WHERE id = ? AND lifted_at IS NULL",
		[now, adminId, banId],
		function (err, result) {
			if (err) {
				callback("Could not lift ban.");
				return;
			}
			if (!result || !result.affectedRows) {
				callback("Ban is already lifted or does not exist.");
				return;
			}
			this.database.query(
				"UPDATE ban_appeals SET status = 'accepted', resolved_at = ?, resolved_by = ?, resolution = ? " +
				"WHERE ban_type = ? AND ban_id = ? AND status = 'open'",
				[now, adminId, cleanReason || "Ban lifted by admin.", banType, banId],
				function (resolveErr) {
					if (resolveErr) {
						callback("Ban lifted, but the open appeal could not be marked resolved.");
						return;
					}
					callback(null);
				}
			);
		}.bind(this)
	);
};

PlayerDatabase.prototype.resolveBanAppeal = function resolveBanAppeal(appealId, action, adminId, resolution, callback) {
	if (action !== "lift" && action !== "reject") {
		callback("Unknown appeal action.");
		return;
	}
	var self = this;
	this.database.query(
		"SELECT id, ban_type, ban_id, status FROM ban_appeals WHERE id = ? LIMIT 1",
		[appealId],
		function (err, rows) {
			if (err) {
				callback("Could not load appeal.");
				return;
			}
			if (!rows || !rows[0]) {
				callback("Appeal not found.");
				return;
			}
			var appeal = rows[0];
			if (appeal.status !== "open") {
				callback("Appeal has already been resolved.");
				return;
			}
			var cleanResolution = typeof resolution === "string" ? resolution.trim().slice(0, 1000) : "";
			if (action === "lift") {
				self.liftBan(appeal.ban_type, appeal.ban_id, adminId, cleanResolution || "Appeal accepted.", function (liftErr) {
					if (liftErr) {
						callback(liftErr);
						return;
					}
					callback(null);
				});
				return;
			}
			self.database.query(
				"UPDATE ban_appeals SET status = 'rejected', resolved_at = ?, resolved_by = ?, resolution = ? WHERE id = ? AND status = 'open'",
				[new Date(), adminId, cleanResolution || "Appeal rejected.", appealId],
				function (resolveErr, result) {
					if (resolveErr) {
						callback("Could not resolve appeal.");
						return;
					}
					if (!result || !result.affectedRows) {
						callback("Appeal has already been resolved.");
						return;
					}
					callback(null);
				}
			);
		}
	);
};

// callback(err, id)
PlayerDatabase.prototype.login = function login(email, pass, callback) {
	var self = this;
	var query = "SELECT users.id, users.email, users.pass, " +
		"(SELECT MAX(accountbans.enddate) FROM accountbans WHERE accountbans.userid = users.id AND accountbans.lifted_at IS NULL) AS endban, " +
		"(SELECT accountbans.reason FROM accountbans WHERE accountbans.userid = users.id AND accountbans.lifted_at IS NULL ORDER BY accountbans.enddate DESC LIMIT 1) AS reason, " +
		"(SELECT accountbans.appeal_token FROM accountbans WHERE accountbans.userid = users.id AND accountbans.lifted_at IS NULL ORDER BY accountbans.enddate DESC LIMIT 1) AS appeal_token " +
		"FROM users WHERE users.email = ? LIMIT 1";

	this.database.query(query, [email], function (err, rows) {
		if (err) {
			callback("Database error");
			console.log("[LOGIN ERROR] ", err);
			return;
		}

		if (!rows || rows.length < 1) {
			callback("This account/password combo was not found.");
			return;
		}

		verifyPassword(pass, rows[0].pass, function (verifyErr, valid, needsUpgrade) {
			if (verifyErr) {
				callback("Database error");
				console.log("[LOGIN VERIFY ERROR] ", verifyErr);
				return;
			}
			if (!valid) {
				callback("This account/password combo was not found.");
				return;
			}

			if (rows[0].endban > new Date()) {
				var appealMessage = rows[0].appeal_token
					? " Appeal this ban at https://www.anondraw.com/appeal?token=" + encodeURIComponent(rows[0].appeal_token)
					: "";
				callback("You have been banned till " + rows[0].endban + ". Reason: " + rows[0].reason + "." + appealMessage);
				return;
			}

			function finishLogin() {
				callback(null, rows[0].id);
			}

			if (needsUpgrade) {
				hashPassword(pass, function (hashErr, passwordHash) {
					if (hashErr) {
						console.log("[LOGIN UPGRADE ERROR] ", hashErr);
						finishLogin();
						return;
					}
					self.database.query("UPDATE users SET pass = ? WHERE id = ?", [passwordHash, rows[0].id], function (updateErr) {
						if (updateErr) console.log("[LOGIN UPGRADE DB ERROR] ", updateErr);
						finishLogin();
					});
				});
				return;
			}

			finishLogin();
		});
	});
};

PlayerDatabase.prototype.register = function register(email, pass, referral, callback) {
	var self = this;
	hashPassword(pass, function (hashErr, passwordHash) {
		if (hashErr) {
			callback("Database error");
			return;
		}
		self.database.query("INSERT INTO users (email, pass, referral, register_datetime) VALUES (?, ?, ?, ?)", [email, passwordHash, referral, new Date()], function (err, result) {
			if (err) {
				if (err.code == "ER_DUP_ENTRY") {
					callback("Already registered!");
					return;
				}
				callback("Database error");
				console.log("[REGISTER ERROR]", err);
				return;
			}

			callback(null, result.insertId);
		});
	});
};

PlayerDatabase.prototype.getReputation = function getReputation(userid, callback) {
	this.database.query("SELECT COALESCE(SUM(weight),0) as reputation FROM reputations WHERE to_id = ?", [userid], function (err, rows) {
		if (err) {
			callback("Database error (#1) while getting reputation.");
			console.log("[GETREPUTATION] Database error: ", err);
			return;
		}

		if (rows.length == 0) {
			callback("Database error (#2) while getting reputation");
			console.log("[GETREPUTATION] Rows length was 0 on a query that should always return at least one row!", rows);
			return;
		}

		callback(null, rows[0].reputation || 0);
	});
};

PlayerDatabase.prototype.giveReputation = function giveReputation(fromId, toId, amount, callback) {
	if (typeof amount === "function") {
		callback = amount;
		amount = 1;
	}

	if (!fromId || !toId) {
		callback("Invalid reputation request.");
		return;
	}
	if (fromId == toId) {
		callback("You can't give yourself reputation!");
		return;
	}

	var parsedAmount = parseInt(amount, 10);
	if (isNaN(parsedAmount) || parsedAmount < 1) parsedAmount = 1;
	if (parsedAmount > 5) {
		callback("You can give at most 5 reputation at a time.");
		return;
	}

	var self = this;
	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("[GIVEREPUTATION] Database connection error: ", err);
			callback("Database error trying to give reputation.");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		function commit(result) {
			connection.commit(function (err) {
				if (err) {
					console.log("[GIVEREPUTATION] Database commit error: ", err);
					rollback("Database error trying to give reputation.");
					return;
				}

				connection.release();
				callback(null, result);
				self.checkReferralRep();
			});
		}

		connection.beginTransaction(function (err) {
			if (err) {
				connection.release();
				console.log("[GIVEREPUTATION] Database transaction error: ", err);
				callback("Database error trying to give reputation.");
				return;
			}

			connection.query("SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE", [fromId, toId], function (err, userRows) {
				if (err) {
					console.log("[GIVEREPUTATION] Database error locking users: ", err);
					rollback("Database error trying to give reputation.");
					return;
				}
				if (!userRows || userRows.length < 2) {
					rollback("User not found.");
					return;
				}

				connection.query("SELECT 1 FROM premium WHERE userid = ? LIMIT 1", [fromId], function (err, premiumRows) {
					if (err) {
						console.log("[GIVEREPUTATION] Database error checking premium: ", err);
						rollback("Database error trying to give reputation.");
						return;
					}

					var isPremium = !!(premiumRows && premiumRows.length);
					if (!isPremium && parsedAmount > 1) {
						rollback("Only Premium members can give more than 1 reputation at a time.");
						return;
					}

					connection.query("SELECT id FROM reputations WHERE from_id = ? AND to_id = ? LIMIT 1", [fromId, toId], function (err, existingRows) {
						if (err) {
							console.log("[GIVEREPUTATION] Database error while checking uniqueness: ", err);
							rollback("Database error trying to give reputation.");
							return;
						}

						if (existingRows.length > 0 && MULTIPLE_REP_GIVE.indexOf(fromId) == -1) {
							rollback("You already gave reputation!");
							return;
						}

						connection.query("SELECT COALESCE(SUM(weight),0) as fromcount FROM reputations WHERE to_id = ?", [fromId], function (err, rows1) {
							if (err) {
								console.log("[GIVEREPUTATION] Database error while getting fromcount: ", err);
								rollback("Database error trying to give reputation.");
								return;
							}

							var fromCount = Number(rows1[0].fromcount) || 0;
							if (!isPremium && fromCount < UPVOTE_MIN_REP) {
								rollback("Not enough reputation, you need at least " + UPVOTE_MIN_REP + ".");
								return;
							}

							connection.query("SELECT COALESCE(SUM(weight),0) as tocount FROM reputations WHERE to_id = ?", [toId], function (err, rows2) {
								if (err) {
									console.log("[GIVEREPUTATION] Database error while getting tocount: ", err);
									rollback("Database error trying to give reputation.");
									return;
								}

								var toCount = Number(rows2[0].tocount) || 0;
								if (!isPremium && toCount >= fromCount) {
									rollback("You can only give reputation to people that have less than you.");
									return;
								}

								connection.query("INSERT INTO reputations (from_id, to_id, weight) VALUES (?, ?, ?)", [fromId, toId, parsedAmount], function (err) {
									if (err) {
										console.log("[GIVEREPUTATION] Database error inserting reputation", err);
										rollback("Database error (#2) trying to give reputation.");
										return;
									}

									commit({ amount: parsedAmount });
								});
							});
						});
					});
				});
			});
		});
	});
};

/*
	This query gives rep to everyone that has a referral with more than
	REFERRAL_CONFIRMED_REP and has not yet gotten a rep for that user.
	Should be run every time someone has gotten rep.
*/
PlayerDatabase.prototype.checkReferralRep = function checkReferralRep() {
	console.log("Checking referral rep");
	var query = "";
	query += "INSERT INTO ";
	query += "reputations (from_id, to_id, source) ";
	query += "SELECT ";
	query += "    triggereduser.id as from_id, ";
	query += "    triggereduser.referral as to_id, ";
	query += "    2 as source ";
	query += "FROM users AS triggereduser ";
	query += "INNER JOIN reputations ";
	query += "    ON triggereduser.id = reputations.to_id ";
	query += "GROUP BY triggereduser.id, triggereduser.referral ";
	query += "HAVING COUNT(reputations.to_id) > " + REFERRAL_CONFIRMED_REP;
	query += "    AND EXISTS (SELECT * FROM users WHERE id = triggereduser.referral) ";
	query += "    AND NOT EXISTS ( ";
	query += "        SELECT * FROM reputations ";
	query += "        WHERE from_id = triggereduser.id ";
	query += "            AND to_id = triggereduser.referral ";
	query += "            AND source = 2 ";
	query += "    )";

	this.database.query(query, function (err, result) {
		if (err) console.log("[CHECKREFERRALREP] DBError", err);
		console.log(result);
	});
};

PlayerDatabase.prototype.setName = function setName(id, name, callback) {
	this.database.query("UPDATE users SET last_username = ?, last_online = ? WHERE id = ?", [name, new Date(), id], function (err) {
		if (err) console.log("SETNAME DB ERROR", err, id);
		if (typeof callback === "function") callback(err || null);
	});
};

PlayerDatabase.prototype.setOnline = function setOnline(id) {
	this.database.query("UPDATE users SET last_online = ? WHERE id = ?", [new Date(), id]);
};

PlayerDatabase.prototype.friendList = function friendList(id, callback) {
	var query = "SELECT u.id, u.last_username, u.last_online, COALESCE(pr.show_online, 1) AS show_online, " +
		"CASE WHEN COALESCE(pr.show_online, 1) = 1 AND u.last_online >= DATE_SUB(NOW(), INTERVAL 5 MINUTE) THEN 1 ELSE 0 END AS online " +
		"FROM friendlist JOIN users u ON to_id = u.id LEFT JOIN user_privacy pr ON pr.userid = u.id " +
		"WHERE from_id = ? ORDER BY online DESC, u.last_online DESC, u.last_username ASC";

	this.database.query(query, id, function (err, rows) {
		if (err) {
			callback(err);
			return;
		}
		var list = [];
		rows = rows || [];
		for (var k = 0; k < rows.length; k++) {
			var row = rows[k];
			var show = row.show_online === undefined ? true : sqlBit(row.show_online);
			list.push({
				id: row.id,
				last_username: row.last_username,
				last_online: show ? row.last_online : null,
				online: show ? sqlBit(row.online) : false
			});
		}
		callback(null, list);
	});
};

// Get reputation, premium level
PlayerDatabase.prototype.getUserInfo = function getUserInfo(id, callback) {
	var query = "";
};

PlayerDatabase.prototype.reputationList = function reputationList(id, callback) {
	var query = "SELECT u.last_username, u.last_online FROM reputations ";
	query += "JOIN users u ON to_id = u.id ";
	query += "WHERE from_id = ?";

	this.database.query(query, id, callback);
};

PlayerDatabase.prototype.setPermission = function setPermission(roomid, userid, level, callback) {
	var cleanLevel = parseInt(level, 10);
	if (isNaN(cleanLevel) || cleanLevel < 0 || cleanLevel > 7) {
		callback("Invalid permission level.");
		return;
	}

	this.database.query("SELECT id FROM users WHERE id = ? LIMIT 1", [userid], function (err, rows) {
		if (err) {
			callback(err);
			return;
		}
		if (!rows || !rows.length) {
			callback("User not found.");
			return;
		}

		this.database.query("INSERT INTO permissions (roomid, userid, level) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE level = VALUES(level)",
			[roomid, userid, cleanLevel], function (err) {
				callback(err || null);
			});
	}.bind(this));
};

PlayerDatabase.prototype.getPermissionList = function getPermissionList(roomid, callback) {
	this.database.query(
		"SELECT last_username, last_online, level FROM permissions JOIN users ON id = userid WHERE roomid = ?",
		[roomid],
		callback
	);
};

PlayerDatabase.prototype.getPermission = function getPermission(roomid, userid, callback) {
	this.database.query(
		"SELECT level FROM permissions WHERE roomid = ? AND userid = ?",
		[roomid, userid],
		function (err, rows) {
			callback(err, rows && rows[0] && rows[0].level);
		}
	);
};

PlayerDatabase.prototype.getMemberLevel = function getMemberLevel(userid, callback) {
	this.database.query("SELECT level FROM premium WHERE userid = ?", [userid], function (err, rows) {
		callback(err, rows && rows[0] && rows[0].level);
	});
};

PlayerDatabase.prototype.getCapacityEntitlements = function getCapacityEntitlements(userid, callback) {
	this.database.query(
		"SELECT u.capacityBypass, (SELECT COALESCE(MAX(level), 0) FROM premium WHERE premium.userid = u.id) AS memberlevel " +
		"FROM users u WHERE u.id = ? LIMIT 1",
		[userid],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			if (!rows || !rows.length) {
				callback("User not found.");
				return;
			}
			var row = rows[0];
			var memberlevel = Number(row.memberlevel) || 0;
			callback(null, {
				memberlevel: memberlevel,
				premium: memberlevel > 0,
				capacityBypass: row.capacityBypass === true || Number(row.capacityBypass) === 1
			});
		}
	);
};
PlayerDatabase.prototype.setCoordFavorite = function setCoordFavorite(userid, newX, newY, x, y, name, room, callback) {
	this.database.query("UPDATE favorites SET x = ?, y = ? WHERE room = ? AND owner = ? AND x = ? AND y = ?",
		[newX, newY, room, userid, x, y],
		function (err, rows) {
			if (err) {
				callback("Database error. Please contact an admin. (GETFAVORITES)");
				console.log("Get favorites database error", err);
				return;
			}

			callback(null);
		}.bind(this)
	);
};

PlayerDatabase.prototype.removeFavorite = function removeFavorite(userid, x, y, name, room, callback) {
	//delete from favorites where room = 'main' and owner = 2 and x = 0 and y = 0;
	this.database.query("DELETE FROM favorites WHERE room = ? AND owner = ? AND x = ? AND y = ? AND name = ?",
		[room, userid, x, y, name],
		function (err, rows) {
			if (err) {
				callback("Database error. Please contact an admin. (GETFAVORITES)");
				console.log("Get favorites database error", err);
				return;
			}

			callback(null);
		}.bind(this)
	);
};

PlayerDatabase.prototype.renameFavorite = function renameFavorite(userid, x, y, name, room, callback) {
	this.database.query("UPDATE favorites SET name = ? WHERE room = ? AND owner = ? AND x = ? AND y = ?",
		[name, room, userid, x, y],
		function (err, rows) {
			if (err) {
				callback("Database error. Please contact an admin. (GETFAVORITES)");
				console.log("Get favorites database error", err);
				return;
			}

			callback(null);
		}.bind(this)
	);
};

PlayerDatabase.prototype.setFavoritePublic = function setFavoritePublic(userid, x, y, name, room, isPublic, callback) {
	this.database.query("UPDATE favorites SET isPublic = ? WHERE room = ? AND owner = ? AND x = ? AND y = ? AND name = ?",
		[isPublic ? 1 : 0, room, userid, x, y, name],
		function (err) {
			if (err) {
				callback("Database error. Please contact an admin. (SETFAVORITEPUBLIC)");
				console.log("Set favorite public database error", err);
				return;
			}

			callback(null);
		}
	);
};

PlayerDatabase.prototype.getFavorites = function getFavorites(userid, room, callback) {
	this.database.query("SELECT * FROM favorites WHERE room = ? AND owner = ?",
		[room, userid],
		function (err, rows) {
			if (err) {
				callback("Database error. Please contact an admin. (GETFAVORITES)");
				console.log("Get favorites database error", err);
				return;
			}

			callback(null, rows);
		}.bind(this)
	);
};

PlayerDatabase.prototype.getPublicFavorites = function getPublicFavorites(room, callback) {
	this.database.query("SELECT favorites.owner, favorites.x, favorites.y, favorites.room, favorites.name, users.last_username AS ownerName FROM favorites INNER JOIN users ON users.id = favorites.owner WHERE favorites.room = ? AND favorites.isPublic = 1 ORDER BY favorites.name, favorites.x, favorites.y",
		[room],
		function (err, rows) {
			if (err) {
				callback("Database error. Please contact an admin. (GETPUBLICFAVORITES)");
				console.log("Get public favorites database error", err);
				return;
			}

			callback(null, rows);
		}
	);
};

PlayerDatabase.prototype.addFavorite = function addFavorite(userid, x, y, name, room, callback) {
	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("addFavorite connection database error", err, userid, room);
			callback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
			return;
		}

		function rollback(message) {
			connection.rollback(function () {
				connection.release();
				callback(message);
			});
		}

		function commit() {
			connection.commit(function (err) {
				if (err) {
					console.log("addFavorite commit database error", err, userid, room);
					rollback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
					return;
				}
				connection.release();
				callback(null);
			});
		}

		connection.beginTransaction(function (err) {
			if (err) {
				connection.release();
				console.log("addFavorite transaction database error", err, userid, room);
				callback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
				return;
			}

			connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [userid], function (err, userRows) {
				if (err || !userRows || !userRows.length) {
					console.log("addFavorite user lock database error", err, userid, room);
					rollback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
					return;
				}

				connection.query("SELECT 1 FROM premium WHERE userid = ? LIMIT 1", [userid], function (err, premiumRows) {
					if (err) {
						console.log("addFavorite premium lookup database error", err, userid, room);
						rollback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
						return;
					}

					var isPremium = !!(premiumRows && premiumRows.length);
					function checkExisting() {
						connection.query("SELECT * FROM favorites WHERE room = ? AND owner = ? AND x = ? AND y = ?", [room, userid, x, y], function (err, rows) {
							if (err) {
								console.log("addFavorite database error", err);
								rollback("Database error. Please contact an admin. (ADDFAVORITEEXIST)");
								return;
							}
							if (rows.length > 0) {
								if (rows[0]["name"] !== "")
									rollback("You've already created this favorite at " + x + "," + y + " named " + rows[0]["name"]);
								else
									rollback("You've already created this favorite at " + x + "," + y);
								return;
							}

							connection.query("INSERT INTO favorites (owner, x, y, room, name) VALUES (?, ?, ?, ?, ?)", [userid, x, y, room, name], function (err) {
								if (err) {
									console.log("addFavorite insert database error", err, userid, x, y, room);
									rollback("Database error. Please contact an admin. (ADDFAVORITEEXIST)");
									return;
								}
								commit();
							});
						});
					}

					if (isPremium) {
						checkExisting();
						return;
					}

					connection.query("SELECT COUNT(*) AS amountOfFavorites FROM favorites WHERE favorites.owner = ? AND favorites.room = ?",
						[userid, room],
						function (err, countRows) {
							if (err) {
								rollback("Database error. Please contact an admin. (ADDFAVORITECOUNT)");
								console.log("addFavorite favorite count database error", err);
								return;
							}
							if (countRows && countRows[0] && countRows[0].amountOfFavorites >= 5) {
								rollback("Having more than 5 favorite locations is premium only!");
								return;
							}
							checkExisting();
						});
				});
			});
		});
	});
};

PlayerDatabase.prototype.insertRegionHistory = function insertRegionHistory(entries, callback) {
	if (!entries || !entries.length) {
		callback(null);
		return;
	}

	var values = [];
	for (var k = 0; k < entries.length; k++) {
		var entry = entries[k];
		values.push([
			entry.regionId,
			entry.room,
			entry.regionOwner,
			entry.action,
			entry.actorId,
			typeof entry.targetUserId === "number" ? entry.targetUserId : null,
			entry.oldValue === undefined || entry.oldValue === null ? null : String(entry.oldValue),
			entry.newValue === undefined || entry.newValue === null ? null : String(entry.newValue),
			entry.createdAt || new Date()
		]);
	}

	this.database.query("INSERT INTO region_history (regionId, room, regionOwner, action, actorId, targetUserId, oldValue, newValue, createdAt) VALUES ?", [values], function (err) {
		if (err) {
			console.log("INSERT REGION HISTORY DB ERROR", err, entries);
			callback("Database error while recording region history.");
			return;
		}

		callback(null);
	});
};

PlayerDatabase.prototype.isRegionModerator = function isRegionModerator(userid, callback) {
	if (!userid) {
		callback(null, false);
		return;
	}

	this.getUserRole(userid, function (err, role) {
		if (err) {
			callback(err);
			return;
		}

		if (role === "admin") {
			callback(null, true);
			return;
		}

		this.getReputation(userid, function (err, reputation) {
			if (err) {
				callback(err);
				return;
			}

			callback(null, Number(reputation) >= MODERATE_REGION_MIN_REP);
		});
	}.bind(this));
};

PlayerDatabase.prototype.canViewRegionHistory = function canViewRegionHistory(regionId, regionOwner, viewerId, callback) {
	this.isRegionModerator(viewerId, function (err, isModerator) {
		if (err) {
			callback(err);
			return;
		}

		if (!viewerId || (viewerId != regionOwner && !isModerator)) {
			callback("You don't have permission to view this region's history.");
			return;
		}

		this.database.query("SELECT h.id, h.regionId, h.room, h.regionOwner, h.action, h.actorId, actor.last_username AS actorName, h.targetUserId, target.last_username AS targetName, h.oldValue, h.newValue, h.createdAt " +
			"FROM region_history h " +
			"LEFT JOIN users actor ON actor.id = h.actorId " +
			"LEFT JOIN users target ON target.id = h.targetUserId " +
			"WHERE h.regionId = ? ORDER BY h.createdAt ASC, h.id ASC", [regionId], function (err, rows) {
				if (err) {
					console.log("GET REGION HISTORY DB ERROR", err, regionId, viewerId);
					callback("Could not load region history.");
					return;
				}

				callback(null, rows || []);
			});
	}.bind(this));
};

PlayerDatabase.prototype.getRegionHistory = function getRegionHistory(regionId, viewerId, callback) {
	this.database.query("SELECT owner FROM regions WHERE id = ? LIMIT 1", [regionId], function (err, rows) {
		if (err) {
			console.log("GET REGION HISTORY OWNER DB ERROR", err, regionId, viewerId);
			callback("Could not load region history.");
			return;
		}

		if (rows && rows[0]) {
			this.canViewRegionHistory(regionId, rows[0].owner, viewerId, callback);
			return;
		}

		this.database.query("SELECT regionOwner FROM region_history WHERE regionId = ? ORDER BY id DESC LIMIT 1", [regionId], function (err, historyRows) {
			if (err) {
				console.log("GET REGION HISTORY DELETED OWNER DB ERROR", err, regionId, viewerId);
				callback("Could not load region history.");
				return;
			}

			if (!historyRows || !historyRows[0]) {
				callback("Region not found.");
				return;
			}

			this.canViewRegionHistory(regionId, historyRows[0].regionOwner, viewerId, callback);
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.addProtectedRegion = function addProtectedRegion(userid, from, to, room, callback) {
	var minX = Math.min(from[0], to[0]);
	var minY = Math.min(from[1], to[1]);
	var maxX = Math.max(from[0], to[0]);
	var maxY = Math.max(from[1], to[1]);
	var lockName = "region:" + crypto.createHash("sha1").update(String(room)).digest("hex");

	this.database.getConnection(function (err, connection) {
		if (err) {
			console.log("Add protected region connection database error", err, userid, room);
			callback("Could not create protected region, database error. Please contact an admin.");
			return;
		}

		var lockAcquired = false;

		function releaseLockThen(done) {
			if (!lockAcquired) {
				connection.release();
				done();
				return;
			}
			lockAcquired = false;
			connection.query("SELECT RELEASE_LOCK(?)", [lockName], function () {
				connection.release();
				done();
			});
		}

		function rollback(message) {
			connection.rollback(function () {
				releaseLockThen(function () {
					callback(message);
				});
			});
		}

		function commit() {
			connection.commit(function (err) {
				if (err) {
					console.log("Add protected region commit database error", err, userid, room);
					rollback("Could not create protected region, database error. Please contact an admin.");
					return;
				}
				releaseLockThen(function () {
					callback();
				});
			});
		}

		connection.query("SELECT GET_LOCK(?, 5) AS acquired", [lockName], function (err, lockRows) {
			if (err || !lockRows || !lockRows.length || Number(lockRows[0].acquired) !== 1) {
				connection.release();
				console.log("Add protected region lock database error", err, userid, room);
				callback("Could not create protected region right now, please try again.");
				return;
			}
			lockAcquired = true;

			connection.beginTransaction(function (err) {
				if (err) {
					console.log("Add protected region transaction database error", err, userid, room);
					releaseLockThen(function () {
						callback("Could not create protected region, database error. Please contact an admin.");
					});
					return;
				}

				connection.query("SELECT COUNT(*) AS amountOfRegions FROM regions LEFT JOIN premium ON premium.userid = regions.owner WHERE regions.owner = ? AND regions.room = ? AND premium.userid IS NULL", [userid, room], function (err, rows) {
					if (err) {
						console.log("Add protected region amountcheck database error", err, userid, from, to, room);
						rollback("Could not create protected region, database error. Please contact an admin.");
						return;
					}

					if (rows[0].amountOfRegions > 0) {
						rollback("Having more than one region is premium only!");
						return;
					}

					connection.query("SELECT id FROM regions WHERE owner != ? AND ? < maxX AND ? > minX AND ? < maxY AND ? > minY AND room = ? LIMIT 1",
						[userid, minX, maxX, minY, maxY, room],
						function (err, rows) {
							if (err) {
								console.log("Get protected region overlap database error", err);
								rollback("Database error. Please contact an admin. (GETPREGIONOVERLAP)");
								return;
							}

							if (rows.length > 0) {
								rollback("Someone already claimed this region!");
								return;
							}

							var now = new Date();
							connection.query("INSERT INTO regions (owner, minX, minY, maxX, maxY, room, minRepAllowed, created, modified, modified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
								[userid, minX, minY, maxX, maxY, room, DEFAULT_MIN_REGION_REP, now, now, userid],
								function (err, result) {
									if (err) {
										console.log("Add protected region database error", err);
										rollback("Database error. Please contact an admin. (ADDPREGIONINSERT)");
										return;
									}

									var regionId = result.insertId;
									connection.query("INSERT INTO region_history (regionId, room, regionOwner, action, actorId, targetUserId, oldValue, newValue, createdAt) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?)",
										[regionId, room, userid, "created", userid, now],
										function (err) {
											if (err) {
												console.log("Add protected region history error", err, regionId, userid, room);
												rollback("Could not create protected region, database error. Please contact an admin.");
												return;
											}
											commit();
										});
								});
						});
				});
			});
		});
	});
};

PlayerDatabase.prototype.resetProtectedRegions = function resetProtectedRegions(userid, room, callback) {
	this.database.query("SELECT id, owner FROM regions WHERE owner = ? AND room = ?", [userid, room], function (err, rows) {
		if (err) {
			console.log("Reset protected regions lookup database error", err, userid, room);
			callback("Could not reset protected regions, a database error occured.");
			return;
		}

		rows = rows || [];
		if (!rows.length) {
			callback(null);
			return;
		}

		var ids = [];
		for (var k = 0; k < rows.length; k++) ids.push(rows[k].id);

		this.database.query("DELETE FROM regions WHERE owner = ? AND room = ?", [userid, room], function (err) {
			if (err) {
				console.log("Reset protected regions database error", err, userid, room);
				callback("Could not reset protected regions, a database error occured.");
				return;
			}

			var placeholders = [];
			for (var p = 0; p < ids.length; p++) placeholders.push("?");
			this.database.query("DELETE FROM regions_permissions WHERE regionId IN (" + placeholders.join(",") + ")", ids, function (err) {
				if (err) {
					console.log("Reset protected region permissions database error", err, userid, room);
					callback("Could not reset protected regions, a database error occured.");
					return;
				}

				var now = new Date();
				var entries = [];
				for (var i = 0; i < rows.length; i++) {
					entries.push({
						regionId: rows[i].id,
						room: room,
						regionOwner: rows[i].owner,
						action: "deleted",
						actorId: userid,
						createdAt: now
					});
				}

				this.insertRegionHistory(entries, callback);
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.removeProtectedRegion = function removeProtectedRegion(userid, room, regionId, overrideOwner, callback) {
	this.database.query("SELECT id, owner FROM regions WHERE id = ? AND room = ? LIMIT 1", [regionId, room], function (err, rows) {
		if (err) {
			console.log("Remove protected region lookup database error", err, userid, regionId, room);
			callback("Could not remove protected region, a database error occured.");
			return;
		}

		if (!rows || !rows[0]) {
			callback("Region not found.");
			return;
		}

		var regionOwner = rows[0].owner;

		function deleteRegion () {
			this.database.query("DELETE FROM regions WHERE id = ? AND room = ?", [regionId, room], function (err) {
				if (err) {
					console.log("Delete protected region database error", err, userid, regionId, room);
					callback("Could not remove protected region, a database error occured.");
					return;
				}

				this.database.query("DELETE FROM regions_permissions WHERE regionId = ?", [regionId], function (err) {
					if (err) {
						console.log("Delete protected region permissions database error", err, regionId);
						callback("Could not remove protected region, a database error occured.");
						return;
					}

					this.insertRegionHistory([{
						regionId: regionId,
						room: room,
						regionOwner: regionOwner,
						action: "deleted",
						actorId: userid,
						createdAt: new Date()
					}], callback);
				}.bind(this));
			}.bind(this));
		}

		if (overrideOwner) {
			this.isRegionModerator(userid, function (err, isModerator) {
				if (err) {
					callback(err);
					return;
				}

				if (!isModerator) {
					callback("Sorry this is an admin only feature.");
					return;
				}

				deleteRegion.call(this);
			}.bind(this));
		} else {
			if (regionOwner != userid) {
				callback("You don't own this region!");
				return;
			}

			deleteRegion.call(this);
		}
	}.bind(this));
};

PlayerDatabase.prototype.getProtectedRegions = function getProtectedRegions(room, callback) {
	this.database.query("SELECT regions.id, regions.created, regions.modified, regions.modified_by, modifier.last_username AS modified_by_name, regions.name, regions.owner, regions.minX, regions.minY, regions.maxX, regions.maxY, regions.minRepAllowed, users.last_username, (SELECT COUNT(*) FROM regions_permissions WHERE regions_permissions.regionId = regions.id) AS permissionCount FROM regions INNER JOIN users ON users.id = regions.owner LEFT JOIN users modifier ON modifier.id = regions.modified_by WHERE regions.room = ? ORDER BY regions.id;",
		[room], function (err, rows, fields) {
			if (err) {
				callback("Database error. Please contact an admin. (GETPREGION)");
				console.log("Get protected region database error", err);
				return;
			}
			callback(null, rows);

		}.bind(this));
};


PlayerDatabase.prototype.getProtectedRegionPermissions = function getProtectedRegionPermissions(room, callback) {
	//permissions select
	this.database.query("SELECT regionId, regions_permissions.userId, users.last_username FROM regions INNER JOIN regions_permissions ON regions.id=regions_permissions.regionId INNER JOIN users ON regions_permissions.userId=users.id WHERE room = ? ORDER BY regionId", [room], function (err, rows, fields) {
		if (err) {
			callback("Database error. Please contact an admin. (GETPREGIONPERM)");
			console.log("Get protected region permissions database error", err);
			return;
		}
		callback(null, rows);

	});
};

PlayerDatabase.prototype.getProtectedRegionsAndPermissions = function getProtectedRegionsAndPermissions(room, callback) {
	this.getProtectedRegions(room, function (err, regions) {
		if (err) {
			callback(err);
			return;
		}
		this.getProtectedRegionPermissions(room, function (err, permissions) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, { regions: regions, permissions: permissions });
			return;
		}.bind(this));
	}.bind(this));

};

PlayerDatabase.prototype.setNameOfProtectedRegion = function setNameOfProtectedRegion(userid, room, name, regionId, callback) {
	this.database.query("SELECT name, owner FROM regions WHERE id = ? AND room = ? LIMIT 1", [regionId, room], function (err, rows) {
		if (err) {
			callback("Database error. Please contact an admin. (setNameOfProtectedRegion)");
			console.log("Set region name lookup database error", err);
			return;
		}

		if (!rows || !rows[0]) {
			callback("Region not found.");
			return;
		}

		if (rows[0].owner != userid) {
			callback("You don't own this region!");
			return;
		}

		var oldName = rows[0].name || "";
		var newName = name || "";
		if (oldName == newName) {
			callback(null);
			return;
		}

		var now = new Date();
		this.database.query("UPDATE regions SET name = ?, modified = ?, modified_by = ? WHERE room = ? AND owner = ? AND id = ?",
			[newName, now, userid, room, userid, regionId],
			function (err) {
				if (err) {
					callback("Database error. Please contact an admin. (setNameOfProtectedRegion)");
					console.log("Set region name database error", err);
					return;
				}

				this.insertRegionHistory([{
					regionId: regionId,
					room: room,
					regionOwner: userid,
					action: "renamed",
					actorId: userid,
					oldValue: oldName,
					newValue: newName,
					createdAt: now
				}], callback);
			}.bind(this)
		);
	}.bind(this));
};

PlayerDatabase.prototype.addUsersToMyProtectedRegion = function addUsersToMyProtectedRegion(userid, room, userIdArr, regionId, callback) {
	var inputIds = Array.isArray(userIdArr) ? userIdArr : [userIdArr];
	var userIds = [];
	for (var i = 0; i < inputIds.length; i++) {
		var parsedId = parseInt(inputIds[i], 10);
		if (isNaN(parsedId) || parsedId <= 0) {
			console.log("Error: Userid " + userid + " sent nonNumber userId as a permission(1)", userIdArr, room);
			callback("Invalid user id.");
			return;
		}
		if (parsedId != userid && userIds.indexOf(parsedId) === -1) userIds.push(parsedId);
	}

	if (!userIds.length) {
		callback(null);
		return;
	}

	this.database.query("SELECT id, owner FROM regions WHERE id = ? AND room = ? AND owner = ?", [regionId, room, userid], function (err, rows) {
		if (err) {
			console.log("Add users region lookup database error", err, userid, regionId, room);
			callback("Database error while adding permissions.");
			return;
		}

		if (!rows || !rows.length) {
			callback("You don't own this region!");
			return;
		}

		var regionOwner = rows[0].owner;
		this.database.query("SELECT userId FROM regions_permissions WHERE regionId = ?", [regionId], function (err, permissionRows) {
			if (err) {
				console.log("Add users permission lookup database error", err, userid, regionId);
				callback("Database error while adding permissions.");
				return;
			}

			var existing = {};
			permissionRows = permissionRows || [];
			for (var e = 0; e < permissionRows.length; e++) existing[permissionRows[e].userId] = true;

			var newIds = [];
			for (var u = 0; u < userIds.length; u++) {
				if (!existing[userIds[u]]) newIds.push(userIds[u]);
			}

			if (!newIds.length) {
				callback(null);
				return;
			}

			var values = [];
			for (var v = 0; v < newIds.length; v++) values.push([regionId, newIds[v]]);

			this.database.query("INSERT INTO regions_permissions (regionId, userId) VALUES ?", [values], function (err) {
				if (err) {
					console.log("Add Users to protected region database error", err);
					callback("Database error while adding permissions.");
					return;
				}

				var now = new Date();
				this.database.query("UPDATE regions SET modified = ?, modified_by = ? WHERE id = ?", [now, userid, regionId], function (err) {
					if (err) {
						console.log("Add users update region metadata database error", err, regionId);
						callback("Database error while adding permissions.");
						return;
					}

					var entries = [];
					for (var h = 0; h < newIds.length; h++) {
						entries.push({
							regionId: regionId,
							room: room,
							regionOwner: regionOwner,
							action: "permission_added",
							actorId: userid,
							targetUserId: newIds[h],
							createdAt: now
						});
					}

					this.insertRegionHistory(entries, callback);
				}.bind(this));
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.removeUsersToMyProtectedRegion = function removeUsersToMyProtectedRegion(userid, room, userIdArr, regionId, callback) {
	var inputIds = Array.isArray(userIdArr) ? userIdArr : [userIdArr];
	var userIds = [];
	for (var i = 0; i < inputIds.length; i++) {
		var parsedId = parseInt(inputIds[i], 10);
		if (isNaN(parsedId) || parsedId <= 0) {
			console.log("Error: Userid " + userid + " sent nonNumber userId as a permission(2)", userIdArr, room);
			callback("Invalid user id.");
			return;
		}
		if (userIds.indexOf(parsedId) === -1) userIds.push(parsedId);
	}

	if (!userIds.length) {
		callback(null);
		return;
	}

	this.database.query("SELECT id, owner FROM regions WHERE id = ? AND room = ? AND owner = ?", [regionId, room, userid], function (err, rows) {
		if (err) {
			console.log("Remove users region lookup database error", err, userid, regionId, room);
			callback("Database error while removing permissions.");
			return;
		}

		if (!rows || !rows.length) {
			callback("You don't own this region!");
			return;
		}

		var regionOwner = rows[0].owner;
		this.database.query("SELECT userId FROM regions_permissions WHERE regionId = ?", [regionId], function (err, permissionRows) {
			if (err) {
				console.log("Remove users permission lookup database error", err, userid, regionId);
				callback("Database error while removing permissions.");
				return;
			}

			var existing = {};
			permissionRows = permissionRows || [];
			for (var e = 0; e < permissionRows.length; e++) existing[permissionRows[e].userId] = true;

			var removedIds = [];
			for (var u = 0; u < userIds.length; u++) {
				if (existing[userIds[u]]) removedIds.push(userIds[u]);
			}

			if (!removedIds.length) {
				callback(null);
				return;
			}

			var placeholders = [];
			for (var p = 0; p < removedIds.length; p++) placeholders.push("?");
			var deleteArgs = [regionId].concat(removedIds);

			this.database.query("DELETE FROM regions_permissions WHERE regionId = ? AND userId IN (" + placeholders.join(",") + ")", deleteArgs, function (err) {
				if (err) {
					console.log("Remove Users to protected region database error", err);
					callback("Database error while removing permissions.");
					return;
				}

				var now = new Date();
				this.database.query("UPDATE regions SET modified = ?, modified_by = ? WHERE id = ?", [now, userid, regionId], function (err) {
					if (err) {
						console.log("Remove users update region metadata database error", err, regionId);
						callback("Database error while removing permissions.");
						return;
					}

					var entries = [];
					for (var h = 0; h < removedIds.length; h++) {
						entries.push({
							regionId: regionId,
							room: room,
							regionOwner: regionOwner,
							action: "permission_removed",
							actorId: userid,
							targetUserId: removedIds[h],
							createdAt: now
						});
					}

					this.insertRegionHistory(entries, callback);
				}.bind(this));
			}.bind(this));
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.setMinimunRepInProtectedRegion = function setMinimunRepInProtectedRegion(userid, room, repAmount, regionId, callback) {
	var newRep = parseInt(repAmount, 10);
	if (isNaN(newRep) || newRep < 0) {
		callback("Invalid rep amount");
		return;
	}

	this.database.query("SELECT minRepAllowed, owner FROM regions WHERE id = ? AND room = ? AND owner = ?", [regionId, room, userid], function (err, rows) {
		if (err) {
			callback("Database error. Please contact an admin. (GETPREGION)");
			console.log("Set minimum rep region lookup database error", err);
			return;
		}

		if (!rows || !rows.length) {
			callback("You don't own this region!");
			return;
		}

		var oldRep = parseInt(rows[0].minRepAllowed, 10);
		if (oldRep === newRep) {
			callback(null);
			return;
		}

		var now = new Date();
		this.database.query("UPDATE regions SET minRepAllowed = ?, modified = ?, modified_by = ? WHERE owner = ? AND id = ? AND room = ?", [newRep, now, userid, userid, regionId, room], function (err) {
			if (err) {
				callback("Database error. Please contact an admin. (GETPREGION)");
				console.log("Set minimum rep database error", err);
				return;
			}

			this.insertRegionHistory([{
				regionId: regionId,
				room: room,
				regionOwner: userid,
				action: "min_rep_changed",
				actorId: userid,
				oldValue: oldRep,
				newValue: newRep,
				createdAt: now
			}], callback);
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.getUserRole = function getUserRole(userid, callback) {
	this.database.query("SELECT role FROM users WHERE id = ? LIMIT 1", [userid], function (err, rows) {
		if (err) {
			callback(err);
			return;
		}

		callback(null, rows && rows[0] ? (rows[0].role || "user") : null);
	});
};

PlayerDatabase.prototype.isPremiumUser = function isPremiumUser(userid, callback) {
	this.database.query("SELECT 1 FROM premium WHERE userid = ? LIMIT 1", [userid], function (err, rows) {
		if (err) {
			callback(err);
			return;
		}

		callback(null, !!(rows && rows.length));
	});
};

PlayerDatabase.prototype.getCustomEmoteByUser = function getCustomEmoteByUser(userid, callback) {
	this.database.query("SELECT * FROM user_emotes WHERE userid = ? LIMIT 1", [userid], function (err, rows) {
		if (err) {
			callback(err);
			return;
		}

		callback(null, rows && rows[0] ? rows[0] : null);
	});
};

PlayerDatabase.prototype.getPublicCustomEmotes = function getPublicCustomEmotes(callback) {
	this.database.query(
		"SELECT e.name, e.image_id, e.media_type, e.width, e.height, e.frame_count, e.loop_count, e.duration_ms, e.userid, u.last_username AS ownerName " +
		"FROM user_emotes e " +
		"JOIN users u ON u.id = e.userid " +
		"WHERE e.status = 'approved' AND EXISTS (SELECT 1 FROM premium p WHERE p.userid = e.userid) " +
		"ORDER BY e.name ASC",
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}

			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.saveCustomEmote = function saveCustomEmote(userid, data, callback) {
	this.getCustomEmoteByUser(userid, function (err, existing) {
		if (err) {
			console.log("SAVE CUSTOM EMOTE LOOKUP DB ERROR", err, userid);
			callback("Could not save custom emote, a database error occured.");
			return;
		}

		var now = new Date();
		var query = "INSERT INTO user_emotes (userid, name, image_id, media_type, file_size, width, height, frame_count, loop_count, duration_ms, status, rejection_reason, created, updated, reviewed_at, reviewed_by) " +
			"VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?, NULL, NULL) " +
			"ON DUPLICATE KEY UPDATE name = VALUES(name), image_id = VALUES(image_id), media_type = VALUES(media_type), " +
			"file_size = VALUES(file_size), width = VALUES(width), height = VALUES(height), frame_count = VALUES(frame_count), " +
			"loop_count = VALUES(loop_count), duration_ms = VALUES(duration_ms), status = 'pending', rejection_reason = NULL, " +
			"updated = VALUES(updated), reviewed_at = NULL, reviewed_by = NULL";
		var args = [
			userid, data.name, data.imageId, data.mediaType, data.fileSize,
			data.width, data.height, data.frameCount, data.loopCount, data.durationMs,
			now, now
		];

		this.database.query(query, args, function (err) {
			if (err) {
				if (err.code === "ER_DUP_ENTRY") {
					callback("That emote name is already in use.");
					return;
				}

				console.log("SAVE CUSTOM EMOTE DB ERROR", err, userid);
				callback("Could not save custom emote, a database error occured.");
				return;
			}

			this.getCustomEmoteByUser(userid, function (err, saved) {
				if (err || !saved) {
					console.log("SAVE CUSTOM EMOTE LOAD DB ERROR", err, userid);
					callback("Could not load saved custom emote.");
					return;
				}

				callback(null, {
					emote: saved,
					oldImageId: existing ? existing.image_id : null,
					oldMediaType: existing ? existing.media_type : null
				});
			});
		}.bind(this));
	}.bind(this));
};

PlayerDatabase.prototype.listAllCustomEmotes = function listAllCustomEmotes(callback) {
	this.database.query(
		"SELECT e.*, u.last_username AS ownerName FROM user_emotes e " +
		"JOIN users u ON u.id = e.userid " +
		"ORDER BY FIELD(e.status, 'pending', 'rejected', 'approved'), e.updated DESC",
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}

			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.renameCustomEmote = function renameCustomEmote(ownerid, name, adminId, callback) {
	var now = new Date();
	this.database.query(
		"UPDATE user_emotes SET name = ?, updated = ?, reviewed_at = ?, reviewed_by = ? WHERE userid = ?",
		[name, now, now, adminId, ownerid],
		function (err, result) {
			if (err) {
				if (err.code === "ER_DUP_ENTRY") {
					callback("That emote name is already in use.");
					return;
				}

				console.log("RENAME CUSTOM EMOTE DB ERROR", err, ownerid);
				callback("Could not rename custom emote, a database error occured.");
				return;
			}

			if (!result || !result.affectedRows) {
				callback("Custom emote not found.");
				return;
			}

			callback(null);
		}
	);
};

PlayerDatabase.prototype.setCustomEmoteStatus = function setCustomEmoteStatus(ownerid, status, reason, adminId, callback) {
	var now = new Date();
	this.database.query(
		"UPDATE user_emotes SET status = ?, rejection_reason = ?, updated = ?, reviewed_at = ?, reviewed_by = ? WHERE userid = ?",
		[status, reason || null, now, now, adminId, ownerid],
		function (err, result) {
			if (err) {
				console.log("REVIEW CUSTOM EMOTE DB ERROR", err, ownerid, status);
				callback("Could not update custom emote, a database error occured.");
				return;
			}

			if (!result || !result.affectedRows) {
				callback("Custom emote not found.");
				return;
			}

			callback(null);
		}
	);
};

PlayerDatabase.prototype.saveRoomChatMessage = function saveRoomChatMessage(entry, callback) {
	this.database.query(
		"INSERT INTO room_chat_messages (room, type, username, message, userid, socketid, created) VALUES (?, ?, ?, ?, ?, ?, ?)",
		[entry.room, entry.type, entry.user, entry.message, entry.userid == null ? null : entry.userid, entry.id == null ? null : entry.id, entry.timestamp],
		function (err) {
			if (err) {
				console.log("SAVE ROOM CHAT MESSAGE DB ERROR", err, entry.room);
				callback("Could not save room chat message.");
				return;
			}

			callback(null);
		}
	);
};

PlayerDatabase.prototype.getRoomChatHistory = function getRoomChatHistory(room, limit, before, callback) {
	var parsedLimit = parseInt(limit, 10);
	if (!isFinite(parsedLimit) || parsedLimit < 1) parsedLimit = 100;
	if (parsedLimit > 100) parsedLimit = 100;
	var parsedBefore = parseInt(before, 10);
	if (!isFinite(parsedBefore) || parsedBefore < 1) parsedBefore = 0;

	var query = "SELECT id, type, username, message, userid, socketid, created FROM room_chat_messages WHERE room = ?";
	var args = [room];
	if (parsedBefore > 0) {
		query += " AND id < ?";
		args.push(parsedBefore);
	}
	query += " ORDER BY created DESC, id DESC LIMIT ?";
	args.push(parsedLimit + 1);

	this.database.query(query, args, function (err, rows) {
		if (err) {
			console.log("GET ROOM CHAT HISTORY DB ERROR", err, room);
			callback("Could not load room chat history.");
			return;
		}

		rows = rows || [];
		var hasMore = rows.length > parsedLimit;
		if (hasMore) rows = rows.slice(0, parsedLimit);

		var history = [];
		for (var k = rows.length - 1; k >= 0; k--) {
			var row = rows[k];
			var entry = {
				historyId: Number(row.id),
				type: row.type,
				user: row.username,
				message: row.message,
				timestamp: Number(row.created)
			};
			if (row.userid != null) entry.userid = row.userid;
			if (row.socketid != null) entry.id = row.socketid;
			history.push(entry);
		}

		callback(null, { messages: history, hasMore: hasMore });
	});
};

PlayerDatabase.prototype.countPublicProfiles = function countPublicProfiles(callback) {
	this.database.query("SELECT COUNT(*) AS count FROM users WHERE last_username IS NOT NULL AND last_username <> ''", [], function (err, rows) {
		if (err) {
			console.log("COUNT PUBLIC PROFILES DB ERROR", err);
			callback("Database error.");
			return;
		}
		callback(null, rows && rows[0] ? parseInt(rows[0].count, 10) || 0 : 0);
	});
};

PlayerDatabase.prototype.getPublicProfilesForSitemap = function getPublicProfilesForSitemap(limit, offset, callback) {
	limit = parseInt(limit, 10);
	offset = parseInt(offset, 10);
	if (!isFinite(limit) || limit < 1) limit = 5000;
	if (limit > 5000) limit = 5000;
	if (!isFinite(offset) || offset < 0) offset = 0;
	this.database.query(
		"SELECT id, last_username, last_online FROM users WHERE last_username IS NOT NULL AND last_username <> '' ORDER BY id ASC LIMIT ? OFFSET ?",
		[limit, offset],
		function (err, rows) {
			if (err) {
				console.log("GET PUBLIC PROFILES FOR SITEMAP DB ERROR", err);
				callback("Database error.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.getLatestPublicDrawings = function getLatestPublicDrawings(limit, callback) {
	limit = parseInt(limit, 10);
	if (!isFinite(limit) || limit < 1) limit = 5;
	if (limit > 10) limit = 10;
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> '')) " +
		"ORDER BY p.created DESC, p.id DESC LIMIT ?",
		[limit],
		function (err, rows) {
			if (err) {
				console.log("GET LATEST PUBLIC DRAWINGS DB ERROR", err);
				callback("Could not load latest drawings.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.getRandomPublicDrawing = function getRandomPublicDrawing(callback) {
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> '')) " +
		"ORDER BY RAND() LIMIT 1",
		[],
		function (err, rows) {
			if (err) {
				console.log("GET RANDOM PUBLIC DRAWING DB ERROR", err);
				callback("Could not load a random artwork.");
				return;
			}
			callback(null, rows && rows[0] ? rows[0] : null);
		}
	);
};

PlayerDatabase.prototype.getTopPublicDrawings = function getTopPublicDrawings(limit, callback) {
	limit = parseInt(limit, 10);
	if (!isFinite(limit) || limit < 1) limit = 5;
	if (limit > 10) limit = 10;
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created, " +
		"(SELECT COUNT(*) FROM imagepost_likes l WHERE l.postid = p.id) AS likeCount, " +
		"(SELECT COUNT(*) FROM imagepost_comments c WHERE c.postid = p.id AND c.deleted_at IS NULL) AS commentCount " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> '')) " +
		"ORDER BY likeCount DESC, commentCount DESC, p.created DESC, p.id DESC LIMIT ?",
		[limit],
		function (err, rows) {
			if (err) {
				console.log("GET TOP PUBLIC DRAWINGS DB ERROR", err);
				callback("Could not load top drawings.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.searchPublicDrawings = function searchPublicDrawings(query, limit, callback) {
	var cleanQuery = typeof query === "string" ? query.trim().slice(0, 64) : "";
	if (!cleanQuery) {
		callback(null, []);
		return;
	}
	limit = parseInt(limit, 10);
	if (!isFinite(limit) || limit < 1) limit = 5;
	if (limit > 10) limit = 10;
	var pattern = "%" + cleanQuery.replace(/[\\%_]/g, "\\$&") + "%";
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> '')) " +
		"AND (p.story LIKE ? OR u.last_username LIKE ?) " +
		"ORDER BY p.created DESC, p.id DESC LIMIT ?",
		[pattern, pattern, limit],
		function (err, rows) {
			if (err) {
				console.log("SEARCH PUBLIC DRAWINGS DB ERROR", err);
				callback("Could not search drawings.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.getTopPublicDrawingsSince = function getTopPublicDrawingsSince(since, limit, callback) {
	var sinceDate = since instanceof Date ? since : new Date(since);
	if (isNaN(sinceDate.getTime())) {
		callback(null, []);
		return;
	}
	limit = parseInt(limit, 10);
	if (!isFinite(limit) || limit < 1) limit = 5;
	if (limit > 10) limit = 10;
	this.database.query(
		"SELECT p.id, p.userid, u.last_username, p.image, p.story, p.created, " +
		"(SELECT COUNT(*) FROM imagepost_likes l WHERE l.postid = p.id) AS likeCount, " +
		"(SELECT COUNT(*) FROM imagepost_comments c WHERE c.postid = p.id AND c.deleted_at IS NULL) AS commentCount " +
		"FROM imageposts p JOIN users u ON p.userid = u.id " +
		"WHERE p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> '')) " +
		"AND p.created >= ? " +
		"ORDER BY likeCount DESC, commentCount DESC, p.created DESC, p.id DESC LIMIT ?",
		[sinceDate, limit],
		function (err, rows) {
			if (err) {
				console.log("GET TOP PUBLIC DRAWINGS SINCE DB ERROR", err);
				callback("Could not load weekly drawings.");
				return;
			}
			callback(null, rows || []);
		}
	);
};

PlayerDatabase.prototype.getDiscordEventState = function getDiscordEventState(key, callback) {
	this.database.query(
		"SELECT state_value FROM discord_event_state WHERE state_key = ? LIMIT 1",
		[key],
		function (err, rows) {
			if (err) {
				console.log("GET DISCORD EVENT STATE DB ERROR", err, key);
				callback("Could not load Discord event state.");
				return;
			}
			callback(null, rows && rows[0] ? rows[0].state_value : null);
		}
	);
};

PlayerDatabase.prototype.setDiscordEventState = function setDiscordEventState(key, value, callback) {
	this.database.query(
		"INSERT INTO discord_event_state (state_key, state_value, updated_at) VALUES (?, ?, ?) " +
		"ON DUPLICATE KEY UPDATE state_value = VALUES(state_value), updated_at = VALUES(updated_at)",
		[key, value == null ? null : String(value), new Date()],
		function (err) {
			if (err) {
				console.log("SET DISCORD EVENT STATE DB ERROR", err, key);
				callback("Could not save Discord event state.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getDiscordLink = function getDiscordLink(userid, callback) {
	this.database.query(
		"SELECT discord_user_id, discord_username, discord_avatar, show_profile_badge, linked_at FROM discord_account_links WHERE userid = ? LIMIT 1",
		[userid],
		function (err, rows) {
			if (err) {
				console.log("GET DISCORD LINK DB ERROR", err, userid);
				callback("Could not load Discord link.");
				return;
			}
			if (!rows || !rows[0]) {
				callback(null, null);
				return;
			}
			var row = rows[0];
			callback(null, {
				discordUserId: String(row.discord_user_id),
				username: row.discord_username || "",
				avatar: row.discord_avatar || null,
				showProfileBadge: !!row.show_profile_badge,
				linkedAt: row.linked_at
			});
		}
	);
};

PlayerDatabase.prototype.setDiscordProfileBadge = function setDiscordProfileBadge(userid, show, callback) {
	this.database.query(
		"UPDATE discord_account_links SET show_profile_badge = ? WHERE userid = ?",
		[show ? 1 : 0, userid],
		function (err) {
			if (err) {
				console.log("SET DISCORD PROFILE BADGE DB ERROR", err, userid);
				callback("Could not update Discord profile badge.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getAnonDrawUserByDiscordId = function getAnonDrawUserByDiscordId(discordUserId, callback) {
	var discordId = String(discordUserId == null ? "" : discordUserId).trim();
	if (!/^\d{1,64}$/.test(discordId)) {
		callback(null, null);
		return;
	}
	this.database.query(
		"SELECT l.userid, u.last_username FROM discord_account_links l JOIN users u ON u.id = l.userid WHERE l.discord_user_id = ? LIMIT 1",
		[discordId],
		function (err, rows) {
			if (err) {
				console.log("GET ANONDRAW USER BY DISCORD ID DB ERROR", err, discordId);
				callback("Could not load linked AnonDraw account.");
				return;
			}
			if (!rows || !rows[0]) {
				callback(null, null);
				return;
			}
			callback(null, {
				userid: Number(rows[0].userid),
				username: rows[0].last_username || ("User " + rows[0].userid)
			});
		}
	);
};

PlayerDatabase.prototype.getDiscordRoleConnectionStats = function getDiscordRoleConnectionStats(userid, callback) {
	this.database.query(
		"SELECT u.id, u.last_username, " +
		"EXISTS(SELECT 1 FROM premium p WHERE p.userid = u.id) AS premium, " +
		"(SELECT COUNT(*) FROM imageposts p WHERE p.userid = u.id AND p.posttype = 'story' AND p.deleted_at IS NULL AND p.nsfw = 0 AND p.search_indexable = 1 " +
		"AND ((p.image IS NOT NULL AND p.image <> '') OR (p.story IS NOT NULL AND p.story <> ''))) AS publicPosts " +
		"FROM users u WHERE u.id = ? LIMIT 1",
		[userid],
		function (err, rows) {
			if (err) {
				console.log("GET DISCORD ROLE CONNECTION STATS DB ERROR", err, userid);
				callback("Could not load Discord role connection stats.");
				return;
			}
			if (!rows || !rows[0]) {
				callback(null, null);
				return;
			}
			callback(null, {
				userid: Number(rows[0].id),
				username: rows[0].last_username || ("User " + rows[0].id),
				premium: !!rows[0].premium,
				artworks: Number(rows[0].publicPosts) || 0
			});
		}
	);
};

PlayerDatabase.prototype.linkDiscordAccount = function linkDiscordAccount(userid, discordUser, callback) {
	var discordId = discordUser && discordUser.id ? String(discordUser.id) : "";
	if (!discordId || !/^\d+$/.test(discordId) || discordId.length > 64) {
		callback("Invalid Discord account.");
		return;
	}
	var username = discordUser && discordUser.username ? String(discordUser.username).slice(0, 128) : "";
	var avatar = discordUser && typeof discordUser.avatar === "string" ? discordUser.avatar.slice(0, 256) : null;
	var self = this;
	this.database.query(
		"SELECT userid FROM discord_account_links WHERE discord_user_id = ? AND userid <> ? LIMIT 1",
		[discordId, userid],
		function (lookupErr, rows) {
			if (lookupErr) {
				console.log("LINK DISCORD ACCOUNT LOOKUP DB ERROR", lookupErr, userid);
				callback("Could not link Discord account.");
				return;
			}
			if (rows && rows.length) {
				callback("That Discord account is already linked to another AnonDraw account.");
				return;
			}
			self.database.query(
				"INSERT INTO discord_account_links (userid, discord_user_id, discord_username, discord_avatar, linked_at) " +
				"VALUES (?, ?, ?, ?, ?) " +
				"ON DUPLICATE KEY UPDATE discord_user_id = VALUES(discord_user_id), discord_username = VALUES(discord_username), " +
				"discord_avatar = VALUES(discord_avatar), updated_at = CURRENT_TIMESTAMP",
				[userid, discordId, username, avatar, new Date()],
				function (err) {
					if (err) {
						if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) {
							callback("That Discord account is already linked to another AnonDraw account.");
							return;
						}
						console.log("LINK DISCORD ACCOUNT DB ERROR", err, userid);
						callback("Could not link Discord account.");
						return;
					}
					callback(null);
				}
			);
		}
	);
};

PlayerDatabase.prototype.unlinkDiscordAccount = function unlinkDiscordAccount(userid, callback) {
	this.database.query("DELETE FROM discord_account_links WHERE userid = ?", [userid], function (err) {
		if (err) {
			console.log("UNLINK DISCORD ACCOUNT DB ERROR", err, userid);
			callback("Could not unlink Discord account.");
			return;
		}
		callback(null);
	});
};

PlayerDatabase.prototype.createNotification = function createNotification(notification, callback) {
	var self = this;
	callback = callback || function () {};
	if (notification && notification.type === "message") {
		this.database.query(
			"DELETE FROM social_notifications WHERE userid = ? AND actorid = ? AND type = 'message' AND isRead = 0",
			[notification.userid, notification.actorid],
			function (err) {
				if (err) console.log("CREATE MESSAGE NOTIFICATION CLEANUP ERROR", err);
				insertNotificationRows(self.database, [notification], callback);
			}
		);
		return;
	}
	insertNotificationRows(this.database, [notification], callback);
};

PlayerDatabase.prototype.getUnreadNotificationCount = function getUnreadNotificationCount(userid, callback) {
	this.database.query(
		"SELECT COUNT(*) AS unreadCount FROM social_notifications n " +
		"LEFT JOIN imageposts p ON p.id = n.postid LEFT JOIN imagepost_comments c ON c.id = n.commentid " +
		"WHERE n.userid = ? AND n.isRead = 0 " +
		"AND (n.postid IS NULL OR (p.id IS NOT NULL AND p.deleted_at IS NULL)) " +
		"AND (n.commentid IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL)) " +
		"AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blockerid = n.userid AND ub.blockedid = n.actorid)",
		[userid],
		function (err, rows) {
			if (err) {
				console.log("GETUNREADNOTIFICATIONS DB ERROR", err, userid);
				callback(err);
				return;
			}
			callback(null, Number(rows && rows[0] && rows[0].unreadCount) || 0);
		}
	);
};

PlayerDatabase.prototype.getNotifications = function getNotifications(userid, limit, offset, callback) {
	var self = this;
	limit = parseInt(limit, 10);
	if (isNaN(limit) || limit < 1) limit = 20;
	if (limit > 50) limit = 50;
	offset = parseInt(offset, 10);
	if (isNaN(offset) || offset < 0) offset = 0;
	if (offset > 1000) offset = 1000;

	var query = "SELECT n.id, n.actorid, n.type, n.postid, n.commentid, n.preview, n.created, n.isRead, a.last_username AS actorName " +
		"FROM social_notifications n LEFT JOIN users a ON a.id = n.actorid " +
		"LEFT JOIN imageposts p ON p.id = n.postid LEFT JOIN imagepost_comments c ON c.id = n.commentid " +
		"WHERE n.userid = ? " +
		"AND (n.postid IS NULL OR (p.id IS NOT NULL AND p.deleted_at IS NULL)) " +
		"AND (n.commentid IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL)) " +
		"AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blockerid = n.userid AND ub.blockedid = n.actorid) " +
		"ORDER BY n.created DESC, n.id DESC LIMIT " + (limit + 1) + " OFFSET " + offset;

	this.database.query(query, [userid], function (err, rows) {
		if (err) {
			console.log("GETNOTIFICATIONS DB ERROR", err, userid);
			callback("Could not load notifications.");
			return;
		}

		rows = rows || [];
		var hasMore = rows.length > limit;
		if (hasMore) rows = rows.slice(0, limit);
		var notifications = [];
		for (var k = 0; k < rows.length; k++) {
			var row = rows[k];
			notifications.push({
				id: row.id,
				actorId: row.actorid || null,
				actorName: row.actorName || (row.actorid ? "User " + row.actorid : "Someone"),
				type: row.type,
				postId: row.postid || null,
				commentId: row.commentid || null,
				preview: row.preview || "",
				created: row.created,
				isRead: sqlBit(row.isRead)
			});
		}

		self.getUnreadNotificationCount(userid, function (countErr, unreadCount) {
			callback(null, {
				notifications: notifications,
				hasMore: hasMore,
				unreadCount: countErr ? 0 : unreadCount
			});
		});
	});
};

PlayerDatabase.prototype.markNotificationsRead = function markNotificationsRead(userid, notificationId, callback) {
	if (typeof notificationId === "function") {
		callback = notificationId;
		notificationId = null;
	}
	var self = this;
	var id = parseInt(notificationId, 10);
	if (isNaN(id) || id < 1) id = null;
	var query = id
		? "UPDATE social_notifications SET isRead = 1 WHERE userid = ? AND id = ? AND isRead = 0"
		: "UPDATE social_notifications SET isRead = 1 WHERE userid = ? AND isRead = 0";
	var args = id ? [userid, id] : [userid];
	this.database.query(query, args, function (err, result) {
		if (err) {
			console.log("MARKNOTIFICATIONSREAD DB ERROR", err, userid);
			callback("Could not update notifications.");
			return;
		}
		self.getUnreadNotificationCount(userid, function (countErr, unreadCount) {
			callback(null, {
				marked: result && result.affectedRows != null ? result.affectedRows : 0,
				unreadCount: countErr ? 0 : unreadCount
			});
		});
	});
};

PlayerDatabase.prototype.markMessageNotificationsRead = function markMessageNotificationsRead(userid, actorId, callback) {
	if (typeof actorId === "function") {
		callback = actorId;
		actorId = null;
	}
	callback = callback || function () {};
	var query = actorId
		? "UPDATE social_notifications SET isRead = 1 WHERE userid = ? AND actorid = ? AND type = 'message' AND isRead = 0"
		: "UPDATE social_notifications SET isRead = 1 WHERE userid = ? AND type = 'message' AND isRead = 0";
	var args = actorId ? [userid, actorId] : [userid];
	this.database.query(query, args, function (err) {
		if (err) console.log("MARKMESSAGENOTIFICATIONSREAD DB ERROR", err, userid);
		callback(err || null);
	});
};

PlayerDatabase.prototype.canMessage = function canMessage(fromId, toId, callback) {
	this.database.query(
		"SELECT COALESCE((SELECT allow_messages FROM user_privacy WHERE userid = ?), 'everyone') AS allowMessages, " +
		"EXISTS(SELECT 1 FROM user_blocks WHERE (blockerid = ? AND blockedid = ?) OR (blockerid = ? AND blockedid = ?)) AS blocked, " +
		"EXISTS(SELECT 1 FROM friendlist WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AS isFriend",
		[toId, fromId, toId, toId, fromId, fromId, toId, toId, fromId],
		function (err, rows) {
			if (err) {
				console.log("CANMESSAGE DB ERROR", err, fromId, toId);
				callback("Could not send message, a database error occured.");
				return;
			}
			var row = (rows && rows[0]) || {};
			if (sqlBit(row.blocked)) {
				callback("You cannot message this user.");
				return;
			}
			var allow = String(row.allowMessages || "everyone");
			if (allow === "nobody") {
				callback("This user is not accepting messages.");
				return;
			}
			if (allow === "friends" && !sqlBit(row.isFriend)) {
				callback("You can only message friends.");
				return;
			}
			callback(null);
		}
	);
};

PlayerDatabase.prototype.getFriendSuggestions = function getFriendSuggestions(userid, limit, callback) {
	if (typeof limit === "function") {
		callback = limit;
		limit = 6;
	}
	limit = parseInt(limit, 10);
	if (isNaN(limit) || limit < 1) limit = 6;
	if (limit > 12) limit = 12;
	var self = this;

	var exclude = "u.id <> ? AND NOT EXISTS (SELECT 1 FROM friendlist f WHERE (f.from_id = ? AND f.to_id = u.id) OR (f.from_id = u.id AND f.to_id = ?)) " +
		"AND NOT EXISTS (SELECT 1 FROM friend_requests fr WHERE (fr.from_id = ? AND fr.to_id = u.id) OR (fr.from_id = u.id AND fr.to_id = ?)) " +
		"AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = u.id) OR (ub.blockerid = u.id AND ub.blockedid = ?)) " +
		"AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE (um.blockerid = ? AND um.blockedid = u.id) OR (um.blockerid = u.id AND um.blockedid = ?))";
	var excludeArgs = [userid, userid, userid, userid, userid, userid, userid, userid, userid];

	var mutualSql = "SELECT u.id, u.last_username, COUNT(DISTINCT f2.to_id) AS mutualCount, " +
		"CASE WHEN COALESCE(pr.show_online, 1) = 1 AND u.last_online >= DATE_SUB(NOW(), INTERVAL 5 MINUTE) THEN 1 ELSE 0 END AS online, " +
		"u.last_online FROM friendlist f1 JOIN friendlist f2 ON f2.from_id = f1.to_id JOIN users u ON u.id = f2.to_id " +
		"LEFT JOIN user_privacy pr ON pr.userid = u.id " +
		"WHERE f1.from_id = ? AND u.last_username IS NOT NULL AND u.last_username <> '' AND " + exclude +
		" GROUP BY u.id, u.last_username, u.last_online, pr.show_online " +
		"ORDER BY mutualCount DESC, online DESC, u.last_online DESC, u.id ASC LIMIT ?";

	this.database.query(mutualSql, [userid].concat(excludeArgs, [limit]), function (err, rows) {
		if (err) {
			console.log("GETFRIENDSUGGESTIONS MUTUAL DB ERROR", err, userid);
			rows = [];
		}
		var suggestions = [];
		var seen = Object.create(null);
		function addRows (list, fallback) {
			list = list || [];
			for (var k = 0; k < list.length && suggestions.length < limit; k++) {
				var row = list[k];
				if (!row || row.id == null || seen[String(row.id)]) continue;
				seen[String(row.id)] = true;
				suggestions.push({
					id: row.id,
					last_username: row.last_username || ("User " + row.id),
					mutualFriendCount: fallback ? 0 : (Number(row.mutualCount) || 0),
					online: sqlBit(row.online),
					last_online: sqlBit(row.online) ? row.last_online : null
				});
			}
		}
		addRows(rows, false);
		if (suggestions.length >= limit) {
			callback(null, { users: suggestions });
			return;
		}

		var recentSql = "SELECT u.id, u.last_username, 0 AS mutualCount, " +
			"CASE WHEN COALESCE(pr.show_online, 1) = 1 AND u.last_online >= DATE_SUB(NOW(), INTERVAL 5 MINUTE) THEN 1 ELSE 0 END AS online, " +
			"u.last_online FROM users u LEFT JOIN user_privacy pr ON pr.userid = u.id " +
			"WHERE u.last_username IS NOT NULL AND u.last_username <> '' AND " + exclude +
			" ORDER BY online DESC, (u.last_online IS NOT NULL) DESC, u.last_online DESC, u.id DESC LIMIT ?";
		self.database.query(recentSql, excludeArgs.concat([limit + 1]), function (recentErr, recentRows) {
			if (recentErr) {
				console.log("GETFRIENDSUGGESTIONS RECENT DB ERROR", recentErr, userid);
				recentRows = [];
			}
			addRows(recentRows, true);
			callback(null, { users: suggestions });
		});
	});
};

PlayerDatabase.prototype.getPrivacySettings = function getPrivacySettings(userid, callback) {
	this.database.query(
		"SELECT allow_messages, allow_comments, show_online FROM user_privacy WHERE userid = ? LIMIT 1",
		[userid],
		function (err, rows) {
			if (err) {
				console.log("GETPRIVACYSETTINGS DB ERROR", err, userid);
				callback("Could not load privacy settings.");
				return;
			}
			var row = (rows && rows[0]) || {};
			callback(null, {
				allowMessages: row.allow_messages || "everyone",
				allowComments: row.allow_comments || "everyone",
				showOnline: row.show_online === undefined ? true : sqlBit(row.show_online)
			});
		}
	);
};

PlayerDatabase.prototype.setPrivacySettings = function setPrivacySettings(userid, settings, callback) {
	settings = settings || {};
	var allowMessages = String(settings.allowMessages || "everyone");
	var allowComments = String(settings.allowComments || "everyone");
	var allowValues = { everyone: true, friends: true, nobody: true };
	if (!allowValues[allowMessages] || !allowValues[allowComments]) {
		callback("Invalid privacy setting.");
		return;
	}
	var showOnline = settings.showOnline === undefined ? true : !!settings.showOnline;
	this.database.query(
		"INSERT INTO user_privacy (userid, allow_messages, allow_comments, show_online, updated) VALUES (?, ?, ?, ?, ?) " +
		"ON DUPLICATE KEY UPDATE allow_messages = VALUES(allow_messages), allow_comments = VALUES(allow_comments), show_online = VALUES(show_online), updated = VALUES(updated)",
		[userid, allowMessages, allowComments, showOnline ? 1 : 0, new Date()],
		function (err) {
			if (err) {
				console.log("SETPRIVACYSETTINGS DB ERROR", err, userid);
				callback("Could not save privacy settings.");
				return;
			}
			callback(null, {
				allowMessages: allowMessages,
				allowComments: allowComments,
				showOnline: showOnline
			});
		}
	);
};

PlayerDatabase.prototype.setProfileLinks = function setProfileLinks(userid, links, callback) {
	links = links || {};
	var website = normalizeSocialLink(links.website || "");
	var github = normalizeSocialLink(links.github || "");
	var x = normalizeSocialLink(links.x || "");
	var discord = normalizeSocialLink(links.discord || "");
	if (website === null || github === null || x === null || discord === null) {
		callback("Profile links must be valid http(s) URLs (max 255 characters).");
		return;
	}
	this.database.query(
		"UPDATE users SET profile_website = ?, profile_github = ?, profile_x = ?, profile_discord = ? WHERE id = ?",
		[website, github, x, discord, userid],
		function (err) {
			if (err) {
				console.log("SETPROFILELINKS DB ERROR", err, userid);
				callback("Could not save profile links.");
				return;
			}
			callback(null, { website: website, github: github, x: x, discord: discord });
		}
	);
};

PlayerDatabase.prototype.setBlock = function setBlock(userid, targetid, blocked, callback) {
	var self = this;
	if (Number(userid) === Number(targetid)) {
		callback("You cannot block yourself.");
		return;
	}
	this.database.query("SELECT id FROM users WHERE id = ? LIMIT 1", [targetid], function (err, rows) {
		if (err) {
			console.log("SETBLOCK USER DB ERROR", err, userid, targetid);
			callback("Could not update block, a database error occured.");
			return;
		}
		if (!rows || !rows[0]) {
			callback("User not found.");
			return;
		}
		if (!blocked) {
			self.database.query("DELETE FROM user_blocks WHERE blockerid = ? AND blockedid = ?", [userid, targetid], function (delErr) {
				if (delErr) {
					console.log("UNBLOCKUSER DB ERROR", delErr, userid, targetid);
					callback("Could not update block, a database error occured.");
					return;
				}
				callback(null, { blocked: false });
			});
			return;
		}
		self.database.query(
			"INSERT IGNORE INTO user_blocks (blockerid, blockedid, created) VALUES (?, ?, ?); " +
			"DELETE FROM friendlist WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?); " +
			"DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?); " +
			"DELETE FROM social_notifications WHERE userid = ? AND actorid = ?",
			[userid, targetid, new Date(), userid, targetid, targetid, userid, userid, targetid, targetid, userid, userid, targetid],
			function (blockErr) {
				if (blockErr) {
					console.log("BLOCKUSER DB ERROR", blockErr, userid, targetid);
					callback("Could not update block, a database error occured.");
					return;
				}
				callback(null, { blocked: true });
			}
		);
	});
};

PlayerDatabase.prototype.setMute = function setMute(userid, targetid, muted, callback) {
	var self = this;
	if (Number(userid) === Number(targetid)) {
		callback("You cannot mute yourself.");
		return;
	}
	this.database.query("SELECT id FROM users WHERE id = ? LIMIT 1", [targetid], function (err, rows) {
		if (err) {
			console.log("SETMUTE USER DB ERROR", err, userid, targetid);
			callback("Could not update mute, a database error occured.");
			return;
		}
		if (!rows || !rows[0]) {
			callback("User not found.");
			return;
		}
		var query = muted
			? "INSERT IGNORE INTO user_mutes (blockerid, blockedid, created) VALUES (?, ?, ?)"
			: "DELETE FROM user_mutes WHERE blockerid = ? AND blockedid = ?";
		var args = muted ? [userid, targetid, new Date()] : [userid, targetid];
		self.database.query(query, args, function (muteErr) {
			if (muteErr) {
				console.log("SETMUTE DB ERROR", muteErr, userid, targetid);
				callback("Could not update mute, a database error occured.");
				return;
			}
			callback(null, { muted: !!muted });
		});
	});
};

PlayerDatabase.prototype.reportUser = function reportUser(userid, targetid, reason, callback) {
	if (Number(userid) === Number(targetid)) {
		callback("You cannot report yourself.");
		return;
	}
	var self = this;
	reason = String(reason || "").replace(/\s+/g, " ").trim();
	if (reason.length > 255) reason = reason.slice(0, 255);
	this.database.query("SELECT id FROM users WHERE id = ? LIMIT 1", [targetid], function (err, rows) {
		if (err) {
			console.log("REPORTUSER USER DB ERROR", err, userid, targetid);
			callback("Could not report user, a database error occured.");
			return;
		}
		if (!rows || !rows[0]) {
			callback("User not found.");
			return;
		}
		self.database.query(
			"INSERT INTO user_reports (userid, targetid, reason, created) VALUES (?, ?, ?, ?)",
			[userid, targetid, reason, new Date()],
			function (insertErr) {
				if (insertErr) {
					if (insertErr.code === "ER_DUP_ENTRY" || insertErr.errno === 1062) {
						callback("You already reported this user.");
						return;
					}
					console.log("REPORTUSER INSERT DB ERROR", insertErr, userid, targetid);
					callback("Could not report user, a database error occured.");
					return;
				}
				callback(null);
			}
		);
	});
};

PlayerDatabase.prototype.getProfileActivity = function getProfileActivity(userid, viewerId, limit, offset, callback) {
	limit = parseInt(limit, 10);
	if (isNaN(limit) || limit < 1) limit = 10;
	if (limit > 30) limit = 30;
	offset = parseInt(offset, 10);
	if (isNaN(offset) || offset < 0) offset = 0;
	if (offset > 1000) offset = 1000;

	var query = "SELECT c.id, c.postid, c.story, c.created, p.userid AS postAuthorId, pu.last_username AS postAuthorName " +
		"FROM imagepost_comments c JOIN imageposts p ON p.id = c.postid AND p.deleted_at IS NULL AND p.posttype = 'story' " +
		"JOIN users pu ON pu.id = p.userid " +
		"WHERE c.userid = ? AND c.deleted_at IS NULL";
	var args = [userid];
	if (viewerId) {
		query += " AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blockerid = ? AND ub.blockedid = c.userid) OR (ub.blockerid = c.userid AND ub.blockedid = ?))" +
			" AND NOT EXISTS (SELECT 1 FROM user_mutes um WHERE um.blockerid = ? AND um.blockedid = c.userid)" +
			" AND NOT EXISTS (SELECT 1 FROM user_mutes um2 WHERE um2.blockerid = ? AND um2.blockedid = p.userid)";
		args.push(viewerId, viewerId, viewerId, viewerId);
	}
	query += " ORDER BY c.created DESC, c.id DESC LIMIT " + (limit + 1) + " OFFSET " + offset;

	this.database.query(query, args, function (err, rows) {
		if (err) {
			console.log("GETPROFILEACTIVITY DB ERROR", err, userid);
			callback("Could not load profile activity.");
			return;
		}
		rows = rows || [];
		var hasMore = rows.length > limit;
		if (hasMore) rows = rows.slice(0, limit);
		var activity = rows.map(function (row) {
			return {
				type: "comment",
				commentId: row.id,
				postId: row.postid,
				preview: notificationPreview(row.story),
				created: row.created,
				postAuthorId: row.postAuthorId,
				postAuthorName: row.postAuthorName
			};
		});
		callback(null, { activity: activity, hasMore: hasMore });
	});
};

module.exports = PlayerDatabase;
