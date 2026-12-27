/*
	Creates a menu and a target region in which it shows the pages
	You may use the sidemenu.content to display content
*/

function SideMenu (menuItems, container) {
	this.container = container;
	this.menuItems = menuItems;
	this.menu = null;
	this.menuLinks = [];
	this.setupDom();
	this.updateActive();
}

SideMenu.prototype.setupDom = function setupDom() {
	while (this.container.firstChild)
		this.container.removeChild(this.container.firstChild);

	var skipLink = document.createElement("button");
	skipLink.type = "button";
	skipLink.className = "skip-link";
	skipLink.appendChild(document.createTextNode("Skip to content"));
	skipLink.addEventListener("click", function () {
		if (this.content) this.content.focus();
	}.bind(this));
	this.container.appendChild(skipLink);

	this.container.appendChild(this.createMenu());
	this.container.appendChild(this.createTarget());
};

/*
	Returns a menu dom node, bound to this side menu
	Replaces the previous menu
*/
SideMenu.prototype.createMenu = function createMenu () {
	var div = document.createElement("nav");
	div.className = "menu";
	div.setAttribute("aria-label", "Main navigation");

	var primary = div.appendChild(document.createElement("div"));
	primary.className = "menuPrimary";
	var overflow = div.appendChild(document.createElement("div"));
	overflow.className = "menuOverflow";
	overflow.id = "menuOverflow";
	overflow.setAttribute("role", "group");
	overflow.setAttribute("aria-label", "More navigation");

	this.menu = div;
	this.menuLinks = [];

	for (var k = 0; k < this.menuItems.length; k++) {
		var item = this.menuItems[k];
		var menuItem = (item.mobileOverflow ? overflow : primary).appendChild(document.createElement("a"));
		menuItem.className = "menuItem" + (item.mobileOverflow ? " menuItemOverflow" : "");
		menuItem.href = item.href;
		item.navigo ? menuItem.setAttribute("data-navigo", "") : "";
		menuItem.title = item.text;
		menuItem.setAttribute("aria-label", item.text);
		
		var menuIcon = menuItem.appendChild(document.createElement("i"));
		menuIcon.className = "menuIcon fa fa-" + item.icon;
		menuIcon.setAttribute("aria-hidden", true);
		
		var menuText = menuItem.appendChild(document.createElement("span"));
		if (item.shortText) {
			menuText.className = "menuText menuTextDesktop";
			menuText.textContent = item.text;

			var mobileText = menuItem.appendChild(document.createElement("span"));
			mobileText.className = "menuText menuTextMobile";
			mobileText.textContent = item.shortText;
		} else {
			menuText.className = "menuText";
			menuText.textContent = item.text;
		}

		this.menuLinks.push({ href: item.href, element: menuItem, mobileOverflow: !!item.mobileOverflow });
	}

	var moreButton = div.appendChild(document.createElement("button"));
	moreButton.type = "button";
	moreButton.className = "menuItem menuMoreButton";
	this.moreButton = moreButton;
	moreButton.setAttribute("aria-label", "More navigation");
	moreButton.setAttribute("aria-expanded", "false");
	moreButton.setAttribute("aria-controls", "menuOverflow");
	moreButton.title = "More navigation";
	var moreIcon = moreButton.appendChild(document.createElement("i"));
	moreIcon.className = "menuIcon fa fa-ellipsis-h";
	moreIcon.setAttribute("aria-hidden", true);
	var moreLabel = moreButton.appendChild(document.createElement("span"));
	moreLabel.className = "menuText menuTextMobile";
	moreLabel.textContent = "More";

	function closeMore() {
		div.classList.remove("more-open");
		moreButton.setAttribute("aria-expanded", "false");
	}

	moreButton.addEventListener("click", function (event) {
		event.stopPropagation();
		var opened = div.classList.toggle("more-open");
		moreButton.setAttribute("aria-expanded", opened ? "true" : "false");
	});

	overflow.addEventListener("click", function (event) {
		var target = event.target;
		while (target && target !== overflow) {
			if (target.classList && target.classList.contains("menuItem")) {
				closeMore();
				return;
			}
			target = target.parentNode;
		}
	});

	document.addEventListener("click", function (event) {
		if (div.classList.contains("more-open") && !div.contains(event.target)) closeMore();
	});
	document.addEventListener("keydown", function (event) {
		if (event.keyCode === 27) closeMore();
	});

	return div;
};

/*
	Returns a target dom node, bound to this side menu
	Replaces the previous target area
*/
SideMenu.prototype.createTarget = function createTarget () {
	var div = document.createElement("div");
	div.className = "content-container";
	div.id = "main-content";
	div.setAttribute("role", "main");
	div.setAttribute("tabindex", "-1");
	
	this.content = div;
	
	return div;
};

SideMenu.prototype.updateActive = function updateActive () {
	var path = window.location.pathname || "/";
	var activeOverflow = false;
	for (var k = 0; k < this.menuLinks.length; k++) {
		var link = this.menuLinks[k];
		var href = link.href;
		if (typeof href !== "string" || href.indexOf("/") !== 0) continue;
		var active = (href === "/") ? path === "/" : (path === href || path.indexOf(href + "/") === 0);
		link.element.classList.toggle("active", active);
		if (active) {
			link.element.setAttribute("aria-current", "page");
			if (link.mobileOverflow) activeOverflow = true;
		} else {
			link.element.removeAttribute("aria-current");
		}
	}
	if (this.moreButton) this.moreButton.classList.toggle("active", activeOverflow);
};
