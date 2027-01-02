function Anondraw (container, settings) {
	this.settings = settings;
	this.prerenderRoot = null;
	this.prerenderPath = null;
	this.prerenderConsumed = false;
	this.fullStylesPromise = null;
	if (container && typeof container.querySelector === "function") {
		this.prerenderRoot = container.querySelector(".seo-prerender-root");
		if (this.prerenderRoot && typeof location !== "undefined") {
			this.prerenderPath = typeof this.normalizePrerenderPath === "function"
				? this.normalizePrerenderPath(location.pathname)
				: location.pathname;
		}
	}
	while (container.firstChild) container.removeChild(container.firstChild);
	
	this.container = container.appendChild(document.createElement("div"));
	this.container.className = "fillParent";
	
	this.pmContainer = container.appendChild(document.createElement("div"));
	this.pmContainer.className = "pmcontainer";
	
	this.account = new Account(this.settings.accountServer);
	
	this.account.isLoggedIn(function () {});
	this.messages = new Messages(this.settings.messageServer, this.account);
	this.privateChats = null;
	this.editorLoadPromise = null;
	this.editorStylePromise = null;
	this.editorAssetsReady = false;
	this.collabRouteLoading = false;
	
	var windowContainer = container.appendChild(document.createElement("div"));
	windowContainer.className = "windowcontainer";
	this.gui = new Gui(windowContainer);

	this.collabInitDone = false;
	this.collabContainer;
	this.collab;
	
	this.bindVideoFacade();
	this.createSideMenu();
	this.createRouter();
	if (typeof window !== "undefined" && typeof window.setInterval === "function") {
		window.setInterval(function () {
			if (typeof this.refreshNotificationBadges === "function") this.refreshNotificationBadges();
		}.bind(this), 60000);
	}
}

Anondraw.prototype.view = {};

Anondraw.prototype.normalizePrerenderPath = function normalizePrerenderPath (path) {
	path = String(path || "/");
	path = path.split("#")[0].split("?")[0].replace(/\/+/g, "/");
	if (path.charAt(0) !== "/") path = "/" + path;
	if (path.length > 1) path = path.replace(/\/+$/, "");
	return path || "/";
};

Anondraw.prototype.isPublicStylePath = function isPublicStylePath (path) {
	path = this.normalizePrerenderPath(path);
	if (path === "/" || path === "/faq" || path === "/draw-online" || path === "/draw-with-friends" ||
		path === "/drawing-game" || path === "/guides" || path === "/about" || path === "/privacy" ||
		path === "/terms" || path === "/rules") {
		return true;
	}
	return path.indexOf("/guides/") === 0;
};

Anondraw.prototype.ensureFullStyles = function ensureFullStyles () {
	if (typeof document === "undefined" || typeof document.querySelector !== "function") return Promise.resolve();
	var publicLink = document.querySelector("link[data-anondraw-public-style]");
	if (!publicLink) return Promise.resolve();
	if (this.fullStylesPromise) return this.fullStylesPromise;
	var self = this;
	var version = this.getEditorAssetVersion();
	var href = "anondraw.min.css" + (version ? "?v=" + encodeURIComponent(version) : "");
	var container = document.head || document.body || document.documentElement;
	this.fullStylesPromise = new Promise(function (resolve, reject) {
		var link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = href;
		link.setAttribute("data-anondraw-full-style", "");
		link.onload = function () {
			if (publicLink.parentNode && typeof publicLink.parentNode.removeChild === "function") {
				publicLink.parentNode.removeChild(publicLink);
			}
			resolve();
		};
		link.onerror = function () {
			if (link.parentNode && typeof link.parentNode.removeChild === "function") {
				link.parentNode.removeChild(link);
			}
			self.fullStylesPromise = null;
			reject(new Error("Failed to load " + href));
		};
		container.appendChild(link);
	});
	return this.fullStylesPromise;
};

Anondraw.prototype.tryAdoptPrerenderedPage = function tryAdoptPrerenderedPage (path) {
	if (!this.prerenderRoot || !this.prerenderPath || this.prerenderConsumed) return null;
	if (typeof location === "undefined") return null;
	var normalizedPath = this.normalizePrerenderPath(path);
	if (this.prerenderPath !== normalizedPath) return null;
	if (this.normalizePrerenderPath(location.pathname) !== normalizedPath) return null;
	var page = null;
	if (typeof this.prerenderRoot.querySelector === "function") {
		page = this.prerenderRoot.querySelector(".seo-page");
	}
	if (!page) return null;
	this.prerenderConsumed = true;
	return page;
};

Anondraw.prototype.bindVideoFacade = function bindVideoFacade () {
	if (this._videoFacadeBound) return;
	if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
	this._videoFacadeBound = true;
	document.addEventListener("click", function (event) {
		if (!event || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		var target = event.target;
		var facade = target && typeof target.closest === "function" ? target.closest(".seo-video-facade") : null;
		if (!facade) return;
		var youtubeId = facade.getAttribute("data-youtube-id");
		if (!youtubeId || !/^[A-Za-z0-9_-]{6,}$/.test(youtubeId)) return;
		event.preventDefault();
		var iframe = document.createElement("iframe");
		iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(youtubeId) + "?autoplay=1";
		iframe.title = facade.getAttribute("data-video-title") || "Video tutorial";
		iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
		iframe.allowFullscreen = true;
		var frame = facade.parentNode;
		if (frame) frame.replaceChild(iframe, facade);
	});
};

Anondraw.prototype.getUserImageUrl = function getUserImageUrl (imageId) {
	if (!imageId) return "";
	return this.settings.accountServer + "/userimage?id=" + encodeURIComponent(imageId);
};

Anondraw.prototype.createSideMenu = function createSideMenu () {
	this.sideMenu = new SideMenu([
		{
			icon: "home",
			text: "Home",
			shortText: "Home",
			href: "/",
			navigo: true
		},
		{
			icon: "paint-brush",
			text: "Collaboration",
			shortText: "Collab",
			href: "/collab",
			navigo: true
		},
		{
			icon: "user",
			text: "My profile",
			shortText: "Profile",
			href: "/profile",
			navigo: true
		},
		{
			icon: "search",
			text: "Search users",
			shortText: "Search",
			href: "/search",
			navigo: true,
			mobileOverflow: true
		},
		{
			icon: "commenting",
			text: "Private Messages",
			shortText: "Messages",
			href: "/messages",
			navigo: true,
			mobileOverflow: true
		},
		{
			icon: "feed",
			text: "Feed",
			shortText: "Feed",
			href: "/feed",
			navigo: true
		},
		{
			icon: "th",
			text: "Gallery",
			shortText: "Gallery",
			href: "/gallery",
			navigo: true
		},
		{
			icon: "question-circle",
			text: "FAQ",
			shortText: "FAQ",
			href: "/faq",
			navigo: true,
			mobileOverflow: true
		},
		{
			icon: "bullhorn",
			text: "Feedback",
			shortText: "Feedback",
			href: "/feedback",
			navigo: true,
			mobileOverflow: true
		},
		{
			icon: "github",
			text: "Github",
			href: "javascript:window.open('https://github.com/Squarific/anondraw');ga('send', 'event', 'githubmain', 'open');;",
			mobileOverflow: true
		},
		{
			icon: "trophy",
			text: "Contest",
			shortText: "Contest",
			href: "/contest",
			navigo: true,
			mobileOverflow: true
		},
		{
			icon: "power-off",
			text: "Logout",
			shortText: "Logout",
			href: "/logout",
			navigo: true,
			mobileOverflow: true
		}
	], this.container);
};

Anondraw.prototype.createRouter = function createRouter () {
	this.router = new Navigo(window.location.protocol + "//" + window.location.host);
	
	this.router
	.on('/collab*', function () {
		ga('set', 'page', '/collab');
		ga('send', 'pageview');
		this.openCollabRoute();
	}.bind(this))
	.on('/messages/:id/:username', function (params) {
		this.setContent(this.createMessagePage(params));
		ga('set', 'page', '/messages/send');
		ga('send', 'pageview');
	}.bind(this))
	.on('/messages*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				this.setContent(this.createMessagePage());
				return;
			}
			
			this.router.navigate("/login");
		}.bind(this));
		
		ga('set', 'page', '/messages');
		ga('send', 'pageview');
	}.bind(this))
	.on('/feedback', function () {
		this.setContent(this.createFeedbackPage());
		ga('set', 'page', '/feedback');
		ga('send', 'pageview');
	}.bind(this))
	.on('/notifications', function () {
		this.setContent(this.createNotificationsPage());
		ga('set', 'page', '/notifications');
		ga('send', 'pageview');
	}.bind(this))
	.on('/feed*', function () {
		this.setContent(this.createFeed());
		ga('set', 'page', '/feed');
		ga('send', 'pageview');
	}.bind(this))
	.on('/login*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				ga('set', 'page', '/alreadyLoggedIn');
				ga('send', 'pageview');
				this.router.navigate("/collab");
				return;
			}
			
			this.setContent(this.createLoginPage());
		}.bind(this));
		ga('set', 'page', '/login');
		ga('send', 'pageview');
	}.bind(this))
	.on('/forgot*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				ga('set', 'page', '/alreadyLoggedIn');
				ga('send', 'pageview');
				this.router.navigate("/collab");
				return;
			}
			
			this.setContent(this.createForgotPage());
		}.bind(this));
		ga('set', 'page', '/forgot');
		ga('send', 'pageview');
	}.bind(this))
	.on('/reset*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				ga('set', 'page', '/alreadyLoggedIn');
				ga('send', 'pageview');
				this.router.navigate("/collab");
				return;
			}
			
			this.setContent(this.createResetPage());
		}.bind(this));
		ga('set', 'page', '/reset');
		ga('send', 'pageview');
	}.bind(this))
	.on('/register*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				ga('set', 'page', '/alreadyLoggedIn');
				ga('send', 'pageview');
				this.router.navigate("/collab");
				return;
			}
			
			this.setContent(this.createRegisterPage());
			ga('set', 'page', '/register');
			ga('send', 'pageview');
		}.bind(this));
	}.bind(this))
	.on('/appeal*', function () {
		this.setContent(this.createAppealPage());
		ga('set', 'page', '/appeal');
		ga('send', 'pageview');
	}.bind(this))
	.on('/logout', function () {
		this.setContent(this.createLogoutPage());
			ga('set', 'page', '/logout');
			ga('send', 'pageview');
	}.bind(this))
	.on('/faq*', function () {
		this.setContent(this.createFaqPage());
		ga('set', 'page', '/faq');
		ga('send', 'pageview');
	}.bind(this))
	.on('/draw-online', function () {
		this.setContent(this.createLandingPage('/draw-online'));
		ga('set', 'page', '/draw-online');
		ga('send', 'pageview');
	}.bind(this))
	.on('/draw-with-friends', function () {
		this.setContent(this.createLandingPage('/draw-with-friends'));
		ga('set', 'page', '/draw-with-friends');
		ga('send', 'pageview');
	}.bind(this))
	.on('/drawing-game', function () {
		this.setContent(this.createLandingPage('/drawing-game'));
		ga('set', 'page', '/drawing-game');
		ga('send', 'pageview');
	}.bind(this))
	.on('/guides', function () {
		this.setContent(this.createLandingPage('/guides'));
		ga('set', 'page', '/guides');
		ga('send', 'pageview');
	}.bind(this))
	.on('/guides/:slug', function (params) {
		var guidePath = '/guides/' + params.slug;
		if (typeof SeoContent !== 'undefined' && SeoContent.getPage(guidePath)) {
			this.setContent(this.createLandingPage(guidePath));
			ga('set', 'page', guidePath);
		} else {
			this.setContent(this.createNotFoundPage());
			ga('set', 'page', '/notfound');
		}
		ga('send', 'pageview');
	}.bind(this))
	.on('/about', function () {
		this.setContent(this.createLandingPage('/about'));
		ga('set', 'page', '/about');
		ga('send', 'pageview');
	}.bind(this))
	.on('/privacy', function () {
		this.setContent(this.createLandingPage('/privacy'));
		ga('set', 'page', '/privacy');
		ga('send', 'pageview');
	}.bind(this))
	.on('/terms', function () {
		this.setContent(this.createLandingPage('/terms'));
		ga('set', 'page', '/terms');
		ga('send', 'pageview');
	}.bind(this))
	.on('/rules', function () {
		this.setContent(this.createLandingPage('/rules'));
		ga('set', 'page', '/rules');
		ga('send', 'pageview');
	}.bind(this))
	.on('/post/:id', function (params) {
		this.setContent(this.createPostPage(params.id));
		ga('set', 'page', '/post/' + params.id);
		ga('send', 'pageview');
	}.bind(this))
	.on('/gallery*', function () {
		this.setContent(this.createPublicFeed());
		ga('set', 'page', '/gallery');
		ga('send', 'pageview');
	}.bind(this))
	.on('/search*', function () {
		this.setContent(this.createUserSearchPage());
		ga('set', 'page', '/search');
		ga('send', 'pageview');
	}.bind(this))
	.on('/profile/:id', function (params) {
		this.setContent(this.createProfilePage(params.id));
		ga('set', 'page', '/profile');
		ga('send', 'pageview');
	}.bind(this))
	.on('/profile*', function () {
		this.setContent(this.createLoadingState());	
		this.account.checkLogin(function (err, loggedIn) {
			if (loggedIn) {
				this.router.navigate('/profile/' + this.account.id);
				return;
			}
			
			this.router.navigate("/login");
		}.bind(this));
		
		ga('set', 'page', '/myprofile');
		ga('send', 'pageview');
	}.bind(this))
	.on('/new*', function () {
		this.router.navigate("/collab");
		ga('set', 'page', '/new');
		ga('send', 'pageview');
	}.bind(this))
	.on('/contest*', function () {
		this.setContent(this.createContestFeed());
		ga('set', 'page', '/contest');
		ga('send', 'pageview');
	}.bind(this))
	.on('/vote*', function () {
		this.setContent(this.createVotePage());
		ga('set', 'page', '/vote');
		ga('send', 'pageview');
	}.bind(this))
	.on('/allentries/:month/:year', function (params) {
		this.setContent(this.createAllEntriesPage(params));
		ga('set', 'page', '/allentries');
		ga('send', 'pageview');
	}.bind(this))
	.on('/invite/:room', function (params) {
		var room = params && params.room ? String(params.room) : "";
		if (room && room.length <= 64 && /^[a-z0-9_]+$/i.test(room)) {
			var roomTarget = "/collab#" + encodeURIComponent(room);
			if (window.location && typeof window.location.replace === "function") {
				window.location.replace(roomTarget);
			} else {
				window.location.href = roomTarget;
			}
			return;
		}
		this.setContent(this.createNotFoundPage());
		ga('set', 'page', '/notfound');
		ga('send', 'pageview');
	}.bind(this))
	.on(function () {
		/* If there is a hash, go to the collab app for legacy support */
		if (location.hash) {
			location = location.origin + "/collab" + location.hash;
			return;
		}
		
		if (false) this.router.navigate("/feed");
		else this.setContent(this.createHome());
		
		ga('set', 'page', '/');
		ga('send', 'pageview');
	}.bind(this))
	.notFound(function (query) {
		console.log(query);
		this.setContent(this.createNotFoundPage());
		ga('set', 'page', '/notfound');
		ga('send', 'pageview');
	}.bind(this));
	
	this.router.updatePageLinks();
	this.router.resolve();
};

Anondraw.prototype.isCollabRouteActive = function isCollabRouteActive () {
	var path = "";
	if (typeof window !== "undefined" && window.location) path = String(window.location.pathname || "");
	return path === "/collab" || path.indexOf("/collab/") === 0;
};

Anondraw.prototype.getEditorAssetVersion = function getEditorAssetVersion () {
	if (this.settings && this.settings.buildInfo && this.settings.buildInfo.version) {
		return this.settings.buildInfo.version;
	}
	if (typeof clientBuildInfo !== "undefined" && clientBuildInfo && clientBuildInfo.version) {
		return clientBuildInfo.version;
	}
	return "";
};

Anondraw.prototype.loadEditorStyles = function loadEditorStyles () {
	if (typeof document !== "undefined" && typeof document.querySelector === "function" && document.querySelector("link[data-anondraw-editor-style]")) {
		return Promise.resolve();
	}
	if (this.editorStylePromise) return this.editorStylePromise;
	var version = this.getEditorAssetVersion();
	var href = "anondraw-editor.min.css" + (version ? "?v=" + encodeURIComponent(version) : "");
	var container = document.head || document.body || document.documentElement;
	this.editorStylePromise = new Promise(function (resolve, reject) {
		var link = document.createElement("link");
		link.setAttribute("rel", "stylesheet");
		link.setAttribute("href", href);
		link.setAttribute("data-anondraw-editor-style", "");
		link.onload = function () {
			resolve();
		};
		link.onerror = function () {
			if (link.parentNode && typeof link.parentNode.removeChild === "function") link.parentNode.removeChild(link);
			reject(new Error("Failed to load " + href));
		};
		container.appendChild(link);
	}).catch(function (err) {
		this.editorStylePromise = null;
		throw err;
	}.bind(this));
	return this.editorStylePromise;
};

Anondraw.prototype.loadEditorScript = function loadEditorScript () {
	var version = this.getEditorAssetVersion();
	var src = "anondraw-editor.min.js" + (version ? "?v=" + encodeURIComponent(version) : "");
	var container = document.head || document.body || document.documentElement;
	return new Promise(function (resolve, reject) {
		var script = document.createElement("script");
		script.src = src;
		script.async = true;
		script.onload = function () {
			if (typeof DrawTogether === "undefined") {
				reject(new Error("Editor bundle loaded without DrawTogether"));
				return;
			}
			resolve();
		};
		script.onerror = function () {
			if (script.parentNode && typeof script.parentNode.removeChild === "function") script.parentNode.removeChild(script);
			reject(new Error("Failed to load " + src));
		};
		container.appendChild(script);
	});
};

Anondraw.prototype.loadEditor = function loadEditor () {
	if (this.editorAssetsReady && typeof DrawTogether !== "undefined") return Promise.resolve();
	if (this.editorLoadPromise) return this.editorLoadPromise;
	var scriptPromise = typeof DrawTogether !== "undefined" ? Promise.resolve() : this.loadEditorScript();
	var stylePromise = this.loadEditorStyles();
	this.editorLoadPromise = Promise.all([scriptPromise, stylePromise]).then(function () {
		this.editorAssetsReady = true;
	}.bind(this)).catch(function (err) {
		this.editorLoadPromise = null;
		throw err;
	}.bind(this));
	return this.editorLoadPromise;
};

Anondraw.prototype.createCollabLoadError = function createCollabLoadError () {
	var container = document.createElement("div");
	container.className = "card error-state";
	container.setAttribute("role", "alert");

	var text = container.appendChild(document.createElement("p"));
	text.textContent = "The drawing editor could not be loaded. Check your connection and try again.";

	var retry = container.appendChild(document.createElement("button"));
	retry.type = "button";
	retry.className = "button";
	retry.textContent = "Try again";
	retry.addEventListener("click", function () {
		this.openCollabRoute();
	}.bind(this));

	return container;
};

Anondraw.prototype.openCollabRoute = function openCollabRoute () {
	if (typeof DrawTogether !== "undefined" && this.editorAssetsReady) {
		this.startCollabRoute();
		return;
	}
	if (this.collabRouteLoading) {
		this.setContent(this.createLoadingState("Loading drawing canvas..."));
		return;
	}
	this.collabRouteLoading = true;
	this.setContent(this.createLoadingState("Loading drawing canvas..."));
	this.loadEditor().then(function () {
		this.collabRouteLoading = false;
		if (!this.isCollabRouteActive()) return;
		this.startCollabRoute();
	}.bind(this), function (err) {
		this.collabRouteLoading = false;
		if (typeof console !== "undefined" && console.error) console.error("[Anondraw] Could not load drawing editor", err);
		if (!this.isCollabRouteActive()) return;
		this.setContent(this.createCollabLoadError());
	}.bind(this));
};

Anondraw.prototype.startCollabRoute = function startCollabRoute () {
	this.initCollab();
	this.setContent(this.collabContainer);
	this.collab.createAccountWindow(); // Dirty quick fix for syncing account status
	if (this.collab.network.socket) this.collab.network.socket.emit("uKey", this.account.uKey, this.collab.isAutomaticName());
	this.collab.paint.resize();
	this.collab.chat.scrollChat();
	if (typeof this.collab.refreshPrivateMessageWarning === "function") this.collab.refreshPrivateMessageWarning();
};

Anondraw.prototype.ensurePrivateChats = function ensurePrivateChats () {
	if (this.privateChats) return this.privateChats;
	if (typeof PrivateChats === "undefined") return null;
	this.privateChats = new PrivateChats(this.pmContainer, this.settings.privateChatServer, this.account, this.messages);
	if (this.router) this.privateChats.router = this.router;
	return this.privateChats;
};

Anondraw.prototype.initCollab = function initCollab () {
	if (this.collabInitDone) return;
	this.collabInitDone = true;
	this.ensurePrivateChats();
	
	// Draw and paint online
	var urlInfo = location.hash.substr(1, location.hash.length).split(",");

	var room = urlInfo[0];
	var x = parseFloat(urlInfo[1]);
	var y = parseFloat(urlInfo[2]);
	var zoom = parseFloat(urlInfo[3]);
	
	var settings = {
		loadbalancer: this.settings.loadbalancer,
		imageServer: this.settings.imageServer,
		accountServer: this.settings.accountServer,
		brightfoxServer: this.settings.brightfoxServer,
		buildInfo: this.settings.buildInfo,
		room: room || "main",
		mode: (room) ? "join" : "ask",
		leftTopX: isFinite(x) ? x : 0,
		leftTopY: isFinite(y) ? y : 0,
		zoom: isFinite(zoom) && zoom > 0 ? zoom : 1
	};

	this.collabContainer = document.createElement("div");
	this.collabContainer.className = "collab-container";

	this.collab = new DrawTogether(this.collabContainer, settings, this.settings.emotesHash, this.account, this.router, this.privateChats);
};

Anondraw.prototype.createNotFoundPage = function createNotFoundPage () {
	var container = document.createElement("div");

	container.appendChild(this.createTopBar());

	var card = container.appendChild(document.createElement("div"));
	card.className = "card notfoundcard";

	var title = card.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Page not found"));

	var message = card.appendChild(document.createElement("p"));
	message.appendChild(document.createTextNode("This page does not seem to exist. Check the address, or use one of the links below."));

	var actions = card.appendChild(document.createElement("div"));
	actions.className = "notfound-actions";

	var homeLink = actions.appendChild(document.createElement("a"));
	homeLink.className = "button secondary";
	homeLink.href = "/";
	homeLink.setAttribute("data-navigo", "");
	homeLink.appendChild(document.createTextNode("Go to home"));

	var collabLink = actions.appendChild(document.createElement("a"));
	collabLink.className = "button";
	collabLink.href = "/collab";
	collabLink.setAttribute("data-navigo", "");
	collabLink.appendChild(document.createTextNode("Open Collab App"));

	return container;
};

Anondraw.prototype.createLoadingState = function createLoadingState (message) {
	var container = document.createElement("div");
	container.className = "card loading-card";
	container.setAttribute("role", "status");
	container.setAttribute("aria-busy", "true");
	var text = container.appendChild(document.createElement("span"));
	text.className = "loading-state";
	text.textContent = message || "Loading...";
	return container;
};

Anondraw.prototype.setContent = function setContent (domNode) {
	if (typeof Seo !== "undefined" && typeof location !== "undefined") {
		Seo.setPath(location.pathname);
	}
	if (typeof location !== "undefined" &&
		typeof this.isPublicStylePath === "function" &&
		typeof this.ensureFullStyles === "function" &&
		!this.isPublicStylePath(location.pathname)) {
		var fullStyles = this.ensureFullStyles();
		if (fullStyles && typeof fullStyles.catch === "function") {
			fullStyles.catch(function () {});
		}
	}
	while (this.sideMenu.content.firstChild)
		this.sideMenu.content.removeChild(this.sideMenu.content.firstChild);
	
	this.sideMenu.content.appendChild(domNode);
	this.sideMenu.content.scrollTop = 0;
	if (typeof this.sideMenu.content.focus === "function") {
		try {
			this.sideMenu.content.focus({ preventScroll: true });
		} catch (e) {
			try { this.sideMenu.content.focus(); } catch (focusErr) {}
		}
	}
	this.sideMenu.updateActive();
	this.router.updatePageLinks();
	if (typeof this.refreshNotificationBadges === "function") this.refreshNotificationBadges();
};