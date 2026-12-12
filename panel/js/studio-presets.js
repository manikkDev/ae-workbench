// Studio part 2: preset libraries with live previews (animation, text, expressions, looks, palettes, gradients).
// One data source drives the preview and the After Effects result (panel/js/anim-engine.js, docs/research/k-presets-engine.md).
(function (P) {
    var $ = P.$, esc = P.esc, ic = AEWIcons.icon, fs = P.fs, path = P.path, A = window.AEWAnim;
    function load(name, key) { try { var d = JSON.parse(fs.readFileSync(path.join(P.EXT, "data", name), "utf8")); return key ? (d[key] || []) : d; } catch (e) { return []; } }
    var ANIM = load("anim-presets.json", "presets"), TEXT = load("text-presets.json", "presets"), EXPR = load("expressions.json", "expressions"),
        GRAD = load("gradients.json", "gradients"), PAL = load("palettes.json", "palettes"), REC = load("recipes.json"), LOOKS = (REC.recipes || []).concat(REC.looks || []);
    var css = {}, frameUrl = null, fxAvail = null;

    // ---------- shared plumbing: one <style> holds the keyframes of whatever is playing
    function flush() { var s = "", k; for (k in css) s += css[k] + "\n"; $("anim-css").textContent = s; }
    function addCss(key, text) { if (css[key] !== text) { css[key] = text; flush(); } }
    function dropCss(key) { if (css[key] !== undefined) { delete css[key]; flush(); } }
    function fav(kind) { var f = P.settings.fav || (P.settings.fav = {}); return f[kind] || (f[kind] = []); }
    function recent(kind) { var f = P.settings.recentPresets || (P.settings.recentPresets = {}); return f[kind] || (f[kind] = []); }
    function touchRecent(kind, id) { var r = recent(kind).filter(function (x) { return x !== id; }); r.unshift(id); P.settings.recentPresets[kind] = r.slice(0, 12); P.save(); }
    function toggleFav(kind, id) { var f = fav(kind), i = f.indexOf(id); if (i >= 0) f.splice(i, 1); else f.push(id); P.save(); }
    function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
    function chips(hostId, defs, cur, onPick) { // defs: [[key, label, count]]
        $(hostId).innerHTML = defs.filter(function (d) { return d[2] > 0 || d[0] === "all"; }).map(function (d) { return "<button class='chip' data-k='" + d[0] + "' aria-pressed='" + (d[0] === cur) + "'>" + esc(d[1]) + " <b>" + d[2] + "</b></button>"; }).join("");
        $(hostId).onclick = function (e) { var b = e.target.closest("[data-k]"); if (b) onPick(b.getAttribute("data-k")); };
    }
    function hero(afterId, id) { // large shared preview stage for a library
        var h = document.createElement("div"); h.id = id; h.className = "hero"; h.hidden = true;
        h.innerHTML = "<div class='stage big'><div class='actor'></div></div><div class='hb'><div class='hn'></div><div class='hd'></div><div class='bar ha'></div></div>";
        var ref = $(afterId); ref.parentNode.insertBefore(h, ref); return h;
    }
    function actorStyle(el, asFrame) {
        if (frameUrl) { el.style.backgroundImage = "url('" + frameUrl + "')"; el.classList.add("frame"); } else { el.style.backgroundImage = ""; el.classList.remove("frame"); }
        if (asFrame) el.classList.add("full");
    }
    function card(kind, p, inner, desc, off) {
        var isFav = fav(kind).indexOf(p.id) >= 0;
        return "<button class='pc" + (off ? " off" : "") + "' data-id='" + esc(p.id) + "' title='" + esc(p.name + (desc ? "  ·  " + desc : "") + "  ·  double-click applies") + "'>" + inner +
            "<div class='meta'><div class='nm'>" + esc(p.name) + "</div><div class='ds'>" + esc(desc || "") + "</div></div><span class='fav" + (isFav ? " on" : "") + "' data-fav='1' title='Favourite'>" + ic("star2", 12) + "</span></button>";
    }
    function wire(gridId, kind, list, hooks) { // hover = preview on the tile, click = select into the hero, double-click = apply
        var g = $(gridId);
        g.addEventListener("mouseover", function (e) { var c = e.target.closest(".pc"); if (!c || c === wire.cur) return; if (wire.cur && wire.curHooks) wire.curHooks.stop(wire.cur); wire.cur = c; wire.curHooks = hooks; hooks.play(c, byId(list, c.getAttribute("data-id"))); });
        g.addEventListener("mouseleave", function () { if (wire.cur) { hooks.stop(wire.cur); wire.cur = null; } });
        g.addEventListener("click", function (e) {
            var c = e.target.closest(".pc"); if (!c) return; var p = byId(list, c.getAttribute("data-id"));
            if (e.target.closest("[data-fav]")) { toggleFav(kind, p.id); e.target.closest("[data-fav]").classList.toggle("on"); hooks.count(); return; }
            clearTimeout(wire.t); wire.t = setTimeout(function () { hooks.select(p); }, 260); // wait out a possible double-click: opening the big preview moves the grid
        });
        g.addEventListener("dblclick", function (e) { var c = e.target.closest(".pc"); if (c && !e.target.closest("[data-fav]")) { clearTimeout(wire.t); hooks.apply(byId(list, c.getAttribute("data-id"))); } });
        g.addEventListener("keydown", function (e) { if (e.key === "Enter") { var c = e.target.closest(".pc"); if (c) hooks.apply(byId(list, c.getAttribute("data-id"))); } });
    }
    function filt(kind, list, group, q, groupOf) {
        q = (q || "").toLowerCase().trim();
        return list.filter(function (p) {
            if (group === "fav" && fav(kind).indexOf(p.id) < 0) return false;
            if (group === "recent" && recent(kind).indexOf(p.id) < 0) return false;
            if (group !== "all" && group !== "fav" && group !== "recent" && groupOf(p).indexOf(group) < 0) return false;
            return !q || (p.name + " " + (p.tags || p.intents || []).join(" ") + " " + (p.hint || "")).toLowerCase().indexOf(q) >= 0;
        });
    }

    // ================= animation presets
    var animGroup = "all", animSel = null, animHero;
    function animOpts() { var d = Number($("anim-dur").value), o = { strength: Number($("anim-str").value) / 100 }; if (d >= 4) o.durationFrames = d; return o; }
    function animPlay(el, p, key) { try { var o = animOpts(); o.loop = true; o.sizePx = el.clientWidth || 60; o.name = "aewa-" + key; var r = A.toCss(p, o); addCss(key, r.keyframesCss); el.style.animation = "none"; void el.offsetWidth; el.style.animation = r.animationCss; } catch (e) { el.style.animation = ""; } }
    function animDraw() {
        var defs = [["all", "All", ANIM.length], ["in", "In", 0], ["out", "Out", 0], ["emphasis", "Emphasis", 0], ["loop", "Loop", 0], ["fav", "★ Favourites", fav("anim").length], ["recent", "Recent", recent("anim").length]];
        ANIM.forEach(function (p) { defs.forEach(function (d) { if (d[0] === p.group) d[2]++; }); });
        chips("anim-groups", defs, animGroup, function (k) { animGroup = k; animDraw(); });
        var list = filt("anim", ANIM, animGroup, $("anim-filter").value, function (p) { return [p.group]; });
        $("anim-count").textContent = ANIM.length;
        $("anim-grid").innerHTML = list.length ? list.map(function (p) { return card("anim", p, "<div class='stage'><div class='actor'></div></div>", p.hint || (p.tags || []).join(", ")); }).join("") : "<div class='empty'>No preset matches. Clear the filter or pick another group.</div>";
        [].forEach.call($("anim-grid").querySelectorAll(".actor"), function (a) { actorStyle(a); });
    }
    function animSelect(p) {
        animSel = p; animHero.hidden = false; var a = animHero.querySelector(".actor"); actorStyle(a);
        animHero.querySelector(".hn").textContent = p.name; animHero.querySelector(".hd").textContent = (p.hint || "") + "  ·  " + p.group + ", " + ($("anim-dur").value >= 4 ? $("anim-dur").value : p.durationFrames) + " frames";
        animHero.querySelector(".ha").innerHTML = "<button class='primary' id='anim-apply'>Apply to selected layers</button><button id='anim-close' title='Hide the large preview'>Hide</button>";
        $("anim-apply").onclick = function () { animApply(p); }; $("anim-close").onclick = function () { animHero.hidden = true; dropCss("hero-anim"); animSel = null; };
        animPlay(a, p, "hero-anim");
    }
    function animApply(p) {
        var o = animOpts(); o.at = p.group === "loop" ? undefined : $("anim-at").value; if (p.group === "out" && o.at === "in") o.at = "out";
        var args; try { args = A.toHost(p, o); } catch (e) { P.status("Preset is invalid: " + e.message, "bad"); return; }
        touchRecent("anim", p.id);
        P.runNote("anim.apply", args, p.name, "motion").then(function () { animDraw(); });
    }
    function animInit() {
        animHero = hero("anim-grid", "anim-hero");
        wire("anim-grid", "anim", ANIM, { play: function (c, p) { animPlay(c.querySelector(".actor"), p, "tile"); }, stop: function (c) { c.querySelector(".actor").style.animation = ""; dropCss("tile"); }, select: animSelect, apply: animApply, count: animDraw });
        $("anim-filter").addEventListener("input", animDraw);
        $("anim-dur").addEventListener("input", function () { var v = Number($("anim-dur").value); $("anim-dur-o").textContent = v >= 4 ? v + " f" : "preset"; if (animSel) animSelect(animSel); });
        $("anim-str").addEventListener("input", function () { $("anim-str-o").textContent = $("anim-str").value + "%"; if (animSel) animSelect(animSel); });
        animDraw();
    }

    // ================= text animation presets
    var textGroup = "all", textSel = null, textHero, textBy = "";
    function sample() { return ($("text-sample").value || "Level up").slice(0, 28); }
    function textPreset(p) { if (!textBy) return p; var q = JSON.parse(JSON.stringify(p)); q.basedOn = textBy; return q; }
    function textPlay(stage, p, key, fontPx) { try { var r = A.textToCss(textPreset(p), sample(), { loop: true, fontPx: fontPx, name: "aewt-" + key }); addCss(key, r.css); stage.querySelector(".txt").innerHTML = r.html; } catch (e) { stage.querySelector(".txt").textContent = sample(); } }
    function textDraw() {
        var defs = [["all", "All", TEXT.length], ["in", "In", 0], ["out", "Out", 0], ["loop", "Loop", 0], ["fav", "★ Favourites", fav("text").length], ["recent", "Recent", recent("text").length]];
        TEXT.forEach(function (p) { defs.forEach(function (d) { if (d[0] === p.group) d[2]++; }); });
        chips("text-groups", defs, textGroup, function (k) { textGroup = k; textDraw(); });
        var list = filt("text", TEXT, textGroup, "", function (p) { return [p.group]; });
        $("text-count").textContent = TEXT.length;
        $("text-grid").innerHTML = list.length ? list.map(function (p) { return card("text", p, "<div class='stage'><div class='txt'>" + esc(sample()) + "</div></div>", "by " + (p.basedOn || "chars") + ", " + p.durationFrames + " f"); }).join("") : "<div class='empty'>Nothing in this group yet. Star a preset to keep it under Favourites.</div>";
    }
    function textSelect(p) {
        textSel = p; textHero.hidden = false;
        textHero.querySelector(".stage").innerHTML = "<div class='txt' style='font-size:26px'></div>";
        textHero.querySelector(".hn").textContent = p.name; textHero.querySelector(".hd").textContent = (p.hint || "Text animator with a range selector") + "  ·  " + p.durationFrames + " frames";
        textHero.querySelector(".ha").innerHTML = "<span class='lbl'>Apply by</span>" + ["chars", "words", "lines"].map(function (b) { return "<button class='chip' data-by='" + b + "' aria-pressed='" + ((textBy || p.basedOn || "chars") === b) + "'>" + b.charAt(0).toUpperCase() + b.slice(1) + "</button>"; }).join("") + "<button class='primary' id='text-apply'>Apply to selected text</button>";
        textHero.querySelector(".ha").onclick = function (e) { var b = e.target.getAttribute("data-by"); if (b) { textBy = b === p.basedOn ? "" : b; textSelect(p); } };
        $("text-apply").onclick = function () { textApply(p); };
        textPlay(textHero.querySelector(".stage"), p, "hero-text", 26);
    }
    function textApply(p) { touchRecent("text", p.id); P.runNote("text.animate", { preset: textPreset(p), at: p.group === "out" ? "out" : $("text-at").value }, p.name, "text").then(function () { textDraw(); }); }
    function textInit() {
        textHero = hero("text-grid", "text-hero");
        wire("text-grid", "text", TEXT, { play: function (c, p) { textPlay(c.querySelector(".stage"), p, "tile", 15); }, stop: function (c) { c.querySelector(".txt").textContent = sample(); dropCss("tile"); }, select: textSelect, apply: textApply, count: textDraw });
        $("text-sample").addEventListener("input", function () { textDraw(); if (textSel) textSelect(textSel); });
        textDraw();
        $("font-scan").onclick = fontScan; $("font-go").onclick = fontReplace;
    }
    // font replacer
    var fontFrom = null;
    function fontScan() {
        P.run("text.fonts", {}, { label: "List fonts" }).then(function (r) {
            if (!r.ok) return; var fonts = r.result.fonts || [];
            $("font-list").innerHTML = fonts.length ? fonts.map(function (f) { return "<div class='item' data-font='" + esc(f.font || f.name) + "' style='cursor:pointer'><div class='t'><b>" + esc(f.font || f.name) + "</b><span class='m'>" + (f.count || (f.layers || []).length) + " layer(s)</span></div></div>"; }).join("") + "<p class='hint' style='margin-top:6px'>Click the font to replace, then type the new one. Saved targets: " + (P.settings.fonts || []).map(function (n) { return "<button class='chip' data-savedfont='" + esc(n) + "'>" + esc(n) + "</button>"; }).join(" ") + "</p>" : "<div class='empty'>No text layers in this project.</div>";
            $("font-list").onclick = function (e) { var sv = e.target.getAttribute("data-savedfont"); if (sv) { $("font-to").value = sv; return; } var it = e.target.closest("[data-font]"); if (!it) return; fontFrom = it.getAttribute("data-font"); [].forEach.call($("font-list").querySelectorAll(".item"), function (x) { x.style.borderColor = x === it ? "var(--hue)" : ""; }); $("font-go").disabled = false; };
        });
    }
    function fontReplace() {
        var to = $("font-to").value.trim(); if (!fontFrom || !to) { P.status("Pick a font from the list and type its replacement", "warn"); return; }
        P.run("text.replaceFont", { from: fontFrom, to: to }, { label: "Replace font" }).then(function (r) {
            if (!r.ok) return; var x = r.result;
            P.settings.fonts = [to].concat((P.settings.fonts || []).filter(function (n) { return n !== to; })).slice(0, 8); P.save();
            P.out("font-out", "<span class='" + (x.substituted ? "warn" : "ok") + "'>" + (x.changed !== undefined ? (x.changed.length || x.changed) : 0) + " layer(s) changed." + (x.substituted ? " After Effects did not find “" + esc(to) + "” and substituted another font; Ctrl+Z to go back." : "") + "</span>" + (P.describeResult("Replace font", r) || ""));
            fontScan();
        });
    }

    // ================= expressions
    var exprSel = null;
    function exprVals() { var v = {}; [].forEach.call($("expr-params").querySelectorAll("input[data-p]"), function (i) { v[i.getAttribute("data-p")] = Number(i.value); }); return v; }
    function exprPlay(el, entry, vals, key) { try { var r = A.exprPreviewCss(entry, vals || {}, { sizePx: 18, name: "aewe-" + key }); addCss(key, r.keyframesCss); el.style.animation = "none"; void el.offsetWidth; el.style.animation = r.animationCss; } catch (e) { el.style.animation = ""; } }
    function exprSelect(p) {
        exprSel = p;
        $("expr-params").innerHTML = "<div class='item' style='margin-top:8px'><div class='t'><b>" + esc(p.name) + "</b><span class='m'>" + esc((p.appliesTo || []).filter(function (a) { return a !== "any"; }).join(", ")) + "</span></div><div class='m'>" + esc(p.hint || "") + "</div>" +
            "<div class='kv' style='margin-top:6px'>" + (p.params || []).map(function (q) { return "<span class='lbl'>" + esc(q.label) + "</span><input type='range' data-p='" + esc(q.id) + "' min='" + q.min + "' max='" + q.max + "' step='" + (q.step || 1) + "' value='" + q["default"] + "'><output>" + q["default"] + "</output>"; }).join("") + "</div>" +
            "<div class='bar'><button class='primary' id='expr-apply'>Apply expression</button></div></div>";
        $("expr-params").oninput = function (e) { if (e.target.nextElementSibling) e.target.nextElementSibling.textContent = e.target.value; };
        $("expr-apply").onclick = function () { exprApply(p); };
    }
    function exprApply(p) { touchRecent("expr", p.id); P.runNote("expr.apply", { id: p.id, entry: p, params: exprSel === p ? exprVals() : {} }, p.name, "motion"); }
    function exprInit() {
        $("expr-count").textContent = EXPR.length;
        $("expr-grid").innerHTML = EXPR.map(function (p) { return card("expr", p, "<div class='stage' style='padding-top:46%'><div class='actor' style='width:18px;height:18px;padding:0;margin:-9px 0 0 -9px;border-radius:5px'></div></div>", p.hint || ""); }).join("");
        wire("expr-grid", "expr", EXPR, { play: function (c, p) { exprPlay(c.querySelector(".actor"), p, exprSel === p ? exprVals() : null, "tile"); }, stop: function (c) { c.querySelector(".actor").style.animation = ""; dropCss("tile"); }, select: exprSelect, apply: exprApply, count: function () {} });
    }

    // ================= effect looks
    // Real previews: each look rendered in After Effects on a synthetic sample (harness/tools/previews_build.js) into
    // panel/previews/looks/<id>.webp + .jpg poster. Tiles show the poster (loaded when scrolled into view) and animate only
    // on hover; the hero animates one large WebP with a before/after toggle. Looks without a render, and "Use my frame",
    // fall back to the CSS approximation (with the "approximate" badge).
    var fxTag = "all", fxSel = null, fxHero, fxIO = null, flip = null;
    var SCENE = "radial-gradient(60% 90% at 28% 62%, #ff8a5b 0, rgba(255,138,91,0) 60%), radial-gradient(50% 80% at 76% 34%, #6aa9ff 0, rgba(106,169,255,0) 62%), linear-gradient(160deg, #2b1f4a, #0e2a3a 55%, #10131b)";
    var PV = (function () { try { return JSON.parse(fs.readFileSync(path.join(P.EXT, "previews", "manifest.json"), "utf8")); } catch (e) { return { looks: {} }; } })();
    function pvUrl(rel) { return "file:///" + encodeURI(path.join(P.EXT, "previews", rel).replace(/\\/g, "/")); }
    function real(p) { var m = PV.looks && PV.looks[p.id]; return !frameUrl && m && m.webp ? m : null; }
    function lookStage(p, big) {
        var m = real(p);
        if (m) return "<div class='stage" + (big ? " big" : "") + "'>" + (big ? "<img class='pv' alt='' src=\"" + pvUrl(m.webp) + "\">" : "<img class='pv' alt='' data-poster=\"" + pvUrl(m.poster) + "\" data-webp=\"" + pvUrl(m.webp) + "\">") + "</div>";
        var pv = p.preview || {}, bg = frameUrl ? "url('" + frameUrl + "') center/cover" : SCENE, key = "look-" + p.id + (big ? "-big" : ""), anim = "";
        if (pv.animated && pv.css) { addCss(key, "@keyframes aewl-" + key.replace(/[^a-z0-9-]/gi, "") + "{" + pv.css + "}"); anim = "animation:aewl-" + key.replace(/[^a-z0-9-]/gi, "") + " .6s linear infinite;"; }
        return "<div class='stage" + (big ? " big" : "") + "'><div class='actor full' style=\"background:" + bg + ";filter:" + esc(pv.filter || "none") + ";" + (pv.transform ? "transform:" + esc(pv.transform) + ";" : "") + (big || pv.hoverOnly === false ? anim : "") + "\" data-anim=\"" + esc(anim) + "\"></div>" + (pv.blend ? "<div class='actor full' style=\"background:" + esc(pv.blend) + ";pointer-events:none\"></div>" : "") + "<span class='approx' title='" + (PV.looks && PV.looks[p.id] && PV.looks[p.id].missing ? esc(PV.looks[p.id].missing) : "CSS imitation of the look") + "'>approximate</span></div>";
    }
    function lazy(root) { // posters load only when a tile scrolls into view; 76 animated images never play at once
        if (fxIO) fxIO.disconnect();
        var imgs = root.querySelectorAll("img[data-poster]");
        if (!window.IntersectionObserver) { [].forEach.call(imgs, function (im) { im.src = im.getAttribute("data-poster"); }); return; }
        fxIO = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.src = e.target.getAttribute("data-poster"); fxIO.unobserve(e.target); } }); }, { rootMargin: "160px" });
        [].forEach.call(imgs, function (im) { fxIO.observe(im); });
    }
    function lookOff(p) { if (!fxAvail) return false; return ((p.requires && p.requires.effects) || []).some(function (m) { return fxAvail[m] === false; }); }
    function fxDraw() {
        var tags = {}, defs; LOOKS.forEach(function (p) { (p.intents || []).forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
        defs = [["all", "All", LOOKS.length]].concat(Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; }).slice(0, 9).map(function (t) { return [t, t.replace(/-/g, " "), tags[t]]; })).concat([["fav", "★ Favourites", fav("fx").length], ["recent", "Recent", recent("fx").length]]);
        chips("fx-tags", defs, fxTag, function (k) { fxTag = k; fxDraw(); });
        var only = $("fx-avail").getAttribute("aria-pressed") === "true";
        var list = filt("fx", LOOKS, fxTag, $("fx-filter").value, function (p) { return p.intents || []; }).filter(function (p) { return !(only && lookOff(p)); });
        $("fx-count").textContent = LOOKS.length;
        $("fx-grid").innerHTML = list.length ? list.map(function (p) { return card("fx", p, lookStage(p), (p.visibleChanges || []).join("; "), lookOff(p)); }).join("") : "<div class='empty'>No look matches. Clear the filter, or turn off “Installed only”.</div>";
        lazy($("fx-grid"));
    }
    function stopFlip() { if (flip) { clearInterval(flip); flip = null; } }
    function fxSelect(p) {
        stopFlip(); fxSel = p; fxHero.hidden = false; var off = lookOff(p), m = real(p);
        fxHero.querySelector(".stage").outerHTML = lookStage(p, true);
        fxHero.querySelector(".hn").textContent = p.name;
        fxHero.querySelector(".hd").textContent = (p.visibleChanges || []).join("; ") + (p.renderCost ? "  ·  render cost " + p.renderCost.level : "") + (!m && p.preview && p.preview.note ? "  ·  " + p.preview.note : "") + (m ? "  ·  rendered in After Effects on a sample shot" : "");
        var ba = m && PV.looks._original && PV.looks._original.webp ? "<button id='fx-ba' aria-pressed='false' title='Show the same sample without the look'>Before</button>" : "";
        var mine = "<button id='fx-mine' title='Renders this look on a temporary copy of the active comp from the playhead (24 frames). Your comp is not changed; After Effects is busy for a few seconds.'>Render preview from my comp</button>";
        fxHero.querySelector(".ha").innerHTML = off ? "<span class='lbl'>Needs an effect that is not installed on this PC.</span>" : "<button class='primary' id='fx-apply'>Apply to selected layers</button>" + ba + "<button id='fx-tune' title='Copy into My presets to edit its values'>Copy to mine</button>" + mine;
        if (off) return;
        $("fx-apply").onclick = function () { fxApply(p); }; $("fx-tune").onclick = function () { P.copyLookToMine && P.copyLookToMine(p); };
        $("fx-mine").onclick = function () { renderMine(p); };
        if (ba) $("fx-ba").onclick = function () {
            var b = $("fx-ba"), on = b.getAttribute("aria-pressed") !== "true", im = fxHero.querySelector("img.pv"); stopFlip();
            b.setAttribute("aria-pressed", String(on)); b.textContent = on ? "After" : "Before";
            if (im) im.src = pvUrl(on ? PV.looks._original.webp : m.webp);
        };
    }
    function renderMine(p) { // previews.renderLook: real frames from the editor's comp, played as a flipbook (no ffmpeg needed)
        var b = $("fx-mine"); b.disabled = true; b.textContent = "Rendering…";
        P.refreshCtx().then(function (ctx) {
            if (!ctx || !ctx.comp) return { ok: false, error: "Open a comp in the timeline first", code: "precondition" };
            return P.host("previews.renderLook", { id: p.id, steps: p.steps, layerTypes: p.requires && p.requires.layerTypes, fits: p.fits, frames: 24, width: 384 });
        }).then(function (r) {
            if (fxSel !== p) return;
            b.disabled = false; b.textContent = "Render preview from my comp";
            if (!r.ok) { P.status(r.error + (r.hint ? " — " + r.hint : ""), r.code === "precondition" ? "warn" : "bad"); return; }
            var st = fxHero.querySelector(".stage"), urls = [], i, t = Date.now();
            for (i = 0; i < r.result.frames; i++) urls.push("file:///" + encodeURI(r.result.dir + "/f_" + ("00" + i).slice(-3) + ".png") + "?t=" + t);
            st.outerHTML = "<div class='stage big'><img class='pv' alt=''><span class='approx'>your comp</span></div>";
            var im = fxHero.querySelector("img.pv"), k = 0; urls.forEach(function (u) { new Image().src = u; });
            stopFlip(); im.src = urls[0];
            flip = setInterval(function () { if (!document.body.contains(im)) { stopFlip(); return; } k = (k + 1) % urls.length; im.src = urls[k]; }, 1000 / Math.min(30, r.result.fps || 24));
            P.status("Preview rendered from your comp (applied to " + r.result.appliedTo + "); the comp was not changed", "ok");
        });
    }
    function fxApply(p) {
        if (lookOff(p)) { P.status("“" + p.name + "” needs an effect that is not installed", "warn"); return; }
        touchRecent("fx", p.id);
        P.refreshCtx().then(function () { return P.applyPreset({ kind: "recipe", name: p.name, steps: p.steps, requires: p.requires }); }).then(function (r) {
            P.status(r.ok ? "Applied “" + p.name + "” · Ctrl+Z undoes it" : r.error + (r.hint ? " — " + r.hint : "") + (r.rolledBack ? " (rolled back)" : ""), r.ok ? "ok" : (r.code === "precondition" ? "warn" : "bad")); fxDraw();
        });
    }
    function useFrame() {
        P.run("context.frame", { maxWidth: 480 }, { label: "Capture frame" }).then(function (r) {
            if (!r.ok) return; var f = (r.result.path || r.result.file || "").replace(/\\/g, "/");
            var tries = 0; (function waitFile() { // saveFrameToPng finishes after the script returns
                if (fs.existsSync(f) && fs.statSync(f).size > 0) { frameUrl = "file:///" + f + "?t=" + Date.now(); fxDraw(); animDraw(); if (fxSel) fxSelect(fxSel); if (animSel) animSelect(animSel); $("use-frame").textContent = "Refresh my frame"; P.status("Previews now use your frame (approximations; “Render preview from my comp” shows the real look)", "ok"); }
                else if (tries++ < 30) setTimeout(waitFile, 150); else P.status("The frame was not written; try again with the comp viewer open", "warn");
            })();
        });
    }
    function fxInit() {
        fxHero = hero("fx-grid", "fx-hero");
        wire("fx-grid", "fx", LOOKS, {
            play: function (c) { var im = c.querySelector("img.pv"); if (im) { im.src = im.getAttribute("data-webp"); return; } var a = c.querySelector(".actor"); if (a && a.getAttribute("data-anim")) a.style.animation = a.getAttribute("data-anim").replace(/^animation:|;$/g, ""); },
            stop: function (c) { var im = c.querySelector("img.pv"); if (im) { im.src = im.getAttribute("data-poster"); return; } var a = c.querySelector(".actor"); if (a) a.style.animation = ""; },
            select: fxSelect, apply: fxApply, count: fxDraw });
        $("fx-filter").addEventListener("input", fxDraw);
        $("fx-avail").onclick = function () { $("fx-avail").setAttribute("aria-pressed", String($("fx-avail").getAttribute("aria-pressed") !== "true")); fxDraw(); };
        $("use-frame").onclick = useFrame;
        fxDraw();
    }
    function fxCheck() { // once per session: which effects the looks need are installed here
        if (fxAvail) return; var names = {}; LOOKS.forEach(function (p) { ((p.requires && p.requires.effects) || []).forEach(function (m) { names[m] = 1; }); });
        P.host("effects.available", { matchNames: Object.keys(names) }).then(function (r) { if (r.ok) { fxAvail = r.result; fxDraw(); } });
    }

    // ================= palettes and gradients
    function gradCss(g) { var st = g.stops.map(function (s) { return s.hex + " " + Math.round(s.pos * (s.pos <= 1 ? 100 : 1)) + "%"; }).join(", "); return g.type === "radial" ? "radial-gradient(circle at 50% 50%, " + st + ")" : "linear-gradient(" + (g.angle === undefined ? 180 : g.angle) + "deg, " + st + ")"; }
    function myPalettes() { return P.settings.palettes || (P.settings.palettes = []); }
    function palDraw() {
        var all = myPalettes().concat(PAL); $("pal-count").textContent = all.length;
        $("pal-grid").innerHTML = all.map(function (p, i) { return "<div class='pc' style='cursor:default' title='" + esc(p.name) + "'><div class='pal'>" + p.colors.map(function (c) { var h = c.hex || c; return "<i style='background:" + h + "' data-c='" + h + "' title='" + h + "'></i>"; }).join("") + "</div><div class='meta'><div class='nm'>" + esc(p.name) + "</div><div class='ds'>" + esc((p.tags || []).join(", ") || "mine") + (p.mine ? " · <a data-delpal='" + i + "' style='cursor:pointer;color:var(--bad)'>delete</a>" : "") + "</div></div><span class='fav' data-rand='" + i + "' title='Randomise these colours over the selected layers' style='opacity:1'>" + ic("wand", 12) + "</span></div>"; }).join("");
    }
    function colorInit() {
        palDraw();
        $("pal-grid").addEventListener("click", function (e) {
            var c = e.target.getAttribute("data-c"), d = e.target.getAttribute("data-delpal"), rd = e.target.closest("[data-rand]");
            if (c) { P.useColor(c.toLowerCase(), !e.shiftKey); return; }
            if (d !== null) { myPalettes().splice(+d, 1); P.save(); palDraw(); return; }
            if (rd) { var p = myPalettes().concat(PAL)[+rd.getAttribute("data-rand")]; P.runNote("color.randomize", { palette: p.colors.map(function (x) { return x.rgb || AEWSections.rgb(x.hex || x); }) }, "Randomise colours", "color"); }
        });
        $("pal-save").onclick = function () { var n = $("pal-name").value.trim(); if (!n) { P.status("Name the palette first", "warn"); return; } myPalettes().unshift({ name: n, mine: true, colors: (P.settings.colors || []).slice(0, 5).map(function (h) { return { hex: h }; }) }); P.save(); $("pal-name").value = ""; palDraw(); P.status("Palette saved from the recent colours", "ok"); };
        $("grad-count").textContent = GRAD.length;
        var bar = document.createElement("div"); bar.className = "bar"; bar.innerHTML = "<label class='chk' style='margin:0'><input type='checkbox' id='grad-lock' checked> Keep the gradient fitted to the layer</label>"; $("grad-grid").parentNode.insertBefore(bar, $("grad-grid"));
        $("grad-grid").innerHTML = GRAD.map(function (g) { return "<button class='pc' data-id='" + esc(g.id) + "' title='" + esc(g.name + "  ·  click applies a Gradient Ramp" + (g.stops.length > 2 ? "  ·  After Effects' ramp has two colours: the first and last are used" : "")) + "'><div class='swatch' style='background:" + gradCss(g) + "'></div><div class='meta'><div class='nm'>" + esc(g.name) + "</div><div class='ds'>" + g.type + (g.stops.length > 2 ? " · 3 stops (2 used)" : "") + "</div></div></button>"; }).join("");
        $("grad-grid").addEventListener("click", function (e) { var c = e.target.closest(".pc"); if (!c) return; var g = byId(GRAD, c.getAttribute("data-id")); P.runNote("gradient.apply", { type: g.type, colors: [g.stops[0].rgb, g.stops[g.stops.length - 1].rgb], angle: g.angle, lock: $("grad-lock").checked }, g.name, "color"); });
    }

    // ---------- presets in the search palette
    P.searchPresets = function (q) {
        if (!q || q.length < 2) return []; var out = [];
        function add(list, kind, icon, sub, run) { list.forEach(function (p) { var i = p.name.toLowerCase().indexOf(q); if (i >= 0) out.push({ s: (i === 0 ? 80 : 40), kind: "preset", label: p.name, icon: icon, sub: sub, run: function () { run(p); } }); }); }
        add(ANIM, "anim", "motion", "Animation", function (p) { P.setTab("motion"); animSelect(p); }); add(TEXT, "text", "text", "Text animation", function (p) { P.setTab("text"); textSelect(p); });
        add(LOOKS, "fx", "fx", "Look", function (p) { P.setTab("fx"); fxSelect(p); }); add(EXPR, "expr", "expression", "Expression", function (p) { P.setTab("motion"); var d = $("expr-grid").closest("details"); d.open = true; exprSelect(p); $("expr-params").scrollIntoView({ block: "center" }); });
        return out.slice(0, 8);
    };
    P.initStudioPresets = function () {
        if (!A) { P.status("Preview engine did not load", "bad"); return; }
        [animInit, textInit, exprInit, fxInit, colorInit].forEach(function (f) { try { f(); } catch (e) { console.error(e); if (window.onerror) window.onerror("presets: " + e.message, "studio-presets.js", 0); } });
    };
    P.onSectionPresets = function (id) { if (id === "fx") fxCheck(); if (wire.cur && wire.curHooks) { wire.curHooks.stop(wire.cur); wire.cur = null; } };
})(AEWP);
