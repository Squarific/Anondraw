var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function pad2(value) {
	return value < 10 ? "0" + value : String(value);
}

function formatUtc(date) {
	return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate()) + " " +
		pad2(date.getUTCHours()) + ":" + pad2(date.getUTCMinutes()) + ":" + pad2(date.getUTCSeconds());
}

function parseUtc(value) {
	if (!value) return null;
	if (value instanceof Date) {
		if (isNaN(value.getTime())) return new Date(NaN);
		// mysql parses DATETIME values into local Date objects using the stored
		// UTC calendar fields. Rebuild the same fields as a UTC instant so phase
		// checks and formatting do not shift by the server timezone offset.
		return new Date(Date.UTC(
			value.getFullYear(),
			value.getMonth(),
			value.getDate(),
			value.getHours(),
			value.getMinutes(),
			value.getSeconds(),
			value.getMilliseconds()
		));
	}
	var match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/.exec(String(value));
	if (!match) return new Date(value);
	return new Date(Date.UTC(
		parseInt(match[1], 10),
		parseInt(match[2], 10) - 1,
		parseInt(match[3], 10),
		parseInt(match[4] || "0", 10),
		parseInt(match[5] || "0", 10),
		parseInt(match[6] || "0", 10)
	));
}

function formatReadableDate(date) {
	if (!date) return "Unknown";
	return MONTHS[date.getUTCMonth()] + " " + date.getUTCDate() + ", " + date.getUTCFullYear() + " UTC";
}

function contestSchedule(year, month) {
	return {
		entryStart: new Date(Date.UTC(year, month - 1, 1, 0, 0, 0)),
		entryEnd: new Date(Date.UTC(year, month - 1, 21, 23, 59, 59)),
		votingStart: new Date(Date.UTC(year, month - 1, 22, 0, 0, 0)),
		votingEnd: new Date(Date.UTC(year, month - 1, 27, 23, 59, 59))
	};
}

function nextMonthDate(year, month) {
	return new Date(Date.UTC(year, month, 1, 0, 0, 0));
}

function phaseFor(contest, now) {
	var entryStart = parseUtc(contest.entry_start);
	var entryEnd = parseUtc(contest.entry_end);
	var votingStart = parseUtc(contest.voting_start);
	var votingEnd = parseUtc(contest.voting_end);

	if (now < entryStart) return "upcoming";
	if (now <= entryEnd) return "entry";
	if (now < votingStart) return "between";
	if (now <= votingEnd) return "voting";
	if (contest.finalized_at) return "finalized";
	return "ended";
}

function formatContest(contest, now) {
	return {
		id: contest.id,
		year: contest.year,
		month: contest.month,
		theme: contest.theme,
		phase: phaseFor(contest, now),
		entryStart: parseUtc(contest.entry_start),
		entryEnd: parseUtc(contest.entry_end),
		votingStart: parseUtc(contest.voting_start),
		votingEnd: parseUtc(contest.voting_end),
		finalizedAt: contest.finalized_at ? parseUtc(contest.finalized_at) : null
	};
}

function ContestManager(database) {
	this.database = database;
	this.finalizing = false;
	this.finalizeCallbacks = [];
}

ContestManager.prototype.start = function start(intervalMs) {
	var self = this;
	function tick() {
		self.prepare(function (err) {
			if (err) console.log("[CONTEST][TICK][ERROR]", err);
		});
	}
	tick();
	setInterval(tick, intervalMs || 60 * 1000);
};

ContestManager.prototype.getContestByYearMonth = function getContestByYearMonth(year, month, callback) {
	this.database.query("SELECT * FROM contests WHERE year = ? AND month = ? LIMIT 1", [year, month], function (err, rows) {
		if (err) {
			callback(err);
			return;
		}
		callback(null, rows && rows[0]);
	});
};

ContestManager.prototype.insertContestForMonth = function insertContestForMonth(year, month, callback) {
	var self = this;
	var schedule = contestSchedule(year, month);
	var fields = [
		year,
		month,
		formatUtc(schedule.entryStart),
		formatUtc(schedule.entryEnd),
		formatUtc(schedule.votingStart),
		formatUtc(schedule.votingEnd)
	];
	var insertWithTheme = "INSERT IGNORE INTO contests " +
		"(year, month, themeId, theme, entry_start, entry_end, voting_start, voting_end, finalized_at) " +
		"SELECT ?, ?, t.id, t.theme, ?, ?, ?, ?, NULL FROM contest_themes t " +
		"WHERE t.active = 1 ORDER BY (t.last_used_at IS NOT NULL), t.last_used_at ASC, t.id ASC LIMIT 1";

	function fetchExisting() {
		self.getContestByYearMonth(year, month, function (err, row) {
			if (err) {
				callback("Could not load contest: " + err);
				return;
			}
			if (row) {
				callback(null, row);
				return;
			}

			// Safety fallback if no active theme exists.
			var fallbackFields = [
				year,
				month,
				formatUtc(schedule.entryStart),
				formatUtc(schedule.entryEnd),
				formatUtc(schedule.votingStart),
				formatUtc(schedule.votingEnd)
			];
			self.database.query(
				"INSERT IGNORE INTO contests " +
				"(year, month, themeId, theme, entry_start, entry_end, voting_start, voting_end, finalized_at) " +
				"VALUES (?, ?, NULL, 'Open theme', ?, ?, ?, ?, NULL)",
				fallbackFields,
				function (err) {
					if (err) {
						callback("Could not create contest: " + err);
						return;
					}
					self.getContestByYearMonth(year, month, function (err, row) {
						if (err) callback("Could not load contest: " + err);
						else if (!row) callback("Could not create contest.");
						else callback(null, row);
					});
				}
			);
		});
	}

	self.database.query(insertWithTheme, fields, function (err, result) {
		if (err) {
			callback("Could not create contest: " + err);
			return;
		}

		if (result && result.affectedRows > 0) {
			self.getContestByYearMonth(year, month, function (err, row) {
				if (err) {
					callback("Could not load contest: " + err);
					return;
				}
				if (!row || !row.themeId) {
					callback(null, row);
					return;
				}
				self.database.query(
					"UPDATE contest_themes SET last_used_at = ? WHERE id = ?",
					[formatUtc(new Date()), row.themeId],
					function () {
						callback(null, row);
					}
				);
			});
			return;
		}

		fetchExisting();
	});
};

ContestManager.prototype.ensureCurrentContest = function ensureCurrentContest(callback) {
	var self = this;
	var now = new Date();
	var year = now.getUTCFullYear();
	var month = now.getUTCMonth() + 1;
	this.getContestByYearMonth(year, month, function (err, existing) {
		if (err) {
			callback("Could not load contest: " + err);
			return;
		}
		if (existing) {
			callback(null, existing);
			return;
		}
		self.insertContestForMonth(year, month, callback);
	});
};

ContestManager.prototype.finalizeContest = function finalizeContest(contest, callback) {
	var self = this;
	this.database.getConnection(function (err, connection) {
		if (err) {
			callback("Could not get database connection to finalize contest: " + err);
			return;
		}

		function rollback(error) {
			connection.rollback(function () {
				connection.release();
				callback(error);
			});
		}

		connection.beginTransaction(function (err) {
			if (err) {
				connection.release();
				callback(err);
				return;
			}

			connection.query("SELECT * FROM contests WHERE id = ? FOR UPDATE", [contest.id], function (err, rows) {
				if (err) return rollback(err);
				var row = rows && rows[0];
				if (!row) return rollback("Contest not found while finalizing.");
				if (row.finalized_at) {
					connection.commit(function (err) {
						connection.release();
						callback(err || null);
					});
					return;
				}

				var entryStart = formatUtc(parseUtc(row.entry_start));
				var entryEnd = formatUtc(parseUtc(row.entry_end));

				connection.query(
					"SELECT t.id AS teamId, t.image, t.submittime, " +
					"COALESCE(SUM(v.weight), 0) AS score, COUNT(v.userid) AS voteCount " +
					"FROM teams t LEFT JOIN votes v ON v.image = t.image " +
					"WHERE t.submittime >= ? AND t.submittime <= ? " +
					"GROUP BY t.id, t.image, t.submittime " +
					"ORDER BY score DESC, t.submittime ASC, t.id ASC",
					[entryStart, entryEnd],
					function (err, teams) {
						if (err) return rollback(err);

						connection.query("DELETE FROM contest_results WHERE contestId = ?", [row.id], function (err) {
							if (err) return rollback(err);

							var finalizedAt = formatUtc(new Date());

							function markFinalized() {
								connection.query("UPDATE contests SET finalized_at = ? WHERE id = ?", [finalizedAt, row.id], function (err) {
									if (err) return rollback(err);
									connection.commit(function (err) {
										if (err) return rollback(err);
										connection.release();
										callback(null);
									});
								});
							}

							if (!teams || !teams.length) {
								markFinalized();
								return;
							}

							var values = [];
							for (var k = 0; k < teams.length; k++) {
								values.push([
									row.id,
									teams[k].teamId,
									teams[k].image,
									k + 1,
									Number(teams[k].score) || 0,
									Number(teams[k].voteCount) || 0,
									finalizedAt
								]);
							}

							connection.query(
								"INSERT INTO contest_results " +
								"(contestId, teamId, image, `rank`, score, voteCount, finalized_at) VALUES ?",
								[values],
								function (err) {
									if (err) return rollback(err);
									markFinalized();
								}
							);
						});
					}
				);
			});
		});
	});
};

ContestManager.prototype.finalizeExpiredContests = function finalizeExpiredContests(callback) {
	callback = typeof callback === "function" ? callback : function () {};
	var self = this;

	if (this.finalizing) {
		this.finalizeCallbacks.push(callback);
		return;
	}

	this.finalizing = true;
	this.finalizeCallbacks = [callback];

	function finish(err) {
		self.finalizing = false;
		var callbacks = self.finalizeCallbacks;
		self.finalizeCallbacks = [];
		for (var k = 0; k < callbacks.length; k++) callbacks[k](err);
	}

	this.database.query(
		"SELECT * FROM contests WHERE finalized_at IS NULL AND voting_end < ? ORDER BY year ASC, month ASC",
		[formatUtc(new Date())],
		function (err, rows) {
			if (err) {
				finish("Could not load contests to finalize: " + err);
				return;
			}
			rows = rows || [];
			var index = 0;
			function next() {
				if (index >= rows.length) {
					finish(null);
					return;
				}
				var contest = rows[index++];
				self.finalizeContest(contest, function (err) {
					if (err) {
						finish(err);
						return;
					}
					next();
				});
			}
			next();
		}
	);
};

ContestManager.prototype.prepare = function prepare(callback) {
	var self = this;
	this.ensureCurrentContest(function (err) {
		if (err) {
			callback(err);
			return;
		}
		self.finalizeExpiredContests(callback);
	});
};

ContestManager.prototype.getCurrentContest = function getCurrentContest(callback) {
	var self = this;
	this.ensureCurrentContest(function (err) {
		if (err) {
			callback(err);
			return;
		}
		var now = new Date();
		self.getContestByYearMonth(now.getUTCFullYear(), now.getUTCMonth() + 1, function (err, row) {
			if (err) callback("Could not load contest: " + err);
			else callback(null, row);
		});
	});
};

ContestManager.prototype.canEnter = function canEnter(callback) {
	var self = this;
	this.prepare(function (err) {
		if (err) {
			callback(err);
			return;
		}
		self.getCurrentContest(function (err, contest) {
			if (err) {
				callback(err);
				return;
			}
			var now = new Date();
			var phase = phaseFor(contest, now);
			if (phase === "entry") {
				callback(null, contest);
				return;
			}
			if (phase === "upcoming") {
				callback("Contest entries open on " + formatReadableDate(parseUtc(contest.entry_start)) + ".");
				return;
			}
			if (phase === "voting") {
				callback("Voting has started, entries are closed for this month. You can enter again next month!");
				return;
			}
			callback("Contest entries for this month are closed. You can enter again on " + formatReadableDate(nextMonthDate(contest.year, contest.month)) + ".");
		});
	});
};

ContestManager.prototype.canVote = function canVote(callback) {
	var self = this;
	this.prepare(function (err) {
		if (err) {
			callback(err);
			return;
		}
		self.getCurrentContest(function (err, contest) {
			if (err) {
				callback(err);
				return;
			}
			var phase = phaseFor(contest, new Date());
			if (phase === "voting") {
				callback(null, contest);
				return;
			}
			if (phase === "upcoming" || phase === "entry" || phase === "between") {
				callback("Voting will be possible starting " + formatReadableDate(parseUtc(contest.voting_start)) + ".");
				return;
			}
			callback("Voting for this month's contest has ended. Check out the winners!");
		});
	});
};

ContestManager.prototype.isEntryInContest = function isEntryInContest(contest, imageId, callback) {
	if (!contest || typeof imageId !== "string" || !imageId) {
		callback(null, false);
		return;
	}
	this.database.query(
		"SELECT 1 FROM teams WHERE image = ? AND submittime >= ? AND submittime <= ? LIMIT 1",
		[imageId, formatUtc(parseUtc(contest.entry_start)), formatUtc(parseUtc(contest.entry_end))],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			callback(null, !!(rows && rows.length));
		}
	);
};

ContestManager.prototype.getContestEntriesForUser = function getContestEntriesForUser(userid, callback) {
	var self = this;
	this.canVote(function (err, contest) {
		if (err) {
			callback(err);
			return;
		}
		self.database.query(
			"SELECT t.image FROM teams t " +
			"WHERE t.submittime >= ? AND t.submittime <= ? " +
			"AND (t.owner IS NULL OR t.owner <> ?) " +
			"AND NOT EXISTS (SELECT 1 FROM members fm WHERE fm.teamid = t.id AND fm.userId = ?) " +
			"AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.userid = ? AND v.image = t.image) " +
			"ORDER BY t.submittime ASC, t.id ASC",
			[formatUtc(parseUtc(contest.entry_start)), formatUtc(parseUtc(contest.entry_end)), userid, userid, userid],
			callback
		);
	});
};

ContestManager.prototype.attachMembers = function attachMembers(entries, callback) {
	entries = entries || [];
	if (!entries.length) {
		callback(null, entries);
		return;
	}
	var ids = [];
	var byTeam = {};
	for (var k = 0; k < entries.length; k++) {
		entries[k].members = [];
		ids.push(entries[k].teamId);
		byTeam[entries[k].teamId] = entries[k];
	}
	var placeholders = [];
	for (var p = 0; p < ids.length; p++) placeholders.push("?");
	this.database.query(
		"SELECT teamid, userId, name, social FROM members WHERE teamid IN (" + placeholders.join(",") + ") ORDER BY teamid, name",
		ids,
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			rows = rows || [];
			for (var k = 0; k < rows.length; k++) {
				var entry = byTeam[rows[k].teamid];
				if (entry) entry.members.push({ userId: rows[k].userId || null, name: rows[k].name, social: rows[k].social || "" });
			}
			callback(null, entries);
		}
	);
};

ContestManager.prototype.getLiveEntriesForContest = function getLiveEntriesForContest(contest, callback) {
	var self = this;
	this.database.query(
		"SELECT t.id AS teamId, t.image, COALESCE(SUM(v.weight), 0) AS score, COUNT(v.userid) AS voteCount " +
		"FROM teams t LEFT JOIN votes v ON v.image = t.image " +
		"WHERE t.submittime >= ? AND t.submittime <= ? " +
		"GROUP BY t.id, t.image, t.submittime " +
		"ORDER BY score DESC, t.submittime ASC, t.id ASC",
		[formatUtc(parseUtc(contest.entry_start)), formatUtc(parseUtc(contest.entry_end))],
		function (err, rows) {
			if (err) {
				callback(err);
				return;
			}
			var entries = [];
			rows = rows || [];
			for (var k = 0; k < rows.length; k++) {
				entries.push({
					teamId: rows[k].teamId,
					image: rows[k].image,
					rank: k + 1,
					score: Number(rows[k].score) || 0,
					voteCount: Number(rows[k].voteCount) || 0
				});
			}
			self.attachMembers(entries, function (err, entries) {
				if (err) callback(err);
				else callback(null, entries);
			});
		}
	);
};

ContestManager.prototype.getFullEntries = function getFullEntries(month, year, callback) {
	var self = this;
	month = parseInt(month, 10);
	year = parseInt(year, 10);
	if (!month || month < 1 || month > 12 || !year || year < 2000) {
		callback("Invalid contest month/year.");
		return;
	}

	function load() {
		self.getContestByYearMonth(year, month, function (err, contest) {
			if (err) {
				callback("Could not load contest entries.");
				return;
			}
			if (!contest) {
				callback(null, []);
				return;
			}

			if (contest.finalized_at) {
				self.database.query(
					"SELECT teamId, image, `rank`, score, voteCount FROM contest_results WHERE contestId = ? ORDER BY `rank` ASC, teamId ASC",
					[contest.id],
					function (err, rows) {
						if (err) {
							callback("Could not load contest results.");
							return;
						}
						var entries = [];
						rows = rows || [];
						for (var k = 0; k < rows.length; k++) {
							entries.push({
								teamId: rows[k].teamId,
								image: rows[k].image,
								rank: rows[k].rank,
								score: Number(rows[k].score) || 0,
								voteCount: Number(rows[k].voteCount) || 0
							});
						}
						self.attachMembers(entries, function (err, entries) {
							if (err) callback("Could not load contest results.");
							else callback(null, entries);
						});
					}
				);
				return;
			}

			var now = new Date();
			if (parseUtc(contest.voting_end) < now) {
				self.finalizeExpiredContests(function (err) {
					if (err) {
						callback("Could not finalize contest.");
						return;
					}
					load();
				});
				return;
			}

			self.getLiveEntriesForContest(contest, callback);
		});
	}

	load();
};

ContestManager.prototype.getContestPageData = function getContestPageData(month, year, callback) {
	var self = this;
	month = parseInt(month, 10);
	year = parseInt(year, 10);
	if (!month || month < 1 || month > 12 || !year || year < 2000) {
		callback("Invalid contest month/year.");
		return;
	}

	self.getContestByYearMonth(year, month, function (err, contest) {
		if (err) {
			callback("Could not load contest entries.");
			return;
		}
		if (!contest) {
			callback(null, null);
			return;
		}
		self.getFullEntries(month, year, function (err, entries) {
			if (err) {
				callback(err);
				return;
			}
			self.getContestByYearMonth(year, month, function (err, updated) {
				if (err) {
					callback("Could not load contest entries.");
					return;
				}
				if (!updated) {
					callback(null, null);
					return;
				}
				callback(null, {
					contest: formatContest(updated, new Date()),
					entries: entries || []
				});
			});
		});
	});
};

ContestManager.prototype.getContestSitemapPages = function getContestSitemapPages(callback) {
	this.database.query(
		"SELECT c.year, c.month, c.finalized_at FROM contests c " +
		"WHERE c.finalized_at IS NOT NULL " +
		"AND EXISTS (SELECT 1 FROM contest_results r WHERE r.contestId = c.id) " +
		"ORDER BY c.year ASC, c.month ASC",
		[],
		function (err, rows) {
			if (err) {
				callback("Could not load contest sitemap.");
				return;
			}
			rows = rows || [];
			var pages = [];
			for (var k = 0; k < rows.length; k++) {
				var month = parseInt(rows[k].month, 10);
				var year = parseInt(rows[k].year, 10);
				if (!month || month < 1 || month > 12 || !year || year < 2000) continue;
				pages.push({
					month: month,
					year: year,
					finalized_at: rows[k].finalized_at
				});
			}
			callback(null, pages);
		}
	);
};

ContestManager.prototype.getWinnerContests = function getWinnerContests(callback) {
	var self = this;
	this.database.query(
		"SELECT * FROM contests WHERE finalized_at IS NOT NULL ORDER BY year DESC, month DESC LIMIT 12",
		function (err, contests) {
			if (err) {
				callback("Could not load contest winners.");
				return;
			}
			contests = contests || [];
			if (!contests.length) {
				callback(null, []);
				return;
			}

			var ids = [];
			for (var k = 0; k < contests.length; k++) ids.push(contests[k].id);
			var placeholders = [];
			for (var p = 0; p < ids.length; p++) placeholders.push("?");

			self.database.query(
				"SELECT r.contestId, r.teamId, r.image, r.`rank`, r.score, r.voteCount " +
				"FROM contest_results r WHERE r.contestId IN (" + placeholders.join(",") + ") AND r.`rank` <= 3 " +
				"ORDER BY r.contestId ASC, r.`rank` ASC, r.teamId ASC",
				ids,
				function (err, rows) {
					if (err) {
						callback("Could not load contest winners.");
						return;
					}

					var teamsByContest = {};
					for (var k = 0; k < contests.length; k++) {
						var contest = contests[k];
						teamsByContest[contest.id] = [];
						var byTeam = {};
						var contestRows = [];
						for (var r = 0; r < (rows || []).length; r++) {
							if (rows[r].contestId === contest.id) contestRows.push(rows[r]);
						}
						for (var t = 0; t < contestRows.length; t++) {
							var entry = {
								teamId: contestRows[t].teamId,
								image: contestRows[t].image,
								rank: contestRows[t].rank,
								score: Number(contestRows[t].score) || 0,
								voteCount: Number(contestRows[t].voteCount) || 0,
								members: []
							};
							byTeam[entry.teamId] = entry;
							teamsByContest[contest.id].push(entry);
						}
						contest._teamMap = byTeam;
					}

					var teamIds = [];
					var seen = {};
					for (var r = 0; r < (rows || []).length; r++) {
						if (!seen[rows[r].teamId]) {
							seen[rows[r].teamId] = true;
							teamIds.push(rows[r].teamId);
						}
					}

					function finish() {
						var result = [];
						for (var k = 0; k < contests.length; k++) {
							var contest = contests[k];
							var teams = teamsByContest[contest.id];
							var outTeams = [];
							for (var t = 0; t < teams.length; t++) {
								delete teams[t].teamId;
								outTeams.push(teams[t]);
							}
							result.push({
								id: contest.id,
								year: contest.year,
								month: contest.month,
								theme: contest.theme,
								finalizedAt: parseUtc(contest.finalized_at),
								teams: outTeams
							});
						}
						callback(null, result);
					}

					if (!teamIds.length) {
						finish();
						return;
					}

					var teamPlaceholders = [];
					for (var q = 0; q < teamIds.length; q++) teamPlaceholders.push("?");
					self.database.query(
						"SELECT teamid, userId, name, social FROM members WHERE teamid IN (" + teamPlaceholders.join(",") + ") ORDER BY teamid, name",
						teamIds,
						function (err, memberRows) {
							if (err) {
								callback("Could not load contest winners.");
								return;
							}
							for (var c = 0; c < contests.length; c++) {
								var teamMap = contests[c]._teamMap;
								for (var m = 0; m < (memberRows || []).length; m++) {
									if (teamMap[memberRows[m].teamid]) {
										teamMap[memberRows[m].teamid].members.push({
											userId: memberRows[m].userId || null,
											name: memberRows[m].name,
											social: memberRows[m].social || ""
										});
									}
								}
							}
							finish();
						}
					);
				}
			);
		}
	);
};

ContestManager.prototype.getContestOverview = function getContestOverview(callback) {
	var self = this;
	this.prepare(function (err) {
		if (err) {
			callback(err);
			return;
		}
		self.getCurrentContest(function (err, contest) {
			if (err) {
				callback(err);
				return;
			}
			self.getWinnerContests(function (err, winners) {
				if (err) {
					callback(err);
					return;
				}
				callback(null, {
					contest: formatContest(contest, new Date()),
					winners: winners
				});
			});
		});
	});
};

ContestManager.phaseFor = phaseFor;
ContestManager.contestSchedule = contestSchedule;
ContestManager.formatUtc = formatUtc;
ContestManager.parseUtc = parseUtc;

module.exports = ContestManager;
