AnonMods.registerMod({
	id: "chat-clear-tools",
	name: "Chat Clear Tools",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat) return;

		function clearChat() {
			var messages = document.querySelector(".messagecontainer");
			if (messages) {
				while (messages.firstChild) messages.removeChild(messages.firstChild);
			}
			var input = document.querySelector(".drawtogheter-chat-input");
			if (input) input.value = "";
		}

		if (typeof chat.sendChat === "function") {
			api.wrapMethod(chat, "sendChat", function (next, thisArg, args) {
				var input = thisArg && thisArg.input ? thisArg.input : document.querySelector(".drawtogheter-chat-input");
				var value = input && typeof input.value === "string" ? input.value.trim() : "";
				if (/^\/clear$/i.test(value)) {
					clearChat();
					return;
				}
				return next();
			});
		}

		api.addToolbarButton({
			id: "chat-clear-button",
			label: "Clear Chat",
			title: "Clear chat messages (local view) — /clear also works in chat",
			onClick: clearChat
		});
	}
});
