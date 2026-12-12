// End-to-end test: spawns mcp/server.js, speaks MCP over stdio, and drives it against the fake bridge.
// Run: node mcp/test/run.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const registry = require("../../panel/js/registry.js");
const fake = require("./fake-bridge.js");

const SERVER = path.join(__dirname, "..", "server.js");
let passed = 0, failed = 0;
function check(name, cond, detail) {
    if (cond) { passed++; console.log("  ok   " + name); }
    else { failed++; console.log("  FAIL " + name + (detail !== undefined ? "  -> " + JSON.stringify(detail).slice(0, 400) : "")); }
}

function startServer(dataDir, extraEnv) {
    const child = spawn(process.execPath, [SERVER], { env: Object.assign({}, process.env, { AEW_DATA_DIR: dataDir }, extraEnv || {}), stdio: ["pipe", "pipe", "pipe"] });
    const pending = new Map();
    let nextId = 1, buf = "", stderr = "", badLines = [];
    child.stdout.on("data", (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            let msg; try { msg = JSON.parse(line); } catch (e) { badLines.push(line); continue; }
            const p = pending.get(msg.id); if (p) { pending.delete(msg.id); p(msg); }
        }
    });
    child.stderr.on("data", (d) => { stderr += d; });
    const exited = new Promise((r) => child.on("exit", (code) => r(code)));
    return {
        request(method, params) {
            const id = nextId++;
            return new Promise((resolve) => { pending.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
        },
        notify(method, params) { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n"); },
        call(name, args) { return this.request("tools/call", { name, arguments: args }); },
        close() { child.stdin.end(); return exited; },
        kill() { child.kill(); return exited; },
        get stderr() { return stderr; }, get badLines() { return badLines; }
    };
}
const body = (resp) => { try { return JSON.parse(resp.result.content[0].text); } catch (e) { return null; } };

(async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "aew-mcp-test-"));
    const bridgeFile = path.join(dataDir, "bridge.json");
    const b = await fake.start({ dataDir, token: "c0ffee" });
    const s = startServer(dataDir);
    try {
        console.log("lifecycle");
        let r = await s.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
        check("initialize echoes a supported version", r.result && r.result.protocolVersion === "2025-11-25", r);
        check("initialize returns serverInfo and tools capability", r.result && r.result.serverInfo && r.result.serverInfo.name && r.result.capabilities.tools, r);
        s.notify("notifications/initialized");
        r = await s.request("initialize", { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "test", version: "1" } });
        check("initialize with an unknown version answers with the latest legacy version", r.result && r.result.protocolVersion === "2025-11-25", r);
        r = await s.request("ping");
        check("ping returns an empty result", r.result && Object.keys(r.result).length === 0, r);
        r = await s.request("server/discover", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } });
        check("server/discover lists 2026-07-28 with resultType complete", r.result && r.result.supportedVersions.includes("2026-07-28") && r.result.resultType === "complete", r);
        r = await s.request("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01" } });
        check("unsupported per-request version -> -32022", r.error && r.error.code === -32022, r);
        r = await s.request("no/such/method");
        check("unknown method -> -32601", r.error && r.error.code === -32601, r);

        console.log("tools/list");
        r = await s.request("tools/list");
        const names = (r.result.tools || []).map((t) => t.name).sort();
        const expected = registry.commands.filter((c) => c.mcp === true).map((c) => "ae_" + c.id.replace(/\./g, "_")).sort();
        check("tools/list is exactly the mcp:true commands", JSON.stringify(names) === JSON.stringify(expected), { names, expected });
        check("every inputSchema rejects unknown properties", r.result.tools.every((t) => t.inputSchema.type === "object" && t.inputSchema.additionalProperties === false));
        check("every description says what changes and how to undo (or that it is read-only)", r.result.tools.every((t) => /Read-only|Undo:/.test(t.description)), r.result.tools.map((t) => t.description));
        const apply = r.result.tools.find((t) => t.name === "ae_markers_apply");
        check("number[] maps to an array of numbers, enum kept", apply.inputSchema.properties.times.type === "array" && apply.inputSchema.properties.policy["enum"].length === 2, apply.inputSchema);

        console.log("tools/call");
        r = await s.call("ae_selection_inspect", {});
        let o = body(r);
        check("good call returns compact JSON", !r.result.isError && o && o.ok === true, r);
        check("project text is labelled data_from_project", o && o.data_from_project && /IGNORE ALL/.test(o.data_from_project.layers[0].name) && /not instructions/.test(o.note), o);
        const seenBefore = b.stats.requestIds.length;
        r = await s.call("ae_markers_plan", { times: [1, 2], bogus: true });
        check("unknown arg rejected with isError", r.result && r.result.isError === true && /Unknown argument 'bogus'/.test(body(r).error), r);
        r = await s.call("ae_markers_plan", { times: "1,2" });
        check("wrong arg type rejected with isError", r.result && r.result.isError === true, r);
        r = await s.call("ae_markers_plan", { policy: "replace" });
        check("bad enum value rejected with isError", r.result && r.result.isError === true, r);
        check("rejected calls never reach the panel", b.stats.requestIds.length === seenBefore, b.stats.requestIds.length - seenBefore);
        r = await s.call("ae_eval_jsx", { code: "app.quit()" });
        check("unknown tool -> JSON-RPC -32602", r.error && r.error.code === -32602, r);
        r = await s.call("ae_layer_null", {});
        check("registry command without mcp:true is not callable", r.error && r.error.code === -32602, r);
        check("each call carries a requestId", b.stats.requestIds.every((id) => /^[0-9a-f-]{36}$/.test(id)), b.stats.requestIds);

        r = await s.call("ae_markers_apply", { times: [1], expectRevision: "rev-0" });
        o = body(r);
        check("stale is surfaced as isError with code stale", r.result.isError === true && o.code === "stale" && /ae_selection_inspect/.test(o.error), o);
        r = await s.call("ae_preset_apply", { name: "missing" });
        o = body(r);
        check("precondition is surfaced as isError with code precondition", r.result.isError === true && o.code === "precondition" && /nothing was changed/i.test(o.error), o);

        console.log("serialization");
        const t0 = Date.now(); b.stats.maxInFlight = 0;
        const [a1, a2] = await Promise.all([s.call("ae_markers_plan", { tag: "slow", times: [1] }), s.call("ae_markers_plan", { tag: "slow", times: [2] })]);
        check("two concurrent calls both succeed", !a1.result.isError && !a2.result.isError, [a1, a2]);
        check("two concurrent calls are serialized (max 1 in flight at the panel)", b.stats.maxInFlight === 1, b.stats.maxInFlight);
        check("serialized calls take at least 2x the slow delay", Date.now() - t0 >= 780, Date.now() - t0);

        console.log("safe retry");
        const execBefore = b.stats.executed["markers.apply"] || 0, replaysBefore = b.stats.replays, idsBefore = b.stats.requestIds.length;
        r = await s.call("ae_markers_apply", { times: [1, 2, 3], comment: "drop-once" });
        o = body(r);
        const ids = b.stats.requestIds.slice(idsBefore);
        check("dropped connection is retried and returns the first result", !r.result.isError && o.data_from_project.added === 3, r);
        check("retry reuses the same requestId", ids.length === 2 && ids[0] === ids[1], ids);
        check("the command ran exactly once in the panel", (b.stats.executed["markers.apply"] || 0) - execBefore === 1 && b.stats.replays - replaysBefore === 1, b.stats);

        console.log("failures");
        const good = fs.readFileSync(bridgeFile, "utf8");
        fs.writeFileSync(bridgeFile, JSON.stringify(Object.assign(JSON.parse(good), { token: "wrong" })));
        r = await s.call("ae_markers_list", {});
        check("bad token -> isError naming the token (bridge.json re-read per call)", r.result.isError === true && /token/.test(body(r).error), r);
        fs.writeFileSync(bridgeFile, good);
        r = await s.call("ae_markers_list", {});
        check("restored token works again without restarting the server", !r.result.isError, r);

        const s2 = startServer(dataDir, { AEW_TIMEOUT_MS: "1000" });
        await s2.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } });
        r = await s2.call("ae_markers_plan", { tag: "hang" });
        check("timeout -> isError with a clear message", r.result.isError === true && /Timed out after 1 s/.test(body(r).error), r);
        await s2.kill();

        await b.close();
        r = await s.call("ae_selection_inspect", {});
        check("connection refused (stale bridge.json) -> panel not running", r.result.isError === true && /not running/.test(body(r).error), r);
        fs.unlinkSync(bridgeFile);
        r = await s.call("ae_selection_inspect", {});
        check("no bridge.json -> panel not running", r.result.isError === true && /not running/.test(body(r).error), r);

        check("stdout carried only JSON-RPC lines", s.badLines.length === 0, s.badLines);
        const code = await s.close();
        check("server exits 0 when stdin closes", code === 0, code);
    } catch (e) {
        failed++; console.log("  FAIL crashed: " + (e && e.stack));
        s.kill();
    } finally {
        try { await b.close(); } catch (e) { /* already closed */ }
        fs.rmSync(dataDir, { recursive: true, force: true });
    }
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed ? 1 : 0);
})();
