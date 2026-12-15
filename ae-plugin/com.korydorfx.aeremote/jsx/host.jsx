// AE Remote — Doc GFX core for the phone.
// The helper code below is copied unchanged from Doc GFX Builder v1.7 (lines 19-467),
// so comps built from the phone match comps built from the panel.
// Only the remote entry points at the bottom are new.
(function () {
    var SCRIPT_NAME = "Doc GFX Builder";
    var CONFIG_FILE = new File(Folder("~").fsName + "/.docgfx_webscroll.json");
    var ARTICLE_RE = /^replace article here/i;
    var LOGO_RE = /^replace logo here/i;

    var state = { manifest: null, folder: null };

    // ------------------------------------------------------------ helpers
    function readText(f) { f.encoding = "UTF-8"; if (!f.open("r")) return null; var t = f.read(); f.close(); return t; }
    function parseJSON(t) { return eval("(" + t + ")"); }   // our own manifest / config files only
    function trim(s) { return String(s).replace(/^\s+|\s+$/g, ""); }
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function q(s) { return "\"" + String(s).replace(/(["\\$`])/g, "\\$1") + "\""; }
    function domainOf(u) { var m = String(u || "").match(/^https?:\/\/(?:www\.)?([^\/?#]+)/i); return m ? m[1] : ""; }

    function loadConfig() {
        if (!CONFIG_FILE.exists) return null;
        try { return parseJSON(readText(CONFIG_FILE)); } catch (e) { return null; }
    }

    function findComp(name) {
        var hit = null;
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && trim(it.name) === trim(name)) {
                if (findPrecompLayers(it, ARTICLE_RE).length) return it;
                if (!hit) hit = it;
            }
        }
        return hit;
    }

    function getFolder(name, parent) {
        parent = parent || app.project.rootFolder;
        for (var i = 1; i <= parent.numItems; i++) {
            var it = parent.item(i);
            if (it instanceof FolderItem && it.name === name) return it;
        }
        return parent.items.addFolder(name);
    }

    // Layers in comp whose source is a precomp named "Replace … here…" (or the layer itself is named so).
    function findPrecompLayers(comp, re) {
        var out = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            if (L.source && (L.source instanceof CompItem) && (re.test(trim(L.source.name)) || re.test(trim(L.name)))) out.push(L);
        }
        return out;
    }

    // The image layer inside the precomp to swap.
    function findImageLayer(comp, re) {
        var first = null;
        for (var i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            if (!(L.source instanceof FootageItem)) continue;
            if (L.source.mainSource instanceof SolidSource) continue;
            if (re.test(trim(L.name))) return L;
            if (!first) first = L;
        }
        return first;
    }

    function v0(prop) { return prop.numKeys ? prop.valueAtTime(0, false) : prop.value; }

    // Sets a property's value; if it is keyframed, shifts every key by the same offset (keeps the animation).
    function setOrShift(prop, newVal) {
        if (prop.numKeys === 0) { prop.setValue(newVal); return; }
        var old = prop.valueAtTime(0, false), k, i, v, d = [];
        for (i = 0; i < newVal.length; i++) d.push(newVal[i] - old[i]);
        for (k = 1; k <= prop.numKeys; k++) {
            v = prop.keyValue(k);
            for (i = 0; i < d.length; i++) v[i] += d[i];
            prop.setValueAtKey(k, v);
        }
    }
    function shift1D(prop, newVal) {
        if (prop.numKeys === 0) { prop.setValue(newVal); return; }
        var d = newVal - prop.valueAtTime(0, false);
        for (var k = 1; k <= prop.numKeys; k++) prop.setValueAtKey(k, prop.keyValue(k) + d);
    }
    function scaleBy(prop, newVal) {           // scale: multiply keys by the same ratio
        if (prop.numKeys === 0) { prop.setValue(newVal); return; }
        var old = prop.valueAtTime(0, false), r = newVal[0] / (old[0] || 100), k, v;
        for (k = 1; k <= prop.numKeys; k++) { v = prop.keyValue(k); v[0] *= r; v[1] *= r; prop.setValueAtKey(k, v); }
    }

    // Box the old image occupied inside its precomp (at time 0).
    function boxOf(L) {
        var tr = L.property("ADBE Transform Group");
        var p = v0(tr.property("ADBE Position")), a = v0(tr.property("ADBE Anchor Point")), s = v0(tr.property("ADBE Scale"));
        var w = L.source.width * Math.abs(s[0]) / 100, h = L.source.height * Math.abs(s[1]) / 100;
        return { left: p[0] - a[0] * s[0] / 100, top: p[1] - a[1] * s[1] / 100, w: w, h: h, z: p.length > 2 ? p[2] : null };
    }

    // mode "width": same width, top-aligned (article).  mode "contain": fit inside, centred (logo).
    function swapAndFit(L, footage, mode) {
        var box = boxOf(L);
        L.replaceSource(footage, false);
        var tr = L.property("ADBE Transform Group");
        var P = tr.property("ADBE Position"), A = tr.property("ADBE Anchor Point"), S = tr.property("ADBE Scale");
        var nw = footage.width, nh = footage.height, k, anchor, pos;
        if (mode === "width") {
            k = box.w / nw * 100;
            anchor = [nw / 2, 0];
        } else {
            k = Math.min(box.w / nw, box.h / nh) * 100;
            anchor = [nw / 2, nh / 2];
        }
        if (A.numKeys === 0) A.setValue(A.value.length > 2 ? [anchor[0], anchor[1], 0] : anchor);
        else { var a0 = v0(A); anchor = [a0[0], a0[1]]; }
        var s0 = v0(S);
        scaleBy(S, s0.length > 2 ? [k, k, s0[2]] : [k, k]);
        if (mode === "width") pos = [box.left + anchor[0] * k / 100, box.top + anchor[1] * k / 100];
        else pos = [box.left + box.w / 2 + (anchor[0] - nw / 2) * k / 100, box.top + box.h / 2 + (anchor[1] - nh / 2) * k / 100];
        if (box.z !== null) pos.push(box.z);
        if (P.dimensionsSeparated) {
            shift1D(tr.property("ADBE Position_0"), pos[0]);
            shift1D(tr.property("ADBE Position_1"), pos[1]);
        } else setOrShift(P, pos);
    }

    function importPng(path, folder) {
        var f = new File(path);
        if (!f.exists) return null;
        var io = new ImportOptions(f);
        io.importAs = ImportAsType.FOOTAGE;
        var item = app.project.importFile(io);
        item.parentFolder = folder;
        return item;
    }

    // Duplicates the precomp used by these layers and points them at the copy.
    function forkPrecomp(layers, newName, folder) {
        if (!layers.length) return null;
        var src = layers[0].source, dup = src.duplicate();
        dup.name = newName;
        dup.parentFolder = folder;
        for (var i = 0; i < layers.length; i++) if (layers[i].source === src) layers[i].replaceSource(dup, false);
        return dup;
    }


    // ------------------------------------------------------------ geometry (2D, comp time)
    function T(L) { return L.property("ADBE Transform Group"); }
    function posAt(L, t) {
        var tg = T(L), P = tg.property("ADBE Position");
        if (P.dimensionsSeparated) return [tg.property("ADBE Position_0").valueAtTime(t, false), tg.property("ADBE Position_1").valueAtTime(t, false)];
        var v = P.valueAtTime(t, false); return [v[0], v[1]];
    }
    function xfAt(L, t) {
        var tg = T(L), a = tg.property("ADBE Anchor Point").valueAtTime(t, false), s = tg.property("ADBE Scale").valueAtTime(t, false), r = 0;
        try { r = tg.property("ADBE Rotate Z").valueAtTime(t, false); } catch (e) {}
        return { p: posAt(L, t), a: [a[0], a[1]], s: [s[0] / 100, s[1] / 100], r: r * Math.PI / 180 };
    }
    function applyXf(x, q) {
        var dx = (q[0] - x.a[0]) * x.s[0], dy = (q[1] - x.a[1]) * x.s[1], c = Math.cos(x.r), sn = Math.sin(x.r);
        return [x.p[0] + dx * c - dy * sn, x.p[1] + dx * sn + dy * c];
    }
    function invertXf(x, p) {
        var dx = p[0] - x.p[0], dy = p[1] - x.p[1], c = Math.cos(-x.r), sn = Math.sin(-x.r);
        return [x.a[0] + (dx * c - dy * sn) / (x.s[0] || 1e-6), x.a[1] + (dx * sn + dy * c) / (x.s[1] || 1e-6)];
    }
    function toComp(L, q, t) { var p = q, n = L; while (n) { p = applyXf(xfAt(n, t), p); n = n.parent; } return p; }
    function fromComp(L, p, t) {
        var chain = [], n = L, i, q = p;
        while (n) { chain.unshift(n); n = n.parent; }
        for (i = 0; i < chain.length; i++) q = invertXf(xfAt(chain[i], t), q);
        return q;
    }
    function bbox(pts) {
        var l = pts[0][0], r = l, tp = pts[0][1], b = tp;
        for (var i = 1; i < pts.length; i++) { l = Math.min(l, pts[i][0]); r = Math.max(r, pts[i][0]); tp = Math.min(tp, pts[i][1]); b = Math.max(b, pts[i][1]); }
        return { l: l, t: tp, r: r, b: b, w: r - l, h: b - tp };
    }
    function corners(rc) { return [[rc.l, rc.t], [rc.r, rc.t], [rc.l, rc.b], [rc.r, rc.b]]; }
    function mapRect(rc, fn) { var c = corners(rc); for (var i = 0; i < 4; i++) c[i] = fn(c[i]); return bbox(c); }
    function rectToComp(L, rc, t) { return mapRect(rc, function (p) { return toComp(L, p, t); }); }
    function rectFromComp(L, rc, t) { return mapRect(rc, function (p) { return fromComp(L, p, t); }); }
    // Rect in a layer's parent space (comp space when it has no parent).
    function rectToParentSpace(L, compRect, t) { return L.parent ? rectFromComp(L.parent, compRect, t) : compRect; }

    // Biggest extent of a layer's content over its life (catches wipe-on bars).
    function fullSourceRect(L) {
        var best = null, a = Math.max(L.inPoint, 0), b = L.outPoint, i, t, r;
        for (i = 0; i <= 24; i++) {
            t = a + (b - a) * i / 24;
            try { r = L.sourceRectAtTime(t, false); } catch (e) { continue; }
            if (r && (!best || r.width * r.height > best.width * best.height)) best = r;
        }
        return best ? { l: best.left, t: best.top, r: best.left + best.width, b: best.top + best.height, w: best.width, h: best.height } : null;
    }

    function shift1Dfrom(prop, d, firstKey) {
        if (prop.numKeys === 0) { prop.setValue(prop.value + d); return; }
        for (var k = firstKey; k <= prop.numKeys; k++) prop.setValueAtKey(k, prop.keyValue(k) + d);
    }
    function shiftYfrom(L, dy, firstKey) {   // move position Y of keys firstKey..n (or the static value)
        var tg = T(L), P = tg.property("ADBE Position");
        if (P.dimensionsSeparated) { shift1Dfrom(tg.property("ADBE Position_1"), dy, firstKey); return; }
        if (P.numKeys === 0) { var v = P.value; v[1] += dy; P.setValue(v); return; }
        for (var k = firstKey; k <= P.numKeys; k++) { var kv = P.keyValue(k); kv[1] += dy; P.setValueAtKey(k, kv); }
    }
    function scaleAxes(prop, rx, ry) {
        if (prop.numKeys === 0) { var v = prop.value; v[0] *= rx; v[1] *= ry; prop.setValue(v); return; }
        for (var k = 1; k <= prop.numKeys; k++) { var kv = prop.keyValue(k); kv[0] *= rx; kv[1] *= ry; prop.setValueAtKey(k, kv); }
    }
    function setPosAt(L, t, target) {        // make position at time t equal target (shifting keys)
        var tg = T(L), P = tg.property("ADBE Position"), cur = posAt(L, t);
        if (P.dimensionsSeparated) { shift1Dfrom(tg.property("ADBE Position_0"), target[0] - cur[0], 1); shift1Dfrom(tg.property("ADBE Position_1"), target[1] - cur[1], 1); return; }
        var v0v = P.valueAtTime(t, false), nv = [v0v[0] + target[0] - cur[0], v0v[1] + target[1] - cur[1]];
        if (v0v.length > 2) nv.push(v0v[2]);
        if (P.numKeys === 0) P.setValue(nv); else setOrShiftAt(P, nv, t);
    }
    function setOrShiftAt(prop, newVal, t) {
        var old = prop.valueAtTime(t, false), d = [], i, k, v;
        for (i = 0; i < newVal.length; i++) d.push(newVal[i] - old[i]);
        for (k = 1; k <= prop.numKeys; k++) { v = prop.keyValue(k); for (i = 0; i < d.length; i++) v[i] += d[i]; prop.setValueAtKey(k, v); }
    }

    // Stretch layer L (content rect src, local space) so that at time t it covers parent-space rect tgt.
    function fitLayerToRect(L, src, tgt, t) {
        var tg = T(L), S = tg.property("ADBE Scale"), s = S.valueAtTime(t, false), a = tg.property("ADBE Anchor Point").valueAtTime(t, false);
        var sx = tgt.w / src.w, sy = tgt.h / src.h;               // as fractions
        var cx = s[0] / 100 || 1, cy = s[1] / 100 || 1;
        scaleAxes(S, sx / Math.abs(cx), sy / Math.abs(cy));
        setPosAt(L, t, [tgt.l - (src.l - a[0]) * sx, tgt.t - (src.t - a[1]) * sy]);
    }

    // ------------------------------------------------------------ highlight sets
    // A set = one "white text article" copy (never moved, always ON) + the two shape bars parented to it:
    // top bar = matte for the white text (always OFF), bottom bar = red bar (always ON).
    // Only the bars move. Length = path, thickness = stroke width. Layer scale is never touched.
    function setNumber(L) { var m = trim(L.name).match(/(\d+)\s*$/); return m ? parseInt(m[1], 10) : 1; }
    function findHighlightSets(comp) {
        var sets = [], i, j, L, B;
        for (i = 1; i <= comp.numLayers; i++) {
            L = comp.layer(i);
            if (!/^white text article/i.test(trim(L.name))) continue;
            var set = { wt: L, bars: [] };
            for (j = 1; j <= comp.numLayers; j++) {
                B = comp.layer(j);
                if (B !== L && B.parent === L && B instanceof ShapeLayer) set.bars.push(B);
            }
            if (!set.bars.length) continue;
            set.bars.sort(function (a, b) { return a.index - b.index; });   // [0] = top (matte), last = bottom (red)
            sets.push(set);
        }
        sets.sort(function (a, b) { return setNumber(a.wt) - setNumber(b.wt); });
        return sets;
    }
    function applySetSwitches(set) {
        set.wt.enabled = true;
        for (var i = 0; i < set.bars.length; i++) set.bars[i].enabled = (i === set.bars.length - 1);
        if (set.bars.length === 1) set.bars[0].enabled = true;
    }
    function duplicateSet(set, dt, num) {
        var wt2 = set.wt.duplicate(), bars2 = [], i, b2, mType = null, matteIdx = 0;
        try { mType = set.wt.trackMatteType; for (i = 0; i < set.bars.length; i++) if (set.wt.trackMatteLayer === set.bars[i]) matteIdx = i; } catch (e) {}
        wt2.name = "white text article " + num;
        for (i = 0; i < set.bars.length; i++) {
            b2 = set.bars[i].duplicate();
            b2.parent = wt2;
            b2.name = trim(set.bars[i].name).replace(/\s*\(line \d+\)$/, "") + " (line " + num + ")";
            b2.startTime += dt;
            bars2.push(b2);
        }
        try { if (mType !== null) wt2.setTrackMatte(bars2[matteIdx], mType); } catch (e2) {}
        bars2.sort(function (a, b) { return a.index - b.index; });
        return { wt: wt2, bars: bars2 };
    }
    function removeSet(set) {
        for (var i = 0; i < set.bars.length; i++) { try { set.bars[i].remove(); } catch (e) {} }
        try { set.wt.remove(); } catch (e2) {}
    }

    // Shape contents: paths, rectangles and strokes, each with the chain of group transforms above it.
    function collectShape(group, chain, out) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i), mn = p.matchName;
            if (mn === "ADBE Vector Group") {
                if (p.enabled === false) continue;
                collectShape(p.property("ADBE Vectors Group"), chain.concat([p.property("ADBE Vector Transform Group")]), out);
            } else if (mn === "ADBE Vector Shape - Group") out.paths.push({ prop: p.property("ADBE Vector Shape"), chain: chain });
            else if (mn === "ADBE Vector Shape - Rect") out.rects.push({ size: p.property("ADBE Vector Rect Size"), pos: p.property("ADBE Vector Rect Position"), chain: chain });
            else if (mn === "ADBE Vector Graphic - Stroke") out.strokes.push({ w: p.property("ADBE Vector Stroke Width"), cap: p.property("ADBE Vector Stroke Line Cap"), chain: chain });
        }
    }
    function gx(g) {   // group transform at time 0
        var s = g.property("ADBE Vector Scale").value;
        return { p: g.property("ADBE Vector Position").value, a: g.property("ADBE Vector Anchor").value, s: [s[0] / 100, s[1] / 100] };
    }
    function groupToLayer(chain, q) {
        for (var i = chain.length - 1; i >= 0; i--) { var x = gx(chain[i]); q = [x.p[0] + (q[0] - x.a[0]) * x.s[0], x.p[1] + (q[1] - x.a[1]) * x.s[1]]; }
        return q;
    }
    function chainScale(chain) { var sx = 1, sy = 1; for (var i = 0; i < chain.length; i++) { var x = gx(chain[i]); sx *= Math.abs(x.s[0]); sy *= Math.abs(x.s[1]); } return [sx || 1, sy || 1]; }
    function eachKeyOrValue(prop, fn) {   // fn(value) -> new value
        if (prop.numKeys === 0) { prop.setValue(fn(prop.value)); return; }
        for (var k = 1; k <= prop.numKeys; k++) prop.setValueAtKey(k, fn(prop.keyValue(k)));
    }

    // Moves + stretches one bar so its line covers compRect (comp space) at time t.
    function fitBar(B, compRect, t) {
        var sh = { paths: [], rects: [], strokes: [] };
        collectShape(B.property("ADBE Root Vectors Group"), [], sh);
        if (!sh.paths.length && !sh.rects.length) return "no path in " + B.name;

        // Target line in the bar's own (local) space.
        var midY = compRect.t + compRect.h / 2, midX = compRect.l + compRect.w / 2;
        var Lm = fromComp(B, [compRect.l, midY], t), Rm = fromComp(B, [compRect.r, midY], t);
        var Tm = fromComp(B, [midX, compRect.t], t), Bm = fromComp(B, [midX, compRect.b], t);
        var len = Math.sqrt(Math.pow(Rm[0] - Lm[0], 2) + Math.pow(Rm[1] - Lm[1], 2));
        var thick = Math.sqrt(Math.pow(Bm[0] - Tm[0], 2) + Math.pow(Bm[1] - Tm[1], 2));

        // Current line ends (layer space).
        var minX = 1e12, maxX = -1e12, yAtMin = 0, i, j, v, p;
        for (i = 0; i < sh.paths.length; i++) {
            v = sh.paths[i].prop.valueAtTime(t, false).vertices;
            for (j = 0; j < v.length; j++) { p = groupToLayer(sh.paths[i].chain, v[j]); if (p[0] < minX) { minX = p[0]; yAtMin = p[1]; } if (p[0] > maxX) maxX = p[0]; }
        }
        for (i = 0; i < sh.rects.length; i++) {
            var rs = sh.rects[i].size.valueAtTime(t, false), rp = sh.rects[i].pos.valueAtTime(t, false);
            var a = groupToLayer(sh.rects[i].chain, [rp[0] - rs[0] / 2, rp[1]]), b2 = groupToLayer(sh.rects[i].chain, [rp[0] + rs[0] / 2, rp[1]]);
            if (a[0] < minX) { minX = a[0]; yAtMin = a[1]; } if (b2[0] > maxX) maxX = b2[0];
        }
        var curLen = maxX - minX;
        if (curLen < 0.001) return "flat path in " + B.name;

        // Round / square caps stick out by half the stroke at each end.
        var capOut = 0;
        for (i = 0; i < sh.strokes.length; i++) { try { if (sh.strokes[i].cap.value !== 1) capOut = thick / 2; } catch (e) {} }
        var lineLen = Math.max(1, len - capOut * 2);
        var k = lineLen / curLen;

        // 1) Length: stretch the path horizontally from its left end (in each group's space).
        for (i = 0; i < sh.paths.length; i++) {
            (function (P) {
                var gs = chainScale(P.chain);
                var leftG = null, vv = P.prop.valueAtTime(t, false).vertices;
                for (var q = 0; q < vv.length; q++) if (leftG === null || vv[q][0] < leftG) leftG = vv[q][0];
                eachKeyOrValue(P.prop, function (shp) {
                    var ns = new Shape(), vt = [], it = [], ot = [], n;
                    for (n = 0; n < shp.vertices.length; n++) {
                        vt.push([leftG + (shp.vertices[n][0] - leftG) * k, shp.vertices[n][1]]);
                        it.push([shp.inTangents[n][0] * k, shp.inTangents[n][1]]);
                        ot.push([shp.outTangents[n][0] * k, shp.outTangents[n][1]]);
                    }
                    ns.vertices = vt; ns.inTangents = it; ns.outTangents = ot; ns.closed = shp.closed;
                    return ns;
                });
            })(sh.paths[i]);
        }
        for (i = 0; i < sh.rects.length; i++) {
            (function (R) {
                var s0 = R.size.valueAtTime(t, false), dx = s0[0] * (k - 1) / 2;   // keep the left edge fixed
                eachKeyOrValue(R.size, function (s) { return [s[0] * k, s[1]]; });
                eachKeyOrValue(R.pos, function (pp) { return [pp[0] + dx, pp[1]]; });
            })(sh.rects[i]);
        }

        // 2) Thickness: stroke width (keys keep their shape, scaled to the new size).
        for (i = 0; i < sh.strokes.length; i++) {
            var W = sh.strokes[i].w, want = thick / chainScale(sh.strokes[i].chain)[1], w0 = W.valueAtTime(t, false), wmax = w0;
            for (j = 1; j <= W.numKeys; j++) wmax = Math.max(wmax, W.keyValue(j));
            var ratio = want / (wmax || 1);
            eachKeyOrValue(W, function (w) { return W.numKeys ? w * ratio : want; });
        }

        // 3) Move the layer so the line's left end (plus cap) sits on the line start, vertically centred.
        var xf = xfAt(B, t);
        var from = applyXf(xf, [minX, yAtMin]);
        var to = applyXf(xf, [Lm[0] + capOut, Lm[1]]);
        var P2 = T(B).property("ADBE Position");
        if (P2.dimensionsSeparated) { shift1Dfrom(T(B).property("ADBE Position_0"), to[0] - from[0], 1); shift1Dfrom(T(B).property("ADBE Position_1"), to[1] - from[1], 1); }
        else eachKeyOrValue(P2, function (v) { var o = v.slice ? v.slice() : [v[0], v[1]]; o[0] += to[0] - from[0]; o[1] += to[1] - from[1]; return o; });
        return "";
    }

    // Main highlight step. artLayer = "Replace article here" layer; img = image layer inside its precomp.
    function placeHighlights(comp, artLayer, img, hl) {
        var sets = findHighlightSets(comp), i, k, notes = [];
        if (!sets.length) return "no highlight layers in template";
        if (!hl || !hl.found || !hl.lines || !hl.lines.length) {
            for (i = 0; i < sets.length; i++) { applySetSwitches(sets[i]); sets[i].bars[sets[i].bars.length - 1].enabled = false; sets[i].wt.enabled = false; }
            return "quote not found on the page - red bars and white text turned off";
        }
        // Quote lines: screenshot px -> precomp px.
        var lines = [];
        for (i = 0; i < hl.lines.length; i++) {
            var l = hl.lines[i];
            lines.push(mapRect({ l: l.x, t: l.y, r: l.x + l.w, b: l.y + l.h }, function (p) { return toComp(img, p, 0); }));
        }
        // One set per line: add copies (white text + both bars) or delete extras.
        var dt = sets.length > 1 ? (sets[sets.length - 1].bars[0].inPoint - sets[sets.length - 2].bars[0].inPoint) : 0.12;
        var num = 0; for (i = 0; i < sets.length; i++) num = Math.max(num, setNumber(sets[i].wt));
        while (sets.length < lines.length) sets.push(duplicateSet(sets[sets.length - 1], dt, ++num));
        while (sets.length > lines.length) removeSet(sets.pop());

        // Any time works: bars ride on white text -> article, so compute everything at one frame.
        var t = Math.max(artLayer.inPoint, 0) + 0.01;
        for (i = 0; i < lines.length; i++) {
            var compRect = rectToComp(artLayer, lines[i], t);
            for (k = 0; k < sets[i].bars.length; k++) { var e = fitBar(sets[i].bars[k], compRect, t); if (e) notes.push(e); }
            applySetSwitches(sets[i]);
        }
        return notes.join("; ");
    }

    // ------------------------------------------------------------ logo inside the holder box
    function fitLogoInHolder(comp, logoLayer, inner, footage) {
        var holders = [], i, j;
        for (i = 1; i <= comp.numLayers; i++) if (/logo holder/i.test(comp.layer(i).name)) holders.push(comp.layer(i));
        if (!holders.length) return false;
        var lc = toComp(inner, [inner.source.width / 2, inner.source.height / 2], 0);   // logo centre in precomp px
        var votes = [], dur = comp.duration, t, c, h, r, rc;
        for (t = 0; t <= dur; t += 0.2) {
            c = toComp(logoLayer, lc, t);
            var best = null;
            for (j = 0; j < holders.length; j++) {
                h = holders[j];
                if (t < h.inPoint || t > h.outPoint) continue;
                try { r = h.sourceRectAtTime(t, false); } catch (e) { continue; }
                if (!r || r.width < 1) continue;
                rc = rectToComp(h, { l: r.left, t: r.top, r: r.left + r.width, b: r.top + r.height }, t);
                if (c[0] > rc.l && c[0] < rc.r && c[1] > rc.t && c[1] < rc.b && (!best || rc.w * rc.h < best.rc.w * best.rc.h)) best = { t: t, j: j, rc: rc };
            }
            if (best) votes.push(best);
        }
        if (!votes.length) return false;
        var count = {}, top = -1, topN = 0;
        for (i = 0; i < votes.length; i++) { count[votes[i].j] = (count[votes[i].j] || 0) + 1; if (count[votes[i].j] > topN) { topN = count[votes[i].j]; top = votes[i].j; } }
        var mine = []; for (i = 0; i < votes.length; i++) if (votes[i].j === top) mine.push(votes[i]);
        var v = mine[Math.floor(mine.length / 2)];
        var box = v.rc, ix = box.w * 0.16, iy = box.h * 0.18;
        var inset = { l: box.l + ix, t: box.t + iy, r: box.r - ix, b: box.b - iy, w: box.w - 2 * ix, h: box.h - 2 * iy };
        var pre = rectFromComp(logoLayer, inset, v.t);                    // precomp px
        var tgt = inner.parent ? rectFromComp(inner.parent, pre, 0) : pre;
        inner.replaceSource(footage, false);
        var nw = footage.width, nh = footage.height, k = Math.min(tgt.w / nw, tgt.h / nh);
        var tg = T(inner), A = tg.property("ADBE Anchor Point"), S = tg.property("ADBE Scale");
        if (A.numKeys === 0) A.setValue(A.value.length > 2 ? [nw / 2, nh / 2, 0] : [nw / 2, nh / 2]);
        var s0 = S.valueAtTime(0, false);
        scaleAxes(S, (k * 100) / Math.abs(s0[0] || 100), (k * 100) / Math.abs(s0[1] || 100));
        var a = A.valueAtTime(0, false);
        setPosAt(inner, 0, [tgt.l + tgt.w / 2 + (a[0] - nw / 2) * k, tgt.t + tgt.h / 2 + (a[1] - nh / 2) * k]);
        return true;
    }

    // ================================================================ remote entry points (new)
    function J(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v, i, a, k;
        if (t === "number") return isFinite(v) ? String(v) : "null";
        if (t === "boolean") return v ? "true" : "false";
        if (t === "string") {
            return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r")
                .replace(/\t/g, "\\t").replace(/[\x00-\x1f]/g, function (c) { return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4); }) + '"';
        }
        if (v instanceof Array) { a = []; for (i = 0; i < v.length; i++) a.push(J(v[i])); return "[" + a.join(",") + "]"; }
        a = []; for (k in v) if (v.hasOwnProperty(k)) a.push(J(String(k)) + ":" + J(v[k])); return "{" + a.join(",") + "}";
    }
    function dec(s) { return decodeURIComponent(s); }
    function safeName(s) { return String(s).replace(/[\/\\:*?"<>|]+/g, "_").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, ""); }

    // Is AE ready? (project open, template comp present)
    $.global.DocGFX_check = function (tplEnc) {
        try {
            var tplName = dec(tplEnc), tpl = app.project ? findComp(tplName) : null;
            return J({ ok: true, version: app.version,
                project: app.project && app.project.file ? app.project.file.name : "(unsaved project)",
                templateFound: !!(tpl && findPrecompLayers(tpl, ARTICLE_RE).length), template: tplName });
        } catch (e) { return J({ ok: false, error: String(e) }); }
    };

    // Same steps as the panel's "2. Build comps", without dialogs.
    // idsCsv: section ids to build ("" = all ready sections).
    $.global.DocGFX_remoteBuild = function (folderEnc, tplEnc, idsEnc) {
        var folderPath = dec(folderEnc), templateName = dec(tplEnc), idsCsv = dec(idsEnc);
        var mf = new File(folderPath + "/manifest.json");
        if (!mf.exists) return J({ ok: false, error: "No manifest.json in " + folderPath });
        var m;
        try { m = parseJSON(readText(mf)); } catch (e0) { return J({ ok: false, error: "Couldn't read manifest.json: " + e0 }); }
        var tpl = findComp(templateName);
        if (!tpl) return J({ ok: false, error: "Can't find a comp named \"" + templateName + "\" in the open project." });
        if (!findPrecompLayers(tpl, ARTICLE_RE).length) return J({ ok: false, error: "\"" + tpl.name + "\" has no \"Replace article here\" precomp." });

        var want = {}, filter = trim(idsCsv) !== "";
        if (filter) { var parts = idsCsv.split(","); for (var p = 0; p < parts.length; p++) want[trim(parts[p])] = true; }

        var pdfName = String(m.pdf || "Script").replace(/^.*[\/\\]/, "").replace(/\.pdf$/i, "");
        var folder = getFolder("WEB SCROLLS | " + pdfName.substr(0, 60));
        var assets = getFolder("Web Scroll Assets", folder);
        var made = [], skipped = [], noLogo = [], noHl = [], error = null;

        app.beginUndoGroup(SCRIPT_NAME + " (phone)");
        try {
            for (var i = 0; i < m.sections.length; i++) {
                var s = m.sections[i];
                if (filter && !want[s.id]) continue;
                var label = s.row ? "Row" + s.row : s.id;
                if (s.status !== "ok" || !s.screenshot) { skipped.push(s.id + " (" + label + "): " + (s.reason || s.status)); continue; }

                var c = tpl.duplicate();
                c.name = tpl.name + "_" + label + " | " + domainOf(s.url);
                c.parentFolder = folder;
                c.comment = "WEB SCROLL " + s.id + " | " + s.url + "\n" + (s.quote || "");

                var artLayers = findPrecompLayers(c, ARTICLE_RE);
                var art = forkPrecomp(artLayers, "Replace article here_" + label, folder);
                var shot = importPng(folderPath + "/" + s.screenshot, assets);
                var aL = art ? findImageLayer(art, ARTICLE_RE) : null;
                if (aL && shot) swapAndFit(aL, shot, "width");

                var mainArt = null;
                for (var a = 0; a < artLayers.length; a++) if (!/^white text/i.test(trim(artLayers[a].name))) { mainArt = artLayers[a]; break; }
                if (mainArt && aL) {
                    var hNote = placeHighlights(c, mainArt, aL, s.highlight);
                    if (hNote) noHl.push(label + ": " + hNote);
                }

                if (s.logo) {
                    var lgLayers = findPrecompLayers(c, LOGO_RE);
                    var lg = forkPrecomp(lgLayers, "Replace logo here_" + label, folder);
                    var logo = importPng(folderPath + "/" + s.logo, assets);
                    var lL = lg ? findImageLayer(lg, LOGO_RE) : null;
                    if (lL && logo) { if (!fitLogoInHolder(c, lgLayers[0], lL, logo)) swapAndFit(lL, logo, "contain"); }
                    else noLogo.push(label);
                } else noLogo.push(label);

                made.push({ sectionId: s.id, label: label, comp: c.name, compId: c.id, domain: domainOf(s.url) });
            }
        } catch (e) {
            error = e.toString() + (e.line ? " (line " + e.line + ")" : "");
        }
        app.endUndoGroup();
        return J({ ok: !error || made.length > 0, error: error, made: made, skipped: skipped, noLogo: noLogo, noHighlight: noHl, folder: folder.name });
    };

    function itemById(id) {
        try { if (app.project.itemByID) return app.project.itemByID(id); } catch (e) {}
        for (var i = 1; i <= app.project.numItems; i++) if (app.project.item(i).id === id) return app.project.item(i);
        return null;
    }
    function guessExt(tpl) {
        var t = String(tpl).toLowerCase();
        if (t.indexOf("h.264") >= 0 || t.indexOf("h264") >= 0) return "mp4";
        if (t.indexOf("png") >= 0) return "png";
        return "mov";
    }

    // Puts the comps in the render queue (only these are rendered; anything already queued is
    // paused and put back afterwards), renders them into outDir, and leaves the project unsaved.
    $.global.DocGFX_remoteRender = function (idsEnc, outEnc, omEnc, prefixEnc) {
        var ids = dec(idsEnc).split(","), outDir = new Folder(dec(outEnc)), om = dec(omEnc), prefix = dec(prefixEnc);
        if (!outDir.exists) outDir.create();
        var rq = app.project.renderQueue, paused = [], added = [], files = [], notes = [], i;

        for (i = 1; i <= rq.numItems; i++) {
            var it = rq.item(i);
            try { if (it.status === RQItemStatus.QUEUED) { it.render = false; paused.push(it); } } catch (e) {}
        }
        try {
            for (i = 0; i < ids.length; i++) {
                var comp = itemById(parseInt(ids[i], 10));
                if (!comp || !(comp instanceof CompItem)) { notes.push("comp " + ids[i] + " not found"); continue; }
                var item = rq.items.add(comp), mod = item.outputModule(1);
                if (om) { try { mod.applyTemplate(om); } catch (e1) { notes.push("Output module \"" + om + "\" not found, used AE default"); om = ""; } }
                var base = (i + 1 < 10 ? "0" : "") + (i + 1) + "_" + safeName((prefix ? prefix + "_" : "") + comp.name.replace(/\s*\|\s*/g, "_"));
                mod.file = new File(outDir.fsName + "/" + base + "." + guessExt(om));
                added.push(item);
                files.push(mod.file.fsName);
            }
            if (added.length) rq.render();
        } catch (e2) {
            notes.push("Render error: " + e2.toString());
        }
        for (i = 0; i < paused.length; i++) { try { paused[i].render = true; } catch (e3) {} }

        var done = 0, failed = [];
        for (i = 0; i < added.length; i++) {
            try { if (added[i].status === RQItemStatus.DONE) done++; else failed.push(files[i]); } catch (e4) { failed.push(files[i]); }
        }
        return J({ ok: done > 0, done: done, total: added.length, files: files, failed: failed, notes: notes, outDir: outDir.fsName,
            error: done === 0 ? (notes.join("; ") || "Nothing rendered") : null });
    };
})();
