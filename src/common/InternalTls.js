"use strict";

var fs = require("fs");
var path = require("path");
var tls = require("tls");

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

function readServerCertificate(config, fsImpl) {
	if (!config || typeof config.permfolder !== "string" || !config.permfolder) {
		throw new Error("Certificate folder is not configured.");
	}
	var fileSystem = fsImpl || fs;
	try {
		return fileSystem.readFileSync(path.join(config.permfolder, "fullchain.pem"));
	} catch (e) {
		return fileSystem.readFileSync(path.join(config.permfolder, "cert.pem"));
	}
}

function trustedCaBundle(config) {
	var trusted = Array.isArray(tls.rootCertificates) ? tls.rootCertificates.slice() : [];
	var ca = readChainCa(config);
	if (ca) trusted.push(ca);
	return trusted;
}

function internalTlsOptions(config, serviceOrName, extra) {
	var options = Object.assign({}, extra || {});
	if (config && config.insecure === true) {
		options.rejectUnauthorized = false;
		return options;
	}
	options.rejectUnauthorized = true;
	if (!options.servername) {
		var servername = serviceServername(config, serviceOrName);
		if (servername && servername !== "0.0.0.0" && servername !== "::") {
			options.servername = servername;
		}
	}
	if (!options.ca) {
		var trusted = trustedCaBundle(config);
		if (trusted.length) options.ca = trusted;
	}
	return options;
}

module.exports = {
	serviceServername: serviceServername,
	readChainCa: readChainCa,
	trustedCaBundle: trustedCaBundle,
	readServerCertificate: readServerCertificate,
	internalTlsOptions: internalTlsOptions
};
