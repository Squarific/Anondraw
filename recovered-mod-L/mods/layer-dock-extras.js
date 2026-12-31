AnonMods.registerMod({
	id: "layer-dock-extras",
	name: "Layer Dock Extras",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		api.addStyle(
			".layer-extras-window .layer-extras-row{display:flex;align-items:center;gap:.55em;background:#fff;border:1px solid #c7d3dd;border-radius:.35em;padding:.45em .55em;margin-top:.4em;}" +
			".layer-extras-window .layer-extras-name{flex:1;font-weight:600;color:#233445;}" +
			".layer-extras-window .layer-extras-id{font-size:.78em;color:#667585;}" +
			".layer-extras-window .layer-extras-active{background:#456789 !important;color:#fff !important;}" +
			".layer-extras-window .layer-extras-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.45em;}",
			"anonmod-layer-dock-extras-style"
		);

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Layer Dock Extras", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store layer-extras-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Layer Dock Extras";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Quickly show/hide layers and switch the active drawing layer. Alt+1…Alt+9 also switches active layer.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "layer-extras-status";
			function setStatus(text) { status.textContent = text || ""; }

			var list = document.createElement("div");
			content.appendChild(list);

			function render() {
				while (list.firstChild) list.removeChild(list.firstChild);
				var order = paint.layerOrder || [];
				if (!order.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No layers available.";
					list.appendChild(empty);
					return;
				}
				order.forEach(function (id, index) {
					var state = paint.layerStates[id];
					if (!state) return;
					var row = document.createElement("div");
					row.className = "layer-extras-row";
					var visible = paint.isLayerVisible ? paint.isLayerVisible(id) : true;
					var checkbox = document.createElement("input");
					checkbox.type = "checkbox";
					checkbox.checked = visible;
					checkbox.title = "Show/hide layer";
					checkbox.addEventListener("change", function () {
						if (paint.setLayerVisible) paint.setLayerVisible(id, checkbox.checked);
						setStatus((state.name || ("Layer " + id)) + (checkbox.checked ? " shown." : " hidden."));
					});
					row.appendChild(checkbox);
					var name = document.createElement("span");
					name.className = "layer-extras-name";
					name.textContent = state.name || ("Layer " + id);
					row.appendChild(name);
					var idLabel = document.createElement("span");
					idLabel.className = "layer-extras-id";
					idLabel.textContent = "#" + id + (paint.activeLayerId === id ? " · active" : "");
					row.appendChild(idLabel);
					var activate = document.createElement("button");
					activate.type = "button";
					activate.className = "plugin-small-button" + (paint.activeLayerId === id ? " layer-extras-active" : "");
					activate.textContent = paint.activeLayerId === id ? "Active" : "Use";
					activate.addEventListener("click", function () {
						if (paint.setActiveLayer) paint.setActiveLayer(id);
						render();
						setStatus("Active layer: " + (state.name || id));
					});
					row.appendChild(activate);
					list.appendChild(row);
				});
			}

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.55em";
			var showAll = document.createElement("button");
			showAll.type = "button";
			showAll.className = "plugin-small-button";
			showAll.textContent = "Show all layers";
			showAll.addEventListener("click", function () {
				if (paint.showAllLayers) paint.showAllLayers();
				render();
				setStatus("All layers shown.");
			});
			actions.appendChild(showAll);
			content.appendChild(actions);
			content.appendChild(status);

			function onKey(event) {
				if (!event.altKey || event.ctrlKey || event.metaKey) return;
				var match = /^Digit([1-9])$/.exec(event.code || "");
				if (!match) return;
				var index = Number(match[1]) - 1;
				var order = paint.layerOrder || [];
				if (!order[index]) return;
				event.preventDefault();
				if (paint.setActiveLayer) paint.setActiveLayer(order[index]);
				render();
				setStatus("Active layer: " + ((paint.layerStates[order[index]] || {}).name || order[index]));
			}
			api.on(window, "keydown", onKey);

			render();
			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", function () { existingWindow = null; });
		}

		api.addToolbarButton({
			id: "layer-dock-extras-button",
			label: "Layers",
			title: "Layer Dock Extras",
			onClick: openWindow
		});
	}
});
