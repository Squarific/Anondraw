AnonMods.registerMod({
	id: "redo-history",
	name: "Redo History Shortcuts",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		if (!collab || typeof collab.requestUndo !== "function") return;

		function undo() {
			if (typeof collab.requestUndo === "function") collab.requestUndo(1);
		}
		function redo() {
			if (typeof collab.requestRedo === "function") collab.requestRedo(1);
		}

		api.addToolbarButton({
			id: "redo-history-undo-button",
			label: "Undo",
			title: "Undo (Ctrl+Z)",
			onClick: undo
		});
		api.addToolbarButton({
			id: "redo-history-redo-button",
			label: "Redo",
			title: "Redo (Ctrl+Shift+Z / Ctrl+Y)",
			onClick: redo
		});

		api.on(window, "keydown", function (event) {
			if (event.target && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
			if (!(event.ctrlKey || event.metaKey)) return;
			var key = String(event.key || "").toLowerCase();
			if ((key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey)) {
				event.preventDefault();
				redo();
			} else if (key === "z" && !event.shiftKey) {
				event.preventDefault();
				undo();
			}
		});
	}
});
