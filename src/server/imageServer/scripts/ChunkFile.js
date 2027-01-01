// Stream a stored chunk file instead of buffering the whole PNG per request.
// A single open + fstat gives the ETag and body length from the same file
// descriptor, then the read stream streams from that descriptor.

var EMPTY_CHUNK_BYTES = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==",
	"base64"
);
var EMPTY_CHUNK_ETAG = '"empty-chunk"';

function sendEmptyChunk (req, res) {
	var headers = {
		"Access-Control-Allow-Origin": "*",
		"Content-Type": "image/png",
		"Cache-Control": "no-cache",
		"ETag": EMPTY_CHUNK_ETAG
	};
	if (req && req.headers && req.headers["if-none-match"] === EMPTY_CHUNK_ETAG) {
		res.writeHead(304, headers);
		res.end();
		return;
	}
	headers["Content-Length"] = EMPTY_CHUNK_BYTES.length;
	res.writeHead(200, headers);
	if (req && req.method === "HEAD") {
		res.end();
		return;
	}
	res.end(EMPTY_CHUNK_BYTES);
}

function serveChunkFile (fs, req, res, chunkFile, sendEmptyChunkFn) {
	var emptyResponder = sendEmptyChunkFn || sendEmptyChunk;

	fs.open(chunkFile, "r", function (openErr, fd) {
		if (openErr) {
			if (openErr.code === "ENOENT") {
				emptyResponder(req, res);
				return;
			}
			console.log("Chunk open error:", openErr, chunkFile);
			res.writeHead(502);
			res.end();
			return;
		}

		fs.fstat(fd, function (statErr, stat) {
			if (statErr) {
				fs.close(fd, function () {});
				console.log("Chunk stat error:", statErr, chunkFile);
				res.writeHead(502);
				res.end();
				return;
			}

			if (!stat.size) {
				fs.close(fd, function () {});
				emptyResponder(req, res);
				return;
			}

			var etag = '"' + stat.size.toString(16) + "-" + stat.mtime.getTime().toString(16) + '"';
			var headers = {
				"Access-Control-Allow-Origin": "*",
				"Content-Type": "image/png",
				"Cache-Control": "no-cache",
				"ETag": etag
			};

			if (req && req.headers && req.headers["if-none-match"] === etag) {
				fs.close(fd, function () {});
				res.writeHead(304, headers);
				res.end();
				return;
			}

			headers["Content-Length"] = stat.size;
			res.writeHead(200, headers);
			if (req && req.method === "HEAD") {
				fs.close(fd, function () {});
				res.end();
				return;
			}

			var stream = fs.createReadStream(chunkFile, { fd: fd, autoClose: true });
			stream.on("error", function (err) {
				console.log("Chunk stream error:", err, chunkFile);
				if (!res.headersSent) {
					res.writeHead(502);
					res.end();
				} else if (!res.writableEnded) {
					res.destroy(err);
				}
			});
			res.on("close", function () {
				if (!stream.destroyed) stream.destroy();
			});
			stream.pipe(res);
		});
	});
}

module.exports = {
	EMPTY_CHUNK_BYTES: EMPTY_CHUNK_BYTES,
	EMPTY_CHUNK_ETAG: EMPTY_CHUNK_ETAG,
	sendEmptyChunk: sendEmptyChunk,
	serveChunkFile: serveChunkFile
};
