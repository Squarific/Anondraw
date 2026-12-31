AnonMods.registerMod({
	id: "text-font-tools",
	name: "Text Font & Character Tools",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		var defaults = "∷☷░▒▓▒░☷∷ ❤♥▪ ⚡☡⌁∿ ✺❖⊹⁘ ☷░▒▓ ░▒▓";
		var settings = Object.assign({
			favoriteChars: defaults,
			font: "sans-serif",
			rotation: 0,
			bold: false,
			italic: false
		}, api.getSetting("texttools", {}));

		api.addStyle(
			".text-font-tools-window .text-char-grid{display:flex;flex-wrap:wrap;gap:.3em;margin-top:.45em;}" +
			".text-font-tools-window .text-char-button{border:1px solid #b8c6d3;background:#fff;border-radius:.3em;cursor:pointer;padding:.35em .55em;font-size:1.05em;color:#233445;min-width:2.2em;}" +
			".text-font-tools-window .text-char-button:hover{background:#eaf1f7;}" +
			".text-font-tools-window .text-style-row{display:flex;gap:.4em;flex-wrap:wrap;align-items:center;margin-top:.55em;}" +
			".text-font-tools-window .text-style-button{border:1px solid #b8c6d3;background:#fff;border-radius:.3em;padding:.35em .65em;cursor:pointer;}" +
			".text-font-tools-window .text-style-button.active{background:#456789;color:#fff;}" +
			".text-font-tools-window .text-tools-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-text-font-tools-style"
		);

		function insertChar(char) {
			var input = document.querySelector(".paint-texttool");
			if (input) {
				input.value = (input.value || "") + char;
				input.focus();
				try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) {}
			} else {
				if (typeof paint.changeTool === "function") paint.changeTool("text");
				if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(char).catch(function () {});
			}
		}

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Text Font & Character Tools", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store text-font-tools-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Text Font & Character Tools";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Quick text style controls and reusable unicode character buttons for the Text tool.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "text-tools-status";
			function setStatus(text) { status.textContent = text || ""; }

			var fontLabel = document.createElement("label");
			fontLabel.className = "plugin-field-label";
			fontLabel.style.marginTop = "0.5em";
			fontLabel.textContent = "Font family";
			var fontSelect = document.createElement("select");
			fontSelect.className = "plugin-field-input";
			[["sans-serif", "Sans-serif (Verdana)"], ["serif", "Serif"], ["monospace", "Monospace"]].forEach(function (entry) {
				fontSelect.appendChild(new Option(entry[1], entry[0]));
			});
			fontSelect.value = paint.textFontFamily || settings.font || "sans-serif";
			fontSelect.addEventListener("change", function () {
				settings.font = fontSelect.value;
				api.setSetting("texttools", settings);
				if (typeof paint.setTextFontFamily === "function") paint.setTextFontFamily(fontSelect.value);
			});
			fontLabel.appendChild(fontSelect);
			content.appendChild(fontLabel);

			var rotationLabel = document.createElement("label");
			rotationLabel.className = "plugin-field-label";
			rotationLabel.textContent = "Rotation: " + (paint.textRotation || 0) + "°";
			var rotationInput = document.createElement("input");
			rotationInput.type = "range";
			rotationInput.min = "-180"; rotationInput.max = "180"; rotationInput.step = "1";
			rotationInput.value = String(paint.textRotation || 0);
			rotationInput.addEventListener("input", function () {
				var val = Number(rotationInput.value);
				rotationLabel.childNodes[0].nodeValue = "Rotation: " + val + "°";
				settings.rotation = val;
				api.setSetting("texttools", settings);
				if (typeof paint.setTextRotation === "function") paint.setTextRotation(val);
			});
			rotationLabel.appendChild(rotationInput);
			content.appendChild(rotationLabel);

			var styleRow = document.createElement("div");
			styleRow.className = "text-style-row";
			var boldBtn = document.createElement("button");
			boldBtn.type = "button";
			boldBtn.className = "text-style-button";
			boldBtn.textContent = "Bold";
			boldBtn.classList.toggle("active", !!paint.textBold);
			boldBtn.addEventListener("click", function () {
				settings.bold = !paint.textBold;
				api.setSetting("texttools", settings);
				if (typeof paint.setTextBold === "function") paint.setTextBold(settings.bold);
				else paint.textBold = settings.bold;
				boldBtn.classList.toggle("active", !!settings.bold);
			});
			styleRow.appendChild(boldBtn);

			var italicBtn = document.createElement("button");
			italicBtn.type = "button";
			italicBtn.className = "text-style-button";
			italicBtn.textContent = "Italic";
			italicBtn.classList.toggle("active", !!paint.textItalic);
			italicBtn.addEventListener("click", function () {
				settings.italic = !paint.textItalic;
				api.setSetting("texttools", settings);
				if (typeof paint.setTextItalic === "function") paint.setTextItalic(settings.italic);
				else paint.textItalic = settings.italic;
				italicBtn.classList.toggle("active", !!settings.italic);
			});
			styleRow.appendChild(italicBtn);
			content.appendChild(styleRow);

			var charsLabel = document.createElement("label");
			charsLabel.className = "plugin-field-label";
			charsLabel.style.marginTop = "0.5em";
			charsLabel.textContent = "Favorite characters (space separated; use | for a literal space)";
			var charsInput = document.createElement("textarea");
			charsInput.className = "plugin-field-input";
			charsInput.value = settings.favoriteChars || "";
			charsInput.addEventListener("input", function () {
				settings.favoriteChars = charsInput.value;
				api.setSetting("texttools", settings);
				renderChars();
			});
			charsLabel.appendChild(charsInput);
			content.appendChild(charsLabel);

			var grid = document.createElement("div");
			grid.className = "text-char-grid";
			content.appendChild(grid);

			function renderChars() {
				while (grid.firstChild) grid.removeChild(grid.firstChild);
				var chars = String(settings.favoriteChars || "").split(/\s+/).map(function (item) { return item === "|" ? " " : item; }).filter(Boolean);
				chars.forEach(function (char) {
					var button = document.createElement("button");
					button.type = "button";
					button.className = "text-char-button";
					button.textContent = char;
					button.title = char;
					button.addEventListener("click", function () {
						insertChar(char);
						setStatus("Inserted character into Text tool.");
					});
					grid.appendChild(button);
				});
			}

			var reset = document.createElement("button");
			reset.type = "button";
			reset.className = "plugin-small-button";
			reset.style.marginTop = "0.55em";
			reset.textContent = "Reset default characters";
			reset.addEventListener("click", function () {
				settings.favoriteChars = defaults;
				charsInput.value = defaults;
				api.setSetting("texttools", settings);
				renderChars();
			});
			content.appendChild(reset);
			content.appendChild(status);
			renderChars();
		}

		api.addToolbarButton({
			id: "text-font-tools-button",
			label: "Text Tools",
			title: "Text Font & Character Tools",
			onClick: openWindow
		});
	}
});
