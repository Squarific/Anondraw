AnonMods.registerMod({
	id: "bucket-fill-tools",
	name: "Bucket Fill Tool",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint || typeof paint.changeTool !== "function") return;

		var button = api.addToolbarButton({
			id: "bucket-fill-button",
			label: "Bucket Fill",
			title: "Switch to the Bucket Fill tool",
			onClick: function () {
				paint.changeTool("fill");
			}
		});
		if (!button) return;

		function sync() {
			var active = paint.current_tool === "fill";
			button.classList.toggle("activated", active);
			button.style.backgroundColor = active ? "hsl(205,45%,32%)" : "";
			button.title = active ? "Bucket Fill active — click an enclosed area on the canvas" : "Switch to the Bucket Fill tool";
		}

		api.on(paint, "cursorstatechange", sync);
		sync();
	}
});
