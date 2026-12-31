AnonMods.registerMod({
	id: "story-builder",
	name: "Story Builder",
	version: "1.0.0",
	dependsOn: ["private-buttons"],
	setup: function (api) {
		var collab = api.collab;
		var paint = collab && collab.paint;
		var privateButtons = window.AnonModPrivateButtons;
		if (!collab || !paint || !privateButtons) return;

		var STORAGE_KEY = "anondraw.modStories.v1";
		var settings = Object.assign({ delay: 650 }, api.getSetting("storybuilder", {}));
		settings.delay = Math.max(120, Math.min(5000, Number(settings.delay) || 650));

		function makeId() {
			return "story-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
		}

		function normalizeFrame(raw) {
			if (!raw || typeof raw !== "object") return null;
			var x = Number(raw.x), y = Number(raw.y), width = Number(raw.width), height = Number(raw.height);
			if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height)) return null;
			if (width <= 0 || height <= 0) return null;
			return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
		}

		function normalizeStory(raw) {
			if (!raw || typeof raw !== "object") return null;
			var frames = Array.isArray(raw.frames) ? raw.frames.map(normalizeFrame).filter(Boolean) : [];
			if (!frames.length) return null;
			return {
				id: typeof raw.id === "string" && raw.id ? raw.id : makeId(),
				title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 80) : "Untitled Story",
				frames: frames,
				loop: raw.loop !== false,
				showButtons: raw.showButtons !== false,
				createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now()
			};
		}

		function loadStories() {
			try {
				var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
				if (!Array.isArray(parsed)) return [];
				return parsed.map(normalizeStory).filter(Boolean);
			} catch (err) { return []; }
		}

		var stories = loadStories();
		var activeStoryId = null;
		var playingId = null;
		var playTimer = null;
		var playIndex = 0;
		var existingWindow = null;
		var ui = null;

		function saveStories() {
			try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stories)); } catch (err) {}
		}

		function findStory(id) {
			for (var i = 0; i < stories.length; i++) if (stories[i].id === id) return stories[i];
			return null;
		}

		function activeStory() {
			var story = findStory(activeStoryId);
			if (story) return story;
			return stories.length ? stories[0] : null;
		}

		function viewCenter() {
			var view = paint.public || paint.local;
			var canvas = (paint.canvasArray && paint.canvasArray[0]) || (paint.public && paint.public.canvas);
			return [
				Math.round(view.leftTopX + (canvas ? canvas.width : 800) / view.zoom / 2),
				Math.round(view.leftTopY + (canvas ? canvas.height : 600) / view.zoom / 2)
			];
		}

		function selectionRect() {
			var state = paint.getSelectionState ? paint.getSelectionState() : null;
			if (!state || !state.ready || !state.width || !state.height) return null;
			return { x: Math.round(state.x), y: Math.round(state.y), width: Math.round(state.width), height: Math.round(state.height) };
		}

		function jumpToPoint(x, y) {
			if (typeof collab.handleGotoAndCenter === "function") collab.handleGotoAndCenter(Math.round(x), Math.round(y));
		}

		function frameCenter(frame) {
			return [frame.x + frame.width / 2, frame.y + frame.height / 2];
		}

		function storyTag(story) {
			return "story:" + story.id;
		}

		function syncStoryButtons(story) {
			if (!story) return;
			privateButtons.removeByTag(storyTag(story));
			if (!story.showButtons) return;
			var frames = story.frames;
			var count = frames.length;
			if (!count) return;
			var bw = 34, bh = 30;
			frames.forEach(function (frame, index) {
				var y = frame.y + frame.height + 8;
				if (story.loop || index > 0) {
					var prevIndex = (index - 1 + count) % count;
					var prevCenter = frameCenter(frames[prevIndex]);
					privateButtons.addButton({
						x: frame.x,
						y: y,
						width: bw,
						height: bh,
						url: Math.round(prevCenter[0]) + "," + Math.round(prevCenter[1]),
						room: collab.current_room || "",
						owner: collab.account && collab.account.id,
						subtitle: "Previous frame",
						label: "◀",
						tag: storyTag(story)
					});
				}
				if (story.loop || index < count - 1) {
					var nextIndex = (index + 1) % count;
					var nextCenter = frameCenter(frames[nextIndex]);
					privateButtons.addButton({
						x: frame.x + frame.width - bw,
						y: y,
						width: bw,
						height: bh,
						url: Math.round(nextCenter[0]) + "," + Math.round(nextCenter[1]),
						room: collab.current_room || "",
						owner: collab.account && collab.account.id,
						subtitle: "Next frame",
						label: "▶",
						tag: storyTag(story)
					});
				}
			});
		}

		function syncAllStoryButtons() {
			stories.forEach(function (story) {
				if (story.showButtons) syncStoryButtons(story);
				else privateButtons.removeByTag(storyTag(story));
			});
		}

		function stopPlayback() {
			if (playTimer) { clearTimeout(playTimer); playTimer = null; }
			playingId = null;
			if (ui) ui.status.textContent = "";
		}

		function playStory(story) {
			if (!story || !story.frames.length) return;
			if (playingId === story.id) {
				stopPlayback();
				if (ui) ui.render();
				return;
			}
			stopPlayback();
			playingId = story.id;
			playIndex = 0;
			function tick() {
				var current = findStory(playIndex === -1 ? "" : story.id);
				if (!current || playingId !== current.id) { stopPlayback(); return; }
				var frame = current.frames[playIndex % current.frames.length];
				var center = frameCenter(frame);
				jumpToPoint(center[0], center[1]);
				if (ui) ui.status.textContent = "Playing " + current.title + " · frame " + ((playIndex % current.frames.length) + 1) + "/" + current.frames.length;
				playIndex = (playIndex + 1) % current.frames.length;
				playTimer = setTimeout(tick, settings.delay);
			}
			tick();
			if (ui) ui.render();
		}

		function createStory(def) {
			def = def || {};
			var count = Math.max(2, Math.min(60, Math.round(Number(def.count) || 4)));
			var width = Math.max(40, Math.min(2000, Math.round(Number(def.width) || 420)));
			var height = Math.max(40, Math.min(2000, Math.round(Number(def.height) || 320)));
			var gap = Math.max(0, Math.min(4000, Math.round(Number(def.gap) || 80)));
			var center = viewCenter();
			var startX = def.startX !== undefined ? Math.round(Number(def.startX)) : center[0] - Math.round((count * (width + gap) - gap) / 2);
			var startY = def.startY !== undefined ? Math.round(Number(def.startY)) : center[1] - Math.round(height / 2);
			if (!isFinite(startX)) startX = center[0] - Math.round(width / 2);
			if (!isFinite(startY)) startY = center[1] - Math.round(height / 2);
			var frames = [];
			for (var i = 0; i < count; i++) {
				frames.push({ x: startX + i * (width + gap), y: startY, width: width, height: height });
			}
			var story = normalizeStory({
				id: makeId(),
				title: def.title || ("Story " + (stories.length + 1)),
				frames: frames,
				loop: def.loop !== false,
				showButtons: def.showButtons !== false,
				createdAt: Date.now()
			});
			stories.push(story);
			activeStoryId = story.id;
			saveStories();
			syncStoryButtons(story);
			var first = frameCenter(story.frames[0]);
			jumpToPoint(first[0], first[1]);
			if (ui) ui.render();
			return story;
		}

		function addFrameFromSelection() {
			var story = activeStory();
			var rect = selectionRect();
			if (!story || !rect) return false;
			story.frames.push(rect);
			saveStories();
			syncStoryButtons(story);
			if (ui) ui.render();
			return true;
		}

		function appendFrameAtView() {
			var story = activeStory();
			if (!story) return false;
			var last = story.frames[story.frames.length - 1];
			var center = viewCenter();
			story.frames.push({
				x: Math.round(center[0] - last.width / 2),
				y: Math.round(center[1] - last.height / 2),
				width: last.width,
				height: last.height
			});
			saveStories();
			syncStoryButtons(story);
			if (ui) ui.render();
			return true;
		}

		function removeLastFrame() {
			var story = activeStory();
			if (!story || story.frames.length <= 2) return false;
			story.frames.pop();
			saveStories();
			syncStoryButtons(story);
			if (ui) ui.render();
			return true;
		}

		function exportStoriesData() {
			return {
				type: "anondraw-story-builder",
				version: 1,
				exportedAt: new Date().toISOString(),
				stories: stories.map(function (story) {
					return {
						id: story.id,
						title: story.title,
						frames: story.frames.map(function (f) { return { x: f.x, y: f.y, width: f.width, height: f.height }; }),
						loop: story.loop,
						showButtons: story.showButtons,
						createdAt: story.createdAt
					};
				})
			};
		}

		function importStoriesData(data) {
			var list = null;
			if (Array.isArray(data)) list = data;
			else if (data && Array.isArray(data.stories)) list = data.stories;
			if (!list) return { imported: 0, error: "Expected stories array." };
			var imported = 0;
			list.forEach(function (raw) {
				var story = normalizeStory(raw);
				if (!story) return;
				var existing = findStory(story.id);
				if (existing) {
					stories[stories.indexOf(existing)] = story;
				} else {
					stories.push(story);
				}
				imported++;
			});
			if (imported) {
				saveStories();
				var current = activeStory();
				if (current) syncStoryButtons(current);
				if (ui) ui.render();
			}
			return { imported: imported };
		}

		api.addStyle(
			".story-builder-window .story-card{background:#fff;border:1px solid #c7d3dd;border-radius:.4em;padding:.55em .65em;margin-top:.5em;}" +
			".story-builder-window .story-card.active{border-color:#456789;box-shadow:0 0 0 1px rgba(69,103,137,.35);}" +
			".story-builder-window .story-card-head{display:flex;align-items:center;gap:.45em;flex-wrap:wrap;}" +
			".story-builder-window .story-card-title{font-weight:700;color:#233445;flex:1;min-width:6em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
			".story-builder-window .story-meta{font-size:.8em;color:#667585;margin-top:.2em;}" +
			".story-builder-window .story-frame-row{display:flex;flex-wrap:wrap;gap:.3em;margin-top:.4em;align-items:center;}" +
			".story-builder-window .story-frame-button{border:1px solid #b8c6d3;background:#eef3f8;color:#2c4257;border-radius:.3em;padding:.22em .5em;cursor:pointer;font:inherit;font-size:.82em;}" +
			".story-builder-window .story-frame-button:hover{background:#456789;color:#fff;}" +
			".story-builder-window .story-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.45em;margin-top:.5em;}" +
			".story-builder-window .story-grid label{display:flex;flex-direction:column;gap:.15em;font-size:.82em;font-weight:600;color:#34495e;}" +
			".story-builder-window .story-grid input{width:100%;box-sizing:border-box;border:1px solid #b8c6d3;border-radius:.3em;padding:.32em .4em;}" +
			".story-builder-window .story-actions{display:flex;gap:.35em;flex-wrap:wrap;align-items:center;margin-top:.55em;}" +
			".story-builder-window .story-status{font-size:.84em;color:#456789;min-height:1.2em;margin-top:.4em;}" +
			".story-builder-window textarea{width:100%;box-sizing:border-box;min-height:6em;margin-top:.45em;font-family:monospace;font-size:.78em;border:1px solid #b8c6d3;border-radius:.3em;padding:.4em;}" +
			".story-builder-window .story-section-title{font-weight:700;color:#233445;margin-top:.8em;font-size:.95em;}" +
			".story-builder-window .story-divider{border-top:1px solid #d7e0e8;margin:.7em 0;}",
			"anonmod-story-builder-style"
		);

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Story Builder", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stopPlayback);
			var content = windowDom.appendChild(document.createElement("div"));
			content.className = "content plugin-store story-builder-window";

			var heading = document.createElement("h2");
			heading.textContent = "Story Builder";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Build multi-frame canvas stories with local navigation buttons, playback and JSON export/import.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "story-status";
			content.appendChild(status);
			function setStatus(text) { status.textContent = text || ""; }

			// Create story form
			var createTitle = document.createElement("div");
			createTitle.className = "story-section-title";
			createTitle.textContent = "Create story";
			content.appendChild(createTitle);

			var titleLabel = document.createElement("label");
			titleLabel.className = "plugin-field-label";
			titleLabel.style.marginTop = "0.4em";
			titleLabel.textContent = "Title";
			var titleInput = document.createElement("input");
			titleInput.type = "text";
			titleInput.className = "plugin-field-input";
			titleInput.value = "My Story";
			titleLabel.appendChild(titleInput);
			content.appendChild(titleLabel);

			var grid = document.createElement("div");
			grid.className = "story-grid";
			content.appendChild(grid);
			function numberField(labelText, value) {
				var label = document.createElement("label");
				label.textContent = labelText;
				var input = document.createElement("input");
				input.type = "number";
				input.step = "1";
				input.value = String(value);
				label.appendChild(input);
				grid.appendChild(label);
				return input;
			}
			var countInput = numberField("Frames (2–60)", 4);
			var widthInput = numberField("Frame width", 420);
			var heightInput = numberField("Frame height", 320);
			var gapInput = numberField("Gap", 80);
			var startXInput = numberField("Start X", viewCenter()[0] - 200);
			var startYInput = numberField("Start Y", viewCenter()[1] - 160);

			var optionsRow = document.createElement("div");
			optionsRow.className = "story-actions";
			content.appendChild(optionsRow);
			var loopLabel = document.createElement("label");
			loopLabel.style.display = "inline-flex"; loopLabel.style.alignItems = "center"; loopLabel.style.gap = ".3em";
			var loopInput = document.createElement("input");
			loopInput.type = "checkbox"; loopInput.checked = true;
			loopLabel.appendChild(loopInput);
			loopLabel.appendChild(document.createTextNode("Loop navigation"));
			optionsRow.appendChild(loopLabel);
			var showLabel = document.createElement("label");
			showLabel.style.display = "inline-flex"; showLabel.style.alignItems = "center"; showLabel.style.gap = ".3em";
			var showInput = document.createElement("input");
			showInput.type = "checkbox"; showInput.checked = true;
			showLabel.appendChild(showInput);
			showLabel.appendChild(document.createTextNode("Show frame buttons"));
			optionsRow.appendChild(showLabel);

			var createActions = document.createElement("div");
			createActions.className = "story-actions";
			content.appendChild(createActions);

			var fromView = document.createElement("button");
			fromView.type = "button"; fromView.className = "plugin-small-button"; fromView.textContent = "Center start on current view";
			fromView.addEventListener("click", function () {
				var center = viewCenter();
				var w = Number(widthInput.value) || 420;
				var h = Number(heightInput.value) || 320;
				startXInput.value = String(Math.round(center[0] - w / 2));
				startYInput.value = String(Math.round(center[1] - h / 2));
				setStatus("Start coordinates centered on the current view.");
			});
			createActions.appendChild(fromView);

			var fromSelection = document.createElement("button");
			fromSelection.type = "button"; fromSelection.className = "plugin-small-button"; fromSelection.textContent = "Use current selection as frame size";
			fromSelection.addEventListener("click", function () {
				var rect = selectionRect();
				if (!rect) { setStatus("No active canvas selection."); return; }
				widthInput.value = String(rect.width);
				heightInput.value = String(rect.height);
				startXInput.value = String(rect.x);
				startYInput.value = String(rect.y);
				setStatus("Frame size and start copied from selection.");
			});
			createActions.appendChild(fromSelection);

			var createBtn = document.createElement("button");
			createBtn.type = "button"; createBtn.className = "pluginstore-button"; createBtn.textContent = "Create story grid";
			createBtn.addEventListener("click", function () {
				var story = createStory({
					title: titleInput.value,
					count: countInput.value,
					width: widthInput.value,
					height: heightInput.value,
					gap: gapInput.value,
					startX: startXInput.value,
					startY: startYInput.value,
					loop: loopInput.checked,
					showButtons: showInput.checked
				});
				setStatus("Created \"" + story.title + "\" with " + story.frames.length + " frames. Draw inside each frame; move frames with the offline copy tool if needed.");
				render();
			});
			createActions.appendChild(createBtn);

			var delayLabel = document.createElement("label");
			delayLabel.className = "plugin-field-label";
			delayLabel.style.marginTop = "0.55em";
			delayLabel.textContent = "Playback delay: " + settings.delay + " ms";
			var delayInput = document.createElement("input");
			delayInput.type = "range"; delayInput.min = "150"; delayInput.max = "2500"; delayInput.step = "50";
			delayInput.value = String(settings.delay);
			delayInput.addEventListener("input", function () {
				settings.delay = Number(delayInput.value);
				api.setSetting("storybuilder", settings);
				delayLabel.childNodes[0].nodeValue = "Playback delay: " + settings.delay + " ms";
			});
			delayLabel.appendChild(delayInput);
			content.appendChild(delayLabel);

			var divider1 = document.createElement("div");
			divider1.className = "story-divider";
			content.appendChild(divider1);

			var storiesTitle = document.createElement("div");
			storiesTitle.className = "story-section-title";
			storiesTitle.style.marginTop = "0";
			storiesTitle.textContent = "Your stories";
			content.appendChild(storiesTitle);
			var storyList = document.createElement("div");
			content.appendChild(storyList);

			var divider2 = document.createElement("div");
			divider2.className = "story-divider";
			content.appendChild(divider2);

			var exportTitle = document.createElement("div");
			exportTitle.className = "story-section-title";
			exportTitle.style.marginTop = "0";
			exportTitle.textContent = "Export / import stories";
			content.appendChild(exportTitle);

			var textarea = document.createElement("textarea");
			textarea.placeholder = "Story JSON will appear here. Paste JSON here and click Import.";
			content.appendChild(textarea);

			var ioActions = document.createElement("div");
			ioActions.className = "story-actions";
			content.appendChild(ioActions);

			var exportBtn = document.createElement("button");
			exportBtn.type = "button"; exportBtn.className = "plugin-small-button"; exportBtn.textContent = "Export all to text";
			exportBtn.addEventListener("click", function () {
				textarea.value = JSON.stringify(exportStoriesData(), null, 2);
				setStatus("Exported " + stories.length + " stories to the text box.");
			});
			ioActions.appendChild(exportBtn);

			var downloadBtn = document.createElement("button");
			downloadBtn.type = "button"; downloadBtn.className = "plugin-small-button"; downloadBtn.textContent = "Download JSON";
			downloadBtn.addEventListener("click", function () {
				var json = JSON.stringify(exportStoriesData(), null, 2);
				textarea.value = json;
				try {
					var blob = new Blob([json], { type: "application/json" });
					var url = URL.createObjectURL(blob);
					var a = document.createElement("a");
					var d = new Date();
					a.href = url;
					a.download = "anondraw-stories-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json";
					document.body.appendChild(a);
					a.click();
					document.body.removeChild(a);
					setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
					setStatus("Downloaded story JSON.");
				} catch (err) {
					setStatus("Download failed: " + err.message);
				}
			});
			ioActions.appendChild(downloadBtn);

			var copyBtn = document.createElement("button");
			copyBtn.type = "button"; copyBtn.className = "plugin-small-button"; copyBtn.textContent = "Copy JSON";
			copyBtn.addEventListener("click", function () {
				var json = textarea.value || JSON.stringify(exportStoriesData(), null, 2);
				textarea.value = json;
				if (navigator.clipboard && navigator.clipboard.writeText) {
					navigator.clipboard.writeText(json).then(function () { setStatus("Copied story JSON."); }, function () { setStatus("Could not copy to clipboard."); });
				} else setStatus("Clipboard unavailable; JSON is selected in the text box.");
			});
			ioActions.appendChild(copyBtn);

			var importBtn = document.createElement("button");
			importBtn.type = "button"; importBtn.className = "plugin-small-button"; importBtn.textContent = "Import JSON";
			importBtn.addEventListener("click", function () {
				try {
					var data = JSON.parse(textarea.value);
					var result = importStoriesData(data);
					if (result.error) setStatus("Import failed: " + result.error);
					else setStatus("Imported " + result.imported + " stories (existing ids updated).");
				} catch (err) {
					setStatus("Import failed: " + err.message);
				}
			});
			ioActions.appendChild(importBtn);

			var fileInput = document.createElement("input");
			fileInput.type = "file"; fileInput.accept = "application/json,.json";
			fileInput.addEventListener("change", function () {
				var file = fileInput.files && fileInput.files[0];
				if (!file) return;
				var reader = new FileReader();
				reader.onload = function () {
					textarea.value = String(reader.result || "");
					setStatus("Loaded file into text box. Click Import JSON to add stories.");
				};
				reader.readAsText(file);
			});
			ioActions.appendChild(fileInput);

			function renderStoryList() {
				while (storyList.firstChild) storyList.removeChild(storyList.firstChild);
				if (!stories.length) {
					var empty = document.createElement("div");
					empty.className = "plugin-empty plugin-empty-small";
					empty.textContent = "No stories yet. Create one above.";
					storyList.appendChild(empty);
					return;
				}
				var current = activeStory();
				stories.forEach(function (story) {
					var card = document.createElement("div");
					card.className = "story-card" + (current && current.id === story.id ? " active" : "");
					var head = document.createElement("div");
					head.className = "story-card-head";
					card.appendChild(head);
					var title = document.createElement("span");
					title.className = "story-card-title";
					title.textContent = story.title;
					head.appendChild(title);

					function addButton(label, onClick, danger) {
						var b = document.createElement("button");
						b.type = "button";
						b.className = "plugin-small-button" + (danger ? " plugin-danger-button" : "");
						b.textContent = label;
						b.addEventListener("click", onClick);
						head.appendChild(b);
						return b;
					}

					addButton("Open", function () {
						activeStoryId = story.id;
						var c = frameCenter(story.frames[0]);
						jumpToPoint(c[0], c[1]);
						setStatus("Opened \"" + story.title + "\".");
						render();
					});
					addButton(playingId === story.id ? "Stop" : "Play", function () { playStory(story); });
					addButton(story.showButtons ? "Hide buttons" : "Show buttons", function () {
						story.showButtons = !story.showButtons;
						saveStories();
						syncStoryButtons(story);
						setStatus(story.showButtons ? "Story buttons shown." : "Story buttons hidden.");
						render();
					});
					addButton("Delete", function () {
						stopPlayback();
						privateButtons.removeByTag(storyTag(story));
						stories = stories.filter(function (s) { return s.id !== story.id; });
						if (activeStoryId === story.id) activeStoryId = stories.length ? stories[0].id : null;
						saveStories();
						setStatus("Deleted story \"" + story.title + "\".");
						render();
					}, true);

					var meta = document.createElement("div");
					meta.className = "story-meta";
					meta.textContent = story.frames.length + " frames · " + (story.loop ? "loop" : "one-way") + (story.showButtons ? " · buttons visible" : " · buttons hidden");
					card.appendChild(meta);

					if (current && current.id === story.id) {
						var frameRow = document.createElement("div");
						frameRow.className = "story-frame-row";
						card.appendChild(frameRow);
						story.frames.forEach(function (frame, index) {
							var fb = document.createElement("button");
							fb.type = "button";
							fb.className = "story-frame-button";
							fb.textContent = String(index + 1);
							fb.title = "Jump to frame " + (index + 1) + " at " + frame.x + "," + frame.y;
							fb.addEventListener("click", function () {
								var c = frameCenter(frame);
								jumpToPoint(c[0], c[1]);
								setStatus("Jumped to frame " + (index + 1) + ".");
							});
							frameRow.appendChild(fb);
						});
						var addSel = document.createElement("button");
						addSel.type = "button"; addSel.className = "plugin-small-button"; addSel.textContent = "Add frame from selection";
						addSel.addEventListener("click", function () {
							if (addFrameFromSelection()) setStatus("Added selection as a story frame.");
							else setStatus("Create a canvas selection first.");
						});
						frameRow.appendChild(addSel);
						var addView = document.createElement("button");
						addView.type = "button"; addView.className = "plugin-small-button"; addView.textContent = "Append frame at view";
						addView.addEventListener("click", function () {
							appendFrameAtView();
							setStatus("Appended a frame at the current view.");
						});
						frameRow.appendChild(addView);
						var removeLast = document.createElement("button");
						removeLast.type = "button"; removeLast.className = "plugin-small-button"; removeLast.textContent = "Remove last frame";
						removeLast.addEventListener("click", function () {
							if (!removeLastFrame()) setStatus("A story needs at least two frames.");
							else setStatus("Removed last frame.");
						});
						frameRow.appendChild(removeLast);
					}
					storyList.appendChild(card);
				});
			}

			ui = {
				render: function () { renderStoryList(); },
				status: status
			};
			renderStoryList();

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			api.on(closeButton, "click", function () {
				stopPlayback();
				existingWindow = null;
				ui = null;
			});
		}

		if (stories.length && !activeStoryId) activeStoryId = stories[0].id;

		api.addToolbarButton({
			id: "story-builder-button",
			label: "Story",
			title: "Story Builder",
			onClick: openWindow
		});

		var service = {
			getStories: function () { return stories; },
			getActiveStory: activeStory,
			createStory: createStory,
			addFrameFromSelection: addFrameFromSelection,
			appendFrameAtView: appendFrameAtView,
			removeLastFrame: removeLastFrame,
			syncStoryButtons: syncStoryButtons,
			exportStoriesData: exportStoriesData,
			importStoriesData: importStoriesData,
			play: playStory,
			stop: stopPlayback,
			isPlaying: function () { return playingId; }
		};
		window.AnonModStoryBuilder = service;

		api.onUnload(function () {
			stopPlayback();
			stories.forEach(function (story) { privateButtons.removeByTag(storyTag(story)); });
			if (existingWindow && existingWindow.parentNode) existingWindow.parentNode.removeChild(existingWindow);
			if (window.AnonModStoryBuilder === service) delete window.AnonModStoryBuilder;
		});
	}
});
