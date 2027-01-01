var RoomValidation = require("../../../common/RoomValidation.js");

function validateRooms (rooms) {
	if (!rooms || typeof rooms !== "object" || Array.isArray(rooms)) {
		return "Rooms must be an object mapping room names to player counts.";
	}
	for (var roomName in rooms) {
		if (!RoomValidation.isValidRoomName(roomName) || typeof rooms[roomName] !== "number" ||
			!isFinite(rooms[roomName]) || rooms[roomName] < 0) {
			return "Rooms contained an invalid room name or player count.";
		}
	}
	return null;
}

function validateActivity (activity) {
	if (!activity || typeof activity !== "object" || Array.isArray(activity)) {
		return "Activity must be an object mapping room names to drawing activity.";
	}
	for (var activityRoom in activity) {
		var entry = activity[activityRoom];
		if (!RoomValidation.isValidRoomName(activityRoom) || !entry || typeof entry !== "object" || Array.isArray(entry) ||
			typeof entry.drawingSince !== "number" || !isFinite(entry.drawingSince) ||
			typeof entry.lastDrawingAt !== "number" || !isFinite(entry.lastDrawingAt) ||
			entry.drawingSince < 0 || entry.lastDrawingAt < entry.drawingSince) {
			return "Activity contained an invalid room or drawing timestamps.";
		}
	}
	return null;
}

function validateOverloaded (value) {
	if (value === undefined || value === null || typeof value === "boolean") return null;
	return "Overloaded must be a boolean.";
}

module.exports = {
	validateRooms: validateRooms,
	validateActivity: validateActivity,
	validateOverloaded: validateOverloaded
};
