const { ImgurClient } = require("imgur");

// Client id used by imgur 1.x for the legacy username/password OAuth flow.
const LEGACY_CLIENT_ID = "f0ea04148a54268";

async function getLegacyAccessToken(user, password) {
	const authorizeUrl = "https://api.imgur.com/oauth2/authorize?client_id=" +
		encodeURIComponent(LEGACY_CLIENT_ID) + "&response_type=token";
	const authorizeResponse = await fetch(authorizeUrl);
	const setCookies = typeof authorizeResponse.headers.getSetCookie === "function"
		? authorizeResponse.headers.getSetCookie()
		: [authorizeResponse.headers.get("set-cookie")];
	let cookie = null;
	for (let i = 0; i < setCookies.length; i++) {
		if (!setCookies[i]) continue;
		const firstPart = setCookies[i].split(";")[0].trim();
		if (firstPart.indexOf("authorize_token=") === 0) {
			cookie = firstPart;
			break;
		}
	}
	if (!cookie) throw new Error("Imgur OAuth did not return an authorize token");

	const allow = cookie.slice("authorize_token=".length);
	const loginResponse = await fetch("https://api.imgur.com/oauth2/authorize", {
		method: "POST",
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			"cookie": cookie
		},
		body: new URLSearchParams({
			username: user,
			password: password,
			allow: allow
		}).toString(),
		redirect: "manual"
	});
	const location = loginResponse.headers.get("location");
	if (!location || location.indexOf("#") === -1) {
		throw new Error("Imgur login did not return an access token");
	}
	const accessToken = new URLSearchParams(location.slice(location.indexOf("#") + 1)).get("access_token");
	if (!accessToken) throw new Error("Imgur login did not return an access token");
	return accessToken;
}

function createImgurClient(imgurConfig) {
	imgurConfig = imgurConfig || {};

	if (imgurConfig.accessToken || imgurConfig.refreshToken || imgurConfig.clientId) {
		return new ImgurClient({
			accessToken: imgurConfig.accessToken,
			refreshToken: imgurConfig.refreshToken,
			clientId: imgurConfig.clientId,
			clientSecret: imgurConfig.clientSecret
		});
	}

	if (!imgurConfig.user || !imgurConfig.password) {
		throw new Error("Missing Imgur credentials");
	}

	let accessTokenPromise = null;
	return {
		upload: async function upload(payload) {
			if (!accessTokenPromise) {
				accessTokenPromise = getLegacyAccessToken(imgurConfig.user, imgurConfig.password)
					.catch(function (err) {
						accessTokenPromise = null;
						throw err;
					});
			}
			const accessToken = await accessTokenPromise;
			return new ImgurClient({ accessToken: accessToken }).upload(payload);
		}
	};
}

module.exports = { createImgurClient };
