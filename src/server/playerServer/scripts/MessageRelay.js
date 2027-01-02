"use strict";

function MessageRelay(options) {
	options = options || {};
	if (!options.messageDatabase) {
		throw new Error("MessageRelay requires a messageDatabase.");
	}
	this.messageDatabase = options.messageDatabase;
	this.listeners = options.listeners || {};
	this.validateListener = typeof options.validateListener === "function" ? options.validateListener : null;
	this.onInvalidListener = typeof options.onInvalidListener === "function" ? options.onInvalidListener : null;
	this.pollIntervalMs = Math.max(50, Number(options.pollIntervalMs) || 500);
	this.batchSize = Math.max(1, Math.min(500, Number(options.batchSize) || 100));
	this.now = typeof options.now === "function" ? options.now : function () { return Date.now(); };
	this.logger = options.logger || console;
	this.started = false;
	this.initializing = false;
	this.polling = false;
	this.pendingWake = false;
	this.lastMessageId = null;
	this.timer = null;
	this.lastErrorLogAt = 0;
	this.metrics = {
		polls: 0,
		messagesScanned: 0,
		messagesDelivered: 0,
		socketsNotified: 0,
		messagesWithoutListeners: 0,
		invalidatedListeners: 0,
		errors: 0,
		lastMessageId: 0,
		lastPollAt: 0,
		lastDeliveryAt: 0
	};
}

MessageRelay.prototype.logError = function logError(label, err) {
	var now = this.now();
	if (now - this.lastErrorLogAt < 60000) return;
	this.lastErrorLogAt = now;
	var reason = err && err.code ? err.code : "error";
	if (this.logger && typeof this.logger.log === "function") {
		this.logger.log("[MESSAGE RELAY] " + label + " failed (" + reason + ")");
	}
};

MessageRelay.prototype.wake = function wake() {
	if (!this.started) return;
	if (this.polling || this.initializing) {
		this.pendingWake = true;
		return;
	}
	this.poll();
};

MessageRelay.prototype.start = function start() {
	if (this.started) return;
	this.started = true;
	var self = this;
	this.wake();
	this.timer = setInterval(function () {
		self.poll();
	}, this.pollIntervalMs);
	if (this.timer && typeof this.timer.unref === "function") this.timer.unref();
};

MessageRelay.prototype.stop = function stop() {
	this.started = false;
	if (this.timer) {
		clearInterval(this.timer);
		this.timer = null;
	}
};

MessageRelay.prototype.poll = function poll() {
	if (!this.started) return;
	if (this.polling || this.initializing) return;
	var self = this;
	if (this.lastMessageId === null) {
		this.initializing = true;
		this.messageDatabase.getLatestMessageId(function (err, maxId) {
			self.initializing = false;
			if (err) {
				self.metrics.errors++;
				self.logError("cursor init", err);
				return;
			}
			self.lastMessageId = Number(maxId) || 0;
			self.metrics.lastMessageId = self.lastMessageId;
			if (!self.started) return;
			self.poll();
			if (self.pendingWake && !self.polling) self.scheduleFollowUpPoll();
		});
		return;
	}
	this.polling = true;
	this.metrics.polls++;
	this.metrics.lastPollAt = this.now();
	this.messageDatabase.getMessagesAfter(this.lastMessageId, this.batchSize, function (err, rows) {
		self.polling = false;
		if (err) {
			self.metrics.errors++;
			self.logError("poll", err);
			if (self.pendingWake) self.scheduleFollowUpPoll();
			return;
		}
		rows = rows || [];
		for (var k = 0; k < rows.length; k++) {
			var row = rows[k];
			var id = Number(row && row.id);
			if (!isFinite(id)) continue;
			self.metrics.messagesScanned++;
			if (id > self.lastMessageId) self.lastMessageId = id;
			self.metrics.lastMessageId = self.lastMessageId;
			var sockets = self.listeners[row.toId];
			if (!sockets || !sockets.length) {
				self.metrics.messagesWithoutListeners++;
				continue;
			}
			var sendDate = row.send instanceof Date ? row.send : new Date(row.send);
			var seen = [];
			var invalidSockets = [];
			var activeSockets = [];
			for (var l = 0; l < sockets.length; l++) {
				var socket = sockets[l];
				if (!socket || seen.indexOf(socket) !== -1) continue;
				seen.push(socket);
				var listenerValid = true;
				if (self.validateListener) {
					try {
						listenerValid = self.validateListener(socket) !== false;
					} catch (validateErr) {
						listenerValid = false;
						self.logError("socket validate", validateErr);
					}
				}
				if (!listenerValid) {
					invalidSockets.push(socket);
					continue;
				}
				activeSockets.push(socket);
			}
			if (invalidSockets.length) {
				self.metrics.invalidatedListeners += invalidSockets.length;
				for (var inv = 0; inv < invalidSockets.length; inv++) {
					try {
						if (self.onInvalidListener) self.onInvalidListener(invalidSockets[inv]);
					} catch (cleanupErr) {
						self.logError("socket invalidate", cleanupErr);
					}
				}
			}
			if (!activeSockets.length) {
				self.metrics.messagesWithoutListeners++;
				continue;
			}
			self.metrics.messagesDelivered++;
			self.metrics.lastDeliveryAt = self.now();
			for (var a = 0; a < activeSockets.length; a++) {
				var activeSocket = activeSockets[a];
				try {
					activeSocket.emit("message", row.fromId, row.toId, sendDate, row.message);
					self.metrics.socketsNotified++;
				} catch (emitErr) {
					self.logError("socket emit", emitErr);
				}
			}
		}
		if (self.pendingWake) self.scheduleFollowUpPoll();
	});
};

MessageRelay.prototype.scheduleFollowUpPoll = function scheduleFollowUpPoll() {
	if (!this.started || !this.pendingWake) return;
	this.pendingWake = false;
	var self = this;
	setTimeout(function () {
		if (self.started && !self.polling && !self.initializing) self.poll();
	}, 0);
};

MessageRelay.prototype.getMetrics = function getMetrics() {
	return {
		polls: this.metrics.polls,
		messagesScanned: this.metrics.messagesScanned,
		messagesDelivered: this.metrics.messagesDelivered,
		socketsNotified: this.metrics.socketsNotified,
		messagesWithoutListeners: this.metrics.messagesWithoutListeners,
		invalidatedListeners: this.metrics.invalidatedListeners,
		errors: this.metrics.errors,
		lastMessageId: this.metrics.lastMessageId,
		lastPollAt: this.metrics.lastPollAt,
		lastDeliveryAt: this.metrics.lastDeliveryAt,
		started: this.started,
		initialized: this.lastMessageId !== null
	};
};

module.exports = MessageRelay;
