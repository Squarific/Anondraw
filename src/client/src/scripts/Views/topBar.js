Anondraw.prototype.createTopBar = function createTopBar () {
	/*
		Top bar
	*/
	
	var topBar = document.createElement("div");
	topBar.className = "topbar";
	
	var logo = topBar.appendChild(document.createElement("a"));
	logo.appendChild(document.createTextNode("Anondraw"));
	logo.className = "logo";
	logo.href = "/";
	logo.setAttribute("data-navigo", "");
	
	var actions = topBar.appendChild(document.createElement("div"));
	actions.className = "topbar-actions";
	
	var renderedLoggedIn = null;
	function renderActions (isLoggedIn) {
		isLoggedIn = !!isLoggedIn;
		if (renderedLoggedIn === isLoggedIn) return;
		renderedLoggedIn = isLoggedIn;
		while (actions.firstChild) actions.removeChild(actions.firstChild);
		
		if (isLoggedIn) {
			var collabButton = actions.appendChild(document.createElement("a"));
			collabButton.className = "button signup";
			collabButton.href = "/collab";
			collabButton.appendChild(document.createTextNode("Open Collab App"));
			collabButton.setAttribute("data-navigo", "");
		} else {
			var registerButton = actions.appendChild(document.createElement("a"));
			registerButton.className = "button signup";
			registerButton.href = "/register";
			registerButton.appendChild(document.createTextNode("Sign up"));
			registerButton.setAttribute("data-navigo", "");
			
			var loginButton = actions.appendChild(document.createElement("a"));
			loginButton.className = "button login";
			loginButton.href = "/login";
			loginButton.appendChild(document.createTextNode("Log in"));
			loginButton.setAttribute("data-navigo", "");
		}
		if (this.router && typeof this.router.updatePageLinks === "function") {
			this.router.updatePageLinks();
		}
	}
	
	// Render from the locally cached session first so authenticated pages do not
	// flash Sign up/Log in before the background login check resolves.
	renderActions.call(this, !!this.account.uKey);
	
	this.account.isLoggedIn(function (err, isLoggedIn) {
		if (err) return;
		renderActions.call(this, isLoggedIn);
	}.bind(this));
	
	return topBar;
};
