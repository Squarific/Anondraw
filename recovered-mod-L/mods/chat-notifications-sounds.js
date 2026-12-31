AnonMods.registerMod({
	id: "chat-notifications-sounds",
	name: "Chat Notification Sounds",
	version: "1.0.0",
	setup: function (api) {
		var chat = api.collab && api.collab.chat;
		if (!chat) return;

		var settings = Object.assign({
			enabled: true,
			mention: true,
			system: false,
			volume: 0.35
		}, api.getSetting("sounds", {}));

		var audioCtx = null;
		function getAudio() {
			if (!audioCtx) {
				var AudioCtor = window.AudioContext || window.webkitAudioContext;
				if (!AudioCtor) return null;
				try { audioCtx = new AudioCtor(); } catch (err) { return null; }
			}
			if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
			return audioCtx;
		}

		api.on(window, "pointerdown", function () { getAudio(); }, true);
		api.on(window, "keydown", function () { getAudio(); }, true);

		function tone(freq, startOffset, duration, gainValue) {
			var ctx = getAudio();
			if (!ctx) return;
			try {
				var osc = ctx.createOscillator();
				var gain = ctx.createGain();
				osc.type = "sine";
				osc.frequency.value = freq;
				var now = ctx.currentTime + (startOffset || 0);
				gain.gain.setValueAtTime(0.0001, now);
				gain.gain.linearRampToValueAtTime(Math.max(0.0001, gainValue), now + 0.015);
				gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(now);
				osc.stop(now + duration + 0.03);
			} catch (err) {}
		}

		function playMention() {
			var vol = Math.max(0.01, Math.min(1, Number(settings.volume))) * 0.22;
			tone(660, 0, 0.18, vol);
			tone(880, 0.14, 0.24, vol);
		}
		function playSystem() {
			var vol = Math.max(0.01, Math.min(1, Number(settings.volume))) * 0.12;
			tone(420, 0, 0.12, vol);
		}

		api.wrapMethod(chat, "addMessage", function (next, thisArg, args) {
			var result = next();
			if (!settings.enabled) return result;
			try {
				var node = thisArg.messagesDom && thisArg.messagesDom.lastChild;
				if (!node) return result;
				if (settings.mention && node.classList.contains("chat-message-mentioned")) playMention();
				else if (settings.system && node.classList.contains("chat-message-system")) playSystem();
			} catch (err) {}
			return result;
		});

		var existingWindow = null;
		function openWindow() {
			if (existingWindow && existingWindow.parentNode) return;
			var windowDom = api.gui.createWindow({ title: "Chat Notification Sounds", close: true });
			windowDom.classList.add("plugin-store-window");
			existingWindow = windowDom;
			var content = document.createElement("div");
			content.className = "content plugin-store chat-sounds-window";
			windowDom.appendChild(content);
			var heading = document.createElement("h2");
			heading.textContent = "Chat Notification Sounds";
			content.appendChild(heading);
			var subtitle = document.createElement("p");
			subtitle.className = "plugin-list-subtitle";
			subtitle.textContent = "Synthesized notification tones (no audio files). Sounds play when your @name is mentioned.";
			content.appendChild(subtitle);

			function checkbox(labelText, key) {
				var label = document.createElement("label");
				label.style.display = "flex"; label.style.alignItems = "center"; label.style.gap = "0.5em"; label.style.marginTop = "0.5em";
				var input = document.createElement("input");
				input.type = "checkbox"; input.checked = !!settings[key];
				input.addEventListener("change", function () { settings[key] = input.checked; api.setSetting("sounds", settings); });
				label.appendChild(input);
				label.appendChild(document.createTextNode(labelText));
				content.appendChild(label);
			}
			checkbox("Enable notification sounds", "enabled");
			checkbox("Play sound on @mention", "mention");
			checkbox("Play soft sound for system messages", "system");

			var volLabel = document.createElement("label");
			volLabel.className = "plugin-field-label";
			volLabel.style.marginTop = "0.55em";
			volLabel.textContent = "Volume: " + Math.round(Number(settings.volume) * 100) + "%";
			var vol = document.createElement("input");
			vol.type = "range"; vol.min = "0.05"; vol.max = "1"; vol.step = "0.05";
			vol.value = String(settings.volume);
			vol.addEventListener("input", function () {
				settings.volume = Number(vol.value);
				volLabel.childNodes[0].nodeValue = "Volume: " + Math.round(settings.volume * 100) + "%";
				api.setSetting("sounds", settings);
			});
			volLabel.appendChild(vol);
			content.appendChild(volLabel);

			var test = document.createElement("button");
			test.type = "button"; test.className = "plugin-small-button"; test.style.marginTop = "0.55em"; test.textContent = "Test sound";
			test.addEventListener("click", playMention);
			content.appendChild(test);
		}

		api.addToolbarButton({
			id: "chat-sounds-button",
			label: "Chat Sounds",
			title: "Chat Notification Sounds",
			onClick: openWindow
		});
	}
});
