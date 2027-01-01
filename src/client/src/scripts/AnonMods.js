(function (global) {
	"use strict";

	var STORAGE_KEY = "anondraw.installedMods.v1";

	function noop() {}

	function safeParse(value, fallback) {
		try {
			return value ? JSON.parse(value) : fallback;
		} catch (err) {
			return fallback;
		}
	}

	function normalizeStringArray(value) {
		if (Array.isArray(value)) return value.map(function (item) { return String(item).trim(); }).filter(Boolean);
		if (typeof value === "string") {
			try {
				var parsed = JSON.parse(value);
				if (Array.isArray(parsed)) return normalizeStringArray(parsed);
			} catch (err) {}
			return value.split(",").map(function (item) { return item.trim(); }).filter(Boolean);
		}
		return [];
	}

	function normalizeDependencies(value) {
		var list = value;
		if (typeof value === "string") {
			try {
				list = JSON.parse(value);
			} catch (err) {
				list = value.split(",");
			}
		}
		if (!Array.isArray(list)) return [];
		var result = [];
		list.forEach(function (item) {
			if (typeof item === "string" && item.trim()) {
				result.push({ uuid: item.trim() });
			} else if (item && typeof item === "object" && typeof item.uuid === "string" && item.uuid.trim()) {
				var entry = { uuid: item.uuid.trim() };
				if (typeof item.version === "string" && item.version.trim()) entry.version = item.version.trim();
				result.push(entry);
			}
		});
		return result;
	}

	function normalizeRecord(record) {
		if (!record || typeof record.uuid !== "string") return null;
		return {
			uuid: record.uuid,
			name: typeof record.name === "string" ? record.name : record.uuid,
			version: typeof record.version === "string" ? record.version : "",
			kind: record.kind === "modpack" ? "modpack" : "mod",
			category: typeof record.category === "string" && record.category ? record.category : "general",
			tags: normalizeStringArray(record.tags),
			dependencies: normalizeDependencies(record.dependencies),
			enabled: record.enabled !== false,
			verified: !!record.verified,
			installedAt: typeof record.installedAt === "number" ? record.installedAt : Date.now()
		};
	}

	function AnonModsRuntime() {
		this.context = null;
		this.gui = null;
		this.sourceBase = "";
		this.ready = false;
		this.readyCallbacks = [];
		this.activeMods = {};
		this.loadingUuid = null;
		this.errors = [];
		this._methodPatches = new WeakMap();
		this._changeListeners = [];
		this.installed = this._loadInstalled();
	}

	AnonModsRuntime.prototype._loadInstalled = function _loadInstalled() {
		var parsed = safeParse(global.localStorage && localStorage.getItem(STORAGE_KEY), []);
		if (!Array.isArray(parsed)) return [];
		return parsed.map(function (record) { return normalizeRecord(record); }).filter(Boolean);
	};

	AnonModsRuntime.prototype._saveInstalled = function _saveInstalled() {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.installed));
		} catch (err) {
			this._reportError(null, "Could not save installed mods", err);
		}
	};

	AnonModsRuntime.prototype._emitChange = function _emitChange() {
		var event = { type: "change", installed: this.getInstalled(), active: Object.keys(this.activeMods) };
		this._changeListeners.slice().forEach(function (listener) {
			try { listener(event); } catch (err) {}
		});
		try {
			if (typeof CustomEvent === "function") {
				document.dispatchEvent(new CustomEvent("anonmods-change", { detail: event }));
			}
		} catch (err) {}
	};

	AnonModsRuntime.prototype.onChange = function onChange(listener) {
		if (typeof listener !== "function") return noop;
		this._changeListeners.push(listener);
		return function () {
			var index = this._changeListeners.indexOf(listener);
			if (index !== -1) this._changeListeners.splice(index, 1);
		}.bind(this);
	};

	AnonModsRuntime.prototype.init = function init(collab, options) {
		options = options || {};
		this.context = collab || this.context;
		this.gui = (this.context && this.context.gui) || this.gui;
		if (options.sourceBase) {
			this.sourceBase = String(options.sourceBase).replace(/\/+$/, "") + "/";
		} else if (this.context && this.context.settings && this.context.settings.brightfoxServer) {
			this.sourceBase = String(this.context.settings.brightfoxServer).replace(/\/+$/, "") + "/sources/";
		}
		if (this.ready) return;
		this.ready = true;
		var callbacks = this.readyCallbacks.slice();
		this.readyCallbacks = [];
		callbacks.forEach(function (callback) {
			try { callback(); } catch (err) { this._reportError(null, "Ready callback failed", err); }
		}, this);
		var self = this;
		if (options.deferLoad) {
			this.deferredLoad = true;
			return;
		}
		this.deferredLoad = false;
		setTimeout(function () {
			self.loadEnabledMods();
		}, 0);
	};

	AnonModsRuntime.prototype.onReady = function onReady(callback) {
		if (typeof callback !== "function") return;
		if (this.ready) callback();
		else this.readyCallbacks.push(callback);
	};

	AnonModsRuntime.prototype.getInstalled = function getInstalled() {
		return this.installed.map(function (record) { return normalizeRecord(record); });
	};

	AnonModsRuntime.prototype.getInstalledRecord = function getInstalledRecord(uuid) {
		for (var k = 0; k < this.installed.length; k++) {
			if (this.installed[k].uuid === uuid) return this.installed[k];
		}
		return null;
	};

	AnonModsRuntime.prototype.isInstalled = function isInstalled(uuid) {
		return !!this.getInstalledRecord(uuid);
	};

	AnonModsRuntime.prototype.isEnabled = function isEnabled(uuid) {
		var record = this.getInstalledRecord(uuid);
		return !!(record && record.enabled);
	};

	AnonModsRuntime.prototype.isActive = function isActive(uuid) {
		return !!this.activeMods[uuid];
	};

	AnonModsRuntime.prototype.getActiveInfo = function getActiveInfo(uuid) {
		var active = this.activeMods[uuid];
		if (!active) return null;
		return {
			uuid: uuid,
			descriptors: active.descriptors.slice(),
			cleanupCount: active.cleanups.length
		};
	};

	AnonModsRuntime.prototype.getErrors = function getErrors() {
		return this.errors.slice();
	};

	AnonModsRuntime.prototype._reportError = function _reportError(uuid, message, err) {
		var detail = {
			uuid: uuid || null,
			message: message || "Mod error",
			error: err && err.message ? err.message : String(err || ""),
			stack: err && err.stack ? String(err.stack) : "",
			time: Date.now()
		};
		this.errors.push(detail);
		if (this.errors.length > 100) this.errors.shift();
		try {
			if (uuid) console.error("[AnonMods]", uuid, message, err);
			else console.error("[AnonMods]", message, err);
		} catch (e) {}
	};

	AnonModsRuntime.prototype.fetchSource = function fetchSource(record) {
		if (!this.sourceBase) return Promise.reject(new Error("No mod source URL configured"));
		var url = this.sourceBase + encodeURIComponent(record.uuid) + "v" + encodeURIComponent(record.version) + ".js";
		return fetch(url, { cache: "no-store" }).then(function (response) {
			if (!response.ok) throw new Error("Failed to fetch mod source (" + response.status + ")");
			return response.text();
		});
	};

	AnonModsRuntime.prototype._createApi = function _createApi(record, cleanups) {
		var self = this;
		var collab = this.context;
		var api = {
			uuid: record.uuid,
			modId: record.uuid,
			context: collab,
			collab: collab,
			anondraw: global.anondraw,
			gui: this.gui,
			registerMod: function (descriptor) {
				return self._registerDescriptor(record.uuid, descriptor, cleanups);
			},
			on: function (target, type, handler, options) {
				if (!target || typeof target.addEventListener !== "function" || typeof handler !== "function") return noop;
				target.addEventListener(type, handler, options);
				var cleanup = function () { target.removeEventListener(type, handler, options); };
				cleanups.push(cleanup);
				return cleanup;
			},
			onUnload: function (fn) {
				if (typeof fn === "function") cleanups.push(fn);
			},
			onReady: function (fn) {
				if (typeof fn === "function") self.onReady(fn);
			},
			wrapMethod: function (target, name, handler) {
				return self.wrapMethod(target, name, handler, cleanups);
			},
			before: function (target, name, fn) {
				return self.wrapMethod(target, name, function (next, thisArg, args) {
					fn(thisArg, args);
					return next();
				}, cleanups);
			},
			after: function (target, name, fn) {
				return self.wrapMethod(target, name, function (next, thisArg, args) {
					var result = next();
					fn(thisArg, args, result);
					return result;
				}, cleanups);
			},
			addStyle: function (css, id) {
				var style = document.createElement("style");
				if (id) style.id = id;
				style.setAttribute("data-anonmod", record.uuid);
				style.textContent = css;
				document.head.appendChild(style);
				var cleanup = function () { if (style.parentNode) style.parentNode.removeChild(style); };
				cleanups.push(cleanup);
				return cleanup;
			},
			addToolbarButton: function (options) {
				options = options || {};
				var container = options.container || document.querySelector(".drawtogether-control-container");
				if (!container) return null;
				var button = document.createElement(options.tagName || "button");
				button.type = "button";
				button.className = "control-button " + (options.className || "");
				button.id = options.id || ("anonmod-" + record.uuid + "-" + Math.random().toString(36).slice(2, 8));
				if (options.title) button.title = options.title;
				if (options.html) button.innerHTML = options.html;
				else button.textContent = options.label || "";
				if (typeof options.onClick === "function") button.addEventListener("click", options.onClick);
				if (options.before && options.before.parentNode === container) container.insertBefore(button, options.before);
				else container.appendChild(button);
				var cleanup = function () { if (button.parentNode) button.parentNode.removeChild(button); };
				cleanups.push(cleanup);
				return button;
			},
			getSetting: function (key, fallback) {
				return self.getSetting(record.uuid, key, fallback);
			},
			setSetting: function (key, value) {
				return self.setSetting(record.uuid, key, value);
			},
			log: function () {
				try { console.log.apply(console, ["[Mod " + record.name + "]"].concat(Array.prototype.slice.call(arguments))); } catch (err) {}
			}
		};
		return api;
	};

	AnonModsRuntime.prototype._registerDescriptor = function _registerDescriptor(uuid, descriptor, cleanups) {
		if (!descriptor || typeof descriptor !== "object") return null;
		var active = this.activeMods[uuid];
		if (!active) {
			active = this.activeMods[uuid] = { cleanups: cleanups, descriptors: [], loaded: false };
		}
		var info = {
			id: typeof descriptor.id === "string" ? descriptor.id : (descriptor.name || "unnamed"),
			name: typeof descriptor.name === "string" ? descriptor.name : (descriptor.id || "Unnamed mod"),
			version: typeof descriptor.version === "string" ? descriptor.version : ""
		};
		active.descriptors.push(info);
		if (typeof descriptor.setup === "function") {
			var cleanup = descriptor.setup(this._createDescriptorApi(uuid, info));
			if (typeof cleanup === "function") active.cleanups.push(cleanup);
		}
		if (typeof descriptor.cleanup === "function") active.cleanups.push(descriptor.cleanup);
		return info;
	};

	AnonModsRuntime.prototype._createDescriptorApi = function _createDescriptorApi(uuid, info) {
		var record = this.getInstalledRecord(uuid) || { uuid: uuid, name: info.name };
		var cleanups = this.activeMods[uuid] ? this.activeMods[uuid].cleanups : [];
		return this._createApi(record, cleanups);
	};

	AnonModsRuntime.prototype.registerMod = function registerMod(descriptor) {
		if (!this.loadingUuid) {
			this._reportError(null, "registerMod called outside of a mod load", new Error("No loading mod"));
			return null;
		}
		var active = this.activeMods[this.loadingUuid];
		if (!active) active = this.activeMods[this.loadingUuid] = { cleanups: [], descriptors: [], loaded: true };
		return this._registerDescriptor(this.loadingUuid, descriptor, active.cleanups);
	};

	AnonModsRuntime.prototype.wrapMethod = function wrapMethod(target, name, handler, cleanups) {
		if (!target || typeof target[name] !== "function" || typeof handler !== "function") return noop;
		var targetMap = this._methodPatches.get(target);
		if (!targetMap) {
			targetMap = {};
			this._methodPatches.set(target, targetMap);
		}
		var patch = targetMap[name];
		if (!patch) {
			patch = targetMap[name] = {
				original: target[name],
				wrappers: [],
				dispatcher: null
			};
			var wrap = function () {
				var thisArg = this;
				var args = arguments;
				var wrappers = patch.wrappers.slice();
				function invoke(index) {
					if (index >= wrappers.length) return patch.original.apply(thisArg, args);
					return wrappers[index].fn.call(thisArg, function next() { return invoke(index + 1); }, thisArg, args);
				}
				return invoke(0);
			};
			patch.dispatcher = wrap;
			target[name] = wrap;
		}
		var entry = { fn: handler };
		patch.wrappers.push(entry);
		var active = true;
		var cleanup = function () {
			if (!active) return;
			active = false;
			var index = patch.wrappers.indexOf(entry);
			if (index !== -1) patch.wrappers.splice(index, 1);
			if (!patch.wrappers.length && target[name] === patch.dispatcher) {
				target[name] = patch.original;
				delete targetMap[name];
			}
		};
		if (Array.isArray(cleanups)) cleanups.push(cleanup);
		return cleanup;
	};

	AnonModsRuntime.prototype.getSetting = function getSetting(uuid, key, fallback) {
		try {
			var raw = localStorage.getItem("anondraw.mod." + uuid + "." + key);
			if (raw === null) return fallback;
			return JSON.parse(raw);
		} catch (err) {
			return fallback;
		}
	};

	AnonModsRuntime.prototype.setSetting = function setSetting(uuid, key, value) {
		try {
			localStorage.setItem("anondraw.mod." + uuid + "." + key, JSON.stringify(value));
		} catch (err) {
			this._reportError(uuid, "Could not save mod setting", err);
		}
	};

	AnonModsRuntime.prototype.install = function install(info, source, options) {
		options = options || {};
		var record = normalizeRecord({
			uuid: info.uuid,
			name: info.name,
			version: info.version,
			kind: info.kind,
			category: info.category,
			tags: info.tags,
			dependencies: info.dependencies,
			verified: info.verified,
			enabled: options.enabled !== false,
			installedAt: Date.now()
		});
		if (!record) return Promise.reject(new Error("Invalid mod metadata"));
		var existing = this.getInstalledRecord(record.uuid);
		if (existing) {
			// Keep enabled state when updating unless explicitly requested.
			if (!options.enabledExplicit && record.enabled !== false) record.enabled = existing.enabled;
			var index = this.installed.indexOf(existing);
			this.installed[index] = record;
		} else {
			this.installed.push(record);
		}
		this._saveInstalled();
		this._emitChange();
		if (source) this._sourceCache = this._sourceCache || {};
		if (source) this._sourceCache[record.uuid + "@" + record.version] = source;
		var self = this;
		if (record.enabled && record.kind !== "modpack") {
			return this.activate(record.uuid, source).then(function () { return record; }, function () { return record; });
		}
		return Promise.resolve(record);
	};

	AnonModsRuntime.prototype._sourceFor = function _sourceFor(record) {
		if (this._sourceCache && this._sourceCache[record.uuid + "@" + record.version]) {
			return Promise.resolve(this._sourceCache[record.uuid + "@" + record.version]);
		}
		return this.fetchSource(record);
	};

	AnonModsRuntime.prototype.activate = function activate(uuid, sourceOverride) {
		var record = this.getInstalledRecord(uuid);
		if (!record) return Promise.reject(new Error("Mod not installed: " + uuid));
		if (record.kind === "modpack") return Promise.resolve(record);
		if (this.activeMods[uuid]) return Promise.resolve(record);
		var self = this;
		var sourcePromise = sourceOverride ? Promise.resolve(sourceOverride) : this._sourceFor(record);
		return sourcePromise.then(function (source) {
			var cleanups = [];
			var active = self.activeMods[uuid] = { cleanups: cleanups, descriptors: [], loaded: false };
			var previousLoading = self.loadingUuid;
			self.loadingUuid = uuid;
			var api = self._createApi(record, cleanups);
			try {
				var runner = new Function("AnonMods", "anondraw", "modApi", source);
				runner.call(global, api, global.anondraw, api);
				active.loaded = true;
			} catch (err) {
				self._reportError(uuid, "Failed to load mod source", err);
				delete self.activeMods[uuid];
				cleanups.slice().reverse().forEach(function (fn) { try { fn(); } catch (e) {} });
			} finally {
				self.loadingUuid = previousLoading;
			}
			self._emitChange();
			return record;
		}, function (err) {
			self._reportError(uuid, "Failed to fetch mod source", err);
			return record;
		});
	};

	AnonModsRuntime.prototype.deactivate = function deactivate(uuid) {
		var active = this.activeMods[uuid];
		if (!active) return;
		var cleanups = active.cleanups.slice().reverse();
		cleanups.forEach(function (fn) { try { fn(); } catch (err) {} });
		delete this.activeMods[uuid];
		this._emitChange();
	};

	AnonModsRuntime.prototype.enable = function enable(uuid) {
		var record = this.getInstalledRecord(uuid);
		if (!record) return Promise.resolve(false);
		if (record.kind === "modpack") {
			record.enabled = true;
			this._saveInstalled();
			var promises = [];
			record.dependencies.forEach(function (dep) {
				var depRecord = this.getInstalledRecord(dep.uuid);
				if (depRecord) promises.push(this.enable(depRecord.uuid));
			}, this);
			return Promise.all(promises).then(function () { this._emitChange(); return true; }.bind(this));
		}
		record.enabled = true;
		this._saveInstalled();
		this._emitChange();
		return this.activate(uuid).then(function () { return true; });
	};

	AnonModsRuntime.prototype.disable = function disable(uuid) {
		var record = this.getInstalledRecord(uuid);
		if (!record) return;
		if (record.kind === "modpack") {
			record.enabled = false;
			this._saveInstalled();
			record.dependencies.forEach(function (dep) {
				var depRecord = this.getInstalledRecord(dep.uuid);
				if (depRecord) this.disable(depRecord.uuid);
			}, this);
			this._emitChange();
			return;
		}
		record.enabled = false;
		this._saveInstalled();
		this.deactivate(uuid);
	};

	AnonModsRuntime.prototype._collectDependencyUuids = function _collectDependencyUuids(record, byUuid) {
		var result = [];
		var visited = {};
		function visit(uuid) {
			if (!uuid || visited[uuid]) return;
			visited[uuid] = true;
			result.push(uuid);
			var depRecord = byUuid[uuid];
			if (depRecord && depRecord.dependencies) {
				depRecord.dependencies.forEach(function (dep) { visit(dep.uuid); });
			}
		}
		if (record && record.dependencies) {
			record.dependencies.forEach(function (dep) { visit(dep.uuid); });
		}
		return result;
	};

	AnonModsRuntime.prototype.uninstall = function uninstall(uuid) {
		var record = this.getInstalledRecord(uuid);
		if (!record) return [];
		var removeUuids = {};
		removeUuids[uuid] = true;
		var self = this;
		if (record.kind === "modpack") {
			var byUuid = {};
			this.installed.forEach(function (item) { byUuid[item.uuid] = item; });
			this._collectDependencyUuids(record, byUuid).forEach(function (depUuid) {
				removeUuids[depUuid] = true;
			});
			var protectedUuids = {};
			this.installed.forEach(function (item) {
				if (removeUuids[item.uuid]) return;
				self._collectDependencyUuids(item, byUuid).forEach(function (depUuid) {
					protectedUuids[depUuid] = true;
				});
			});
			Object.keys(protectedUuids).forEach(function (protectedUuid) {
				delete removeUuids[protectedUuid];
			});
		}
		var removed = [];
		this.installed.forEach(function (item) {
			if (removeUuids[item.uuid]) removed.push(item);
		});
		removed.forEach(function (item) {
			if (item.kind !== "modpack") self.deactivate(item.uuid);
		});
		this.installed = this.installed.filter(function (item) { return !removeUuids[item.uuid]; });
		this._saveInstalled();
		this._emitChange();
		return removed.map(function (item) { return item.uuid; });
	};

	AnonModsRuntime.prototype.reload = function reload(uuid) {
		this.deactivate(uuid);
		var record = this.getInstalledRecord(uuid);
		if (record && record.enabled && record.kind !== "modpack") return this.activate(uuid);
		return Promise.resolve(record);
	};

	AnonModsRuntime.prototype._sortEnabledRecords = function _sortEnabledRecords() {
		var byUuid = {};
		this.installed.forEach(function (record) { byUuid[record.uuid] = record; });
		var visited = {};
		var visiting = {};
		var ordered = [];
		function visit(record) {
			if (!record || visited[record.uuid] || visiting[record.uuid]) return;
			visiting[record.uuid] = true;
			(record.dependencies || []).forEach(function (dep) {
				visit(byUuid[dep.uuid]);
			});
			visiting[record.uuid] = false;
			visited[record.uuid] = true;
			ordered.push(record);
		}
		this.installed.forEach(function (record) {
			if (record.enabled && record.kind !== "modpack") visit(record);
		});
		return ordered;
	};

	AnonModsRuntime.prototype.loadEnabledMods = function loadEnabledMods() {
		this.deferredLoad = false;
		if (this._loadPromise) return this._loadPromise;
		var self = this;
		var records = this._sortEnabledRecords();
		this._loadPromise = records.reduce(function (chain, record) {
			return chain.then(function () {
				if (!self.getInstalledRecord(record.uuid) || !self.getInstalledRecord(record.uuid).enabled) return;
				if (self.activeMods[record.uuid]) return;
				return self.activate(record.uuid);
			});
		}, Promise.resolve()).then(function () {
			self._loadPromise = null;
			self._emitChange();
		}, function () {
			self._loadPromise = null;
		});
		return this._loadPromise;
	};

	AnonModsRuntime.prototype.runOnce = function runOnce(source, label) {
		var self = this;
		var record = { uuid: "preview-" + Date.now(), name: label || "Preview", version: "", kind: "mod" };
		var cleanups = [];
		var previousLoading = this.loadingUuid;
		this.loadingUuid = record.uuid;
		this.activeMods[record.uuid] = { cleanups: cleanups, descriptors: [], loaded: true };
		try {
			var api = this._createApi(record, cleanups);
			var runner = new Function("AnonMods", "anondraw", "modApi", source);
			runner.call(global, api, global.anondraw, api);
			return { ok: true };
		} catch (err) {
			self._reportError(record.uuid, "Preview failed", err);
			delete this.activeMods[record.uuid];
			cleanups.slice().reverse().forEach(function (fn) { try { fn(); } catch (e) {} });
			return { ok: false, error: err };
		} finally {
			this.loadingUuid = previousLoading;
		}
	};

	global.AnonModsRuntime = AnonModsRuntime;
	global.AnonMods = new AnonModsRuntime();

})(window);
