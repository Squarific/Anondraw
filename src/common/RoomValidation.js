"use strict";

var ROOM_NAME_REGEX = /^[a-z0-9_]{1,64}$/i;

function isReservedRoomName(room) {
	if (room === "__proto__" || room === "prototype") return true;
	return Object.prototype.hasOwnProperty.call(Object.prototype, room);
}

function isValidRoomName(room) {
	return typeof room === "string" && ROOM_NAME_REGEX.test(room) && !isReservedRoomName(room);
}

module.exports = {
	ROOM_NAME_REGEX: ROOM_NAME_REGEX,
	isReservedRoomName: isReservedRoomName,
	isValidRoomName: isValidRoomName
};
