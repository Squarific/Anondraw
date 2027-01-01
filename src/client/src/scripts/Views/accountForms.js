Anondraw.prototype.createAccountFormStatus = function createAccountFormStatus () {
	var status = document.createElement("div");
	status.className = "status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	status.setAttribute("aria-atomic", "true");
	return status;
};

Anondraw.prototype.setAccountFormStatus = function setAccountFormStatus (status, message, isError) {
	while (status.firstChild) status.removeChild(status.firstChild);
	if (!message) {
		status.className = "status";
		return;
	}
	status.className = "status " + (isError ? "error" : "no-error");
	status.appendChild(document.createTextNode(message));
};

Anondraw.prototype.createAccountField = function createAccountField (formContainer, id, labelText, type, placeholder, autocomplete) {
	var row = formContainer.appendChild(document.createElement("div"));
	row.className = "form-row";

	var label = row.appendChild(document.createElement("label"));
	label.htmlFor = id;
	label.appendChild(document.createTextNode(labelText));

	var input = row.appendChild(document.createElement("input"));
	input.id = id;
	input.name = id;
	input.type = type;
	input.placeholder = placeholder;
	if (autocomplete) input.setAttribute("autocomplete", autocomplete);
	if (type === "email") {
		input.inputMode = "email";
		input.spellcheck = false;
		input.setAttribute("autocapitalize", "off");
	}
	return input;
};

Anondraw.prototype.createRememberMeField = function createRememberMeField (parent, id, checked) {
	var row = parent.appendChild(document.createElement("label"));
	row.className = "account-remember-row";
	row.htmlFor = id;
	var input = row.appendChild(document.createElement("input"));
	input.type = "checkbox";
	input.id = id;
	input.name = id;
	input.checked = checked !== false;
	row.appendChild(document.createTextNode(" Remember me for 30 days"));
	return input;
};

Anondraw.prototype.createAccountNextSteps = function createAccountNextSteps (parent, links) {
	var help = parent.appendChild(document.createElement("div"));
	help.className = "loginhelp account-next-steps";
	for (var k = 0; k < links.length; k++) {
		if (k > 0) {
			help.appendChild(document.createElement("br"));
		}
		var a = help.appendChild(document.createElement("a"));
		a.href = links[k].href;
		a.setAttribute("data-navigo", "");
		a.appendChild(document.createTextNode(links[k].text));
	}
	if (this.router) this.router.updatePageLinks();
	return help;
};

Anondraw.prototype.createLoginPage = function createLoginPage () {
	var container = document.createElement("div");

	container.appendChild(this.createTopBar());

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform";

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Log in"));

	var form = accountForm.appendChild(document.createElement("form"));
	form.className = "form-container";
	form.noValidate = true;

	var error = form.appendChild(this.createAccountFormStatus());

	var emailInput = this.createAccountField(form, "login-email", "Email", "email", "email@example.org", "email");
	var passwordInput = this.createAccountField(form, "login-password", "Password", "password", "password", "current-password");
	var rememberInput = this.createRememberMeField(form, "login-remember", true);

	var loginButton = form.appendChild(document.createElement("button"));
	loginButton.type = "submit";
	loginButton.appendChild(document.createTextNode("Log in"));
	loginButton.className = "button login-button";

	var loginhelp = form.appendChild(document.createElement("div"));
	loginhelp.className = "loginhelp";
	loginhelp.appendChild(document.createTextNode("Not yet signed up? "));
	var gotosignupbutton = loginhelp.appendChild(document.createElement("a"));
	gotosignupbutton.href = "/register";
	gotosignupbutton.appendChild(document.createTextNode("Create an account"));
	gotosignupbutton.setAttribute("data-navigo", "");

	loginhelp.appendChild(document.createElement("br"));
	loginhelp.appendChild(document.createTextNode("Forgot your password? "));
	var gotoforgotbutton = loginhelp.appendChild(document.createElement("a"));
	gotoforgotbutton.href = "/forgot";
	gotoforgotbutton.appendChild(document.createTextNode("Reset it here"));
	gotoforgotbutton.setAttribute("data-navigo", "");

	var login = function login () {
		if (accountForm.classList.contains("disabled")) return;
		if (!emailInput.value || !passwordInput.value) {
			this.setAccountFormStatus(error, "Please enter your email and password.", true);
			return;
		}
		accountForm.classList.add("disabled");
		loginButton.disabled = true;
		this.setAccountFormStatus(error, "", false);

		this.account.login(emailInput.value, passwordInput.value, function (err) {
			if (err) {
				accountForm.classList.remove("disabled");
				loginButton.disabled = false;
				this.setAccountFormStatus(error, err, true);
				ga("send", "event", "error", "login");
				return;
			}

			this.router.navigate("/collab");
		}.bind(this), rememberInput.checked);
	}.bind(this);

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		login();
	});

	return container;
};

Anondraw.prototype.createRegisterPage = function createRegisterPage () {
	var container = document.createElement("div");

	container.appendChild(this.createTopBar());

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform";

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Sign up"));

	var form = accountForm.appendChild(document.createElement("form"));
	form.className = "form-container";
	form.noValidate = true;

	var error = form.appendChild(this.createAccountFormStatus());

	var emailInput = this.createAccountField(form, "register-email", "Email", "email", "email@example.org", "email");
	var passwordInput = this.createAccountField(form, "register-password", "Password", "password", "password", "new-password");
	var rememberInput = this.createRememberMeField(form, "register-remember", true);

	var registerButton = form.appendChild(document.createElement("button"));
	registerButton.type = "submit";
	registerButton.appendChild(document.createTextNode("Sign up"));
	registerButton.className = "button register-button";

	var loginhelp = form.appendChild(document.createElement("div"));
	loginhelp.className = "loginhelp";
	loginhelp.appendChild(document.createTextNode("Already have an account? "));
	var loginLink = loginhelp.appendChild(document.createElement("a"));
	loginLink.href = "/login";
	loginLink.appendChild(document.createTextNode("Log in"));
	loginLink.setAttribute("data-navigo", "");

	var register = function register () {
		if (accountForm.classList.contains("disabled")) return;
		if (!emailInput.value || !passwordInput.value) {
			this.setAccountFormStatus(error, "Please enter an email and password.", true);
			return;
		}
		accountForm.classList.add("disabled");
		registerButton.disabled = true;
		this.setAccountFormStatus(error, "", false);

		this.account.register(emailInput.value, passwordInput.value, function (err) {
			if (err) {
				accountForm.classList.remove("disabled");
				registerButton.disabled = false;
				this.setAccountFormStatus(error, err, true);
				ga("send", "event", "error", "register");
				return;
			}

			ga("send", "event", "conversion", "register");

			this.router.navigate("/new");
		}.bind(this), rememberInput.checked);
	}.bind(this);

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		register();
	});

	return container;
};

Anondraw.prototype.createLogoutPage = function createLogoutPage () {
	var container = document.createElement("div");

	/*
		Top bar
	*/

	var topBar = container.appendChild(document.createElement("div"));
	topBar.className = "topbar";

	var logo = topBar.appendChild(document.createElement("a"));
	logo.appendChild(document.createTextNode("Anondraw"));
	logo.className = "logo";
	logo.href = "/";
	logo.setAttribute("data-navigo", "");

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform";
	accountForm.setAttribute("aria-busy", "true");

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Logout"));

	var formContainer = accountForm.appendChild(document.createElement("div"));
	formContainer.className = "form-container";

	var statusText = formContainer.appendChild(this.createAccountFormStatus());
	this.setAccountFormStatus(statusText, "We are logging you out, please be patient ...", false);

	this.account.logout(function (err, loggedOut) {
		accountForm.removeAttribute("aria-busy");

		if (err) {
			this.setAccountFormStatus(statusText, err, true);
			this.createAccountNextSteps(formContainer, [
				{ href: "/", text: "Back to home" },
				{ href: "/login", text: "Log in" }
			]);
			this.router.updatePageLinks();
			return;
		}

		this.setAccountFormStatus(statusText, "You have been successfully logged out!", false);
		this.createAccountNextSteps(formContainer, [
			{ href: "/login", text: "Log in again" },
			{ href: "/", text: "Back to home" }
		]);
		this.router.updatePageLinks();
	}.bind(this));

	return container;
};

Anondraw.prototype.createForgotPage = function createForgotPage () {
	var container = document.createElement("div");

	/*
		Top bar
	*/

	container.appendChild(this.createTopBar());

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform";

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Forgot password"));

	var form = accountForm.appendChild(document.createElement("form"));
	form.className = "form-container";
	form.noValidate = true;

	var error = form.appendChild(this.createAccountFormStatus());

	var emailInput = this.createAccountField(form, "forgot-email", "Email", "email", "email@example.org", "email");

	var forgotButton = form.appendChild(document.createElement("button"));
	forgotButton.type = "submit";
	forgotButton.appendChild(document.createTextNode("Send reset link"));
	forgotButton.className = "button forgot-pw-button";

	var forgot = form.appendChild(document.createElement("div"));
	forgot.className = "account-help-text";
	forgot.appendChild(document.createTextNode("We will send you an email with a link. Click it to reset your password."));

	var loginhelp = form.appendChild(document.createElement("div"));
	loginhelp.className = "loginhelp";
	loginhelp.appendChild(document.createTextNode("Remembered your password? "));
	var loginLink = loginhelp.appendChild(document.createElement("a"));
	loginLink.href = "/login";
	loginLink.appendChild(document.createTextNode("Back to login"));
	loginLink.setAttribute("data-navigo", "");

	var reset = function reset () {
		if (accountForm.classList.contains("disabled")) return;
		accountForm.classList.add("disabled");
		forgotButton.disabled = true;
		this.setAccountFormStatus(error, "", false);

		this.account.forgot(emailInput.value, function (err) {
			if (err) {
				accountForm.classList.remove("disabled");
				forgotButton.disabled = false;
				this.setAccountFormStatus(error, err, true);
				ga("send", "event", "error", "forgot");
				return;
			}

			accountForm.classList.remove("disabled");
			this.setAccountFormStatus(error, "An email has been sent. Click the link inside it to reset your password.", false);
			emailInput.parentNode.parentNode.removeChild(emailInput.parentNode);
			forgotButton.parentNode.removeChild(forgotButton);
			forgot.parentNode.removeChild(forgot);
		}.bind(this));
	}.bind(this);

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		reset();
	});

	return container;
};

function getQueryVariable(variable) {
    var query = window.location.search.substring(1);
    var vars = query.split('&');
    for (var i = 0; i < vars.length; i++) {
        var pair = vars[i].split('=');
        try {
            if (decodeURIComponent(pair[0]) == variable) {
                return decodeURIComponent(vars[i].slice(pair[0].length + 1));
            }
        } catch (e) {}
    }
    console.log('Query variable %s not found', variable);
}

Anondraw.prototype.createAppealPage = function createAppealPage () {
	var self = this;
	var container = document.createElement("div");

	container.appendChild(this.createTopBar());

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform appeal-page-card";

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Appeal a ban"));

	var form = accountForm.appendChild(document.createElement("form"));
	form.className = "form-container";
	form.noValidate = true;

	var status = form.appendChild(this.createAccountFormStatus());

	var tokenRow = form.appendChild(document.createElement("div"));
	tokenRow.className = "form-row appeal-token-row";
	var tokenLabel = tokenRow.appendChild(document.createElement("label"));
	tokenLabel.htmlFor = "appeal-token";
	tokenLabel.appendChild(document.createTextNode("Appeal code"));
	var tokenInput = tokenRow.appendChild(document.createElement("input"));
	tokenInput.id = "appeal-token";
	tokenInput.name = "appeal-token";
	tokenInput.type = "text";
	tokenInput.placeholder = "Paste the code from your ban message";
	tokenInput.autocomplete = "off";
	tokenInput.spellcheck = false;

	var tokenButton = form.appendChild(document.createElement("button"));
	tokenButton.type = "button";
	tokenButton.className = "button appeal-token-button";
	tokenButton.appendChild(document.createTextNode("Check ban"));

	var details = form.appendChild(document.createElement("div"));
	details.className = "appeal-ban-details";

	var messageRow = form.appendChild(document.createElement("div"));
	messageRow.className = "form-row appeal-message-row";
	messageRow.style.display = "none";
	var messageLabel = messageRow.appendChild(document.createElement("label"));
	messageLabel.htmlFor = "appeal-message";
	messageLabel.appendChild(document.createTextNode("Why should this ban be lifted?"));
	var messageInput = messageRow.appendChild(document.createElement("textarea"));
	messageInput.id = "appeal-message";
	messageInput.name = "appeal-message";
	messageInput.rows = 6;
	messageInput.maxLength = 2000;
	messageInput.placeholder = "Explain what happened and why you think the ban was a mistake.";

	var submitButton = form.appendChild(document.createElement("button"));
	submitButton.type = "button";
	submitButton.className = "button appeal-submit-button";
	submitButton.appendChild(document.createTextNode("Submit appeal"));
	submitButton.style.display = "none";

	var loginhelp = form.appendChild(document.createElement("div"));
	loginhelp.className = "loginhelp";
	var loginLink = loginhelp.appendChild(document.createElement("a"));
	loginLink.href = "/login";
	loginLink.appendChild(document.createTextNode("Back to login"));
	loginLink.setAttribute("data-navigo", "");

	var activeToken = getQueryVariable("token") || "";
	var banData = null;

	function setBusy(busy) {
		accountForm.classList.toggle("disabled", !!busy);
	}

	function formatAppealDate(value) {
		if (!value) return "unknown time";
		var date = new Date(value);
		if (isNaN(date.getTime())) return String(value);
		return date.toLocaleString();
	}

	function showTokenEntry(message) {
		banData = null;
		details.textContent = "";
		messageRow.style.display = "none";
		submitButton.style.display = "none";
		tokenRow.style.display = "";
		tokenButton.style.display = "";
		tokenButton.textContent = "Check ban";
		if (message) self.setAccountFormStatus(status, message, true);
	}

	function renderBanInfo(ban) {
		banData = ban;
		details.textContent = "";
		tokenRow.style.display = "none";
		tokenButton.style.display = "none";

		var summary = details.appendChild(document.createElement("div"));
		summary.className = "appeal-ban-summary";
		var typeLabel = ban.banType === "ip" ? "IP ban" : "Account ban";
		summary.appendChild(document.createTextNode(
			typeLabel + " from " + formatAppealDate(ban.startdate) +
			" until " + formatAppealDate(ban.enddate) + "."
		));

		var reason = details.appendChild(document.createElement("div"));
		reason.className = "appeal-ban-reason";
		reason.textContent = "Reason: " + (ban.reason || "No reason given");

		if (ban.lifted) {
			self.setAccountFormStatus(status, "This ban has already been lifted.", false);
			messageRow.style.display = "none";
			submitButton.style.display = "none";
			return;
		}
		if (!ban.active) {
			self.setAccountFormStatus(status, "This ban has expired and can no longer be appealed.", false);
			messageRow.style.display = "none";
			submitButton.style.display = "none";
			return;
		}
		if (ban.appeal) {
			self.setAccountFormStatus(status, "Your appeal was submitted on " + formatAppealDate(ban.appeal.created) + ".", false);
			var appealBox = details.appendChild(document.createElement("div"));
			appealBox.className = "appeal-existing";
			var appealStatus = appealBox.appendChild(document.createElement("div"));
			appealStatus.className = "appeal-existing-status";
			appealStatus.textContent = "Status: " + (ban.appeal.status || "open");
			var appealText = appealBox.appendChild(document.createElement("div"));
			appealText.className = "appeal-existing-message";
			appealText.textContent = ban.appeal.message || "";
			if (ban.appeal.resolvedAt) {
				var appealResult = appealBox.appendChild(document.createElement("div"));
				appealResult.className = "appeal-existing-resolution";
				appealResult.textContent = "Resolved " + formatAppealDate(ban.appeal.resolvedAt) +
					(ban.appeal.resolution ? ": " + ban.appeal.resolution : "");
			}
			messageRow.style.display = "none";
			submitButton.style.display = "none";
			return;
		}

		self.setAccountFormStatus(status, "You can submit one appeal for this ban.", false);
		messageRow.style.display = "";
		submitButton.style.display = "";
	}

	function loadBanInfo() {
		activeToken = (activeToken || tokenInput.value || "").trim();
		if (!activeToken) {
			showTokenEntry("Enter the appeal code from your ban message.");
			return;
		}
		setBusy(true);
		self.setAccountFormStatus(status, "Checking ban...", false);
		self.account.getBanAppealInfo(activeToken, function (err, data) {
			setBusy(false);
			if (err || !data || data.error || !data.ban) {
				showTokenEntry(err || (data && data.error) || "Could not find a ban for that code.");
				return;
			}
			renderBanInfo(data.ban);
		});
	}

	tokenButton.addEventListener("click", function () {
		activeToken = tokenInput.value.trim();
		loadBanInfo();
	});

	tokenInput.addEventListener("keydown", function (event) {
		if (event && event.keyCode === 13) {
			event.preventDefault();
			activeToken = tokenInput.value.trim();
			loadBanInfo();
		}
	});

	submitButton.addEventListener("click", function () {
		if (submitButton.disabled || !banData) return;
		var message = messageInput.value.trim();
		if (!message) {
			self.setAccountFormStatus(status, "Please write an appeal message.", true);
			return;
		}
		submitButton.disabled = true;
		setBusy(true);
		self.setAccountFormStatus(status, "Submitting appeal...", false);
		self.account.submitBanAppeal(activeToken, message, function (err, data) {
			submitButton.disabled = false;
			setBusy(false);
			if (err || (data && data.error)) {
				self.setAccountFormStatus(status, err || (data && data.error) || "Could not submit appeal.", true);
				return;
			}
			loadBanInfo();
		});
	});

	form.addEventListener("submit", function (event) {
		event.preventDefault();
	});

	if (activeToken) {
		loadBanInfo();
	} else {
		showTokenEntry("");
	}

	return container;
};

Anondraw.prototype.createResetPage = function createResetPage () {
	var container = document.createElement("div");

	/*
		Top bar
	*/

	container.appendChild(this.createTopBar());

	var accountForm = container.appendChild(document.createElement("div"));
	accountForm.className = "card accountform";

	var title = accountForm.appendChild(document.createElement("h1"));
	title.appendChild(document.createTextNode("Reset password"));

	var form = accountForm.appendChild(document.createElement("form"));
	form.className = "form-container";
	form.noValidate = true;

	var error = form.appendChild(this.createAccountFormStatus());

	var passwordInput = this.createAccountField(form, "reset-password", "New password", "password", "password", "new-password");
	var rememberInput = this.createRememberMeField(form, "reset-remember", true);

	var resetButton = form.appendChild(document.createElement("button"));
	resetButton.type = "submit";
	resetButton.appendChild(document.createTextNode("Reset password"));
	resetButton.className = "button reset-pw-button";

	var loginhelp = form.appendChild(document.createElement("div"));
	loginhelp.className = "loginhelp";
	var loginLink = loginhelp.appendChild(document.createElement("a"));
	loginLink.href = "/login";
	loginLink.appendChild(document.createTextNode("Back to login"));
	loginLink.setAttribute("data-navigo", "");

	var reset = function reset () {
		if (accountForm.classList.contains("disabled")) return;
		if (!passwordInput.value) {
			this.setAccountFormStatus(error, "Please enter a new password.", true);
			return;
		}
		accountForm.classList.add("disabled");
		resetButton.disabled = true;
		this.setAccountFormStatus(error, "", false);

		this.account.reset(getQueryVariable("code"), passwordInput.value, function (err, data) {
			if (err) {
				accountForm.classList.remove("disabled");
				resetButton.disabled = false;
				this.setAccountFormStatus(error, err, true);
				ga("send", "event", "error", "reset");
				return;
			}

			accountForm.classList.remove("disabled");
			this.setAccountFormStatus(error, "Your password has been reset for '" + data.email + "' and you have been logged in.", false);
			passwordInput.parentNode.parentNode.removeChild(passwordInput.parentNode);
			if (rememberInput.parentNode) rememberInput.parentNode.parentNode.removeChild(rememberInput.parentNode);
			resetButton.parentNode.removeChild(resetButton);
			this.createAccountNextSteps(form, [
				{ href: "/collab", text: "Continue to Collab" },
				{ href: "/", text: "Go to home" }
			]);
		}.bind(this), rememberInput.checked);
	}.bind(this);

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		reset();
	});

	return container;
};
