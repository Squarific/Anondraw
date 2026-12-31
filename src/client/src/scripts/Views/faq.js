Anondraw.prototype.createFaqPage = function createFaqPage () {
	var container = document.createElement("div");
	
	container.appendChild(this.createTopBar());
	
	var faq = container.appendChild(document.createElement("div"));
	faq.className = "card faqcard";
	
	var questions = [{
		question: "What is AnonDraw?",
		answer: "AnonDraw is a website where you can draw or doodle together with friends or strangers. Join a room and start drawing and collaborating with the group. The interactive canvas works on iPad and other Android tablets, and you can also doodle on phones."
	}, {
		question: "What are the rules, content warning and license?",
		answer: "Public rooms are shared with everyone and may contain NSFW (18+) content. If you do not feel comfortable with that, avoid public rooms.\nLicense: You give us the non-exclusive, transferable right to display and modify all content you create using this website. You also give everyone the Creative Commons share alike license for non-commercial use.\nWe like to create, not destroy. Griefing will result in a ban of up to 10 years."
	}, {
		question: "How do I chat?",
		answer: "The chat is on the right side of the canvas. On mobile, tap the chat button to open it."
	}, {
		question: "Can I make animations?",
		answer: 'Yes, you can. For more information on how animations work, watch <a href="https://www.youtube.com/watch?v=wZ47oOPqNAQ" target="_blank" rel="noopener noreferrer">this video</a>.'
	}, {
		question: "How big is the canvas?",
		answer: "The interactive canvas has an infinite size. You could move as far away from the center as you'd like."
	}, {
		question: "I want to draw privately with some people, is that possible?",
		answer: "Yes, in the home screen click on draw with friends and then share the invite url printed in the chat. If you are already in a room, simply click on the room button and then click create private room after giving it a name."
	},  {
		question: "How do you play the game?",
		answer: "It's a drawsomething pictionairy like game. You play the game by drawing the word you get. Then other people have to guess what you draw. The person that guessed the drawing and the drawer get a point."
	}, {
		question: "Why can't I draw? How do I regain Ink?",
		answer: "You probably don't have any ink left. You can get more ink by waiting 30 seconds. If you still don't get enough ink try making an account, the more reputation you have the more ink you get."
	}, {
		question: "What is that number with an R behind peoples names?",
		answer: "That is the amount of reputation someone has. The more they have the more benefits they get."
	}, {
		question: "What are those points behind some peoples names?",
		answer: "If you play the gamemode you can earn points by guessing what other people are drawing."
	}, {
		question: "Are 3rd-party programs allowed?",
		answer: 'They are, as long as they are reasonable. So be cool about it. An example of a drawing bot is ' +
		        '<a href="http://anonbots.bitballoon.com/" target="_blank" rel="noopener noreferrer">anonbots.bitballoon.com</a>.'
	}, {
		question: "What benefits does reputation give you?",
		answer: DrawTogether.getReputationBenefitsText()
	}, {
		question: "How do I get reputation?",
		answer: "Other people have to give you an upvote. Every upvote is worth one reputation, or up to 5 from a Premium member."
	}, {
		question: "Am I allowed to destroy doodles or drawings?",
		answer: "The goal is to let people draw together. You should never be afraid to help or change a drawing. However griefing on purpose is not allowed."
	}, {
		question: "I want to draw in group but I don't want people to destroy my drawing/doodle.",
		answer: "Move away from the center where there are less people then get some reputation from your drawings and use the member rooms."
	}, {
		question: "So this is basically a multiplayer MS Paint app?",
		answer: "You could call it that, yes. It's a draw pad where you can draw online with other people."
	}, {
		question: "How long will my sketches be saved?",
		answer: "Your sketches should remain forever. All drawings are saved on the pads every 6 hours, after this period they should be permanent."
	}, {
		question: "Can I play this like draw something but online?",
		answer: "Yes, there is a gamemode where you get words and other people have to guess what you just drew."
	}, {
		question: "I'd like to donate. Is that possible?",
		answer: "Yes! The best way is to buy Premium, because you get something in return. If you would like to donate without Premium for some reason, you can also use <a href=\"http://www.paypal.me/anondraw\" target=\"_blank\" rel=\"noopener noreferrer\">paypal.me/anondraw</a>."
	}];

	for (var qKey = 0; qKey < questions.length; qKey++) {
		var question = faq.appendChild(document.createElement("div"));
		question.className = "question-container";

		var qhead = question.appendChild(document.createElement("h2"));
		qhead.className = "question";
		qhead.innerHTML = questions[qKey].question;

		var qText = question.appendChild(document.createElement("div"));
		qText.className = "answer";
		
		var answerLines = questions[qKey].answer.split("\n");
		for (var k = 0; k < answerLines.length; k++) {
			var answerLine = qText.appendChild(document.createElement("div"));
			answerLine.innerHTML = answerLines[k];
		}
		
	}
	
	return container;
};