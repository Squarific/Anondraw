"use strict";

var fs = require("fs");
var path = require("path");

function serviceServername(config, serviceOrName) {
	var service = serviceOrName;
	if (typeof serviceOrName === "string") {
		service = config && config.service && config.service[serviceOrName];
	}
	if (!service || typeof service !== "object") return undefined;
	return service.clienthost || service.host || undefined;
}

function readChainCa(config) {
	if (!config || typeof config.permfolder !== "string" || !config.permfolder) return undefined;
	try {
		return fs.readFileSync(path.join(config.permfolder, "chain.pem"));
	} catch (e) {
		return undefined;
	}
}

function internalTlsOptions(config, serviceOrName, extra) {
	var options = Object.assign({}, extra || {});
	if (config && config.insecure === true) {
		options.rejectUnauthorized = false;
		return options;
	}
	options.rejectUnauthorized = true;
	if (!options.servername) {
		var servername = typeof serviceOrName === "string"
			? serviceServername(config, serviceOrName)
			: serviceServername(config, serviceOrName);
		if (servername && servername !== "0.0.0.0" && servername !== "::") {
			options.servername = servername;
		}
	}
	if (!options.ca) {
		var ca = readChainCa(config);
		if (ca) options.ca = ca;
	}
	return options;
}

module.exports = {
	serviceServername: serviceServername,
	readChainCa: readChainCa,
	internalTlsOptions: internalTlsOptions
};
