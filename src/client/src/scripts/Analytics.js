/*
	Legacy analytics call compatibility shim.

	Universal Analytics was retired, so the old external script and UA- property
	are no longer loaded. Replacement analytics is tracked separately in #347.
	Keeping a local no-op `ga` function means existing event call sites remain
	harmless until that replacement lands.
*/

(function (window) {
	if (typeof window.ga === "function") return;
	window.ga = function () {};
})(window);
