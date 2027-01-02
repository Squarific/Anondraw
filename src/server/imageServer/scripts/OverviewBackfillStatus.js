"use strict";

var fs = require("fs");
var path = require("path");

var WORKER_FILE_PATTERN = /^worker-(\d+)-of-(\d+)\.json$/;

function resolveDefaultStatusDir(imagesDir) {
	if (process.env.ANONDRAW_OVERVIEW_BACKFILL_STATUS_DIR) return process.env.ANONDRAW_OVERVIEW_BACKFILL_STATUS_DIR;
	var resolvedImages = path.resolve(imagesDir || "./images");
	try {
		resolvedImages = fs.realpathSync(resolvedImages);
	} catch (e) {}
	return path.join(path.dirname(resolvedImages), "overview-backfill-status");
}

function numberOrZero(value) {
	var number = Number(value);
	return isFinite(number) && number > 0 ? number : 0;
}

function parseTime(value) {
	if (typeof value === "number" && isFinite(value)) return value;
	if (typeof value === "string" && value) {
		var parsed = Date.parse(value);
		if (isFinite(parsed)) return parsed;
	}
	return null;
}

function defaultIsProcessAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return !!(e && e.code === "EPERM");
	}
}

function emptyStatus() {
	return {
		state: "idle",
		room: null,
		workerCount: 0,
		reportedWorkers: 0,
		aliveWorkers: 0,
		staleWorkers: 0,
		total: 0,
		existing: 0,
		generated: 0,
		done: 0,
		failed: 0,
		remaining: 0,
		percent: 0,
		startedAt: null,
		workStartedAt: null,
		updatedAt: null,
		elapsedSeconds: 0,
		ratePerMinute: 0,
		etaSeconds: null,
		byLevel: {},
		workers: []
	};
}

function aggregateStatuses(statuses, options) {
	options = options || {};
	var list = Array.isArray(statuses) ? statuses.filter(function (status) {
		return status && typeof status === "object";
	}) : [];
	if (!list.length) return emptyStatus();

	var nowMs = typeof options.nowMs === "number" && isFinite(options.nowMs) ? options.nowMs : Date.now();
	var isProcessAlive = typeof options.isProcessAlive === "function" ? options.isProcessAlive : defaultIsProcessAlive;

	var room = null;
	var levelMin = null;
	var levelMax = null;
	var workerCount = 0;
	var aliveWorkers = 0;
	var staleWorkers = 0;
	var anyRunningAlive = false;
	var anyFailedState = false;
	var anyCompletedWithErrors = false;
	var allStopped = true;
	var total = 0;
	var existing = 0;
	var generated = 0;
	var done = 0;
	var failed = 0;
	var startedMs = null;
	var workStartedMs = null;
	var updatedMs = null;
	var byLevel = Object.create(null);
	var workers = [];

	for (var i = 0; i < list.length; i++) {
		var status = list[i];
		var rawState = typeof status.state === "string" ? status.state : "unknown";
		var activeState = rawState === "scanning" || rawState === "running";
		var processAlive = activeState ? isProcessAlive(status.pid) : false;
		if (activeState) {
			if (processAlive) {
				aliveWorkers++;
				if (rawState === "running") anyRunningAlive = true;
			} else {
				staleWorkers++;
			}
		}
		if (rawState === "failed") anyFailedState = true;
		if (rawState === "completed_with_errors") anyCompletedWithErrors = true;
		if (rawState !== "stopped") allStopped = false;

		if (!room && typeof status.room === "string") room = status.room;
		if (Number.isInteger(status.workerCount) && status.workerCount > workerCount) workerCount = status.workerCount;
		if (Number.isInteger(status.levelMin) && (levelMin === null || status.levelMin < levelMin)) levelMin = status.levelMin;
		if (Number.isInteger(status.levelMax) && (levelMax === null || status.levelMax > levelMax)) levelMax = status.levelMax;

		var workerTotal = numberOrZero(status.assignedTotal);
		var workerExisting = numberOrZero(status.existing);
		var workerGenerated = numberOrZero(status.generated);
		var workerDone = workerExisting + workerGenerated;
		var workerFailed = numberOrZero(status.failed);
		total += workerTotal;
		existing += workerExisting;
		generated += workerGenerated;
		done += workerDone;
		failed += workerFailed;

		if (status.byLevel && typeof status.byLevel === "object" && !Array.isArray(status.byLevel)) {
			for (var levelKey of Object.keys(status.byLevel)) {
				if (!/^[1-9]\d*$/.test(levelKey)) continue;
				var levelNumber = parseInt(levelKey, 10);
				if (!isFinite(levelNumber) || levelNumber < 1 || levelNumber > 64) continue;
				var source = status.byLevel[levelKey];
				if (!source || typeof source !== "object") continue;
				var target = byLevel[levelKey] || (byLevel[levelKey] = { total: 0, existing: 0, generated: 0, done: 0, failed: 0 });
				var sourceExisting = numberOrZero(source.existing);
				var sourceGenerated = numberOrZero(source.generated);
				target.total += numberOrZero(source.total);
				target.existing += sourceExisting;
				target.generated += sourceGenerated;
				target.done += sourceExisting + sourceGenerated;
				target.failed += numberOrZero(source.failed);
			}
		}

		var started = parseTime(status.startedAt);
		if (started !== null && (startedMs === null || started < startedMs)) startedMs = started;
		var workStarted = parseTime(status.workStartedAt);
		if (workStarted !== null && (workStartedMs === null || workStarted < workStartedMs)) workStartedMs = workStarted;
		var updated = parseTime(status.updatedAt);
		if (updated !== null && (updatedMs === null || updated > updatedMs)) updatedMs = updated;

		workers.push({
			workerIndex: Number.isInteger(status.workerIndex) ? status.workerIndex : null,
			workerCount: Number.isInteger(status.workerCount) ? status.workerCount : null,
			state: activeState && !processAlive ? "stale" : rawState,
			pid: Number.isInteger(status.pid) ? status.pid : null,
			processAlive: processAlive,
			currentLevel: Number.isInteger(status.currentLevel) ? status.currentLevel : null,
			assignedTotal: workerTotal,
			existing: workerExisting,
			generated: workerGenerated,
			done: workerDone,
			failed: workerFailed,
			updatedAt: typeof status.updatedAt === "string" ? status.updatedAt : null
		});
	}

	workers.sort(function (a, b) {
		return numberOrZero(a.workerIndex) - numberOrZero(b.workerIndex);
	});

	var state;
	if (aliveWorkers > 0) state = anyRunningAlive ? "running" : "scanning";
	else if (staleWorkers > 0) state = "stale";
	else if (allStopped) state = "stopped";
	else if (anyFailedState) state = "failed";
	else if (anyCompletedWithErrors || failed > 0) state = "completed_with_errors";
	else state = "completed";

	var remaining = Math.max(0, total - done);
	var percent = total > 0 ? Math.round((done / total) * 10000) / 100 : 0;
	var endMs = aliveWorkers > 0 ? nowMs : (updatedMs !== null ? updatedMs : nowMs);
	var elapsedSeconds = startedMs !== null ? Math.max(0, (endMs - startedMs) / 1000) : 0;
	var workElapsedSeconds = workStartedMs !== null ? Math.max(0, (endMs - workStartedMs) / 1000) : 0;
	var ratePerMinute = workElapsedSeconds > 0 ? generated / (workElapsedSeconds / 60) : 0;
	var etaSeconds = (aliveWorkers > 0 && ratePerMinute > 0) ? Math.round((remaining / ratePerMinute) * 60) : null;

	return {
		state: state,
		room: room,
		workerCount: workerCount,
		reportedWorkers: list.length,
		aliveWorkers: aliveWorkers,
		staleWorkers: staleWorkers,
		total: total,
		existing: existing,
		generated: generated,
		done: done,
		failed: failed,
		remaining: remaining,
		percent: percent,
		startedAt: startedMs !== null ? new Date(startedMs).toISOString() : null,
		workStartedAt: workStartedMs !== null ? new Date(workStartedMs).toISOString() : null,
		updatedAt: updatedMs !== null ? new Date(updatedMs).toISOString() : null,
		elapsedSeconds: Math.round(elapsedSeconds),
		ratePerMinute: Math.round(ratePerMinute * 10) / 10,
		etaSeconds: etaSeconds,
		byLevel: byLevel,
		workers: workers
	};
}

async function readStatus(statusDir, options) {
	options = options || {};
	var fsPromises = options.fsPromises || fs.promises;
	var entries;
	try {
		entries = await fsPromises.readdir(statusDir);
	} catch (e) {
		if (e && e.code === "ENOENT") return emptyStatus();
		throw e;
	}
	var statuses = [];
	for (var name of entries) {
		if (!WORKER_FILE_PATTERN.test(name)) continue;
		try {
			var raw = await fsPromises.readFile(path.join(statusDir, name), "utf8");
			var parsed = JSON.parse(raw);
			if (parsed && typeof parsed === "object") statuses.push(parsed);
		} catch (e) {
			// Ignore malformed or partially-written status files.
		}
	}
	return aggregateStatuses(statuses, options);
}

module.exports = {
	WORKER_FILE_PATTERN: WORKER_FILE_PATTERN,
	resolveDefaultStatusDir: resolveDefaultStatusDir,
	aggregateStatuses: aggregateStatuses,
	readStatus: readStatus,
	defaultIsProcessAlive: defaultIsProcessAlive
};
