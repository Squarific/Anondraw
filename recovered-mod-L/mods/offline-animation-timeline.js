AnonMods.registerMod({
	id: "offline-animation-timeline",
	name: "Offline Animation Timeline",
	version: "1.0.0",
	dependsOn: ["offline-layer"],
	setup: function (api) {
		var service = window.AnonModOffline;
		if (!service) return;
		var STORAGE_KEY = "anondraw.modOfflineTimeline.v1";

		function loadFrames() {
			try {
				var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
				return Array.isArray(parsed) ? parsed : [];
			} catch (err) { return []; }
		}
		function saveFrames() {
			try { localStorage.setItem(STORAGE_KEY, JSON.stringify(frames)); api.setSetting("frames", frames.length); } catch (err) {}
		}

		var frames = loadFrames();
		var delay = Number(api.getSetting("delay", 250)) || 250;
		var playing = false;
		var playIndex = 0;
		var playTimer = null;
		var backupShapes = null;
		var existingWindow = null;

		function restoreBackup() {
			if (backupShapes) {
				service.setShapes(backupShapes);
				backupShapes = null;
			}
		}

		function stop() {
			playing = false;
			if (playTimer) { clearTimeout(playTimer); playTimer = null; }
			restoreBackup();
		}

		function play() {
			if (!frames.length) return;
			if (playing) { stop(); return; }
			backupShapes = JSON.parse(JSON.stringify(service.getShapes()));
			playing = true;
			playIndex = 0;
			step();
		}

		function step() {
			if (!playing) return;
			service.setShapes(JSON.parse(JSON.stringify(frames[playIndex])));
			playIndex = (playIndex + 1) % frames.length;
			playTimer = setTimeout(step, Math.max(40, Number(delay) || 250));
		}

		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Offline Animation Timeline", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			api.onUnload(stop);
			var content = document.createElement("div");
			content.className = "content plugin-store offline-timeline-window";
			windowDom.appendChild(content);

			var heading = document.createElement("h2");
			heading.textContent = "Offline Animation Timeline";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Capture snapshots of the Offline Layer and replay them as a simple frame animation.";
			content.appendChild(subtitle);

			var status = document.createElement("div");
			status.className = "plugin-list-subtitle";
			content.appendChild(status);
			function updateInfo() {
				status.textContent = frames.length + " frame" + (frames.length === 1 ? "" : "s") + " · delay " + delay + " ms" + (playing ? " · playing" : "");
				playBtn.textContent = playing ? "Stop" : "Play";
			}

			var actions = document.createElement("div");
			actions.className = "plugin-form-actions";
			actions.style.marginTop = "0.6em";
			var capture = document.createElement("button"); capture.type = "button"; capture.className = "pluginstore-button"; capture.textContent = "Capture current offline layer";
			capture.addEventListener("click", function () {
				frames.push(JSON.parse(JSON.stringify(service.getShapes())));
				saveFrames(); updateInfo();
			});
			actions.appendChild(capture);
			var playBtn = document.createElement("button"); playBtn.type = "button"; playBtn.className = "plugin-small-button"; playBtn.textContent = "Play";
			playBtn.addEventListener("click", function () { play(); updateInfo(); });
			actions.appendChild(playBtn);
			var clear = document.createElement("button"); clear.type = "button"; clear.className = "plugin-small-button plugin-danger-button"; clear.textContent = "Clear frames";
			clear.addEventListener("click", function () {
				if (!confirm("Clear all captured frames?")) return;
				frames = []; saveFrames(); updateInfo();
			});
			actions.appendChild(clear);
			content.appendChild(actions);

			var delayLabel = document.createElement("label");
			delayLabel.className = "plugin-field-label";
			delayLabel.style.marginTop = "0.55em";
			delayLabel.textContent = "Frame delay: " + delay + " ms";
			var delayInput = document.createElement("input");
			delayInput.type = "range"; delayInput.min = "40"; delayInput.max = "2000"; delayInput.step = "20";
			delayInput.value = String(delay);
			delayInput.addEventListener("input", function () {
				delay = Number(delayInput.value);
				api.setSetting("delay", delay);
				delayLabel.childNodes[0].nodeValue = "Frame delay: " + delay + " ms";
				updateInfo();
			});
			delayLabel.appendChild(delayInput);
			content.appendChild(delayLabel);

			var backupRow = document.createElement("div");
			backupRow.className = "plugin-form-actions";
			var exportBtn = document.createElement("button"); exportBtn.type = "button"; exportBtn.className = "plugin-small-button"; exportBtn.textContent = "Export frames JSON";
			var importBtn = document.createElement("button"); importBtn.type = "button"; importBtn.className = "plugin-small-button"; importBtn.textContent = "Import frames JSON";
			backupRow.appendChild(exportBtn); backupRow.appendChild(importBtn);
			content.appendChild(backupRow);
			var textarea = document.createElement("textarea");
			textarea.className = "plugin-field-input";
			textarea.style.minHeight = "6em";
			textarea.style.marginTop = "0.45em";
			content.appendChild(textarea);
			exportBtn.addEventListener("click", function () { textarea.value = JSON.stringify(frames); });
			importBtn.addEventListener("click", function () {
				try {
					var parsed = JSON.parse(textarea.value);
					if (!Array.isArray(parsed)) throw new Error("Expected an array");
					frames = parsed; saveFrames(); updateInfo();
				} catch (err) { status.textContent = "Import failed: " + err.message; }
			});
			content.appendChild(status);
			updateInfo();

			var closeButton = windowDom.querySelector(".titlecontainer .close");
			if (closeButton) api.on(closeButton, "click", stop);
		}

		api.addToolbarButton({
			id: "offline-timeline-button",
			label: "Offline Anim",
			title: "Offline Animation Timeline",
			onClick: openWindow
		});
	}
});
