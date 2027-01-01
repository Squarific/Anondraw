"use strict";

var DEFINITIONS = [
	{
		key: "room.softCap",
		label: "Regular room soft cap",
		description: "Room size where regular and guest accounts need a capacity entitlement.",
		defaultValue: 25,
		min: 1,
		max: 200
	},
	{
		key: "room.hardCap",
		label: "Room hard cap",
		description: "Maximum users in any room for regular and premium accounts.",
		defaultValue: 40,
		min: 1,
		max: 500
	},
	{
		key: "room.overloadLimit",
		label: "Overloaded room limit",
		description: "Reduced per-room limit used while realtime load shedding is active.",
		defaultValue: 15,
		min: 1,
		max: 200
	},
	{
		key: "overload.lagThresholdMs",
		label: "Event-loop lag threshold (ms)",
		description: "Lag sample value that counts toward entering overload mode.",
		defaultValue: 150,
		min: 10,
		max: 5000
	},
	{
		key: "overload.memoryLimitMb",
		label: "Memory limit (MB)",
		description: "Process RSS above which realtime enters overload mode.",
		defaultValue: 1024,
		min: 128,
		max: 16384
	},
	{
		key: "overload.cooldownMs",
		label: "Overload cooldown (ms)",
		description: "How long overload mode stays active after the last triggering sample.",
		defaultValue: 30000,
		min: 1000,
		max: 600000
	},
	{
		key: "retry.serverBusyMs",
		label: "Server busy retry delay (ms)",
		description: "Retry delay returned when an overloaded realtime server rejects a join.",
		defaultValue: 5000,
		min: 200,
		max: 60000
	},
	{
		key: "retry.roomUnavailableMs",
		label: "Room unavailable retry delay (ms)",
		description: "Retry delay returned while protected-region room data is temporarily unavailable.",
		defaultValue: 2000,
		min: 200,
		max: 60000
	},
	{
		key: "retry.entitlementUnavailableMs",
		label: "Entitlement verification retry delay (ms)",
		description: "Retry delay returned when the player server cannot verify capacity entitlement.",
		defaultValue: 2000,
		min: 200,
		max: 60000
	}
];

var DEFINITIONS_BY_KEY = Object.create(null);
var DEFAULTS = Object.create(null);
var RUNTIME_KEYS = {
	"room.softCap": "roomSoftCap",
	"room.hardCap": "roomHardCap",
	"room.overloadLimit": "overloadRoomLimit",
	"overload.lagThresholdMs": "overloadLagThresholdMs",
	"overload.memoryLimitMb": "overloadMemoryLimitMb",
	"overload.cooldownMs": "overloadCooldownMs",
	"retry.serverBusyMs": "serverBusyRetryAfterMs",
	"retry.roomUnavailableMs": "roomUnavailableRetryAfterMs",
	"retry.entitlementUnavailableMs": "entitlementUnavailableRetryAfterMs"
};
for (var d = 0; d < DEFINITIONS.length; d++) {
	DEFINITIONS_BY_KEY[DEFINITIONS[d].key] = DEFINITIONS[d];
	DEFAULTS[DEFINITIONS[d].key] = DEFINITIONS[d].defaultValue;
}

function parseInteger(value) {
	if (typeof value === "number") {
		return isFinite(value) && Math.floor(value) === value ? value : null;
	}
	if (typeof value === "string") {
		var trimmed = value.trim();
		if (!/^-?\d+$/.test(trimmed)) return null;
		var parsed = Number(trimmed);
		return isFinite(parsed) ? parsed : null;
	}
	return null;
}

function validateValue(key, value) {
	var definition = DEFINITIONS_BY_KEY[key];
	if (!definition) return { ok: false, error: "Unknown setting: " + key };
	var parsed = parseInteger(value);
	if (parsed === null) return { ok: false, error: definition.label + " must be a whole number." };
	if (parsed < definition.min || parsed > definition.max) {
		return {
			ok: false,
			error: definition.label + " must be between " + definition.min + " and " + definition.max + "."
		};
	}
	return { ok: true, value: parsed };
}

function validateRelations(settings) {
	if (settings["room.softCap"] > settings["room.hardCap"]) {
		return { ok: false, error: "Room soft cap cannot be greater than the room hard cap." };
	}
	if (settings["room.overloadLimit"] > settings["room.hardCap"]) {
		return { ok: false, error: "Overloaded room limit cannot be greater than the room hard cap." };
	}
	return { ok: true };
}

function normalize(raw) {
	var result = {};
	for (var k = 0; k < DEFINITIONS.length; k++) {
		var definition = DEFINITIONS[k];
		var sourceValue = raw && typeof raw === "object" && Object.prototype.hasOwnProperty.call(raw, definition.key)
			? raw[definition.key]
			: undefined;
		var validation = validateValue(definition.key, sourceValue);
		result[definition.key] = validation.ok ? validation.value : definition.defaultValue;
	}
	if (result["room.softCap"] > result["room.hardCap"]) result["room.softCap"] = result["room.hardCap"];
	if (result["room.overloadLimit"] > result["room.hardCap"]) result["room.overloadLimit"] = result["room.hardCap"];
	return result;
}

function validatePatch(changes, current) {
	if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
		return { ok: false, error: "Changes must be an object." };
	}
	var keys = Object.keys(changes);
	if (!keys.length) return { ok: false, error: "No settings were provided." };
	var parsed = {};
	for (var k = 0; k < keys.length; k++) {
		var key = keys[k];
		if (!DEFINITIONS_BY_KEY[key]) return { ok: false, error: "Unknown setting: " + key };
		var validation = validateValue(key, changes[key]);
		if (!validation.ok) return validation;
		parsed[key] = validation.value;
	}
	var next = normalize(current);
	for (var key2 in parsed) {
		if (Object.prototype.hasOwnProperty.call(parsed, key2)) next[key2] = parsed[key2];
	}
	var relation = validateRelations(next);
	if (!relation.ok) return relation;
	return { ok: true, values: parsed, effective: next };
}

function listDefinitions() {
	return DEFINITIONS.map(function (definition) {
		return {
			key: definition.key,
			label: definition.label,
			description: definition.description,
			defaultValue: definition.defaultValue,
			min: definition.min,
			max: definition.max
		};
	});
}

function toRuntime(settings) {
	var normalized = normalize(settings);
	var result = {};
	for (var k = 0; k < DEFINITIONS.length; k++) {
		var key = DEFINITIONS[k].key;
		result[RUNTIME_KEYS[key]] = normalized[key];
	}
	return result;
}

function getDefinition(key) {
	return DEFINITIONS_BY_KEY[key] || null;
}

module.exports = {
	DEFINITIONS: DEFINITIONS,
	DEFAULTS: DEFAULTS,
	RUNTIME_KEYS: RUNTIME_KEYS,
	normalize: normalize,
	toRuntime: toRuntime,
	validateValue: validateValue,
	validatePatch: validatePatch,
	listDefinitions: listDefinitions,
	getDefinition: getDefinition
};
