AnonMods.registerMod({
	id: "chat-message-recall",
	name: "Chat Message Recall",
	version: "1.0.0",
	setup: function (api) {
		var history = [];
		var index = 0;
		var draft = "";
		var limit = 20;
		var lastRecorded = "";

		function getInput() {
			return document.querySelector(".drawtogheter-chat-input");
		}

		function recordCurrent(input) {
			var value = input && input.value ? input.value.trim() : "";
			if (!value || value === lastRecorded) return;
			if (history[history.length - 1] === value) return;
			history.push(value);
			if (history.length > limit) history.shift();
			lastRecorded = value;
			index = history.length;
		}

		var input = getInput();
		if (!input) return;

		api.on(input, "keydown", function (event) {
			var key = event.key;
			if (key === "Enter") {
				recordCurrent(input);
				index = history.length;
				draft = "";
				return;
			}
			if (key === "Escape") {
				historyIndexReset();
				return;
			}
			if (key !== "ArrowUp" && key !== "ArrowDown") return;

			var value = input.value || "";
			var start = typeof input.selectionStart === "number" ? input.selectionStart : 0;
			var end = typeof input.selectionEnd === "number" ? input.selectionEnd : value.length;
			if (!history.length) return;

			if (key === "ArrowUp" && start === 0) {
				event.preventDefault();
				if (index === history.length) draft = value;
				if (index > 0) index--;
				setInputValue(input, history[index] || "");
			} else if (key === "ArrowDown" && end === value.length) {
				event.preventDefault();
				if (index < history.length) index++;
				setInputValue(input, index >= history.length ? draft : history[index]);
			}
		});

		function historyIndexReset() {
			index = history.length;
			draft = "";
		}

		function setInputValue(input, value) {
			input.value = value;
			try {
				input.setSelectionRange(value.length, value.length);
			} catch (err) {}
		}
	}
});
