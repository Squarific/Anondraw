"use strict";

var http = require("http");
var https = require("https");

var REQUEST_TIMEOUT_MS = 10 * 1000;
var MAX_RESPONSE_BYTES = 256 * 1024;
var MAX_ERROR_BYTES = 512;

function readResponse(res, maxBytes) {
	return new Promise(function (resolve, reject) {
		var chunks = [];
		var length = 0;
		res.on("data", function (chunk) {
			if (length >= maxBytes) return;
			var remaining = maxBytes - length;
			var slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
			chunks.push(slice);
			length += slice.length;
		});
		res.on("error", reject);
		res.on("end", function () {
			resolve(Buffer.concat(chunks).toString("utf8"));
		});
	});
}

function requestJson(requestUrl, options) {
	options = options || {};
	return new Promise(function (resolve, reject) {
		var parsed;
		try {
			parsed = new URL(requestUrl);
		} catch (e) {
			reject(new Error("Invalid request URL"));
			return;
		}
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
			reject(new Error("Request URL must use http or https"));
			return;
		}

		var body = options.body;
		if (body !== undefined && body !== null && typeof body !== "string" && !Buffer.isBuffer(body)) {
			body = JSON.stringify(body);
		}
		var headers = Object.assign({
			"User-Agent": "AnonDraw"
		}, options.headers || {});
		if (body !== undefined && body !== null && !headers["Content-Type"]) {
			headers["Content-Type"] = "application/json";
		}
		if (body !== undefined && body !== null) {
			headers["Content-Length"] = Buffer.byteLength(body);
		}

		var transport = parsed.protocol === "https:" ? https : http;
		var requestOptions = {
			protocol: parsed.protocol,
			hostname: parsed.hostname,
			port: parsed.port || undefined,
			path: parsed.pathname + parsed.search,
			method: options.method || "GET",
			headers: headers,
			rejectUnauthorized: options.rejectUnauthorized
		};
		if (options.servername) requestOptions.servername = options.servername;
		if (options.ca) requestOptions.ca = options.ca;
		var req = transport.request(requestOptions, function (res) {
			readResponse(res, options.maxBytes || MAX_RESPONSE_BYTES).then(function (responseBody) {
				var data = null;
				if (responseBody) {
					try {
						data = JSON.parse(responseBody);
					} catch (e) {
						data = null;
					}
				}
				if (res.statusCode >= 200 && res.statusCode < 300) {
					resolve({ statusCode: res.statusCode, data: data, body: responseBody });
					return;
				}
				var detail = responseBody ? ": " + responseBody.slice(0, MAX_ERROR_BYTES) : "";
				var err = new Error("Request returned HTTP " + res.statusCode + detail);
				err.statusCode = res.statusCode;
				err.responseBody = responseBody;
				reject(err);
			}, reject);
		});
		req.setTimeout(options.timeoutMs || REQUEST_TIMEOUT_MS, function () {
			req.destroy(new Error("Request timed out"));
		});
		req.on("error", reject);
		if (body !== undefined && body !== null) req.write(body);
		req.end();
	});
}

function postWebhook(webhookUrl, payload) {
	var targetUrl = webhookUrl;
	try {
		var parsed = new URL(webhookUrl);
		if (!parsed.searchParams.has("wait")) parsed.searchParams.set("wait", "true");
		targetUrl = parsed.toString();
	} catch (e) {}
	return requestJson(targetUrl, {
		method: "POST",
		body: JSON.stringify(Object.assign({
			allowed_mentions: { parse: [] }
		}, payload))
	});
}

module.exports = {
	requestJson: requestJson,
	postWebhook: postWebhook,
	REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
