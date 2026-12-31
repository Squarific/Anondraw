AnonMods.registerMod({
	id: "text-snippets",
	name: "Text Snippets",
	version: "1.0.0",
	setup: function (api) {
		var paint = api.collab && api.collab.paint;
		if (!paint) return;

		api.addStyle(
			".text-snippets-window .snippet-list{display:flex;flex-direction:column;gap:.4em;margin-top:.55em;max-height:15em;overflow:auto;}" +
			".text-snippets-window .snippet-row{display:flex;align-items:center;gap:.45em;background:#fff;border:1px solid #c7d3dd;border-radius:.35em;padding:.4em .5em;}" +
			".text-snippets-window .snippet-text{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#233445;font-size:.9em;}" +
			".text-snippets-window .snippet-add-row{display:flex;gap:.4em;margin-top:.5em;}" +
			".text-snippets-window .snippet-add-row input{flex:1;min-width:0;}" +
			".text-snippets-window .text-snippets-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-text-snippets-style"
		);

		var DEFAULT_SNIPPETS = ["∷☷░▒▓▒░☷∷", "❤♥▪", "⚡☡⌁∿", "✺❖⊹⁘"];

		function loadSnippets() {
			var stored = api.getSetting("snippets", null);
			if (!Array.isArray(stored)) return DEFAULT_SNIPPETS.slice();
			return stored.filter(function (item) { return typeof item === "string" && item.length; });
		}

		function saveSnippets(list) {
			api.setSetting("snippets", list);
		}

		function insertText(text, statusSetter) {
			var input = document.querySelector(".paint-texttool");
			if (input) {
				input.value = text;
				input.focus();
				try { input.setSelectionRange(text.length, text.length); } catch (err) {}
				statusSetter("Inserted into the Text tool input.");
				return;
			}
			if (paint && typeof paint.changeTool === "function" && paint.current_tool !== "text") {
				paint.changeTool("text");
				statusSetter("Switched to the Text tool. Click the canvas to open its input, then paste the copied snippet.");
			} else {
				statusSetter("Copied to clipboard. Paste into the Text tool input.");
			}
			if (navigator.clipboard && navigator.clipboard.writeText) {
				navigator.clipboard.writeText(text).catch(function () {});
			}
		}

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Text Snippets", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store text-snippets-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Text Snippets";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Reusable text, symbols and text-art snippets for the Text tool.";
			content.appendChild(subtitle);

			var addRow = document.createElement("div");
			addRow.className = "snippet-add-row";
			var newInput = document.createElement("input");
			newInput.type = "text";
			newInput.className = "plugin-field-input";
			newInput.placeholder = "Add text or symbol snippet";
			addRow.appendChild(newInput);
			var addButton = document.createElement("button");
			addButton.type = "button";
			addButton.className = "plugin-small-button";
			addButton.textContent = "Add";
			addRow.appendChild(addButton);
			content.appendChild(addRow);

			var list = document.createElement("div");
			list.className = "snippet-list";
			content.appendChild(list);
			var status = document.createElement("div");
			status.className = "text-snippets-status";
			content.appendChild(status);

			function setStatus(text) { status.textContent = text || ""; }

			function render() {
				var snippets = loadSnippets();
				while (list.firstChild) list.removeChild(list.firstChild);
				if (!snippets.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No snippets yet.";
					list.appendChild(empty);
					return;
				}
				snippets.forEach(function (snippet, index) {
					var row = document.createElement("div");
					row.className = "snippet-row";
					var text = document.createElement("span");
					text.className = "snippet-text";
					text.textContent = snippet;
					text.title = snippet;
					row.appendChild(text);
					var use = document.createElement("button");
					use.type = "button";
					use.className = "plugin-small-button";
					use.textContent = "Insert";
					use.addEventListener("click", function () { insertText(snippet, setStatus); });
					row.appendChild(use);
					var copy = document.createElement("button");
					copy.type = "button";
					copy.className = "plugin-small-button";
					copy.textContent = "Copy";
					copy.addEventListener("click", function () {
						if (navigator.clipboard && navigator.clipboard.writeText) {
							navigator.clipboard.writeText(snippet).then(function () { setStatus("Copied to clipboard."); }, function () { setStatus("Clipboard unavailable."); });
						} else {
							setStatus("Clipboard unavailable.");
						}
					});
					row.appendChild(copy);
					var del = document.createElement("button");
					del.type = "button";
					del.className = "plugin-small-button plugin-danger-button";
					del.textContent = "Delete";
					del.addEventListener("click", function () {
						var next = loadSnippets();
						next.splice(index, 1);
						saveSnippets(next);
						render();
						setStatus("Deleted snippet.");
					});
					row.appendChild(del);
					list.appendChild(row);
				});
			}

			addButton.addEventListener("click", function () {
				var value = newInput.value;
				if (!value) {
					setStatus("Enter some text first.");
					return;
				}
				var snippets = loadSnippets();
				snippets.push(value);
				saveSnippets(snippets);
				newInput.value = "";
				render();
				setStatus("Added snippet.");
			});
			newInput.addEventListener("keydown", function (event) {
				if (event.key === "Enter") addButton.click();
			});

			render();
		}

		api.addToolbarButton({
			id: "text-snippets-button",
			label: "Text Snippets",
			title: "Text Snippets",
			onClick: openWindow
		});
	}
});
