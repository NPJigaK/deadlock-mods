// The companion runs Chocolate Doom and serves frames on loopback.
(function () {
    "use strict";
    var context = $.GetContextPanel();
    var frame = context.FindChildTraverse("DeadlockDoomLocalFrame");
    var back = context.FindChildTraverse("DeadlockDoomLocalBack");
    var poster = context.FindChildTraverse("DeadlockDoomProjectorActivate");
    var close = context.FindChildTraverse("DeadlockDoomProjectorClose");
    if (!frame || !back || !poster || !close) return;

    var active = false;
    var generation = 0;
    var sequence = Date.now();
    var serial = 0;
    var lastKey = {};
    var commands = [];
    var lastAction = "";
    var previous = frame;
    var loading = back;
    var keysReady = false;

    function visible(panel, value) {
        panel.visible = value;
        panel.style.visibility = value ? "visible" : "collapse";
    }

    function draw(epoch) {
        if (!active || epoch !== generation || !frame.IsValid()) return;
        if (commands.length) {
            lastAction = commands.shift();
            sequence++;
            $.Msg("[DOOM_PROJECTOR] input " + sequence + " " + lastAction);
        }
        var url = "http://127.0.0.1:18676/frame.jpg?t=" + (++serial) + "-" + generation;
        url += "&seq=" + sequence + "&action=" + lastAction;
        // Keep the completed image on top while the other panel uploads its next texture.
        loading.style.zIndex = "1";
        previous.style.zIndex = "0";
        var next = previous;
        previous = loading;
        loading = next;
        loading.SetImage(url);
        $.Schedule(0.125, function () { draw(epoch); });
    }

    function show(value) {
        if (active === value) return;
        active = value;
        generation++;
        commands = [];
        visible(poster, !value);
        visible(frame, value);
        visible(back, value);
        visible(close, value);
        if (value) {
            registerKeys();
            commands.push("start");
            draw(generation);
        }
        $.Msg("[DOOM_PROJECTOR] local renderer " + (value ? "playing" : "closed"));
    }

    function bind(key, callback) {
        function once() {
            if (!context.IsValid() || context.visible === false) return;
            var now = Date.now();
            if (now - (lastKey[key] || 0) < (key === "f8" ? 200 : 50)) return;
            lastKey[key] = now;
            return callback();
        }
        $.RegisterKeyBind(context, "key_" + key, once);
        $.RegisterKeyBind("", "key_" + key, once);
    }

    bind("f8", function () { show(!active); });
    var bindings = {
        up: "forward", down: "back", left: "left", right: "right",
        w: "forward", s: "back", a: "strafe-left", d: "strafe-right",
        space: "fire", f: "fire", e: "use"
    };
    // Function keys also work on clients whose hero bindings consume W or Space.
    bindings.f2 = "forward"; bindings.f3 = "back";
    bindings.f4 = "left"; bindings.f5 = "right";
    bindings.f6 = "fire"; bindings.f9 = "use";
    function registerKeys() {
        if (keysReady) return;
        keysReady = true;
        Object.keys(bindings).forEach(function (key) {
            bind(key, function () {
                if (!active) return false;
                if (commands.length < 4) commands.push(bindings[key]);
                return true;
            });
        });
    }
    poster.SetPanelEvent("onactivate", function () { show(true); });
    close.SetPanelEvent("onactivate", function () { show(false); });
    $.RegisterForUnhandledEvent("CitadelActiveHideoutConnectionChanged", function () { show(false); });
    var caption = poster.GetChild(0);
    if (caption) caption.text = "F8  ·  DOOM";
    $.Msg("[DOOM_PROJECTOR] local renderer armed");
})();
