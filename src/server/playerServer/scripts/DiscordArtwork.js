"use strict";

var DiscordWebhook = require("./DiscordWebhook.js");

var DEFAULTS = {
	siteUrl: "https://www.anondraw.com/"
};

function truncateText(value, maxLength) {
	value = String(value || "").replace(/\s+/g, " ").trim();
	if (value.length <= maxLength) return value;
	value = value.slice(0, maxLength - 3).replace(/\s+\S*$/, "");
	return value.replace(/[,.;:!?-]+$/, "") + "...";
}

function buildPostUrl(siteUrl, postId) {
	var base = String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
	return base + "/post/" + encodeURIComponent(String(postId));
}

function buildImageUrl(siteUrl, imageId) {
	if (typeof imageId !== "string" || !/^[a-z0-9]{48}$/.test(imageId)) return "";
	var base = String(siteUrl || DEFAULTS.siteUrl).replace(/\/+$/, "");
	return base + "/userimages/" + imageId + ".png";
}

function buildPostAnnouncement(post, siteUrl) {
	post = post || {};
	var username = post.last_username || post.username || ("User " + (post.userid || ""));
	var story = truncateText(post.story, 180);
	var url = buildPostUrl(siteUrl || DEFAULTS.siteUrl, post.id);
	var imageUrl = buildImageUrl(siteUrl || DEFAULTS.siteUrl, post.image);
	var kind = imageUrl ? "drawing" : "post";
	var embed = {
		title: truncateText("New " + kind + " by " + username, 256),
		url: url,
		description: story || ("A new " + kind + " was shared on AnonDraw."),
		color: imageUrl ? 0x4f8cff : 0x7c6cff,
		footer: { text: "AnonDraw public gallery" }
	};
	if (imageUrl) embed.image = { url: imageUrl };
	if (post.created) {
		var created = new Date(post.created);
		if (!isNaN(created.getTime())) embed.timestamp = created.toISOString();
	}
	return {
		allowed_mentions: { parse: [] },
		embeds: [embed]
	};
}

function canAnnouncePost(post) {
	if (!post || typeof post !== "object") return false;
	if (post.deleted_at) return false;
	if (post.posttype && post.posttype !== "story") return false;
	if (post.nsfw) return false;
	if (post.search_indexable === false) return false;
	return !!(post.id && (post.story || post.image));
}

function DiscordArtwork(options) {
	options = options || {};
	this.webhookUrl = typeof options.webhookUrl === "string" ? options.webhookUrl : "";
	this.siteUrl = options.siteUrl || DEFAULTS.siteUrl;
	this.now = options.now || function () { return Date.now(); };
	this.logger = options.logger || console;
	var self = this;
	this.sendWebhook = options.sendWebhook || function (payload) {
		return DiscordWebhook.postWebhook(self.webhookUrl, payload);
	};
}

DiscordArtwork.DEFAULTS = DEFAULTS;
DiscordArtwork.buildPostAnnouncement = buildPostAnnouncement;
DiscordArtwork.canAnnouncePost = canAnnouncePost;

DiscordArtwork.prototype.announcePost = async function announcePost(post) {
	if (!this.webhookUrl || !canAnnouncePost(post)) return false;
	try {
		await this.sendWebhook(buildPostAnnouncement(post, this.siteUrl));
		return true;
	} catch (e) {
		this.logger.log("[DISCORD ARTWORK] Could not send webhook:", e && e.message ? e.message : e);
		return false;
	}
};

module.exports = DiscordArtwork;
