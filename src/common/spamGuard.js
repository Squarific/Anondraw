/*
	Small in-memory sliding-window spam guard shared by the real-time chat and
	the player server private-message endpoint.

	Each check receives a list of identity keys ({ type, id }) and an optional
	normalised message signature. Rules are configured per identity type:

	{
		shortWindowMs, shortMax,
		longWindowMs, longMax,
		minIntervalMs,
		duplicateWindowMs,
		violationWindowMs, violationMax, penaltyMs
	}

	A check returns { allowed: true } or
	{ allowed: false, reason, retryAfterMs, keyType }.
*/

function SpamGuard (options) {
	options = options || {};
	this.rules = options.rules || {};
	this.buckets = Object.create(null);
	this.checks = 0;
	this.cleanupEvery = options.cleanupEvery || 500;

	var retention = 0;
	for (var type in this.rules) {
		var rule = this.rules[type];
		retention = Math.max(
			retention,
			rule.shortWindowMs || 0,
			rule.longWindowMs || 0,
			rule.duplicateWindowMs || 0,
			rule.violationWindowMs || 0,
			rule.penaltyMs || 0
		);
	}
	this.retentionMs = retention * 2 + 1000;
}

SpamGuard.prototype._getBucket = function (key, now) {
	if (!this.buckets[key]) {
		this.buckets[key] = {
			recent: [],
			violations: [],
			lastAllowedAt: null,
			lastText: null,
			lastTextAt: null,
			blockedUntil: 0,
			lastSeen: now
		};
	}
	return this.buckets[key];
};

SpamGuard.prototype._pruneBucket = function (state, rule, now) {
	var recentWindow = Math.max(rule.shortWindowMs || 0, rule.longWindowMs || 0);
	while (state.recent.length && state.recent[0] <= now - recentWindow) {
		state.recent.shift();
	}

	var violationWindow = rule.violationWindowMs || 0;
	while (state.violations.length && state.violations[0] <= now - violationWindow) {
		state.violations.shift();
	}

	if (state.blockedUntil && state.blockedUntil <= now) {
		state.blockedUntil = 0;
	}
};

SpamGuard.prototype._countSince = function (times, cutoff) {
	var count = 0;
	for (var k = times.length - 1; k >= 0; k--) {
		if (times[k] > cutoff) count++;
		else break;
	}
	return count;
};

SpamGuard.prototype.cleanup = function (now) {
	now = typeof now === "number" ? now : Date.now();
	for (var key in this.buckets) {
		var state = this.buckets[key];
		if (state.blockedUntil > now) continue;
		if (now - state.lastSeen > this.retentionMs) {
			delete this.buckets[key];
		}
	}
};

SpamGuard.prototype.check = function (keys, signature, now) {
	now = typeof now === "number" ? now : Date.now();
	keys = keys || [];

	this.checks++;
	if (this.checks % this.cleanupEvery === 0) this.cleanup(now);

	var entries = [];
	for (var k = 0; k < keys.length; k++) {
		var key = keys[k];
		if (!key || key.id === undefined || key.id === null || key.id === "") continue;

		var rule = this.rules[key.type];
		if (!rule) continue;

		var bucketKey = key.type + ":" + String(key.id);
		var state = this._getBucket(bucketKey, now);
		state.lastSeen = now;
		this._pruneBucket(state, rule, now);
		entries.push({ type: key.type, rule: rule, state: state });
	}

	if (!entries.length) return { allowed: true };

	var failure = null;

	function considerFailure (candidate) {
		if (!failure ||
			candidate.rank > failure.rank ||
			(candidate.rank === failure.rank && candidate.retryAfterMs > failure.retryAfterMs)) {
			failure = candidate;
		}
	}

	for (var i = 0; i < entries.length; i++) {
		var entry = entries[i];
		var entryRule = entry.rule;
		var entryState = entry.state;

		if (entryState.blockedUntil > now) {
			considerFailure({
				rank: 4,
				reason: "muted",
				retryAfterMs: entryState.blockedUntil - now,
				keyType: entry.type
			});
			continue;
		}

		if (entryRule.minIntervalMs &&
			entryState.lastAllowedAt !== null &&
			now - entryState.lastAllowedAt < entryRule.minIntervalMs) {
			considerFailure({
				rank: 1,
				reason: "interval",
				retryAfterMs: entryState.lastAllowedAt + entryRule.minIntervalMs - now,
				keyType: entry.type
			});
		}

		if (entryRule.shortMax &&
			this._countSince(entryState.recent, now - entryRule.shortWindowMs) >= entryRule.shortMax) {
			var shortOldest = entryState.recent[entryState.recent.length - entryRule.shortMax];
			considerFailure({
				rank: 2,
				reason: "burst",
				retryAfterMs: (typeof shortOldest === "number" ? shortOldest : now) + entryRule.shortWindowMs - now,
				keyType: entry.type
			});
		}

		if (entryRule.longMax &&
			this._countSince(entryState.recent, now - entryRule.longWindowMs) >= entryRule.longMax) {
			var longOldest = entryState.recent[entryState.recent.length - entryRule.longMax];
			considerFailure({
				rank: 2,
				reason: "burst",
				retryAfterMs: (typeof longOldest === "number" ? longOldest : now) + entryRule.longWindowMs - now,
				keyType: entry.type
			});
		}

		if (entryRule.duplicateWindowMs && signature &&
			entryState.lastText === signature &&
			entryState.lastTextAt !== null &&
			now - entryState.lastTextAt < entryRule.duplicateWindowMs) {
			considerFailure({
				rank: 3,
				reason: "duplicate",
				retryAfterMs: entryState.lastTextAt + entryRule.duplicateWindowMs - now,
				keyType: entry.type
			});
		}
	}

	if (failure) {
		for (var j = 0; j < entries.length; j++) {
			var failedState = entries[j].state;
			var failedRule = entries[j].rule;
			if (failedState.blockedUntil > now) continue;

			failedState.violations.push(now);
			if (failedRule.violationMax && failedState.violations.length >= failedRule.violationMax) {
				failedState.blockedUntil = now + (failedRule.penaltyMs || 0);
				failedState.violations = [];
				var penaltyMs = failedRule.penaltyMs || 0;
				if (failure.reason !== "muted") {
					failure.reason = "muted";
					failure.retryAfterMs = penaltyMs;
					failure.keyType = entries[j].type;
				} else {
					failure.retryAfterMs = Math.max(failure.retryAfterMs, penaltyMs);
				}
			}
		}
		return {
			allowed: false,
			reason: failure.reason,
			retryAfterMs: Math.max(0, Math.ceil(failure.retryAfterMs)),
			keyType: failure.keyType
		};
	}

	for (var m = 0; m < entries.length; m++) {
		var allowedState = entries[m].state;
		var allowedRule = entries[m].rule;
		allowedState.recent.push(now);
		allowedState.lastAllowedAt = now;
		if (allowedRule.duplicateWindowMs && signature) {
			allowedState.lastText = signature;
			allowedState.lastTextAt = now;
		}
	}

	return { allowed: true };
};

module.exports = SpamGuard;
