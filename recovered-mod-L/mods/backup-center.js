AnonMods.registerMod({
	id: "backup-center",
	name: "Backup Center",
	version: "1.0.0",
	setup: function (api) {
		var existingWindow = null;
		var ui = null;

		var CATEGORY_ORDER = ["swatches", "emotes", "offline", "settings"];
		var CATEGORY_DEFS = {
			swatches: {
				label: "Swatches & palettes",
				test: function (key) { return /swatch|palette/i.test(key); }
			},
			emotes: {
				label: "Custom emotes",
				test: function (key) { return /emote|emoclass|emolass/i.test(key); }
			},
			offline: {
				label: "Offline / overlay / canvas data",
				test: function (key) {
					return /offline|forcetop|privatebuttons|story|skymap/i.test(key) ||
						key.indexOf("anondraw.modOffline") === 0 ||
						key.indexOf("anondraw.modForceTop") === 0;
				}
			},
			settings: {
				label: "Settings, mod config & installed mods",
				test: function (key) {
					if (key === "anondraw.installedMods.v1") return true;
					if (key.indexOf("anondraw.mod.") === 0) return true;
					var known = [
						"notifyerrors", "storedsize", "storedcolor", "storedcolor2", "storedothersize",
						"customsize", "historyitems", "verticaltools", "chatside", "storedcap",
						"storedchatfocus", "storedperspectivemask", "drawtogether-hide-chat",
						"anondraw-keybindings", "anondraw.palette", "anondraw-color-model"
					];
					return known.indexOf(key) !== -1;
				}
			}
		};

		function isSensitiveKey(key) {
			return /(token|auth|session|pass(word)?|email|jwt|ukey|secret|cookie|credential|login)/i.test(key);
		}

		function categorizeKey(key) {
			if (!key || isSensitiveKey(key)) return [];
			var cats = [];
			CATEGORY_ORDER.forEach(function (cat) {
				if (CATEGORY_DEFS[cat].test(key)) cats.push(cat);
			});
			return cats;
		}

		function normalizeCategories(categories) {
			if (!Array.isArray(categories)) return CATEGORY_ORDER.slice();
			var result = [];
			categories.forEach(function (cat) {
				if (CATEGORY_DEFS[cat] && result.indexOf(cat) === -1) result.push(cat);
			});
			return result;
		}

		function scanKeys() {
			var list = [];
			try {
				for (var i = 0; i < localStorage.length; i++) {
					var key = localStorage.key(i);
					if (!key) continue;
					var cats = categorizeKey(key);
					if (!cats.length) continue;
					var value = null;
					try { value = localStorage.getItem(key); } catch (err) { continue; }
					if (typeof value !== "string") continue;
					list.push({ key: key, value: value, categories: cats });
				}
			} catch (err) {}
			list.sort(function (a, b) { return a.key.localeCompare(b.key); });
			return list;
		}

		function getKeySummary() {
			var summary = {};
			CATEGORY_ORDER.forEach(function (cat) { summary[cat] = 0; });
			scanKeys().forEach(function (entry) {
				entry.categories.forEach(function (cat) {
					if (summary[cat] !== undefined) summary[cat]++;
				});
			});
			summary.total = scanKeys().length;
			return summary;
		}

		function buildBackup(categories) {
			var cats = normalizeCategories(categories);
			var data = {};
			scanKeys().forEach(function (entry) {
				var matches = entry.categories.some(function (cat) { return cats.indexOf(cat) !== -1; });
				if (matches) data[entry.key] = entry.value;
			});
			return {
				format: "anondraw-backup",
				version: 1,
				exportedAt: new Date().toISOString(),
				categories: cats,
				data: data
			};
		}

		function importBackup(payload) {
			var parsed = payload;
			if (typeof payload === "string") {
				try { parsed = JSON.parse(payload); }
				catch (err) { return { imported: 0, skipped: 0, keys: [], error: "Invalid JSON: " + err.message }; }
			}
			if (!parsed || typeof parsed !== "object") {
				return { imported: 0, skipped: 0, keys: [], error: "Backup must be a JSON object." };
			}
			var data = parsed.data;
			if (!data || typeof data !== "object" || Array.isArray(data)) {
				return { imported: 0, skipped: 0, keys: [], error: "Backup has no data object." };
			}
			var keys = Object.keys(data);
			var imported = 0, skipped = 0;
			var applied = [];
			keys.forEach(function (key) {
				if (typeof key !== "string" || !key || isSensitiveKey(key) || !categorizeKey(key).length) {
					skipped++;
					return;
				}
				var value = data[key];
				if (typeof value !== "string") {
					skipped++;
					return;
				}
				try {
					localStorage.setItem(key, value);
					imported++;
					applied.push(key);
				} catch (err) {
					skipped++;
				}
			});
			return { imported: imported, skipped: skipped, keys: applied };
		}

		function clearCategories(categories) {
			var cats = normalizeCategories(categories);
			var removed = 0;
			scanKeys().forEach(function (entry) {
				var matches = entry.categories.some(function (cat) { return cats.indexOf(cat) !== -1; });
				if (!matches) return;
				try {
					localStorage.removeItem(entry.key);
					removed++;
				} catch (err) {}
			});
			return removed;
		}

		api.addStyle(
			".backup-center-window .backup-categories{display:flex;flex-direction:column;gap:.35em;margin-top:.55em;}" +
			".backup-center-window .backup-category{display:flex;align-items:center;gap:.45em;background:#fff;border:1px solid #c7d3dd;border-radius:.35em;padding:.35em .5em;}" +
			".backup-center-window .backup-category-count{margin-left:auto;font-size:.8em;color:#667585;background:#eef3f8;border-radius:999px;padding:.05em .55em;}" +
			".backup-center-window .backup-actions{display:flex;gap:.4em;flex-wrap:wrap;align-items:center;margin-top:.55em;}" +
			".backup-center-window textarea{width:100%;box-sizing:border-box;min-height:8em;margin-top:.5em;font-family:monospace;font-size:.78em;border:1px solid #b8c6d3;border-radius:.3em;padding:.4em;}" +
			".backup-center-window .backup-status{font-size:.85em;color:#456789;min-height:1.2em;margin-top:.4em;}" +
			".backup-center-window .backup-note{font-size:.8em;color:#667585;line-height:1.4;margin-top:.45em;}",
			"anonmod-backup-center-style"
		);

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Backup Center", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store backup-center-window";

			var heading = document.createElement("h2");
			heading.textContent = "Backup Center";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Export or import swatches, emotes, offline/overlay/story data, mod settings and the installed mod list as a single JSON backup.";
			content.appendChild(subtitle);

			var categoriesBox = document.createElement("div");
			categoriesBox.className = "backup-categories";
			content.appendChild(categoriesBox);

			var checkboxes = {};
			CATEGORY_ORDER.forEach(function (cat) {
				var label = document.createElement("label");
				label.className = "backup-category";
				var input = document.createElement("input");
				input.type = "checkbox";
				input.checked = true;
				input.setAttribute("data-category", cat);
				label.appendChild(input);
				var text = document.createElement("span");
				text.textContent = CATEGORY_DEFS[cat].label;
				label.appendChild(text);
				var count = document.createElement("span");
				count.className = "backup-category-count";
				count.textContent = "0 keys";
				label.appendChild(count);
				categoriesBox.appendChild(label);
				checkboxes[cat] = { input: input, count: count };
			});

			var actions = document.createElement("div");
			actions.className = "backup-actions";
			content.appendChild(actions);

			var status = document.createElement("div");
			status.className = "backup-status";
			content.appendChild(status);
			function setStatus(text) { status.textContent = text || ""; }

			function selectedCategories() {
				return CATEGORY_ORDER.filter(function (cat) { return checkboxes[cat].input.checked; });
			}

			function refreshCounts() {
				var summary = getKeySummary();
				CATEGORY_ORDER.forEach(function (cat) {
					checkboxes[cat].count.textContent = summary[cat] + (summary[cat] === 1 ? " key" : " keys");
				});
			}

			var exportBtn = document.createElement("button");
			exportBtn.type = "button";
			exportBtn.id = "backup-export-button";
			exportBtn.className = "pluginstore-button";
			exportBtn.textContent = "Export selected to text";
			actions.appendChild(exportBtn);

			var downloadBtn = document.createElement("button");
			downloadBtn.type = "button";
			downloadBtn.className = "plugin-small-button";
			downloadBtn.textContent = "Download .json";
			actions.appendChild(downloadBtn);

			var copyBtn = document.createElement("button");
			copyBtn.type = "button";
			copyBtn.className = "plugin-small-button";
			copyBtn.textContent = "Copy JSON";
			actions.appendChild(copyBtn);

			var refreshBtn = document.createElement("button");
			refreshBtn.type = "button";
			refreshBtn.className = "plugin-small-button";
			refreshBtn.textContent = "Refresh counts";
			actions.appendChild(refreshBtn);

			var textarea = document.createElement("textarea");
			textarea.id = "backup-textarea";
			textarea.placeholder = "Backup JSON appears here. Paste an AnonDraw backup JSON here to import.";
			content.appendChild(textarea);

			var importActions = document.createElement("div");
			importActions.className = "backup-actions";
			content.appendChild(importActions);

			var importBtn = document.createElement("button");
			importBtn.type = "button";
			importBtn.id = "backup-import-button";
			importBtn.className = "pluginstore-button";
			importBtn.textContent = "Import backup";
			importActions.appendChild(importBtn);

			var fileInput = document.createElement("input");
			fileInput.type = "file";
			fileInput.accept = "application/json,.json";
			fileInput.addEventListener("change", function () {
				var file = fileInput.files && fileInput.files[0];
				if (!file) return;
				var reader = new FileReader();
				reader.onload = function () {
					textarea.value = String(reader.result || "");
					setStatus("Loaded backup file into text box. Click Import backup to apply.");
				};
				reader.readAsText(file);
			});
			importActions.appendChild(fileInput);

			var clearBtn = document.createElement("button");
			clearBtn.type = "button";
			clearBtn.className = "plugin-small-button plugin-danger-button";
			clearBtn.textContent = "Clear selected categories";
			importActions.appendChild(clearBtn);

			var reloadBtn = document.createElement("button");
			reloadBtn.type = "button";
			reloadBtn.className = "plugin-small-button";
			reloadBtn.textContent = "Reload page";
			reloadBtn.addEventListener("click", function () { location.reload(); });
			importActions.appendChild(reloadBtn);

			var note = document.createElement("div");
			note.className = "backup-note";
			note.textContent = "Import replaces matching local keys and keeps unrelated keys. Login/session/auth keys are never exported. Reload the page after importing to apply mod and layout settings.";
			content.appendChild(note);

			function produceBackup() {
				var cats = selectedCategories();
				if (!cats.length) {
					setStatus("Select at least one category to export.");
					return null;
				}
				var backup = buildBackup(cats);
				textarea.value = JSON.stringify(backup, null, 2);
				var keyCount = Object.keys(backup.data).length;
				setStatus("Prepared backup with " + keyCount + " keys across " + cats.length + " categories.");
				return backup;
			}

			exportBtn.addEventListener("click", function () { produceBackup(); });

			downloadBtn.addEventListener("click", function () {
				var backup = produceBackup();
				if (!backup) return;
				try {
					var json = JSON.stringify(backup, null, 2);
					var blob = new Blob([json], { type: "application/json" });
					var url = URL.createObjectURL(blob);
					var a = document.createElement("a");
					var d = new Date();
					a.href = url;
					a.download = "anondraw-backup-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json";
					document.body.appendChild(a);
					a.click();
					document.body.removeChild(a);
					setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
					setStatus("Downloaded backup JSON.");
				} catch (err) {
					setStatus("Download failed: " + err.message);
				}
			});

			copyBtn.addEventListener("click", function () {
				if (!textarea.value) {
					var backup = produceBackup();
					if (!backup) return;
				}
				if (navigator.clipboard && navigator.clipboard.writeText) {
					navigator.clipboard.writeText(textarea.value).then(function () {
						setStatus("Copied backup JSON to clipboard.");
					}, function () {
						setStatus("Could not copy to clipboard; select the text box manually.");
					});
				} else {
					setStatus("Clipboard unavailable; select the text box manually.");
				}
			});

			importBtn.addEventListener("click", function () {
				var raw = textarea.value.trim();
				if (!raw) { setStatus("Paste backup JSON or load a .json file first."); return; }
				var parsed;
				try { parsed = JSON.parse(raw); }
				catch (err) { setStatus("Import failed: " + err.message); return; }
				if (!parsed || typeof parsed !== "object" || !parsed.data || typeof parsed.data !== "object") {
					setStatus("Import failed: not an AnonDraw backup JSON object.");
					return;
				}
				var keyCount = Object.keys(parsed.data).length;
				if (!keyCount) { setStatus("Backup contains no keys to import."); return; }
				if (!confirm("Import " + keyCount + " local keys? Existing values with the same keys will be replaced.")) return;
				var result = importBackup(parsed);
				if (result.error) {
					setStatus("Import failed: " + result.error);
					return;
				}
				refreshCounts();
				setStatus("Imported " + result.imported + " keys" + (result.skipped ? " (" + result.skipped + " skipped)" : "") + ". Reload the page to apply settings.");
			});

			clearBtn.addEventListener("click", function () {
				var cats = selectedCategories();
				if (!cats.length) { setStatus("Select at least one category to clear."); return; }
				var summary = getKeySummary();
				var total = 0;
				cats.forEach(function (cat) { total += summary[cat] || 0; });
				if (!total) { setStatus("No stored keys in selected categories."); return; }
				if (!confirm("Remove local data in selected categories (" + total + " entries)? This cannot be undone.")) return;
				var removed = clearCategories(cats);
				refreshCounts();
				setStatus("Removed " + removed + " local keys from selected categories.");
			});

			refreshBtn.addEventListener("click", function () {
				refreshCounts();
				setStatus("Refreshed key counts.");
			});

			refreshCounts();

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			api.on(closeButton, "click", function () {
				existingWindow = null;
				ui = null;
			});
		}

		api.addToolbarButton({
			id: "backup-center-button",
			label: "Backup",
			title: "Backup Center",
			onClick: openWindow
		});

		var service = {
			buildBackup: buildBackup,
			importBackup: importBackup,
			clearCategories: clearCategories,
			getCategories: function () { return CATEGORY_ORDER.slice(); },
			getKeySummary: getKeySummary,
			scanKeys: scanKeys
		};
		window.AnonModBackupCenter = service;
		api.onUnload(function () {
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			existingWindow = null;
			ui = null;
			if (window.AnonModBackupCenter === service) delete window.AnonModBackupCenter;
		});
	}
});
