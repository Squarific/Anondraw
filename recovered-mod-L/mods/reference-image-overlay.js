AnonMods.registerMod({
	id: "reference-image-overlay",
	name: "Reference Image Overlay",
	version: "1.0.0",
	setup: function (api) {
		var container = document.querySelector(".drawtogether-paint-container");
		if (!container) return;

		var settings = Object.assign({
			url: "",
			opacity: 0.5,
			width: 400,
			x: 20,
			y: 20,
			visible: true
		}, api.getSetting("reference", {}));
		var sessionUrl = "";

		api.addStyle(
			".anonmod-reference-overlay{position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:15;}" +
			".anonmod-reference-overlay img{position:absolute;display:block;pointer-events:none;user-select:none;max-width:none;}" +
			".reference-overlay-window .reference-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(10em,1fr));gap:.5em;margin-top:.5em;}" +
			".reference-overlay-window .reference-field{display:flex;flex-direction:column;gap:.2em;font-size:.85em;font-weight:600;color:#34495e;}" +
			".reference-overlay-window input[type=number],.reference-overlay-window input[type=text]{width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.35em .45em;}" +
			".reference-overlay-window .reference-actions{display:flex;gap:.5em;flex-wrap:wrap;align-items:center;margin-top:.65em;}" +
			".reference-overlay-window .reference-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.35em;}",
			"anonmod-reference-overlay-style"
		);

		var overlay = document.createElement("div");
		overlay.className = "anonmod-reference-overlay";
		container.appendChild(overlay);
		var image = document.createElement("img");
		image.alt = "";
		image.draggable = false;
		overlay.appendChild(image);

		function applyOverlay() {
			overlay.style.display = settings.visible && (sessionUrl || settings.url) ? "block" : "none";
			image.style.opacity = String(Math.max(0.05, Math.min(1, Number(settings.opacity))));
			image.style.width = Math.max(10, Number(settings.width)) + "px";
			image.style.left = Number(settings.x) + "px";
			image.style.top = Number(settings.y) + "px";
			var url = sessionUrl || settings.url;
			if (url && image.src !== url) image.src = url;
			if (!url) image.removeAttribute("src");
		}

		function saveSettings() {
			var toStore = Object.assign({}, settings);
			if (sessionUrl) toStore.url = "";
			api.setSetting("reference", toStore);
		}

		api.on(window, "resize", applyOverlay);
		applyOverlay();

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Reference Image Overlay", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store reference-overlay-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Reference Image Overlay";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Display a local reference image over the canvas. Only you see it; it is never sent to the server.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "reference-status";
			function setStatus(text) { status.textContent = text || ""; }

			var urlLabel = document.createElement("label");
			urlLabel.className = "plugin-field-label";
			urlLabel.textContent = "Image URL";
			var urlRow = document.createElement("div");
			urlRow.style.display = "flex";
			urlRow.style.gap = "0.4em";
			var urlInput = document.createElement("input");
			urlInput.type = "text";
			urlInput.className = "plugin-field-input";
			urlInput.placeholder = "https://... or paste an image URL";
			urlInput.value = sessionUrl ? "" : (settings.url || "");
			urlRow.appendChild(urlInput);
			var loadUrl = document.createElement("button");
			loadUrl.type = "button";
			loadUrl.className = "plugin-small-button";
			loadUrl.textContent = "Load URL";
			loadUrl.addEventListener("click", function () {
				var url = urlInput.value.trim();
				if (!url) { setStatus("Enter an image URL first."); return; }
				sessionUrl = "";
				settings.url = url;
				saveSettings();
				applyOverlay();
				setStatus("Loaded image URL.");
			});
			urlRow.appendChild(loadUrl);
			urlLabel.appendChild(urlRow);
			content.appendChild(urlLabel);

			var fileLabel = document.createElement("label");
			fileLabel.className = "plugin-field-label";
			fileLabel.style.marginTop = "0.5em";
			fileLabel.textContent = "Or load a local image";
			var fileInput = document.createElement("input");
			fileInput.type = "file";
			fileInput.accept = "image/*";
			fileInput.addEventListener("change", function () {
				var file = fileInput.files && fileInput.files[0];
				if (!file) return;
				var reader = new FileReader();
				reader.onload = function () {
					sessionUrl = String(reader.result || "");
					settings.visible = true;
					visibleInput.checked = true;
					if (sessionUrl.length <= 1200000) {
						settings.url = sessionUrl;
						saveSettings();
						setStatus("Loaded local reference image and saved it.");
					} else {
						saveSettings();
						setStatus("Loaded local reference image for this session (too large to persist).");
					}
					applyOverlay();
				};
				reader.readAsDataURL(file);
			});
			fileLabel.appendChild(fileInput);
			content.appendChild(fileLabel);

			var grid = document.createElement("div");
			grid.className = "reference-grid";
			content.appendChild(grid);

			function numberField(labelText, key, min, max, step) {
				var label = document.createElement("label");
				label.className = "reference-field";
				label.textContent = labelText;
				var input = document.createElement("input");
				input.type = "number";
				input.min = String(min); input.max = String(max); input.step = String(step || 1);
				input.value = String(settings[key]);
				input.addEventListener("input", function () {
					var value = Number(input.value);
					if (!isFinite(value)) return;
					settings[key] = Math.max(min, Math.min(max, value));
					applyOverlay();
					saveSettings();
				});
				label.appendChild(input);
				grid.appendChild(label);
			}

			numberField("Width (px)", "width", 10, 10000, 1);
			numberField("X offset", "x", -10000, 10000, 1);
			numberField("Y offset", "y", -10000, 10000, 1);

			var opacityLabel = document.createElement("label");
			opacityLabel.className = "reference-field";
			opacityLabel.textContent = "Opacity";
			var opacityInput = document.createElement("input");
			opacityInput.type = "range";
			opacityInput.min = "0.05"; opacityInput.max = "1"; opacityInput.step = "0.05";
			opacityInput.value = String(settings.opacity);
			opacityInput.addEventListener("input", function () {
				settings.opacity = Number(opacityInput.value);
				applyOverlay();
				saveSettings();
			});
			opacityLabel.appendChild(opacityInput);
			grid.appendChild(opacityLabel);

			var actions = document.createElement("div");
			actions.className = "reference-actions";
			var visibleLabel = document.createElement("label");
			visibleLabel.style.display = "inline-flex";
			visibleLabel.style.alignItems = "center";
			visibleLabel.style.gap = "0.35em";
			var visibleInput = document.createElement("input");
			visibleInput.type = "checkbox";
			visibleInput.checked = !!settings.visible;
			visibleInput.addEventListener("change", function () {
				settings.visible = visibleInput.checked;
				applyOverlay();
				saveSettings();
			});
			visibleLabel.appendChild(visibleInput);
			visibleLabel.appendChild(document.createTextNode("Visible"));
			actions.appendChild(visibleLabel);

			var clear = document.createElement("button");
			clear.type = "button";
			clear.className = "plugin-small-button plugin-danger-button";
			clear.textContent = "Clear reference image";
			clear.addEventListener("click", function () {
				sessionUrl = "";
				settings.url = "";
				saveSettings();
				urlInput.value = "";
				fileInput.value = "";
				applyOverlay();
				setStatus("Reference image cleared.");
			});
			actions.appendChild(clear);
			content.appendChild(actions);
			content.appendChild(status);
		}

		api.onUnload(function () {
			if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
		});

		api.addToolbarButton({
			id: "reference-image-button",
			label: "Reference",
			title: "Reference Image Overlay",
			onClick: openWindow
		});
	}
});
