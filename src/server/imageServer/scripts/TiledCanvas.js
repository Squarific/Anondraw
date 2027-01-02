var drawingTypes = ["line", "brush", "block", "shape"];
var tinycolor = require("tinycolor2");
var CanvasChunkBounds = require("../../../common/CanvasChunkBounds.js");
var CustomBrush = require("../../../common/CustomBrush.js");
var FIX_CANVAS_PIXEL_SIZE = 0;
var MAX_FILL_PIXELS = 500000;
var MAX_FILL_RECTS = 20000;
var MAX_MOVE_PIXELS = 500000;
var MAX_SHAPE_POINTS = 2000;
var MAX_SHAPE_PIXELS = 4000000;
var STAMP_GLYPHS = {
    ok: "\u2705",
    up: "\uD83D\uDC4D",
    down: "\uD83D\uDC4E",
    smile: "\uD83D\uDE42"
};

// Bundled Twemoji PNGs keep stamp rendering identical across client and image server.
var STAMP_IMAGE_DATA = {
    ok: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAARVBMVEVHcEx3slV3slV3slV3slV3slX///93slWAt2D3+vSRwHXM4r+72aqz1J/u9eqIvGrm8d+qz5WZxYDd7NXV58rE3bWiyor8Z4cFAAAABnRSTlMAYO8gz79WeQLOAAABcUlEQVR4Xu3YWY6DQAwEUEjA7pV1uf9RR1lGcjqtFGr3SPOROsCD+imEm1vanhXp2+aRa8fKdNe7c2F1Ljep4wrpmqblKmmbvg7UN1wpfwZ9IbO4GtDoicgGNTRausdroZWemXVQpN9MCMLFnlFBG9WBDuFsCshYAR0KaEteCEO4mDXlkBkEFLkc2oWzcjm0yGJjAimKFUMhKVYKORJxCmgSTuBySBabGECniymgVTg7l0NROIMph+Sa0cIAUhQDECiGILxmGHLekvUGrBmGjseTrcNrlofSBtaBYgCKRLlvqE/WDEMrCQmsGYaklF8zDO0k4z/MNIBGSqR8MQxxeJeGzJphiOOrtJr8mmGI51dpkqwD0EfpQzEA8WLzzsAISuPy0gIhLOXXDEM8Tu/FTAnEZsoVwxCWPBdCbDzhNcNQukIHKyAhbayCOIhiKohne3MGx1qITQxh/n+/ol+o2pGl2tmn1iGq2mms3rGu2vnwB/HSjdEb7tSVAAAAAElFTkSuQmCC",
    up: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAk1BMVEVHcEz/217/217/217/217/217/217/217/217/217/217/217ulUf/217/217ulUfulUf/217ulUf/217ulUf3uFP4v1X7zFnwnEnzqU78zVnulUfvm0nwn0rulUfulUf/217ulUf7ylj3uFP0r1Dzq07+1138zlr5wVXwnkrvmUjxokvyp036xVf1tFH4vFT90lstgPVGAAAAIHRSTlMAcGDfIBCfQL+Az6/v7zAQMFDfj4CAUN+fcO9Qv99gcEnxpdkAAAIGSURBVHherZbZkpswEEUFFiC8zTj7nsu6eJ3//7oA5VQUpLbVJZ1HHk5JfbtbCIokzlUaSeFLssNM7iuKcCf1FCn8JQ8lggwl2oQSQYYSRaFEKpQIwUSJh2gNjcxDBJ29x6ghUI0yaOz8Z9Y//hQa7z1EK4TpbIlA6cehQttAYxWqi1Sg8LEJlBnWXm2to/I7cTYj+SuERqk8etYWBzijIvnwjeWQSsqzBo9dbC/0ChRlPRQ6V9yxmGQKkrpYUhLDmMRrcDxFpw2RcRiKyyw461TW/RDjMadR07RkdEYzk4yeY0snZzxjFOUoqkFj7A2KbroZVb6qhPPNMKdEHvYzISLSP/alSXUcRR/dRW/Hgmb74i5C/8DzKoKITt8kQ9TOV2sqkwugGKLbqBneQCDdRc0ouoAidhedRxFIcp7IfrOuqdvIXVRNpaZSaPaMhpzXkdnatynNn5w+uhY03zkinEjPb0GIeMM2fBWUiF7+dbXk1kGxRO3k6WFFEiL2rj1wRRXd1/4n6s9Nd+DXyP4oSP/U5o8/RJg+2r7yROjspu0vwRS1VlH9Sejs4Vika/k/7fJ3Hs+ZDlRa+1pnA/7rb/4b8VubFonIZUUO5gI+dguRyNIVHjKYQ9JP102ESZY+Wf/FcNaYd+YXYWW/Zu7a7Yuwk9D5tRbTO30+3IvVnxaaD//O8wc9hoFwgKeolwAAAABJRU5ErkJggg==",
    down: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAk1BMVEVHcEz/217/217/217/217/217/217/217/217/217/217/217/217ulUf/217ulUfulUf/217ulUfulUf/2178zVn3uFP7zFnwnEnwn0r0r1Dvm0nulUfulUf4v1XulUf/217ulUf7ylj3uFP0r1Dzq07+1138zlr5wVX90lvyp03wnkrvmUj6xVf1tFH4vFTxoktMaP/BAAAAIHRSTlMAcN9gIBCfQL+Az6/v7zAQMFDfgI/vgN+f34C/YFBQcOXmsP8AAAIOSURBVHherdcJctsgGIZhJCGBZMeN031H++Yl9z9dIZMpoeKrYOA9wDMYmN+IbGJFKkDTc2309P4dQeUHgRo0o6lH4JwqAZPOtgfrmlghcK0C1uVNL/IXsDW4VTqdaU8S6nPTScROs1rPdpWXkRkOE3s1EmqFJRM67EKjhPp9SOx3kVJjgahx6g5QV8tujdkgONgi3HCpLXW/vKHRCtUPPzyhWTp26RFCeIu61qxT0ncvaFDOZL8U1Pc+dmLbtPTjOexi68qwFenOYXuko6GnprqPgke6R+s3AOFJi/rtBd1q3E8PaFbAMjX/dle/+CuA0Ojv0VDoT+7QIqFZ2Br7bkj8IAEr3aFeQlcIZe7QXULrjCAKIDho+3abXCf3uUdTjXr+SAMgMGyZ38jGTxLmNLIvU7OtVZv3yR2qZSMceZ/Ja7n/P7/u2jaCqFSV06TFue+22qIBOkfyt8xhrPVQKoiOFv+FrrVqeVuL3kh5Vu2cv5k+xZTo8LKw1OgFbWMplJpuNZybHiK28kr4dZSOXTp6OQUlqLO7whPJ4LgLwcuEAQBec16+lrGXKHHNPLmKeIU/TA7+gH2qcD8Af5qk3gCaBQEQxd8/Ov9zSwIgYwp8CICSWMfGwEQOvEkkIAM6BUBVwPnjUZLHgkgkiMeCklgQjQQdSCSIRoJKElSiXyxh5aleT6CUlbxIqDPwB3JugUWb8lrzAAAAAElFTkSuQmCC",
    smile: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAMAAABiM0N1AAAAVFBMVEVHcEz/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE3/zE2ziSdwTQVmRQDPojX1xEifeB2MZxPsu0ODXg55VgrZqjrGmTCWbxjisz+dUJF3AAAADXRSTlMA36/PgFCPIJ/vQL9g4e8akwAAAbpJREFUeF7tmNluwyAQRcGJWWxfvGfr//9nrTQuSsCYTEftS4+Ul4l0NQx4NpFAN6qWeCBr1WhBoDQSAdKU4i20stjAqny/qgJJiirPG4NdTIZXR4sM7HHPnQMyOSSdKi2ysWXiWHiLzeMZvIlJ6DAoGRAwe/Ghx6kEkZe70xZE7PN7OoDMIQgQlWPiYNTDGQSQ3kCFH7LmpzCP9eeuO/fItRePCIU63Z0+146vKCm8MLTdnXbIswPqLhRcmeseuDw7YOMfx2kVOu3YPWX07rtvEvbwBciE0Jy2e2RwZ0SPoEXDI9QIBY5gQ4kaoF+/p/axpj1IH20AhE8kxAsRP1ovROCvhf6FJFiQogYLtVBgQYkGLDRCgwUteKItNwp/2/bYoG/bjfJfIppsbzMizLflr62+zSJg7Bam62tiu07dwogAGy/ZwLwm59FdFj6WnxtPvhbFS7ZGIm2HOIRo39aEh9tgREiRarTGfB1Uydavb0OZ+KswO83o4M7PMmc37HXaR8S5uGmtZZO7IM6Rq2FnHSH4hxr6mMU4+NGV+Idawzyu8y8Q6CsN/iULfe3DtYjiX43xL+vY1oefIwTWrJDpq5sAAAAASUVORK5CYII="
};
var stampImages = Object.create(null);
var stampImageWaiting = Object.create(null);
var stampImageFailed = Object.create(null);
var TEXT_FONT_STACKS = {
    "sans-serif": "Verdana, Geneva, sans-serif",
    "serif": "serif",
    "monospace": "monospace"
};

function buildTextFont (size, fontFamily, bold, italic) {
    var stack = TEXT_FONT_STACKS[fontFamily] || TEXT_FONT_STACKS["sans-serif"];
    var font = "";
    if (italic) font += "italic ";
    if (bold) font += "bold ";
    return font + size + "px " + stack;
}

function normalizeTextRotation (value) {
    if (typeof value !== "number" || !isFinite(value)) return 0;
    value = value % 360;
    if (value > 180) value -= 360;
    if (value <= -180) value += 360;
    return value;
}

function drawBlendDabOnContext (context, x, y, radius, color, alpha) {
    var rgb = tinycolor(color).toRgb();
    alpha = Number(alpha);
    if (!isFinite(alpha)) alpha = 1;
    alpha = Math.max(0, Math.min(1, alpha));
    var layers = [
        [1, 0.12],
        [0.68, 0.22],
        [0.4, 0.36]
    ];
    for (var k = 0; k < layers.length; k++) {
        context.beginPath();
        context.arc(x, y, radius * layers[k][0], 0, 2 * Math.PI, false);
        context.fillStyle = "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + "," + (alpha * layers[k][1]) + ")";
        context.fill();
    }
}

function applyClip (context, clip) {
    if (!clip || typeof clip !== "object") return;
    if (typeof clip.x !== "number" || typeof clip.y !== "number" ||
        typeof clip.width !== "number" || typeof clip.height !== "number") return;
    if (!isFinite(clip.x) || !isFinite(clip.y) || !isFinite(clip.width) || !isFinite(clip.height)) return;
    if (clip.width <= 0 || clip.height <= 0) return;
    context.beginPath();
    context.rect(clip.x, clip.y, clip.width, clip.height);
    context.clip();
}

function getSymmetryMatrices (symmetry) {
    if (!symmetry || typeof symmetry !== "object") return [[1, 0, 0, 1, 0, 0]];
    var mode = symmetry.mode, cx = Number(symmetry.x), cy = Number(symmetry.y);
    if (!isFinite(cx) || !isFinite(cy) || mode === "off") return [[1, 0, 0, 1, 0, 0]];
    if (mode === "vertical") return [[1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 2 * cx, 0]];
    if (mode === "horizontal") return [[1, 0, 0, 1, 0, 0], [1, 0, 0, -1, 0, 2 * cy]];
    if (mode === "quad") return [[1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 2 * cx, 0], [1, 0, 0, -1, 0, 2 * cy], [-1, 0, 0, -1, 2 * cx, 2 * cy]];
    if (mode === "radial") {
        var folds = parseInt(symmetry.folds, 10);
        if (!isFinite(folds)) folds = 6;
        folds = Math.max(2, Math.min(12, folds));
        var out = [];
        for (var k = 0; k < folds; k++) {
            if (k === 0) { out.push([1, 0, 0, 1, 0, 0]); continue; }
            var angle = Math.PI * 2 * k / folds, cos = Math.cos(angle), sin = Math.sin(angle);
            out.push([cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]);
        }
        return out;
    }
    return [[1, 0, 0, 1, 0, 0]];
}

function transformSymmetryPoint (m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function getSymmetryDrawingCopies (drawing) {
    if (!drawing || !drawing.symmetry) return [drawing];
    var matrices = getSymmetryMatrices(drawing.symmetry);
    if (matrices.length <= 1) return [drawing];
    var copies = [];
    for (var k = 0; k < matrices.length; k++) {
        var m = matrices[k], copy = {};
        for (var key in drawing) {
            if (!Object.prototype.hasOwnProperty.call(drawing, key)) continue;
            if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
            copy[key] = drawing[key];
        }
        copy.symmetry = null;
        if (k === 0) { copies.push(copy); continue; }
        if (drawing.type === "line") {
            var p1 = transformSymmetryPoint(m, drawing.x, drawing.y), p2 = transformSymmetryPoint(m, drawing.x1, drawing.y1);
            copy.x = p1[0]; copy.y = p1[1]; copy.x1 = p2[0]; copy.y1 = p2[1];
        } else if (drawing.type === "shape" && Array.isArray(drawing.points)) {
            copy.points = drawing.points.map(function (point) { return transformSymmetryPoint(m, point[0], point[1]); });
        } else if (drawing.type === "gradient" && drawing.bounds) {
            var g1 = transformSymmetryPoint(m, drawing.x1, drawing.y1), g2 = transformSymmetryPoint(m, drawing.x2, drawing.y2);
            copy.x1 = g1[0]; copy.y1 = g1[1]; copy.x2 = g2[0]; copy.y2 = g2[1];
            var c1 = transformSymmetryPoint(m, drawing.bounds.x, drawing.bounds.y);
            var c2 = transformSymmetryPoint(m, drawing.bounds.x + drawing.bounds.width, drawing.bounds.y + drawing.bounds.height);
            copy.bounds = { x: Math.min(c1[0], c2[0]), y: Math.min(c1[1], c2[1]), width: Math.abs(c2[0] - c1[0]), height: Math.abs(c2[1] - c1[1]) };
        } else if (drawing.type === "text") {
            var tp = transformSymmetryPoint(m, drawing.x, drawing.y); copy.x = tp[0]; copy.y = tp[1];
        } else if (drawing.type === "path" && Array.isArray(drawing.points)) {
            copy.points = drawing.points.map(function (point) {
                var transformed = transformSymmetryPoint(m, point[0], point[1]);
                if (point.length > 2) transformed.push(point[2]);
                return transformed;
            });
        } else {
            continue;
        }
        copies.push(copy);
    }
    return copies;
}

function getShapeBounds (shape, points) {
    if (!Array.isArray(points) || points.length < 2) return null;
    if (shape === "polygon") {
        if (points.length < 3 || points.length > MAX_SHAPE_POINTS) return null;
    } else if (shape === "rectangle" || shape === "ellipse") {
        if (points.length !== 2) return null;
    } else {
        return null;
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var k = 0; k < points.length; k++) {
        var point = points[k];
        if (!Array.isArray(point) || point.length !== 2) return null;
        if (typeof point[0] !== "number" || typeof point[1] !== "number" ||
            !isFinite(point[0]) || !isFinite(point[1])) return null;
        if (Math.abs(point[0]) > 1000000000 || Math.abs(point[1]) > 1000000000) return null;
        minX = Math.min(minX, point[0]);
        minY = Math.min(minY, point[1]);
        maxX = Math.max(maxX, point[0]);
        maxY = Math.max(maxY, point[1]);
    }
    var width = maxX - minX;
    var height = maxY - minY;
    if (!(width > 0) || !(height > 0)) return null;
    if (width > MAX_SHAPE_PIXELS || height > MAX_SHAPE_PIXELS || width * height > MAX_SHAPE_PIXELS) return null;
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
}

function addShapePath (ctx, shape, points) {
    if (shape === "rectangle") {
        var minX = Math.min(points[0][0], points[1][0]);
        var minY = Math.min(points[0][1], points[1][1]);
        var width = Math.abs(points[1][0] - points[0][0]);
        var height = Math.abs(points[1][1] - points[0][1]);
        if (!(width > 0) || !(height > 0)) return false;
        ctx.beginPath();
        ctx.rect(minX, minY, width, height);
        return true;
    }
    if (shape === "ellipse") {
        var eMinX = Math.min(points[0][0], points[1][0]);
        var eMinY = Math.min(points[0][1], points[1][1]);
        var eWidth = Math.abs(points[1][0] - points[0][0]);
        var eHeight = Math.abs(points[1][1] - points[0][1]);
        if (!(eWidth > 0) || !(eHeight > 0)) return false;
        var cx = eMinX + eWidth / 2;
        var cy = eMinY + eHeight / 2;
        var rx = eWidth / 2;
        var ry = eHeight / 2;
        ctx.beginPath();
        if (typeof ctx.ellipse === "function") {
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        } else {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(rx, ry);
            ctx.arc(0, 0, 1, 0, Math.PI * 2);
            ctx.restore();
        }
        return true;
    }
    if (shape === "polygon") {
        if (points.length < 3) return false;
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        for (var k = 1; k < points.length; k++) ctx.lineTo(points[k][0], points[k][1]);
        ctx.closePath();
        return true;
    }
    return false;
}

function normalizeColor (value) {
    try {
        if (typeof value === "string") {
            var match = /^([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(value.trim());
            if (match) {
                // Client tinycolor v1.1 sends toHex8() as AARRGGBB (alpha first),
                // while tinycolor2 1.6 parses bare 8-digit hex as RRGGBBAA.
                return tinycolor({
                    r: parseInt(match[2], 16),
                    g: parseInt(match[3], 16),
                    b: parseInt(match[4], 16),
                    a: parseInt(match[1], 16) / 255
                });
            }
        }
        var color = tinycolor(value);
        if (color && typeof color.isValid === "function" && !color.isValid()) {
            return tinycolor("#000000");
        }
        return color || tinycolor("#000000");
    } catch (e) {
        return tinycolor("#000000");
    }
}

function decodeDrawing (drawing) {
    if (!drawing || typeof drawing !== "object") return drawing;
    drawing.color = normalizeColor(drawing.color);
    return drawing;
}

function hasPressurePoints (path) {
    if (!path || !path.points) return false;
    for (var k = 0; k < path.points.length; k++) {
        var point = path.points[k];
        if (point && point.length > 2 && typeof point[2] === "number" && isFinite(point[2])) return true;
    }
    return false;
}

function getPressurePointWidth (path, point) {
    var size = path && typeof path.size === "number" ? path.size : 1;
    if (!point || point.length <= 2 || typeof point[2] !== "number" || !isFinite(point[2])) return Math.max(1, size);
    var pressure = Math.max(0, Math.min(1, point[2]));
    return Math.max(1, size * (0.1 + 0.9 * pressure));
}

var Canvas = require("canvas");

function hasStampData (stamp) {
    return typeof stamp === "string" && Object.prototype.hasOwnProperty.call(STAMP_IMAGE_DATA, stamp);
}

function loadStampImage (stamp, callback) {
    if (!hasStampData(stamp)) {
        callback(new Error("Unknown stamp"));
        return;
    }
    if (stampImages[stamp]) {
        callback(null, stampImages[stamp]);
        return;
    }
    if (stampImageFailed[stamp]) {
        callback(new Error("Stamp image failed to load"));
        return;
    }
    if (stampImageWaiting[stamp]) {
        stampImageWaiting[stamp].push(callback);
        return;
    }
    stampImageWaiting[stamp] = [callback];
    var base64 = STAMP_IMAGE_DATA[stamp].slice(STAMP_IMAGE_DATA[stamp].indexOf(",") + 1);
    Canvas.loadImage(Buffer.from(base64, "base64")).then(function (image) {
        stampImages[stamp] = image;
        var waiting = stampImageWaiting[stamp] || [];
        delete stampImageWaiting[stamp];
        for (var k = 0; k < waiting.length; k++) waiting[k](null, image);
    }).catch(function (err) {
        stampImageFailed[stamp] = true;
        var waiting = stampImageWaiting[stamp] || [];
        delete stampImageWaiting[stamp];
        for (var k = 0; k < waiting.length; k++) waiting[k](err);
    });
}

function TiledCanvas (canvas, settings) {
    this.canvas = canvas;

    this.leftTopX = 0;
    this.leftTopY = 0;
    this.zoom = 1; // 2 = two times zoomed in

    this.affecting = [[0, 0], [0, 0]];
    this.chunks = {};
    // this.chunks[chunkX][chunkY] is a context or 'empty'

    this.settings = this.normalizeDefaults(settings, this.defaultSettings);
    this.contextQueue = [];
    this.context = this.createContext();
	this.context.antialias = 'gray';
	this.context.patternQuality = "fast";
}

TiledCanvas.prototype.defaultSettings = {
    chunkSize: 1024
};

TiledCanvas.prototype.drawDrawings = function drawDrawings (drawings, callback) {
    callback = callback || function () {};
    if (!Array.isArray(drawings) || drawings.length === 0) {
        callback();
        return;
    }

    var missingStamps = [];
    for (var sd = 0; sd < drawings.length; sd++) {
        var stampDrawing = drawings[sd];
        if (!stampDrawing || stampDrawing.type !== "stamp") continue;
        var stampKey = stampDrawing.stamp;
        if (!hasStampData(stampKey) || stampImages[stampKey] || stampImageFailed[stampKey]) continue;
        if (missingStamps.indexOf(stampKey) === -1) missingStamps.push(stampKey);
    }
    if (missingStamps.length > 0) {
        var self = this;
        var stampsRemaining = missingStamps.length;
        var stampsHandled = false;
        var stampDone = function () {
            if (stampsHandled) return;
            stampsRemaining--;
            if (stampsRemaining <= 0) {
                stampsHandled = true;
                self.drawDrawings(drawings, callback);
            }
        };
        for (var sm = 0; sm < missingStamps.length; sm++) loadStampImage(missingStamps[sm], stampDone);
        return;
    }

    var todo = drawings.length;
    var finished = false;

    function done () {
        if (finished) return;
        finished = true;
        callback();
    }

    function lowerAndCheck () {
        todo--;
        if (todo <= 0) done();
    }

    for (var k = 0; k < drawings.length; k++) {
        this.drawDrawing(decodeDrawing(drawings[k]), lowerAndCheck);
    }

    if (todo == 0) done();
};

TiledCanvas.prototype.drawDrawing = function drawDrawing (decodedDrawing, callback) {
    if (!decodedDrawing || typeof decodedDrawing !== "object") {
        callback();
        return;
    }
    if (decodedDrawing.symmetry) {
        var copies = getSymmetryDrawingCopies(decodedDrawing);
        if (copies.length > 1) {
            var remaining = copies.length, doneCalled = false;
            for (var sc = 0; sc < copies.length; sc++) {
                this.drawDrawing(copies[sc], function () {
                    remaining--;
                    if (remaining <= 0 && !doneCalled) { doneCalled = true; callback(); }
                });
            }
            return;
        }
    }

    var drawType = decodedDrawing.type;
    var drawFunction = typeof drawType === "string" &&
        Object.prototype.hasOwnProperty.call(this.drawFunctions, drawType)
        ? this.drawFunctions[drawType]
        : null;
    if (typeof drawFunction !== "function") {
        callback();
        return;
    }

    this.pendingChunks = null;
    if (["line", "path", "fill", "shape", "gradient", "move", "image", "blend", "spray"].indexOf(drawType) !== -1) {
        var chunks = CanvasChunkBounds.collectDrawingChunks(decodedDrawing, CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING);
        if (!chunks) {
            callback();
            return;
        }
        this.pendingChunks = chunks;
    }

    var callbackCalled = false;
    function finishDrawing () {
        if (callbackCalled) return;
        callbackCalled = true;
        callback();
    }
    try {
        drawFunction.call(this.drawFunctions, this.context, decodedDrawing, this, finishDrawing);
    } catch (err) {
        if (!callbackCalled) {
            callbackCalled = true;
            console.log("[TILED] Drawing failed", drawType, err && err.message ? err.message : err);
            callback();
        }
    }
};

TiledCanvas.prototype.drawFunctions = {
    brush: function (context, drawing, tiledCanvas, callback) {
        if (typeof drawing.x !== "number" ||
            typeof drawing.y !== "number" ||
            typeof drawing.size !== "number") {
            callback();
            return;
        }

        context.save();
        applyClip(context, drawing.clip);
        context.beginPath();
        context.arc(drawing.x, drawing.y, drawing.size, 0, 2 * Math.PI, true);
        context.fillStyle = drawing.color.toRgbString();
        context.fill();
        context.restore();

        if (tiledCanvas) {
            tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
            tiledCanvas.executeNoRedraw(callback);
        }
    },
    block: function (context, drawing, tiledCanvas, callback) {
        if (typeof drawing.x !== "number" ||
            typeof drawing.y !== "number" ||
            typeof drawing.size !== "number") {
            callback();
            return;
        }

        context.save();
        applyClip(context, drawing.clip);
        context.fillStyle = drawing.color.toRgbString();
        context.fillRect(drawing.x, drawing.y, drawing.size, drawing.size);
        context.restore();

        if (tiledCanvas) {
            tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x, drawing.y, drawing.size);
            tiledCanvas.executeNoRedraw(callback);
        }
    },
    line: function (context, drawing, tiledCanvas, callback) {        
        if (typeof drawing.x !== "number" ||
            typeof drawing.y !== "number" ||
            typeof drawing.x1 !== "number" ||
            typeof drawing.y1 !== "number" ||
            typeof drawing.size !== "number") {
            callback();
            return;
        }

        context.save();
        applyClip(context, drawing.clip);
        context.beginPath();

        context.moveTo(drawing.x, drawing.y + FIX_CANVAS_PIXEL_SIZE);
        context.lineTo(drawing.x1, drawing.y1 + FIX_CANVAS_PIXEL_SIZE);
        
        context.strokeStyle = drawing.color.toRgbString();
        context.lineWidth = drawing.size;

        if (drawing.captype == "square") {
            context.lineCap = "square";
        } else if (drawing.captype == "butt") {
            context.lineCap = "butt";
        } else {
            context.lineCap = "round";
        }

        context.stroke();
        context.restore();
        
        if (tiledCanvas) {
            tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x1, drawing.y1, drawing.size);
            tiledCanvas.executeNoRedraw(callback);
        }
    },
    shape: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing || (drawing.shape !== "rectangle" && drawing.shape !== "ellipse" && drawing.shape !== "polygon")) {
            callback();
            return;
        }
        if (drawing.mode !== "fill" && drawing.mode !== "stroke" && drawing.mode !== "both") {
            callback();
            return;
        }
        if (typeof drawing.size !== "number" || !isFinite(drawing.size) || drawing.size <= 0) {
            callback();
            return;
        }
        var bounds = getShapeBounds(drawing.shape, drawing.points);
        if (!bounds) {
            callback();
            return;
        }
        var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color || "#000000");
        var colorString = color.toRgbString();
        var mode = drawing.mode;

        ctx.save();
        applyClip(ctx, drawing.clip);
        if (!addShapePath(ctx, drawing.shape, drawing.points)) {
            ctx.restore();
            callback();
            return;
        }
        if (mode === "fill" || mode === "both") {
            ctx.fillStyle = colorString;
            ctx.fill();
        }
        if (mode === "stroke" || mode === "both") {
            ctx.strokeStyle = colorString;
            ctx.lineWidth = drawing.size;
            ctx.lineJoin = "round";
            if (drawing.captype === "square") ctx.lineCap = "square";
            else if (drawing.captype === "butt") ctx.lineCap = "butt";
            else ctx.lineCap = "round";
            ctx.stroke();
        }
        ctx.restore();

        var pad = (mode === "stroke" || mode === "both") ? drawing.size / 2 : 0;
        tiledCanvas.drawingRegion(bounds.minX - pad, bounds.minY - pad, bounds.maxX + pad, bounds.maxY + pad, 0);
        tiledCanvas.executeNoRedraw(callback);
    },
    path: function (ctx, path, tiledCanvas, callback) {
        if (!path || typeof path.size !== "number" || !isFinite(path.size) || path.size <= 0) {
            callback();
            return;
        }

        if (!Array.isArray(path.points) || path.points.length < 1) {
            callback();
            return;
        }

        // Start on the first point
        if (!Array.isArray(path.points[0]) ||
            typeof path.points[0][0] !== "number" || !isFinite(path.points[0][0]) ||
            typeof path.points[0][1] !== "number" || !isFinite(path.points[0][1])) {
            callback();
            return;
        }

        var minX = path.points[0][0],
            minY = path.points[0][1],
            maxX = path.points[0][0],
            maxY = path.points[0][1];

        if (CustomBrush.normalizePattern(path.brush)) {
            var brushCells = CustomBrush.decodePattern(path.brush);
            var brushPoints = [];
            var brushUsesPressure = hasPressurePoints(path);
            var brushMinX = Infinity, brushMinY = Infinity, brushMaxX = -Infinity, brushMaxY = -Infinity;
            for (var bp = 0; bp < path.points.length; bp++) {
                var brushPoint = path.points[bp];
                if (!brushPoint || typeof brushPoint[0] !== "number" || typeof brushPoint[1] !== "number" ||
                    !isFinite(brushPoint[0]) || !isFinite(brushPoint[1])) continue;
                var brushX = brushPoint[0];
                var brushY = brushPoint[1] + FIX_CANVAS_PIXEL_SIZE;
                brushPoints.push({
                    x: brushX,
                    y: brushY,
                    width: Math.max(1, brushUsesPressure ? getPressurePointWidth(path, brushPoint) : path.size)
                });
                brushMinX = Math.min(brushMinX, brushX);
                brushMinY = Math.min(brushMinY, brushY);
                brushMaxX = Math.max(brushMaxX, brushX);
                brushMaxY = Math.max(brushMaxY, brushY);
            }
            if (!brushPoints.length || !brushCells || !brushCells.length) {
                callback();
                return;
            }
            var brushDabs = CustomBrush.getDabs(brushPoints, brushCells.length);
            ctx.save();
            applyClip(ctx, path.clip);
            if (path.erase) {
                ctx.globalCompositeOperation = "destination-out";
                ctx.fillStyle = "#000000";
            } else {
                ctx.fillStyle = path.color.toRgbString();
            }
            var brushGridSize = CustomBrush.GRID_SIZE;
            for (var bd = 0; bd < brushDabs.length; bd++) {
                var brushDab = brushDabs[bd];
                var brushCellSize = brushDab.width / brushGridSize;
                var brushStartX = brushDab.x - brushDab.width / 2;
                var brushStartY = brushDab.y - brushDab.width / 2;
                for (var bc = 0; bc < brushCells.length; bc++) {
                    ctx.fillRect(
                        brushStartX + brushCells[bc][0] * brushCellSize,
                        brushStartY + brushCells[bc][1] * brushCellSize,
                        brushCellSize,
                        brushCellSize
                    );
                }
            }
            ctx.restore();
            tiledCanvas.drawingRegion(brushMinX, brushMinY, brushMaxX, brushMaxY, path.size);
            tiledCanvas.executeNoRedraw(callback);
            return;
        }

        if (hasPressurePoints(path)) {
            var pressurePoints = [];
            var pressureMinX = Infinity, pressureMinY = Infinity, pressureMaxX = -Infinity, pressureMaxY = -Infinity;
            for (var pk = 0; pk < path.points.length; pk++) {
                var pressurePoint = path.points[pk];
                if (!pressurePoint || typeof pressurePoint[0] !== "number" || typeof pressurePoint[1] !== "number") continue;
                var pressureX = pressurePoint[0];
                var pressureY = pressurePoint[1] + FIX_CANVAS_PIXEL_SIZE;
                pressurePoints.push({
                    x: pressureX,
                    y: pressureY,
                    width: getPressurePointWidth(path, pressurePoint)
                });
                pressureMinX = Math.min(pressureMinX, pressureX);
                pressureMinY = Math.min(pressureMinY, pressureY);
                pressureMaxX = Math.max(pressureMaxX, pressureX);
                pressureMaxY = Math.max(pressureMaxY, pressureY);
            }
            if (!pressurePoints.length) {
                callback();
                return;
            }

            ctx.save();
            applyClip(ctx, path.clip);
            if (path.erase) {
                ctx.globalCompositeOperation = "destination-out";
                ctx.fillStyle = "#000000";
                ctx.strokeStyle = "#000000";
            } else {
                var pressureColor = path.color.toRgbString();
                ctx.fillStyle = pressureColor;
                ctx.strokeStyle = pressureColor;
            }
            ctx.lineCap = "round";
            ctx.lineJoin = "round";

            if (pressurePoints.length === 1) {
                var onlyPoint = pressurePoints[0];
                if (path.captype == "square") {
                    ctx.fillRect(onlyPoint.x - onlyPoint.width / 2, onlyPoint.y - onlyPoint.width / 2, onlyPoint.width, onlyPoint.width);
                } else {
                    ctx.beginPath();
                    ctx.arc(onlyPoint.x, onlyPoint.y, onlyPoint.width / 2, 0, 2 * Math.PI, false);
                    ctx.fill();
                }
            } else {
                var pressureSide1 = [];
                var pressureSide2 = [];
                for (var ppi = 0; ppi < pressurePoints.length; ppi++) {
                    var prevPoint = pressurePoints[ppi - 1] || pressurePoints[ppi];
                    var nextPoint = pressurePoints[ppi + 1] || pressurePoints[ppi];
                    var pdx = nextPoint.x - prevPoint.x;
                    var pdy = nextPoint.y - prevPoint.y;
                    var plen = Math.sqrt(pdx * pdx + pdy * pdy);
                    if (plen < 0.0001) {
                        pdx = 1;
                        pdy = 0;
                        plen = 1;
                    }
                    var pnx = -pdy / plen;
                    var pny = pdx / plen;
                    var phalf = pressurePoints[ppi].width / 2;
                    pressureSide1.push([pressurePoints[ppi].x - pnx * phalf, pressurePoints[ppi].y - pny * phalf]);
                    pressureSide2.push([pressurePoints[ppi].x + pnx * phalf, pressurePoints[ppi].y + pny * phalf]);
                }

                ctx.beginPath();
                ctx.moveTo(pressureSide1[0][0], pressureSide1[0][1]);
                for (var ps1 = 1; ps1 < pressureSide1.length; ps1++) {
                    ctx.lineTo(pressureSide1[ps1][0], pressureSide1[ps1][1]);
                }
                for (var ps2 = pressureSide2.length - 1; ps2 >= 0; ps2--) {
                    ctx.lineTo(pressureSide2[ps2][0], pressureSide2[ps2][1]);
                }
                ctx.closePath();
                for (var ppj = 0; ppj < pressurePoints.length; ppj++) {
                    var pressureRadius = pressurePoints[ppj].width / 2;
                    ctx.moveTo(pressurePoints[ppj].x + pressureRadius, pressurePoints[ppj].y);
                    ctx.arc(pressurePoints[ppj].x, pressurePoints[ppj].y, pressureRadius, 0, 2 * Math.PI, false);
                }
                ctx.fill();
            }
            ctx.restore();

            tiledCanvas.drawingRegion(pressureMinX, pressureMinY, pressureMaxX, pressureMaxY, path.size);
            tiledCanvas.executeNoRedraw(callback);
            return;
        }

        if (path.points.length === 1) {
            var pointX = path.points[0][0],
                pointY = path.points[0][1] + FIX_CANVAS_PIXEL_SIZE;
            ctx.save();
            applyClip(ctx, path.clip);
            if (path.erase) {
                ctx.globalCompositeOperation = "destination-out";
                ctx.fillStyle = "#000000";
            } else {
                ctx.fillStyle = path.color.toRgbString();
            }
            if (path.captype == "square") {
                ctx.fillRect(pointX - path.size / 2, pointY - path.size / 2, path.size, path.size);
            } else {
                ctx.beginPath();
                ctx.arc(pointX, pointY, path.size / 2, 0, 2 * Math.PI, false);
                ctx.fill();
            }
            ctx.restore();
            tiledCanvas.drawingRegion(path.points[0][0], path.points[0][1], path.points[0][0], path.points[0][1], path.size);
            tiledCanvas.executeNoRedraw(callback);
            return;
        }

        ctx.save();
        applyClip(ctx, path.clip);
        ctx.beginPath();
        ctx.moveTo(path.points[0][0], path.points[0][1] + FIX_CANVAS_PIXEL_SIZE);

        // Connect a line between all points
        for (var pointId = 1; pointId < path.points.length; pointId++) {
            var point = path.points[pointId];
            if (!Array.isArray(point) ||
                typeof point[0] !== "number" || !isFinite(point[0]) ||
                typeof point[1] !== "number" || !isFinite(point[1]))
                continue;

            ctx.lineTo(point[0], point[1] + FIX_CANVAS_PIXEL_SIZE);

            minX = Math.min(point[0], minX);
            minY = Math.min(point[1], minY);
            maxX = Math.max(point[0], maxX);
            maxY = Math.max(point[1], maxY);
        }

        if (path.erase) {
            ctx.globalCompositeOperation = "destination-out";
            ctx.strokeStyle = "#000000";
        } else {
            ctx.strokeStyle = path.color.toRgbString();
        }
        ctx.lineWidth = path.size;

        ctx.lineJoin = "round";
        //apply cap type
        if (path.captype == "square") {
            ctx.lineCap= "square";
        } else if (path.captype == "butt"){
            ctx.lineCap= "butt";
        } else {
            ctx.lineCap = "round";
        }

        ctx.stroke();
        ctx.restore();
        tiledCanvas.drawingRegion(minX, minY, maxX, maxY, path.size);
        tiledCanvas.executeNoRedraw(callback);
    },
    text: function (ctx, drawing, tiledCanvas, callback) {
        if (typeof drawing.size !== "number" ||
            typeof drawing.x !== "number" ||
            typeof drawing.y !== "number") {
            callback();
            return;
        }
        var rotation = normalizeTextRotation(drawing.rotation);
        var font = buildTextFont(drawing.size, drawing.fontFamily, drawing.bold, drawing.italic);
        var text = typeof drawing.text === "string" ? drawing.text : "";
        ctx.save();
        applyClip(ctx, drawing.clip);
        ctx.font = font;
        ctx.fillStyle = drawing.color.toRgbString();
        if (rotation) {
            ctx.translate(drawing.x, drawing.y);
            ctx.rotate(rotation * Math.PI / 180);
            ctx.fillText(text, 0, 0);
        } else {
            ctx.fillText(text, drawing.x, drawing.y);
        }
        ctx.restore();

        var canvas = Canvas.createCanvas();
        var hiddenContext = canvas.getContext('2d');
        hiddenContext.font = font;
        var textWidth = hiddenContext.measureText(text).width;

        if (rotation) {
            var angle = rotation * Math.PI / 180;
            var cos = Math.cos(angle);
            var sin = Math.sin(angle);
            var corners = [
                [0, -drawing.size],
                [textWidth, -drawing.size],
                [textWidth, drawing.size * 0.4],
                [0, drawing.size * 0.4]
            ];
            var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (var k = 0; k < corners.length; k++) {
                var cornerX = drawing.x + corners[k][0] * cos - corners[k][1] * sin;
                var cornerY = drawing.y + corners[k][0] * sin + corners[k][1] * cos;
                minX = Math.min(minX, cornerX);
                minY = Math.min(minY, cornerY);
                maxX = Math.max(maxX, cornerX);
                maxY = Math.max(maxY, cornerY);
            }
            tiledCanvas.drawingRegion(minX, minY, maxX, maxY, drawing.size);
        } else {
            tiledCanvas.drawingRegion(drawing.x, drawing.y - drawing.size, drawing.x + textWidth, drawing.y, drawing.size);
        }
        tiledCanvas.executeNoRedraw(callback);
    },
    gradient: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing || (drawing.gradient !== "linear" && drawing.gradient !== "radial")) {
            callback();
            return;
        }
        var bounds = drawing.bounds;
        if (!bounds || typeof bounds !== "object" || Array.isArray(bounds) ||
            typeof bounds.x !== "number" || typeof bounds.y !== "number" ||
            typeof bounds.width !== "number" || typeof bounds.height !== "number" ||
            !isFinite(bounds.x) || !isFinite(bounds.y) || !isFinite(bounds.width) || !isFinite(bounds.height) ||
            bounds.width <= 0 || bounds.height <= 0 ||
            Math.abs(bounds.x) > 1000000000 || Math.abs(bounds.y) > 1000000000 ||
            bounds.width > MAX_SHAPE_PIXELS || bounds.height > MAX_SHAPE_PIXELS ||
            bounds.width * bounds.height > MAX_SHAPE_PIXELS) {
            callback();
            return;
        }
        if (typeof drawing.x1 !== "number" || typeof drawing.y1 !== "number" ||
            typeof drawing.x2 !== "number" || typeof drawing.y2 !== "number" ||
            !isFinite(drawing.x1) || !isFinite(drawing.y1) || !isFinite(drawing.x2) || !isFinite(drawing.y2)) {
            callback();
            return;
        }
        if (!Array.isArray(drawing.stops) || drawing.stops.length < 2 || drawing.stops.length > 8) {
            callback();
            return;
        }
        var gradient;
        if (drawing.gradient === "radial") {
            var radius = Math.sqrt((drawing.x2 - drawing.x1) * (drawing.x2 - drawing.x1) +
                (drawing.y2 - drawing.y1) * (drawing.y2 - drawing.y1));
            if (!(radius > 0) || typeof ctx.createRadialGradient !== "function") {
                callback();
                return;
            }
            gradient = ctx.createRadialGradient(drawing.x1, drawing.y1, 0, drawing.x1, drawing.y1, radius);
        } else {
            if ((drawing.x1 === drawing.x2 && drawing.y1 === drawing.y2) || typeof ctx.createLinearGradient !== "function") {
                callback();
                return;
            }
            gradient = ctx.createLinearGradient(drawing.x1, drawing.y1, drawing.x2, drawing.y2);
        }
        var addedStops = 0;
        for (var k = 0; k < drawing.stops.length; k++) {
            var stop = drawing.stops[k];
            if (!Array.isArray(stop) || stop.length < 2) continue;
            var offset = Number(stop[0]);
            if (!isFinite(offset)) continue;
            offset = Math.max(0, Math.min(1, offset));
            var color = normalizeColor(stop[1]);
            gradient.addColorStop(offset, color.toRgbString());
            addedStops++;
        }
        if (addedStops < 2) {
            callback();
            return;
        }
        ctx.save();
        applyClip(ctx, drawing.clip);
        ctx.fillStyle = gradient;
        ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
        ctx.restore();
        tiledCanvas.drawingRegion(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height, 0);
        tiledCanvas.executeNoRedraw(callback);
    },
    fill: function (ctx, drawing, tiledCanvas, callback) {
        var rects = drawing && drawing.rects;
        if (!Array.isArray(rects) || rects.length === 0 || rects.length > MAX_FILL_RECTS) {
            callback();
            return;
        }

        var pixelCount = 0;
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (var k = 0; k < rects.length; k++) {
            var rect = rects[k];
            if (!Array.isArray(rect) || rect.length !== 4) {
                callback();
                return;
            }
            var x = rect[0], y = rect[1], width = rect[2], height = rect[3];
            if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") {
                callback();
                return;
            }
            if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height)) {
                callback();
                return;
            }
            if (Math.floor(x) !== x || Math.floor(y) !== y || Math.floor(width) !== width || Math.floor(height) !== height) {
                callback();
                return;
            }
            if (width <= 0 || height <= 0 || width > MAX_FILL_PIXELS || height > MAX_FILL_PIXELS) {
                callback();
                return;
            }
            if (Math.abs(x) > 1000000000 || Math.abs(y) > 1000000000) {
                callback();
                return;
            }
            var area = width * height;
            if (area > MAX_FILL_PIXELS - pixelCount) {
                callback();
                return;
            }
            pixelCount += area;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x + width - 1);
            maxY = Math.max(maxY, y + height - 1);
        }

        ctx.save();
        applyClip(ctx, drawing.clip);
        if (drawing.behind) ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = drawing.color.toRgbString();
        for (var j = 0; j < rects.length; j++) {
            var fillRect = rects[j];
            ctx.fillRect(fillRect[0], fillRect[1], fillRect[2], fillRect[3]);
        }
        ctx.restore();

        tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
        tiledCanvas.executeNoRedraw(callback);
    },
    move: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing || (drawing.mode !== "move" && drawing.mode !== "copy") ||
            typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
            typeof drawing.width !== "number" || typeof drawing.height !== "number") {
            callback();
            return;
        }
        var moveImage = drawing._image;
        if (drawing.width <= 0 || drawing.height <= 0 ||
            drawing.width > MAX_MOVE_PIXELS || drawing.height > MAX_MOVE_PIXELS ||
            drawing.width * drawing.height > MAX_MOVE_PIXELS || !moveImage) {
            callback();
            return;
        }
        if (drawing.mode === "move") {
            if (typeof drawing.cutX !== "number" || typeof drawing.cutY !== "number" ||
                typeof drawing.cutWidth !== "number" || typeof drawing.cutHeight !== "number" ||
                drawing.cutWidth <= 0 || drawing.cutHeight <= 0 ||
                drawing.cutWidth > MAX_MOVE_PIXELS || drawing.cutHeight > MAX_MOVE_PIXELS ||
                drawing.cutWidth * drawing.cutHeight > MAX_MOVE_PIXELS) {
                callback();
                return;
            }
        }

        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        ctx.save();
        applyClip(ctx, drawing.clip);
        if (drawing.mode === "move") {
            ctx.globalCompositeOperation = "destination-out";
            ctx.fillStyle = "#000000";
            ctx.fillRect(drawing.cutX, drawing.cutY, drawing.cutWidth, drawing.cutHeight);
            minX = Math.min(minX, drawing.cutX);
            minY = Math.min(minY, drawing.cutY);
            maxX = Math.max(maxX, drawing.cutX + drawing.cutWidth - 1);
            maxY = Math.max(maxY, drawing.cutY + drawing.cutHeight - 1);
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(moveImage, drawing.x, drawing.y, drawing.width, drawing.height);
        drawing._image = null;
        minX = Math.min(minX, drawing.x);
        minY = Math.min(minY, drawing.y);
        maxX = Math.max(maxX, drawing.x + drawing.width - 1);
        maxY = Math.max(maxY, drawing.y + drawing.height - 1);
        ctx.restore();

        tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
        tiledCanvas.executeNoRedraw(callback);
    },
    image: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing ||
            typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
            typeof drawing.width !== "number" || typeof drawing.height !== "number") {
            callback();
            return;
        }
        var placedImage = drawing._image;
        if (drawing.width <= 0 || drawing.height <= 0 ||
            drawing.width * drawing.height > MAX_MOVE_PIXELS || !placedImage) {
            callback();
            return;
        }

        ctx.save();
        applyClip(ctx, drawing.clip);
        ctx.drawImage(placedImage, drawing.x, drawing.y, drawing.width, drawing.height);
        drawing._image = null;
        ctx.restore();

        tiledCanvas.drawingRegion(drawing.x, drawing.y, drawing.x + drawing.width - 1, drawing.y + drawing.height - 1, 0);
        tiledCanvas.executeNoRedraw(callback);
    },
    blend: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing || !Array.isArray(drawing.dabs) || !drawing.dabs.length) {
            callback();
            return;
        }
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        var drew = false;
        ctx.save();
        applyClip(ctx, drawing.clip);
        for (var k = 0; k < drawing.dabs.length; k++) {
            var dab = drawing.dabs[k];
            if (!Array.isArray(dab) || dab.length < 4) continue;
            var x = Number(dab[0]), y = Number(dab[1]), radius = Number(dab[2]);
            if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || radius <= 0) continue;
            var alpha = dab.length > 4 ? Number(dab[4]) : 1;
            drawBlendDabOnContext(ctx, x, y, radius, dab[3], alpha);
            minX = Math.min(minX, x - radius);
            minY = Math.min(minY, y - radius);
            maxX = Math.max(maxX, x + radius);
            maxY = Math.max(maxY, y + radius);
            drew = true;
        }
        ctx.restore();
        if (drew) {
            tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
            tiledCanvas.executeNoRedraw(callback);
        } else {
            callback();
        }
    },
    spray: function (ctx, drawing, tiledCanvas, callback) {
        if (!drawing || !Array.isArray(drawing.dabs) || !drawing.dabs.length) {
            callback();
            return;
        }
        var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color : tinycolor(drawing.color || "#000000");
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        var drew = false;
        ctx.save();
        applyClip(ctx, drawing.clip);
        ctx.fillStyle = color.toRgbString();
        for (var k = 0; k < drawing.dabs.length; k++) {
            var dab = drawing.dabs[k];
            if (!Array.isArray(dab) || dab.length < 3) continue;
            var x = Number(dab[0]), y = Number(dab[1]), radius = Number(dab[2]);
            if (!isFinite(x) || !isFinite(y) || !isFinite(radius) || radius <= 0) continue;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            ctx.fill();
            minX = Math.min(minX, x - radius);
            minY = Math.min(minY, y - radius);
            maxX = Math.max(maxX, x + radius);
            maxY = Math.max(maxY, y + radius);
            drew = true;
        }
        ctx.restore();
        if (drew) {
            tiledCanvas.drawingRegion(minX, minY, maxX, maxY, 0);
            tiledCanvas.executeNoRedraw(callback);
        } else {
            callback();
        }
    },
    stamp: function (ctx, drawing, tiledCanvas, callback) {
        var stampId = drawing && drawing.stamp;
        var glyph = typeof stampId === "string" && Object.prototype.hasOwnProperty.call(STAMP_GLYPHS, stampId)
            ? STAMP_GLYPHS[stampId]
            : null;
        if (!glyph || typeof drawing.x !== "number" || typeof drawing.y !== "number" ||
            typeof drawing.size !== "number") {
            callback();
            return;
        }
        var fontSize = Math.max(8, Number(drawing.size) * 4 || 20);
        var color = drawing.color && typeof drawing.color.toRgbString === "function" ? drawing.color.toRgbString() : (drawing.color || "#000000");
        var image = typeof stampId === "string" ? stampImages[stampId] : null;
        ctx.save();
        applyClip(ctx, drawing.clip);
        if (image) {
            ctx.drawImage(image, drawing.x - fontSize / 2, drawing.y - fontSize / 2, fontSize, fontSize);
        } else {
            ctx.font = fontSize + 'px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = color;
            ctx.fillText(glyph, drawing.x, drawing.y);
        }
        ctx.restore();
        var radius = fontSize * 0.6;
        tiledCanvas.drawingRegion(drawing.x - radius, drawing.y - radius, drawing.x + radius, drawing.y + radius, 0);
        tiledCanvas.executeNoRedraw(callback);
    }
};

TiledCanvas.prototype.cloneObject = function (obj) {
	var clone = {};
	for (var k in obj) {
		if (typeof obj[k] === "object" && !(obj[k] instanceof Array)) {
			clone[k] = this.cloneObject(obj[k]);
		} else {
			clone[k] = obj[k]
		}
	}
	return clone;
};

TiledCanvas.prototype.normalizeDefaults = function normalizeDefaults (target, defaults) {
	target = target || {};
	var normalized = this.cloneObject(target);
	for (var k in defaults) {
		if (typeof defaults[k] === "object" && !(defaults[k] instanceof Array)) {
			normalized[k] = this.normalizeDefaults(target[k] || {}, defaults[k]);
		} else {
			normalized[k] = target[k] || defaults[k];
		}
	}
	return normalized;
};


TiledCanvas.prototype.redraw = function redraw (noclear) {
    if (!noclear) this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);

    var startChunkX = Math.floor(this.leftTopX / this.settings.chunkSize),
        endChunkX   = Math.ceil((this.leftTopX + this.canvas.width / this.zoom) / this.settings.chunkSize),
        startChunkY = Math.floor(this.leftTopY / this.settings.chunkSize),
        endChunkY   = Math.ceil((this.leftTopY + this.canvas.height / this.zoom) / this.settings.chunkSize);
    
    for (var chunkX = startChunkX; chunkX < endChunkX; chunkX++) {
        for (var chunkY = startChunkY; chunkY < endChunkY; chunkY++) {
            this.drawChunk(chunkX, chunkY);
        }
    }
};

TiledCanvas.prototype.drawChunk = function drawChunk (chunkX, chunkY) {
    if (this.chunks[chunkX] && this.chunks[chunkX][chunkY] && this.chunks[chunkX][chunkY] !== "empty") {
        this.ctx.drawImage(this.chunks[chunkX][chunkY].canvas, ((chunkX * this.settings.chunkSize) - this.leftTopX) * this.zoom, ((chunkY * this.settings.chunkSize) - this.leftTopY) * this.zoom, this.settings.chunkSize * this.zoom, this.settings.chunkSize * this.zoom);
    } else if(typeof this.requestUserChunk == "function" && (!this.chunks[chunkX] || this.chunks[chunkX][chunkY] !== "empty")) {
        this.requestChunk(chunkX, chunkY);
    }
};

TiledCanvas.prototype.goto = function goto (x, y) {
    this.leftTopX = x;
    this.leftTopY = y;
    this.redraw();
};

TiledCanvas.prototype.relativeZoom = function relativeZoom (zoom) {
    this.zoom *= zoom;
    this.redraw();
};

TiledCanvas.prototype.absoluteZoom = function absoluteZoom (zoom) {
    this.zoom = zoom;
    this.redraw();
};

TiledCanvas.prototype.execute = function execute (callback) {
    this.executeNoRedraw(callback);
    this.redraw();
};

TiledCanvas.prototype.executeNoRedraw = function executeNoRedraw (callback) {
    var todo = 0;
    callback = callback || function () {};
    var finished = false;

    function done () {
        if (finished) return;
        finished = true;
        callback();
    }

    function lowerAndCheck () {
        todo--;
        if (todo <= 0) done();
    }

    var cells = [];
    var pendingChunks = this.pendingChunks || null;
    this.pendingChunks = null;
    if (pendingChunks) {
        pendingChunks.forEach(function (key) {
            var comma = key.indexOf(",");
            cells.push([Number(key.slice(0, comma)), Number(key.slice(comma + 1))]);
        });
    } else {
        var startX = this.affecting[0][0];
        var endX = this.affecting[1][0];
        var startY = this.affecting[0][1];
        var endY = this.affecting[1][1];
        var countX = endX - startX;
        var countY = endY - startY;
        if (!isFinite(countX) || !isFinite(countY) || countX < 0 || countY < 0 ||
            countX * countY > CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING) {
            this.contextQueue = [];
            done();
            return;
        }
        for (var chunkX = startX; chunkX < endX; chunkX++) {
            for (var chunkY = startY; chunkY < endY; chunkY++) {
                cells.push([chunkX, chunkY]);
            }
        }
    }

    todo = cells.length;
    if (todo === 0) {
        this.contextQueue = [];
        done();
        return;
    }
    if (!this.executedChunks) this.executedChunks = {};
    var executedCount = 0;
    for (var executedKey in this.executedChunks) {
        if (this.executedChunks[executedKey]) executedCount++;
    }
    for (var k = 0; k < cells.length; k++) {
        var cellKey = cells[k][0] + "," + cells[k][1];
        if (!this.executedChunks[cellKey]) {
            if (executedCount >= CanvasChunkBounds.MAX_CHUNKS_PER_RENDER_BATCH) {
                lowerAndCheck();
                continue;
            }
            this.executedChunks[cellKey] = true;
            executedCount++;
        }
        this.executeChunk(cells[k][0], cells[k][1], this.contextQueue, lowerAndCheck);
    }
    this.contextQueue = [];
};

TiledCanvas.MAX_CHUNKS_PER_DRAWING = CanvasChunkBounds.MAX_CHUNKS_PER_DRAWING;

TiledCanvas.prototype.clearAll = function clearAll () {
    this.contextQueue = [];
    this.executedChunks = {};
    for (var chunkX in this.chunks) {
        this.clearChunkRow(chunkX);
    }
};

TiledCanvas.prototype.clearChunkRow = function clearChunkRow (chunkX) {
    for (var chunkY in this.chunks[chunkX]) {
        this.clearChunk(chunkX, chunkY);
    }
};

TiledCanvas.prototype.clearChunk = function clearChunk (chunkX, chunkY) {
    if (this.chunks[chunkX][chunkY] == "empty") return;
	this.chunks[chunkX][chunkY].clearRect(chunkX * this.settings.chunkSize, chunkY * this.settings.chunkSize, this.chunks[chunkX][chunkY].canvas.width, this.chunks[chunkX][chunkY].canvas.height);
};

TiledCanvas.prototype.requestChunk = function requestChunk (chunkX, chunkY, callback) {
    // Request a chunk and redraw once we got it
    if (typeof this.requestUserChunk !== "function") return;
    this.requestChunkCallbackList = this.requestChunkCallbackList || {};

    if (this.requestChunkCallbackList[chunkX] && this.requestChunkCallbackList[chunkX][chunkY]) {
        if (!callback) return;
        // This chunk has already been requested, add to the callback list
        this.requestChunkCallbackList[chunkX][chunkY].push(callback);
    } else {
        this.requestChunkCallbackList[chunkX] = this.requestChunkCallbackList[chunkX] || {};

        var queue = [];
        if (callback) queue.push(callback);
        this.requestChunkCallbackList[chunkX][chunkY] = queue;

        this.requestUserChunk(chunkX, chunkY, function (image) {
            // For responsiveness make sure the callback doesnt happen in the same event frame
            setTimeout(this.setUserChunk.bind(this, chunkX, chunkY, image));
        }.bind(this));
    }
};

TiledCanvas.prototype.setUserChunk = function setUserChunk (chunkX, chunkY, image) {
    // Don't set the user chunk twice
    if (this.chunks[chunkX] && this.chunks[chunkX][chunkY]) return;

    this.chunks[chunkX] = this.chunks[chunkX] || {};

    var callbackList = (this.requestChunkCallbackList && this.requestChunkCallbackList[chunkX] && this.requestChunkCallbackList[chunkX][chunkY]) || [];

    // If the image is falsy this chunk is transparent. For performance reasons
    // empty chunks should not allocate memory.
    if (!image) {
        this.chunks[chunkX][chunkY] = "empty";
    } else {
        // Draw the chunk
        this.chunks[chunkX][chunkY] = this.newCtx(this.settings.chunkSize, this.settings.chunkSize, -chunkX * this.settings.chunkSize, -chunkY * this.settings.chunkSize);
        try {
            this.chunks[chunkX][chunkY].drawImage(image, chunkX * this.settings.chunkSize, chunkY * this.settings.chunkSize);
        } catch (e) {
            console.log(chunkX, chunkY, "Failed to draw.");
        }
    }

    // Run all callbacks
    for (var k = 0; k < callbackList.length; k++) {
        callbackList[k]();
    }

    if (this.requestChunkCallbackList && this.requestChunkCallbackList[chunkX]) {
        delete this.requestChunkCallbackList[chunkX][chunkY];
    }
};

TiledCanvas.prototype.copyArray = function copyArray (arr) {
    var temp = [];
    for (var k = 0; k < arr.length; k++) {
        temp[k] = arr[k];
    }
    return temp;
};

TiledCanvas.prototype.executeChunk = function executeChunk (chunkX, chunkY, queue, callback) {
    callback = callback || function () {};
    queue = queue || this.contextQueue;

    // Executes the current queue on a chunk
    // If queue is set execute that queue instead
    this.chunks[chunkX] = this.chunks[chunkX] || {};
 
    if (!this.chunks[chunkX][chunkY] || this.chunks[chunkX][chunkY] == "empty") {
        // This chunk has never been painted to before
        // We first have to ask what this chunk looks like
        // Remember the Queue untill we got the chunk
        // if we already remembered a queue then add this queue to it
        // Only do this when we actually want to use userdefined chunks
        if (typeof this.requestUserChunk == "function" && this.chunks[chunkX][chunkY] !== "empty") {
            this.requestChunk(chunkX, chunkY, function (queue) {
                this.executeChunk(chunkX, chunkY, queue, callback);
            }.bind(this, this.copyArray(queue)));
            return;
        } else {
            this.chunks[chunkX][chunkY] =  this.newCtx(this.settings.chunkSize, this.settings.chunkSize, -chunkX * this.settings.chunkSize, -chunkY * this.settings.chunkSize);
        }
    }

    var ctx = this.chunks[chunkX][chunkY];

    for (var queuekey = 0; queuekey < queue.length; queuekey++) {
        if (typeof ctx[queue[queuekey][0]] === 'function') {
            this.executeQueueOnChunk(ctx, queue[queuekey]);
        } else {
            ctx[queue[queuekey][0]] = queue[queuekey][1];
        }
    }

    callback();
};

TiledCanvas.prototype.executeQueueOnChunk = function executeQueueOnChunk (ctx, args) {
    ctx[args[0]].apply(ctx, Array.prototype.slice.call(args, 1));
};

TiledCanvas.prototype.drawingRegion = function (startX, startY, endX, endY, border) {
    border = border || 0;
    this.affecting[0][0] = Math.floor((Math.min(startX, endX) - border) / this.settings.chunkSize);
    this.affecting[0][1] = Math.floor((Math.min(startY, endY) - border) / this.settings.chunkSize);
    this.affecting[1][0] = Math.ceil((Math.max(endX, startX) + border) / this.settings.chunkSize);
    this.affecting[1][1] = Math.ceil((Math.max(endY, startY) + border) / this.settings.chunkSize);
};

TiledCanvas.prototype.newCtx = function newCtx (width, height, translateX, translateY) {
    var canvas = Canvas.createCanvas(width, height);
    var ctx = canvas.getContext('2d');
    ctx.translate(translateX, translateY);
    return ctx;
};

TiledCanvas.prototype.createContext = function createContext () {
    var context = {};
    var canvas = Canvas.createCanvas();
    var ctx = canvas.getContext('2d');
    var wantedKeys = {};
    var key;

    // In newer node-canvas releases context methods live on the prototype
    // and are not enumerable, so collect both enumerable keys and prototype
    // method/property names.
    for (key in ctx) wantedKeys[key] = true;
    var proto = Object.getPrototypeOf(ctx);
    while (proto && proto !== Object.prototype) {
        var names = Object.getOwnPropertyNames(proto);
        for (var n = 0; n < names.length; n++) wantedKeys[names[n]] = true;
        proto = Object.getPrototypeOf(proto);
    }

    for (key in wantedKeys) {
        if (key === "constructor") continue;
        var valueType;
        try {
            valueType = typeof ctx[key];
        } catch (e) {
            continue;
        }
        if (valueType === 'function') {
            context[key] = function (func) {
                this.contextQueue.push(arguments);
            }.bind(this, key);
        } else if (valueType !== 'object') {
            context.__defineGetter__(key, function (key) {
                var ctx = this.newCtx(1, 1, 0, 0);
                for (var queuekey = 0; queuekey < this.contextQueue.length; queuekey++) {
                    var args = this.contextQueue[queuekey];
                    if (typeof ctx[args[0]] === 'function') {
                        ctx[args[0]].apply(ctx, Array.prototype.slice.call(args, 1));
                    } else {
                        ctx[args[0]] = args[1];
                    }
                }
                return ctx[key];
            }.bind(this, key));

            context.__defineSetter__(key, function (key, value) {
                this.contextQueue.push(arguments);
            }.bind(this, key));
        }
    }
    return context;
};

// This function can be used to save the chunks
// 
// saveFunction will be called for every chunk with (canvas, x, y, callback)
// you have to call the callback after the chunk is saved
// 
// callback will be called after all chunks have been saved
TiledCanvas.prototype.save = function save (saveFunction, callback) {
    callback = callback || function () {};
    var items = [];
    var finished = false;
    var active = 0;
    var nextIndex = 0;
    var scheduling = false;
    var maxConcurrent = TiledCanvas.MAX_CONCURRENT_CHUNK_SAVES || 4;

    function done () {
        if (finished) return;
        finished = true;
        callback();
    }

    function hasChunk (chunk) {
        return chunk && chunk != "empty" && chunk.canvas && typeof chunk.canvas.toBuffer === "function";
    }

    for (var x in this.chunks) {
        for (var y in this.chunks[x]) {
            var chunk = this.chunks[x][y];
            if (!hasChunk(chunk)) continue;
            items.push({ x: x, y: y, chunk: chunk });
        }
    }

    if (items.length === 0) {
        done();
        return;
    }

    var todo = items.length;
    function schedule () {
        if (scheduling || finished) return;
        scheduling = true;
        while (!finished && active < maxConcurrent && nextIndex < items.length) {
            var item = items[nextIndex++];
            active++;
            item.chunk.canvas.toBuffer(function (x, y, err, data) {
                if (finished) return;
                var saveCompleted = false;
                saveFunction(err, data, x, y, function () {
                    if (saveCompleted) return;
                    saveCompleted = true;
                    active--;
                    todo--;
                    if (todo <= 0) {
                        done();
                        return;
                    }
                    schedule();
                });
            }.bind(null, item.x, item.y));
        }
        scheduling = false;
    }

    schedule();
};

// Keep native encode/write bursts bounded. Node-canvas benchmarks showed no
// material RSS difference from lowering this further, so 4 remains the
// practical concurrency limit while layers are saved sequentially (2 at once).
TiledCanvas.MAX_CONCURRENT_CHUNK_SAVES = 4;

module.exports = TiledCanvas;
