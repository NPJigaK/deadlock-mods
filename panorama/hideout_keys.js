// Capture the projector's printable keys in the Hideout's main HUD.
(function () {
  "use strict";

  var context = $.GetContextPanel();
  var capture = $.CreatePanel("TextEntry", context, "DeadlockDoomHudKeys");
  var active = false;
  var cursorFreed = false;
  capture.hittest = false;
  capture.style.width = "1px";
  capture.style.height = "1px";
  capture.style.opacity = "0";

  function show(value) {
    capture.visible = value;
    capture.style.visibility = value ? "visible" : "collapse";
  }

  function log(event, data) {
    $.Msg("[DOOM_HUD_KEYS] " + JSON.stringify({event: event, data: data}));
  }

  function setActive(next) {
    if (active === next) return;
    active = next;
    if (next) {
      capture.text = "";
      show(true);
      if (typeof capture.SetAcceptsFocus === "function") capture.SetAcceptsFocus(true);
      $.DispatchEvent("CitadelConCommand", "hud_free_cursor 1");
      cursorFreed = true;
      capture.SetFocus();
      $.DispatchEvent("SetInputFocus", capture);
      log("focus", {hasKeyFocus: capture.BHasKeyFocus()});
    } else {
      if (capture.BHasKeyFocus()) $.DispatchEvent("DropInputFocus", capture);
      show(false);
      if (cursorFreed) {
        $.DispatchEvent("CitadelConCommand", "hud_free_cursor -1");
        cursorFreed = false;
      }
      log("closed", {});
    }
  }

  function forward(keys) {
    if (!keys || !active) return false;
    capture.SetAttributeString("doom_keys", keys);
    $.DispatchEvent("TextEntryChanged", capture);
    return true;
  }

  show(false);
  capture.SetPanelEvent("ontextentrychange", function () {
    if (!active) return;
    var keys = String(capture.text || "").toLowerCase();
    if (!keys) return;
    capture.text = "";
    forward(keys);
  });
  $.RegisterKeyBind(capture, "key_f8", function () { return forward("f8"); });
  $.RegisterForUnhandledEvent("TextEntryChanged", function (panel) {
    if (!panel || panel.id !== "DeadlockDoomInputBridge") return;
    setActive(panel.GetAttributeInt("doom_active", 0) === 1);
  });
  $.RegisterForUnhandledEvent("CitadelActiveHideoutConnectionChanged", function () { setActive(false); });
  log("armed", {});
})();
