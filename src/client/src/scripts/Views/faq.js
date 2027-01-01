Anondraw.prototype.createFaqPage = function createFaqPage () {
	var container = document.createElement("div");
	container.className = "faq-page-container";

	container.appendChild(this.createTopBar());

	var main = container.appendChild(document.createElement("main"));
	main.className = "faq-main";

	var hero = main.appendChild(document.createElement("section"));
	hero.className = "faq-hero";
	var heading = hero.appendChild(document.createElement("h1"));
	heading.textContent = "AnonDraw FAQ";
	var intro = hero.appendChild(document.createElement("p"));
	intro.textContent = "Answers about drawing online, multiplayer rooms, the drawing game, ink, reputation and accounts.";

	var faq = main.appendChild(document.createElement("div"));
	faq.className = "card faqcard";

	var questions = (typeof SeoContent !== "undefined" && SeoContent.getFaqQuestions)
		? SeoContent.getFaqQuestions()
		: [];

	for (var qKey = 0; qKey < questions.length; qKey++) {
		var question = faq.appendChild(document.createElement("div"));
		question.className = "question-container";

		var qhead = question.appendChild(document.createElement("h2"));
		qhead.className = "question";
		qhead.textContent = questions[qKey].question;

		var qText = question.appendChild(document.createElement("div"));
		qText.className = "answer";

		var answerLines = questions[qKey].answer.split("\n");
		for (var k = 0; k < answerLines.length; k++) {
			var answerLine = qText.appendChild(document.createElement("div"));
			answerLine.innerHTML = answerLines[k];
		}
	}

	if (typeof SeoMarkup !== "undefined") {
		var related = document.createElement("div");
		related.innerHTML = SeoMarkup.renderRelated([
			{ href: "/draw-online", label: "Draw online free", description: "Open the browser-based multiplayer paint pad." },
			{ href: "/draw-with-friends", label: "Draw with friends", description: "Create a private drawing room and invite friends." },
			{ href: "/drawing-game", label: "Play the drawing game", description: "Draw a word while other players guess." },
			{ href: "/collab", label: "Open the canvas", description: "Start drawing together in the public or private rooms." }
		], "Start drawing");
		while (related.firstChild) main.appendChild(related.firstChild);
	}

	if (typeof SeoMarkup !== "undefined" && SeoMarkup && typeof SeoMarkup.renderShareLinks === "function") {
		var share = document.createElement("div");
		share.innerHTML = SeoMarkup.renderShareLinks("https://www.anondraw.com/faq", "AnonDraw FAQ - drawing online, rooms, game and accounts");
		while (share.firstChild) main.appendChild(share.firstChild);
	}

	return container;
};
