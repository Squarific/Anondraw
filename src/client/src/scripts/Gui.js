function Gui (container) {
	this.container = container;
}

Gui.prototype.prompt = function prompt (question, options, callback) {
	// Asks a question to the user giving him the options
	// if options is an array of strings e.g. ["yes", "no"] then the options will be buttons
	// if options is the string 'freepick', the option is a text box
	// if no options are provided but is instead a function, it will be treated as the callback
	// additionally it will be defaulted to a text box

	if (typeof options == "function") {
		callback = options;
		options = "freepick";
	}

	callback = typeof callback == "function" ? callback : function () {};

	var previousFocus = document.activeElement;
	var promptContainer = this.container.appendChild(document.createElement("div"));
	var promptContent = promptContainer.appendChild(document.createElement("div"));
	var questionDom = promptContent.appendChild(document.createElement("span"));
	var answers = promptContent.appendChild(document.createElement("div"));

	Gui._promptCounter = (Gui._promptCounter || 0) + 1;
	var questionId = "gui-prompt-question-" + Gui._promptCounter;
	var closed = false;

	promptContainer.className = "gui-prompt-container";
	promptContainer.setAttribute("role", "dialog");
	promptContainer.setAttribute("aria-modal", "true");
	promptContainer.setAttribute("aria-labelledby", questionId);
	promptContent.className = "gui-prompt-content";
	questionDom.className = "gui-prompt-question";
	questionDom.id = questionId;
	answers.className = "gui-prompt-answers";

	questionDom.appendChild(document.createTextNode(question));

	function closePrompt (value) {
		if (closed) return;
		closed = true;
		if (promptContainer.parentNode) promptContainer.parentNode.removeChild(promptContainer);
		if (previousFocus && previousFocus.focus && previousFocus !== document.body) {
			try { previousFocus.focus(); } catch (e) {}
		}
		callback(value);
	}

	promptContainer.addEventListener("keydown", function (event) {
		if (event.keyCode === 27) {
			var cancelButton = promptContainer.querySelector(".gui-prompt-option-cancel");
			if (cancelButton) {
				event.preventDefault();
				cancelButton.click();
			}
			return;
		}
		if (event.keyCode === 9) {
			var focusable = promptContainer.querySelectorAll("button, input, select, textarea, a[href]");
			if (!focusable.length) return;
			var first = focusable[0];
			var last = focusable[focusable.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	});

	if (options == "freepick") {
		answers.appendChild(this.createFreePick(question, closePrompt));
	}

	if (typeof options == "object" && typeof options.length == "number") {
		for (var k = 0; k < options.length; k++) {
			var text = options[k].text || options[k];

			if (text == "freepick") {
				answers.appendChild(this.createFreePick(question, closePrompt));
				continue;
			}
			var optionButton = answers.appendChild(document.createElement("button"));
			optionButton.type = "button";
			optionButton.className = "gui-prompt-button gui-prompt-option-button";
			
			if (text == "Cancel") optionButton.className += " gui-prompt-option-cancel";

			if (options[k].icon) {
				var icon = optionButton.appendChild(document.createElement("img"));
				icon.className = "icon";
				icon.src = options[k].icon;
				icon.alt = "";
			}
			
			var textDom = optionButton.appendChild(document.createElement("span"));
			textDom.appendChild(document.createTextNode(text));
			textDom.className = "gui-prompt-button-text";

			optionButton.addEventListener("click", function (option) {
				closePrompt(option);
			}.bind(this, text));
		}
	}

	var initialFocus = promptContainer.querySelector("input, button");
	if (initialFocus) initialFocus.focus();

	return promptContainer;
};

Gui.prototype.createFreePick = function createFreePick (question, callback) {
	var container = document.createElement("div");

	var freepick = container.appendChild(document.createElement("input"));
	freepick.type = "text";
	freepick.className = "gui-prompt-freepick-input";
	freepick.placeholder = question;
	freepick.setAttribute("aria-label", question);

	freepick.addEventListener("keydown", function (event) {
		if (event.keyCode == 13) {
			event.preventDefault();
			callback(freepick.value);
		}
	});

	var freepickButton = container.appendChild(document.createElement("button"));
	freepickButton.type = "button";
	freepickButton.className = "gui-prompt-button gui-prompt-freepick-button";
	freepickButton.appendChild(document.createTextNode("Submit"));

	freepickButton.addEventListener("click", function () {
		callback(freepick.value);
	});

	return container;
};

Gui.prototype.makeDraggable = function makeDraggable (targetElement, handleElement) {
	if (!handleElement) handleElement = targetElement;
	if (window.matchMedia && window.matchMedia("(max-width: 1024px)").matches) return;

	var startPos = [];
	var elementStartPos = [];
	var dragging = false;

	function handleStart (event) {
		dragging = true;
		startPos = [event.clientX || 0, event.clientY || 0];

		if (event.changedTouches && event.changedTouches[0])
			startPos = [event.changedTouches[0].clientX || 0,
			            event.changedTouches[0].clientY || 0]

		var boundingRect = targetElement.getBoundingClientRect();
		elementStartPos = [boundingRect.left, boundingRect.top];

		event.preventDefault();
	}

	function handleMove (event) {
		if (dragging) {
			targetElement.style.left = elementStartPos[0] - startPos[0] + (event.clientX || event.changedTouches[0].clientX) + "px";
			targetElement.style.top = elementStartPos[1] - startPos[1] + (event.clientY || event.changedTouches[0].clientY) + "px";
			event.preventDefault();
		}
	}

	handleElement.addEventListener("mousedown", handleStart);
	handleElement.addEventListener("touchstart", handleStart);

	document.addEventListener("mousemove", handleMove);
	document.addEventListener("touchmove", handleMove);

	handleElement.addEventListener("mouseup", function (event) {
		dragging = false;
	});

	handleElement.addEventListener("touchend", function (event) {
		dragging = false;
	});
};

/*
	Default settings = {
		title: "window",
		close: true
	}
*/
Gui.prototype.createWindow = function createWindow (settings) {
	var windowContainer = this.container.appendChild(document.createElement("div"));
	windowContainer.className = "gui-window";
	windowContainer.setAttribute("role", "dialog");
	windowContainer.setAttribute("aria-label", settings.title || "window");

	var titleContainer = windowContainer.appendChild(document.createElement("div"));
	titleContainer.className = "titlecontainer";
	if(settings.thinTitlebar)
		titleContainer.classList.add("thin-titlebar");
	
	var title = titleContainer.appendChild(document.createElement("span"));
	title.className = "title";
	title.appendChild(document.createTextNode(settings.title || "window"));

	function closeWindow () {
		if (windowContainer.parentNode && !settings.isModal)
			windowContainer.parentNode.removeChild(windowContainer);

		if (typeof settings.onclose == "function")
			settings.onclose(windowContainer);
	}

	if (typeof settings.close == "undefined" || settings.close) {
		var close = titleContainer.appendChild(document.createElement("button"));
		close.type = "button";
		close.appendChild(document.createTextNode("\u00d7"));
		close.className = "close";
		close.setAttribute("aria-label", "Close " + (settings.title || "window"));
		close.title = "Close";
		close.addEventListener("click", closeWindow);

		windowContainer.addEventListener("keydown", function (event) {
			if (event.keyCode === 27) {
				event.stopPropagation();
				closeWindow();
			}
		});
	}

	this.makeDraggable(windowContainer, titleContainer);

	return windowContainer;
};

Gui.prototype.createSelection = function createSelection (options, defaultOption) {
	var selectInput = document.createElement("select");
  
	for (var k = 0; k < options.length; k++) {
	  var option = document.createElement("option");
	  option.value = options[k];
	  option.appendChild(document.createTextNode(options[k]));
	  selectInput.add(option);
	}
  
	if (defaultOption) selectInput.selectedIndex = defaultOption;
  
	return selectInput;
};

Gui.prototype.createButton = function createButton (text, callback) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "pluginstore-button";
    button.appendChild(document.createTextNode(text));
    button.addEventListener("click", callback);
    return button;
};
