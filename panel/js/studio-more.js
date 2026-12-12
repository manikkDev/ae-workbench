// Studio part 3: tools added after studying the reference plugins (docs/research/i-reference-videos.md, SPEC-V2 sections 9 and 10).
// Groups are injected into their sections so index.html stays readable.
(function (P) {
    var $ = P.$, esc = P.esc, ic = AEWIcons.icon, fs = P.fs, path = P.path, rgb = AEWSections.rgb;
    function addGroup(section, key, title, html, open, first) {
        var d = document.createElement("details"); d.className = "group"; d.setAttribute("data-key", key); if (open) d.open = true;
        d.innerHTML = "<summary><span class='chev'>" + ic("chevron", 14) + "</span><span class='gt'>" + esc(title) + "</span></summary><div class='gb'>" + html + "</div>";
        var view = document.querySelector('[data-view="' + section + '"]'), out = view.querySelector(".out:last-child");
        if (first) view.insertBefore(d, view.firstChild); else if (out && out.parentNode === view) view.insertBefore(d, out); else view.appendChild(d);
        var saved = P.settings.groups && P.settings.groups[key]; if (saved !== undefined) d.open = saved;
        d.addEventListener("toggle", function () { P.settings.groups = P.settings.groups || {}; P.settings.groups[key] = d.open; P.save(); });
        return d;
    }
    function tilesHtml(list) { return "<div class='tiles'>" + list.map(function (t) { return "<button class='tile' data-x='" + esc(t.id) + "' title='" + esc(t.tip || t.label) + "'>" + ic(t.icon, 18) + "<span class='tl'>" + esc(t.label) + "</span></button>"; }).join("") + "</div>"; }
    function wireTiles(root, list, section) { root.addEventListener("click", function (e) { var b = e.target.closest("[data-x]"); if (!b) return; var t = list.filter(function (x) { return x.id === b.getAttribute("data-x"); })[0]; if (!t) return; if (t.fn) return t.fn(b); P.runNote(t.cmd, typeof t.args === "function" ? t.args() : (t.args || {}), t.label, section).then(function (r) { if (r.ok) { b.classList.remove("done"); void b.offsetWidth; b.classList.add("done"); } }); }); }
    function n(id, d) { var v = Number($(id).value); return isFinite(v) ? v : d; }

    // ================= live Transform inspector + property clipboard
    var insp = null, linkScale = true, editing = false;
    function inspector() {
        var g = addGroup("transform", "tf.insp", "Transform values", "<div id='insp-state' class='hint'></div><div class='kv4' id='insp-grid'>" +
            "<span class='lbl'>Position</span><input type='number' id='in-px' step='1'><input type='number' id='in-py' step='1'><span></span>" +
            "<span class='lbl'>Scale</span><input type='number' id='in-sx' step='1'><input type='number' id='in-sy' step='1'><button class='bare lk' id='in-link' aria-pressed='true' title='Keep width and height linked'>" + ic("parent", 14) + "</button>" +
            "<span class='lbl'>Rotation</span><input type='number' id='in-r' step='1'><div class='duo'><span class='lbl'>Opacity</span><input type='number' id='in-o' min='0' max='100' step='1'></div><span></span>" +
            "<span class='lbl'>Anchor</span><input type='number' id='in-ax' step='1'><input type='number' id='in-ay' step='1'><span></span></div>" +
            "<div class='bar'><button id='in-reset' title='Position to centre, scale 100, rotation 0, opacity 100'>Reset</button><span class='grow'></span><span class='lbl'>Clipboard</span>" +
            [1, 2, 3].map(function (i) { return "<button class='slot' data-slot='" + i + "' title='Click: paste slot " + i + " onto the selection. Shift-click: copy the selected layer’s values into it. Alt-click: clear.'>" + i + "</button>"; }).join("") + "</div>", true, true);
        function fill() {
            var x = insp, dis = !x || !x.layer;
            $("insp-state").textContent = dis ? "No selection" : (x.layer + (x.count > 1 ? "  (+" + (x.count - 1) + " more: edits apply to all)" : "") + (x.is3D ? "  · 3D" : ""));
            $("insp-grid").style.opacity = dis ? ".4" : "1";
            [].forEach.call($("insp-grid").querySelectorAll("input"), function (i) { i.disabled = dis; });
            if (dis || editing) return;
            function r(v) { return Math.round(v * 100) / 100; }
            $("in-px").value = r(x.position[0]); $("in-py").value = r(x.position[1]); $("in-sx").value = r(x.scale[0]); $("in-sy").value = r(x.scale[1]);
            $("in-r").value = r(x.rotation); $("in-o").value = r(x.opacity); $("in-ax").value = r(x.anchor[0]); $("in-ay").value = r(x.anchor[1]);
        }
        function read() { // every shared poll: the fields must follow edits made in After Effects, which do not change the revision token
            if (document.querySelector('[data-view="transform"]').hidden || editing || !g.open) return;
            P.host("inspect.transform", {}).then(function (r) { insp = r.ok ? r.result : null; fill(); });
        }
        P.onCtx(read);
        var t = null;
        function push(what) { clearTimeout(t); t = setTimeout(function () {
            var a = {};
            if (what === "p") a.position = [n("in-px", 0), n("in-py", 0)]; if (what === "s") a.scale = [n("in-sx", 100), n("in-sy", 100)];
            if (what === "r") a.rotation = n("in-r", 0); if (what === "o") a.opacity = Math.max(0, Math.min(100, n("in-o", 100))); if (what === "a") a.anchor = [n("in-ax", 0), n("in-ay", 0)];
            P.run("transform.set", a, { label: "Transform", quiet: true }).then(function (r) { if (!r.ok) P.status(r.error, "warn"); editing = false; });
        }, 180); }
        g.addEventListener("focusin", function (e) { if (e.target.tagName === "INPUT") editing = true; });
        g.addEventListener("focusout", function () { setTimeout(function () { if (!g.contains(document.activeElement)) editing = false; }, 250); });
        g.addEventListener("input", function (e) {
            var id = e.target.id; if (!id) return;
            if (id === "in-sx" && linkScale && insp && insp.scale[0]) $("in-sy").value = Math.round(n("in-sx", 100) * insp.scale[1] / insp.scale[0] * 100) / 100;
            if (id === "in-sy" && linkScale && insp && insp.scale[1]) $("in-sx").value = Math.round(n("in-sy", 100) * insp.scale[0] / insp.scale[1] * 100) / 100;
            push({ "in-px": "p", "in-py": "p", "in-sx": "s", "in-sy": "s", "in-r": "r", "in-o": "o", "in-ax": "a", "in-ay": "a" }[id]);
        });
        $("in-link").onclick = function () { linkScale = !linkScale; $("in-link").setAttribute("aria-pressed", String(linkScale)); };
        $("in-reset").onclick = function () { P.runNote("transform.reset", {}, "Reset transform", "transform").then(read); };
        function slots() { [].forEach.call(g.querySelectorAll(".slot"), function (b) { var s = (P.settings.slots || {})[b.getAttribute("data-slot")]; b.classList.toggle("full", !!s); b.title = (s ? "Holds: pos " + s.position.map(Math.round).join(", ") + " · scale " + s.scale.map(Math.round).join(", ") + " · rot " + Math.round(s.rotation) + " · opacity " + Math.round(s.opacity) + ".  " : "Empty.  ") + "Click pastes, Shift-click copies, Alt-click clears."; }); }
        g.addEventListener("click", function (e) {
            var b = e.target.closest(".slot"); if (!b) return; var k = b.getAttribute("data-slot"); P.settings.slots = P.settings.slots || {};
            if (e.altKey) { delete P.settings.slots[k]; P.save(); slots(); return; }
            if (e.shiftKey || !P.settings.slots[k]) { P.host("inspect.transform", {}).then(function (r) { if (!r.ok || !r.result.layer) { P.status("Select a layer to copy its values", "warn"); return; } var x = r.result; P.settings.slots[k] = { position: x.position, scale: x.scale, rotation: x.rotation, opacity: x.opacity }; P.save(); slots(); P.status("Copied " + x.layer + " into slot " + k, "ok"); }); return; }
            var s = P.settings.slots[k]; P.runNote("transform.set", { position: s.position.slice(0, 2), scale: s.scale.slice(0, 2), rotation: s.rotation, opacity: s.opacity }, "Paste slot " + k, "transform").then(read);
        });
        slots();
    }

    // ================= FX manager
    function fxManager() {
        var g = addGroup("fx", "fx.mgr", "Effects in use", "<div class='bar'><select id='fxm-scope'><option value='comp'>This comp</option><option value='project'>Whole project</option></select><button id='fxm-scan' class='primary'>Scan</button><input type='text' id='fxm-q' placeholder='Filter'><button id='fxm-all-off' title='Disable every effect in scope'>All off</button><button id='fxm-all-on'>All on</button></div><div id='fxm-total' class='hint'></div><div id='fxm-list' class='list'></div>", false);
        var rows = [];
        function draw() {
            var q = $("fxm-q").value.toLowerCase(), list = rows.filter(function (r) { return !q || r.name.toLowerCase().indexOf(q) >= 0; });
            $("fxm-list").innerHTML = list.length ? list.map(function (r) { var on = r.enabled > 0; return "<div class='item'><div class='t'><b>" + esc(r.name) + "</b><span class='m'>" + r.enabled + " on of " + r.total + "</span></div><div class='a'><button data-fxm='" + (on ? "disable" : "enable") + "' data-m='" + esc(r.matchName) + "'>" + (on ? "Turn off" : "Turn on") + "</button><button class='danger' data-fxm='delete' data-m='" + esc(r.matchName) + "'>Delete all " + r.total + "</button></div></div>"; }).join("") : "<div class='empty'>" + (rows.length ? "No effect matches that filter." : "No effects in scope. Press Scan after adding some.") + "</div>";
        }
        function scan() { return P.run("fx.manager.list", { scope: $("fxm-scope").value }, { label: "Scan effects" }).then(function (r) { if (!r.ok) return; rows = r.result.effects || r.result.rows || []; $("fxm-total").textContent = "Total effects: " + (r.result.totalEffects !== undefined ? r.result.totalEffects : rows.reduce(function (a, b) { return a + b.total; }, 0)) + " across " + rows.length + " types"; draw(); }); }
        function act(m, action, btn) {
            if (action === "delete" && btn && btn.textContent.indexOf("Really") !== 0) { btn.textContent = "Really delete?"; return; }
            P.run("fx.manager.set", { matchName: m, action: action, scope: $("fxm-scope").value }, { label: "Effects " + action }).then(function (r) { if (r.ok) scan(); });
        }
        $("fxm-scan").onclick = scan; $("fxm-q").addEventListener("input", draw);
        $("fxm-all-off").onclick = function () { act("*", "disable"); }; $("fxm-all-on").onclick = function () { act("*", "enable"); };
        $("fxm-list").addEventListener("click", function (e) { var a = e.target.getAttribute("data-fxm"); if (a) act(e.target.getAttribute("data-m"), a, e.target); });
        draw();
    }

    // ================= controls for the selected shape layer
    function shapeControls() {
        var g = addGroup("shapes", "sh.sel", "Selected shape layer", "<div id='shc-state' class='hint'>Select a shape layer.</div>" +
            "<div class='sub' style='--sc:#b48cff'><div class='sh'>Appearance</div><div class='bar'><label class='chk' style='margin:0'><input type='checkbox' id='shc-stroke'> Stroke</label><input type='color' id='shc-sc' value='#ffffff'><label class='chk' style='margin:0 0 0 8px'><input type='checkbox' id='shc-fill'> Fill</label><input type='color' id='shc-fc' value='#ff8a5b'></div>" +
            "<div class='kv'><span class='lbl'>Width</span><input type='range' id='shc-w' min='0' max='80' value='6'><output>6</output><span class='lbl'>Opacity</span><input type='range' id='shc-o' min='0' max='100' value='100'><output>100</output></div></div>" +
            "<div class='sub' style='--sc:#5ee0a0'><div class='sh'>Trim paths</div><div class='kv'><span class='lbl'>Start</span><input type='range' id='shc-ts' min='0' max='100' value='0'><output>0</output><span class='lbl'>End</span><input type='range' id='shc-te' min='0' max='100' value='100'><output>100</output><span class='lbl'>Offset</span><input type='range' id='shc-to' min='-360' max='360' value='0'><output>0</output></div>" +
            "<div class='bar'><span class='lbl'>Cap</span><select id='shc-cap'><option value='butt'>Butt</option><option value='round'>Round</option><option value='projecting'>Square</option></select><span class='lbl'>Join</span><select id='shc-join'><option value='miter'>Miter</option><option value='round'>Round</option><option value='bevel'>Bevel</option></select></div></div>" +
            "<div class='sub' style='--sc:#6aa9ff'><div class='sh'>Dashes</div><div class='bar'><label class='chk' style='margin:0'><input type='checkbox' id='shc-dash'> Dashed</label><span class='lbl'>Dash</span><input type='number' id='shc-d' value='20' min='0'><span class='lbl'>Gap</span><input type='number' id='shc-g' value='12' min='0'></div></div>", false, true);
        var t = null;
        function push(a) { clearTimeout(t); t = setTimeout(function () { P.run("shape.set", a, { label: "Shape", quiet: true }).then(function (r) { if (!r.ok) P.status(r.error + (r.hint ? " — " + r.hint : ""), "warn"); else P.status("Shape updated · Ctrl+Z undoes it", "ok"); }); }, 200); }
        g.addEventListener("input", function (e) {
            var id = e.target.id; if (e.target.type === "range" && e.target.nextElementSibling) e.target.nextElementSibling.textContent = e.target.value;
            if (id === "shc-w") push({ strokeWidth: n(id, 6) }); else if (id === "shc-o") push({ opacity: n(id, 100) });
            else if (id === "shc-ts" || id === "shc-te" || id === "shc-to") push({ trimStart: n("shc-ts", 0), trimEnd: n("shc-te", 100), trimOffset: n("shc-to", 0) });
            else if (id === "shc-sc") push({ stroke: true, strokeColor: rgb($("shc-sc").value) }); else if (id === "shc-fc") push({ fill: true, fillColor: rgb($("shc-fc").value) });
            else if (id === "shc-d" || id === "shc-g") { if ($("shc-dash").checked) push({ dashes: [n("shc-d", 20), n("shc-g", 12)] }); }
        });
        g.addEventListener("change", function (e) {
            var id = e.target.id;
            if (id === "shc-stroke") push({ stroke: e.target.checked }); else if (id === "shc-fill") push({ fill: e.target.checked });
            else if (id === "shc-cap") push({ cap: e.target.value }); else if (id === "shc-join") push({ join: e.target.value });
            else if (id === "shc-dash") push({ dashes: e.target.checked ? [n("shc-d", 20), n("shc-g", 12)] : null });
        });
        P.readShape = function () {
            if (!g.open) return;
            P.host("shape.inspect", {}).then(function (r) {
                var x = r.ok && r.result.layers && r.result.layers[0] ? r.result.layers[0] : null;
                $("shc-state").textContent = x ? x.layer + (r.result.count > 1 ? " (+" + (r.result.count - 1) + " more: changes apply to all)" : "") : "Select a shape layer.";
                if (!x || g.contains(document.activeElement)) return;
                function set(id, v) { $(id).value = v; if ($(id).nextElementSibling && $(id).type === "range") $(id).nextElementSibling.textContent = Math.round(v); }
                $("shc-stroke").checked = !!(x.stroke && x.stroke.enabled); $("shc-fill").checked = !!(x.fill && x.fill.enabled);
                if (x.stroke) { set("shc-w", x.stroke.width); set("shc-o", x.stroke.opacity); if (x.stroke.color) $("shc-sc").value = P.hex(x.stroke.color.slice(0, 3)); if (x.stroke.cap) $("shc-cap").value = x.stroke.cap; if (x.stroke.join) $("shc-join").value = x.stroke.join; $("shc-dash").checked = !!x.stroke.dashes; if (x.stroke.dashes) { $("shc-d").value = x.stroke.dashes[0]; $("shc-g").value = x.stroke.dashes[1]; } }
                if (x.fill && x.fill.color) $("shc-fc").value = P.hex(x.fill.color.slice(0, 3));
                if (x.trim) { set("shc-ts", x.trim.start); set("shc-te", x.trim.end); set("shc-to", x.trim.offset); }
            });
        };
    }

    // ================= generators: counter, subtitles, rigs
    function parseSrt(text) {
        var out = [], blocks = text.replace(/\r/g, "").split(/\n\s*\n/), i;
        function tc(s) { var m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / Math.pow(10, m[4].length) : null; }
        for (i = 0; i < blocks.length; i++) {
            var lines = blocks[i].split("\n").filter(function (l) { return l.trim() !== ""; }), k = lines[0] && /-->/.test(lines[0]) ? 0 : 1;
            if (!lines[k] || !/-->/.test(lines[k])) continue;
            var parts = lines[k].split("-->"), a = tc(parts[0]), b = tc(parts[1] || ""), txt = lines.slice(k + 1).join("\n").replace(/<[^>]+>/g, "").replace(/\{[^}]+\}/g, "").trim();
            if (a !== null && b !== null && b > a && txt) out.push({ start: a, end: b, text: txt });
        }
        return out;
    }
    P.parseSrt = parseSrt;
    function generators() {
        addGroup("text", "tx.counter", "Number counter", "<div class='bar'><span class='lbl'>From</span><input type='number' id='cn-from' value='0'><span class='lbl'>to</span><input type='number' id='cn-to' value='1000'><span class='lbl'>in</span><input type='number' id='cn-fr' value='60' min='1'><span class='lbl'>frames</span></div>" +
            "<div class='bar'><span class='lbl'>Decimals</span><input type='number' id='cn-dec' value='0' min='0' max='4'><select id='cn-grp' title='Thousands grouping'><option value='comma'>1,000</option><option value='none'>1000</option><option value='dot'>1.000</option><option value='indian'>1,00,000</option></select><input type='text' id='cn-pre' placeholder='Prefix e.g. $' style='max-width:90px'><input type='text' id='cn-suf' placeholder='Suffix e.g. %' style='max-width:90px'><button class='primary' id='cn-go'>Create counter</button></div>", false);
        $("cn-go").onclick = function () { P.runNote("text.counter", { from: n("cn-from", 0), to: n("cn-to", 100), durationFrames: n("cn-fr", 60), decimals: n("cn-dec", 0), prefix: $("cn-pre").value, suffix: $("cn-suf").value, grouping: $("cn-grp").value, at: "playhead" }, "Number counter", "text"); };

        addGroup("text", "tx.srt", "Subtitles from an SRT file", "<p class='note'>One text layer per subtitle, timed to the file, placed in the caption-safe area.</p><div class='bar'><button id='srt-pick'>Choose .srt file…</button><select id='srt-pos'><option value='bottom'>Bottom</option><option value='center'>Centre</option><option value='top'>Top</option></select><span class='lbl'>Size</span><input type='number' id='srt-size' value='60' min='8'><input type='color' id='srt-col' value='#ffffff'><button class='primary' id='srt-go' disabled>Add to comp</button></div><div id='srt-info' class='out'></div>", false);
        var entries = [];
        $("srt-pick").onclick = function () {
            var r = window.cep.fs.showOpenDialog(false, false, "Choose a subtitle file", "", ["srt", "txt"]); if (r.err || !r.data.length) return;
            try { entries = parseSrt(fs.readFileSync(r.data[0], "utf8")); } catch (e) { entries = []; }
            $("srt-go").disabled = !entries.length;
            P.out("srt-info", entries.length ? "<span class='ok'>" + entries.length + " subtitles</span>, " + entries[0].start.toFixed(2) + " s to " + entries[entries.length - 1].end.toFixed(2) + " s. First: “" + esc(entries[0].text.slice(0, 60)) + "”" + (entries.length > 400 ? "<div class='warn'>More than 400: only the first 400 will be added in one go.</div>" : "") : "<span class='bad'>No subtitles could be read from that file.</span>");
        };
        $("srt-go").onclick = function () { P.runNote("subs.import", { entries: entries.slice(0, 400), size: n("srt-size", 60), color: rgb($("srt-col").value), position: $("srt-pos").value }, "Subtitles", "text"); };

        var rigs = [
            { id: "each", cmd: "layer.precomposeEach", label: "Precomp each", icon: "precomp", tip: "Precompose every selected layer into its own comp" },
            { id: "luma", cmd: "layer.lumaMatte", label: "Luma matte", icon: "adjustment", args: { invert: false }, tip: "Select two layers: the upper becomes the luma matte of the lower" },
            { id: "msplit", cmd: "mask.split", label: "Split masks", icon: "split", tip: "One copy of the layer per mask" },
            { id: "track", cmd: "path.track", label: "Follow path", icon: "motion", args: { progressKeys: true }, tip: "Select a layer and a layer with a mask or shape path: the first follows the path" },
            { id: "orbit", cmd: "rig.orbit", label: "Orbit ring", icon: "loop", args: { radius: 600, spin: true }, tip: "Arrange three or more layers on a spinning 3D ring" },
            { id: "extr", cmd: "fake.extrude", label: "3D depth", icon: "cube", args: { depth: 20 }, tip: "Stacked copies behind a text or shape layer for a fake extrusion" },
            { id: "glass", cmd: "look.glass", label: "Glass card", icon: "rect", args: function () { return { blur: 40, stroke: true, toSelected: false }; }, tip: "Frosted-glass card in the middle of the frame (Shift-click: one per selected layer)", fn: null },
            { id: "glassx", cmd: "look.glass.remove", label: "Remove glass", icon: "trash", tip: "Delete the glass layers this tool made in this comp" }
        ];
        var g = addGroup("layers", "ly.rigs", "Rigs and generators", tilesHtml(rigs), false);
        g.addEventListener("click", function (e) { var b = e.target.closest("[data-x='glass']"); if (b && e.shiftKey) { e.stopPropagation(); P.runNote("look.glass", { blur: 40, stroke: true, toSelected: true }, "Glass card", "layers"); } }, true);
        wireTiles(g, rigs, "layers");

        var cz = addGroup("comps", "cp.resize", "Resize this comp", "<div class='bar'><input type='number' id='cz-w' value='1080' min='4'><span class='lbl'>×</span><input type='number' id='cz-h' value='1920' min='4'><label class='chk' style='margin:0 4px'><input type='checkbox' id='cz-scale' checked>Scale layers to fit</label><button class='primary' id='cz-go'>Resize</button></div><div class='chips'>" + [["1920×1080", 1920, 1080], ["1080×1920", 1080, 1920], ["1080×1080", 1080, 1080], ["3840×2160", 3840, 2160], ["1280×720", 1280, 720]].map(function (p) { return "<button class='chip' data-w='" + p[1] + "' data-h='" + p[2] + "'>" + p[0] + "</button>"; }).join("") + "</div>", false);
        cz.addEventListener("click", function (e) { var w = e.target.getAttribute("data-w"); if (w) { $("cz-w").value = w; $("cz-h").value = e.target.getAttribute("data-h"); } });
        $("cz-go").onclick = function () { P.runNote("comp.resize", { width: n("cz-w", 1920), height: n("cz-h", 1080), scaleLayers: $("cz-scale").checked }, "Resize comp", "comps"); };
    }

    // ================= clipboard image, reference viewer, purge
    function pasteImage() {
        var out = P.dataPath("cache", "paste-" + Date.now().toString(36) + ".png");
        // PowerShell reads the clipboard image and writes a PNG: one short helper call, only when the button is pressed
        var ps = "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $i=[Windows.Forms.Clipboard]::GetImage(); if($i){$i.Save('" + out.replace(/'/g, "''") + "',[Drawing.Imaging.ImageFormat]::Png); 'ok'} else {'none'}";
        P.status("Reading the clipboard…");
        return P.exec("powershell.exe", ["-NoProfile", "-STA", "-Command", ps], 20000).then(function (r) {
            if (r.stdout.indexOf("ok") < 0 || !fs.existsSync(out)) { P.status("There is no image on the clipboard (copy an image first)", "warn"); return; }
            var keep = P.dataPath("pasted"); P.ensureDir(keep); var dst = path.join(keep, path.basename(out)); fs.renameSync(out, dst);
            return P.runNote("project.importFile", { path: dst.replace(/\\/g, "/"), addToComp: true }, "Paste image", "project");
        });
    }
    function extras() {
        var tools = [
            { id: "paste", label: "Paste image", icon: "image", tip: "Import the image on the clipboard and add it to the comp", fn: pasteImage },
            { id: "purge", label: "Purge memory", icon: "broom", tip: "Free After Effects' RAM and disk caches. This also clears the undo history, so it asks first.", fn: function (b) { var l = b.querySelector(".tl"); if (l.textContent !== "Clears undo: sure?") { l.textContent = "Clears undo: sure?"; setTimeout(function () { l.textContent = "Purge memory"; }, 4000); return; } l.textContent = "Purge memory"; P.runNote("system.purge", {}, "Purge memory", "project"); } },
            { id: "scan", label: "Scan expressions", icon: "expression", tip: "List the expressions on the selected layers", fn: function () { P.run("expr.scan", {}, { label: "Scan expressions" }).then(function (r) { if (!r.ok) return; var ex = r.result.expressions || []; P.note(ex.length ? "<div><b>" + ex.length + " expression(s)</b></div>" + ex.slice(0, 20).map(function (x) { return "<div class='item'><div class='t'><b>" + esc(x.layer + " · " + x.property) + "</b></div><div class='m' style='font-family:Consolas,monospace'>" + esc(String(x.expression).slice(0, 300)) + "</div></div>"; }).join("") : "<span class='hint'>No expressions on the selected layers.</span>", "project"); }); } }
        ];
        var g = addGroup("project", "pr.extra", "Import and memory", tilesHtml(tools), true, true); wireTiles(g, tools, "project");

        var rv = addGroup("comps", "cp.ref", "Reference viewer", "<div id='rv-drop' class='empty' style='cursor:pointer'>Drop a video or image here, or click to choose one. It plays inside the panel for reference only.</div><div id='rv-wrap' hidden><div class='mstage'><video id='rv-video' style='width:100%;display:block' muted></video><img id='rv-img' style='width:100%;display:none' alt=''></div><div class='bar'><button id='rv-play'>Play</button><button id='rv-back' title='One frame back'>◀</button><button id='rv-fwd' title='One frame forward'>▶</button><button id='rv-in' title='Mark in'>In</button><button id='rv-out' title='Mark out'>Out</button><button id='rv-loop' aria-pressed='false' title='Loop between in and out'>Loop</button><span class='lbl' id='rv-time'>0.00</span><span class='grow'></span><button id='rv-import' title='Import this file into the project'>Import</button><button id='rv-close'>Close</button></div></div>", false);
        var v = $("rv-video"), file = null, inT = 0, outT = 0;
        function open(f) {
            file = f; var url = "file:///" + f.replace(/\\/g, "/"), isImg = /\.(png|jpe?g|gif|webp|bmp)$/i.test(f);
            $("rv-drop").hidden = true; $("rv-wrap").hidden = false; $("rv-img").style.display = isImg ? "block" : "none"; v.style.display = isImg ? "none" : "block";
            if (isImg) $("rv-img").src = url; else { v.src = url; v.onerror = function () { P.status("This panel's browser cannot decode that video format; images and most MP4/WebM files work", "warn"); }; v.onloadedmetadata = function () { inT = 0; outT = v.duration; }; }
        }
        $("rv-drop").onclick = function () { var r = window.cep.fs.showOpenDialog(false, false, "Choose a reference file", "", ["mp4", "webm", "mov", "png", "jpg", "jpeg", "gif", "webp"]); if (!r.err && r.data.length) open(r.data[0]); };
        rv.addEventListener("dragover", function (e) { e.preventDefault(); }); rv.addEventListener("drop", function (e) { e.preventDefault(); var f = e.dataTransfer.files[0]; if (f && f.path) open(f.path); });
        $("rv-play").onclick = function () { if (v.paused) { v.play(); $("rv-play").textContent = "Pause"; } else { v.pause(); $("rv-play").textContent = "Play"; } };
        $("rv-back").onclick = function () { v.pause(); v.currentTime = Math.max(0, v.currentTime - 1 / 30); }; $("rv-fwd").onclick = function () { v.pause(); v.currentTime = Math.min(v.duration || 0, v.currentTime + 1 / 30); };
        $("rv-in").onclick = function () { inT = v.currentTime; P.status("In at " + inT.toFixed(2) + " s"); }; $("rv-out").onclick = function () { outT = v.currentTime; P.status("Out at " + outT.toFixed(2) + " s"); };
        $("rv-loop").onclick = function () { $("rv-loop").setAttribute("aria-pressed", String($("rv-loop").getAttribute("aria-pressed") !== "true")); };
        v.addEventListener("timeupdate", function () { $("rv-time").textContent = v.currentTime.toFixed(2) + " s"; if ($("rv-loop").getAttribute("aria-pressed") === "true" && outT > inT && v.currentTime >= outT) v.currentTime = inT; });
        $("rv-import").onclick = function () { if (file) P.runNote("project.importFile", { path: file.replace(/\\/g, "/"), addToComp: false }, "Import reference", "comps"); };
        $("rv-close").onclick = function () { v.pause(); v.removeAttribute("src"); $("rv-wrap").hidden = true; $("rv-drop").hidden = false; file = null; };
    }

    // ================= easing side (in / out / both) + precomp-each already in rigs
    function easeSide() {
        var bar = document.createElement("div"); bar.className = "bar"; bar.innerHTML = "<span class='lbl'>Apply to</span>" + [["both", "Both sides"], ["out", "Out of key"], ["in", "Into key"]].map(function (s, i) { return "<button class='chip' data-side='" + s[0] + "' aria-pressed='" + (i === 0) + "'>" + s[1] + "</button>"; }).join("");
        var grid = $("ease-grid"); grid.parentNode.insertBefore(bar, grid);
        bar.addEventListener("click", function (e) { var s = e.target.getAttribute("data-side"); if (!s) return; P.easeSide = s; [].forEach.call(bar.querySelectorAll(".chip"), function (c) { c.setAttribute("aria-pressed", String(c === e.target)); }); });
        P.easeSide = "both";
    }

    P.addGroup = addGroup; P.tilesHtml = tilesHtml; P.wireTiles = wireTiles; // shared with retime-ui, templates-ui, curves, interp-ui
    P.initStudioMore = function () {
        [inspector, fxManager, shapeControls, generators, extras, easeSide].forEach(function (f) { try { f(); } catch (e) { console.error(e); if (window.onerror) window.onerror("more: " + e.message, "studio-more.js", 0); } });
        P.onCtx(function () { if (!document.querySelector('[data-view="shapes"]').hidden && P.readShape) P.readShape(); });
    };
})(AEWP);
