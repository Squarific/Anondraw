AnonMods.registerMod({
	id: "location-bookmarks",
	name: "Location Bookmarks",
	version: "1.0.0",
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		if (!paint) return;

		api.addStyle(
			".location-bookmarks-window .bookmark-list{display:flex;flex-direction:column;gap:.45em;margin-top:.55em;max-height:16em;overflow:auto;}" +
			".location-bookmarks-window .bookmark-row{display:flex;align-items:center;gap:.5em;background:#fff;border:1px solid #c7d3dd;border-radius:.35em;padding:.45em .55em;}" +
			".location-bookmarks-window .bookmark-name{flex:1;font-weight:600;color:#233445;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
			".location-bookmarks-window .bookmark-meta{font-size:.8em;color:#667585;white-space:nowrap;}" +
			".location-bookmarks-window .bookmark-actions{display:flex;gap:.35em;flex-wrap:wrap;margin-top:.6em;}" +
			".location-bookmarks-window .bookmark-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}",
			"anonmod-location-bookmarks-style"
		);

		function loadBookmarks() {
			var stored = api.getSetting("bookmarks", []);
			if (!Array.isArray(stored)) return [];
			return stored.filter(function (item) {
				return item && typeof item.x === "number" && typeof item.y === "number";
			}).map(function (item) {
				return {
					name: typeof item.name === "string" && item.name ? item.name : "Bookmark",
					x: item.x,
					y: item.y,
					created: item.created || Date.now()
				};
			});
		}

		function saveBookmarks(bookmarks) {
			api.setSetting("bookmarks", bookmarks);
		}

		function currentCenter() {
			var view = paint.public;
			var canvas = paint.canvasArray && paint.canvasArray[0];
			var width = canvas ? canvas.width : 800;
			var height = canvas ? canvas.height : 600;
			return {
				x: Math.round(view.leftTopX + width / view.zoom / 2),
				y: Math.round(view.leftTopY + height / view.zoom / 2)
			};
		}

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Location Bookmarks", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store location-bookmarks-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Location Bookmarks";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Save the current view center and jump back to saved locations.";
			content.appendChild(subtitle);

			var nameInput = document.createElement("input");
			nameInput.type = "text";
			nameInput.className = "plugin-field-input";
			nameInput.placeholder = "Bookmark name (optional)";
			nameInput.maxLength = 64;
			content.appendChild(nameInput);

			var actions = document.createElement("div");
			actions.className = "bookmark-actions";
			var saveButton = document.createElement("button");
			saveButton.type = "button";
			saveButton.className = "pluginstore-button";
			saveButton.textContent = "Save current view";
			actions.appendChild(saveButton);
			var status = document.createElement("span");
			status.className = "bookmark-status";
			actions.appendChild(status);
			content.appendChild(actions);

			var list = document.createElement("div");
			list.className = "bookmark-list";
			content.appendChild(list);

			function setStatus(text) { status.textContent = text || ""; }

			function render() {
				var bookmarks = loadBookmarks();
				while (list.firstChild) list.removeChild(list.firstChild);
				if (!bookmarks.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No bookmarks saved yet.";
					list.appendChild(empty);
					return;
				}
				bookmarks.forEach(function (bookmark, index) {
					var row = document.createElement("div");
					row.className = "bookmark-row";
					var name = document.createElement("span");
					name.className = "bookmark-name";
					name.textContent = bookmark.name;
					row.appendChild(name);
					var meta = document.createElement("span");
					meta.className = "bookmark-meta";
					meta.textContent = bookmark.x + ", " + bookmark.y;
					row.appendChild(meta);
					var go = document.createElement("button");
					go.type = "button";
					go.className = "plugin-small-button";
					go.textContent = "Go";
					go.addEventListener("click", function () {
						if (typeof collab.handleGotoAndCenter === "function") collab.handleGotoAndCenter(bookmark.x, bookmark.y);
						setStatus("Jumped to " + bookmark.name + ".");
					});
					row.appendChild(go);
					var update = document.createElement("button");
					update.type = "button";
					update.className = "plugin-small-button";
					update.textContent = "Overwrite";
					update.title = "Replace this bookmark with the current view";
					update.addEventListener("click", function () {
						var bookmarks = loadBookmarks();
						var center = currentCenter();
						bookmarks[index].x = center.x;
						bookmarks[index].y = center.y;
						bookmarks[index].created = Date.now();
						saveBookmarks(bookmarks);
						render();
						setStatus("Updated " + bookmarks[index].name + ".");
					});
					row.appendChild(update);
					var del = document.createElement("button");
					del.type = "button";
					del.className = "plugin-small-button plugin-danger-button";
					del.textContent = "Delete";
					del.addEventListener("click", function () {
						var bookmarks = loadBookmarks();
						var removed = bookmarks.splice(index, 1)[0];
						saveBookmarks(bookmarks);
						render();
						setStatus("Deleted " + removed.name + ".");
					});
					row.appendChild(del);
					list.appendChild(row);
				});
			}

			saveButton.addEventListener("click", function () {
				var bookmarks = loadBookmarks();
				var center = currentCenter();
				var fallbackName = "Bookmark " + (bookmarks.length + 1);
				var bookmarkName = (nameInput.value || "").trim().slice(0, 64) || fallbackName;
				bookmarks.push({ name: bookmarkName, x: center.x, y: center.y, created: Date.now() });
				saveBookmarks(bookmarks);
				nameInput.value = "";
				render();
				setStatus("Saved " + bookmarkName + " at " + center.x + ", " + center.y + ".");
			});

			render();
		}

		api.addToolbarButton({
			id: "location-bookmarks-button",
			label: "Bookmarks",
			title: "Location Bookmarks",
			onClick: openWindow
		});
	}
});
