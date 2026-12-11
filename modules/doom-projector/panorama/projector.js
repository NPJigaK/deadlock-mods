// Deadlock Doom projector: a manual, layout-declared Panorama HTML bridge.
//
// The stock hideout label layout is shared by several world panels. This
// script therefore refuses to navigate an HTML panel until the current panel
// is proven to be the Watch label (or an explicitly marked custom surface).
// The page URL is supplied by $.DeadlockDoomProjectorConfig at assembly time.
(function () {
  "use strict";

  var host = typeof $ !== "undefined" ? $ : null;
  var VERSION = "0.4.0";
  var BRIDGE_KEYS = {
    key_up: "forward", key_down: "back", key_left: "left", key_right: "right",
    key_space: "fire", key_e: "use", key_w: "forward", key_s: "back",
    key_a: "strafe-left", key_d: "strafe-right"
  };
  var DEFAULTS = {
    enabled: true,
    mode: "stock-watch",
    pageUrl: "",
    pageParams: {},
    htmlPanelId: "DeadlockDoomProjectorHTML",
    nativePatternId: "DeadlockDoomProjectorPattern",
    activationId: "DeadlockDoomProjectorActivate",
    closeId: "DeadlockDoomProjectorClose",
    watchRootId: "Watch",
    watchClass: "watch",
    watchLabelClass: "hideoutLabel",
    surfaceId: "DeadlockDoomProjectorSurface",
    surfaceClass: "doom-projector-surface",
    width: "100%",
    height: "100%",
    opacity: "1",
    focusOnOpen: true,
    previewOnLoad: false,
    clearOnClose: true,
    monitorMs: 250,
    activateEvent: "",
    closeEvent: ""
  };

  function asObject(value) {
    return value && typeof value === "object" ? value : {};
  }

  function text(value, fallback) {
    return value == null ? fallback : String(value);
  }

  function numberOr(value, fallback) {
    var parsed = Number(value);
    return isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  function normalizeMode(value) {
    var mode = text(value, DEFAULTS.mode).toLowerCase();
    if (mode === "watch" || mode === "stock") return "stock-watch";
    if (mode === "dedicated" || mode === "surface") return "dedicated-surface";
    if (mode === "auto") return "auto";
    return mode === "dedicated-surface" ? mode : "stock-watch";
  }

  function normalizeConfig(source) {
    source = asObject(source);
    var config = {};
    var key;
    for (key in DEFAULTS) config[key] = DEFAULTS[key];
    for (key in source) config[key] = source[key];
    config.enabled = source.enabled !== false;
    config.mode = normalizeMode(source.mode);
    config.pageUrl = text(source.pageUrl, "");
    config.pageParams = asObject(source.pageParams);
    config.htmlPanelId = text(source.htmlId || source.htmlPanelId || source.panelId,
      DEFAULTS.htmlPanelId);
    config.nativePatternId = text(source.nativePatternId || source.patternId,
      DEFAULTS.nativePatternId);
    config.activationId = text(source.activationId, DEFAULTS.activationId);
    config.closeId = text(source.closeId, DEFAULTS.closeId);
    config.watchRootId = text(source.watchRootId, DEFAULTS.watchRootId);
    config.watchClass = text(source.watchClass, DEFAULTS.watchClass);
    config.watchLabelClass = text(source.watchLabelClass, DEFAULTS.watchLabelClass);
    config.surfaceId = text(source.surfaceId, DEFAULTS.surfaceId);
    config.surfaceClass = text(source.surfaceClass, DEFAULTS.surfaceClass);
    config.width = text(source.width, DEFAULTS.width);
    config.height = text(source.height, DEFAULTS.height);
    config.opacity = text(source.opacity, DEFAULTS.opacity);
    config.focusOnOpen = source.focusOnOpen !== false;
    config.previewOnLoad = source.previewOnLoad === true;
    config.inputBridge = source.inputBridge === true;
    config.clearOnClose = source.clearOnClose !== false;
    config.monitorMs = numberOr(source.monitorMs, DEFAULTS.monitorMs);
    config.activateEvent = text(source.activateEvent, "");
    config.closeEvent = text(source.closeEvent, "");
    return config;
  }

  function validPanel(panel) {
    if (!panel) return false;
    try {
      return typeof panel.IsValid !== "function" || panel.IsValid();
    } catch (error) {
      return false;
    }
  }

  function panelId(panel) {
    try { return panel && panel.id ? String(panel.id) : ""; }
    catch (error) { return ""; }
  }

  function parentOf(panel) {
    if (!panel) return null;
    try {
      return typeof panel.GetParent === "function" ? panel.GetParent() : null;
    } catch (error) {
      return null;
    }
  }

  function hasClass(panel, name) {
    if (!panel || !name) return false;
    try {
      return typeof panel.BHasClass === "function" && !!panel.BHasClass(name);
    } catch (error) {
      return false;
    }
  }

  function findById(root, id) {
    if (!validPanel(root) || !id) return null;
    if (panelId(root) === id) return root;
    try {
      if (typeof root.FindChildTraverse === "function") {
        var nested = root.FindChildTraverse(id);
        if (validPanel(nested)) return nested;
      }
      if (typeof root.FindChild === "function") {
        var direct = root.FindChild(id);
        if (validPanel(direct)) return direct;
      }
    } catch (error) {}
    return null;
  }

  function safeStyle(panel, property, value) {
    try {
      if (panel && panel.style) panel.style[property] = value;
    } catch (error) {}
  }

  function safeMessage(event, data) {
    var payload = {version: VERSION, event: event, data: data || {}};
    try {
      if (host && typeof host.Msg === "function") {
        host.Msg("[DOOM_PROJECTOR] " + JSON.stringify(payload));
      }
    } catch (error) {}
  }

  function httpsError(url) {
    if (!url) return "";
    if (!/^https:\/\/[^\s]+$/i.test(url)) return "page_url_must_be_https";
    return "";
  }

  function encodedQueryPart(value) {
    try { return encodeURIComponent(String(value)); }
    catch (error) { return ""; }
  }

  function appendQuery(url, params) {
    var pairs = [];
    var key;
    var value;
    for (key in params) {
      value = params[key];
      if (value == null || value === "") continue;
      if (typeof value === "object") {
        try { value = JSON.stringify(value); }
        catch (error) { continue; }
      }
      pairs.push(encodedQueryPart(key) + "=" + encodedQueryPart(value));
    }
    if (!pairs.length) return url;
    var hashIndex = url.indexOf("#");
    var base = hashIndex < 0 ? url : url.slice(0, hashIndex);
    var hash = hashIndex < 0 ? "" : url.slice(hashIndex);
    var separator = base.indexOf("?") < 0 ? "?" :
      (/[?&]$/.test(base) ? "" : "&");
    return base + separator + pairs.join("&") + hash;
  }

  function inspectGate(context, config) {
    // The engine may load the layout into an existing world-panel container.
    // Its script context is then the parent of the dedicated layout root.
    var surface = config.mode !== "stock-watch" && findById(context, config.surfaceId);
    if (surface) context = surface;
    var trace = [];
    var node = context;
    var depth = 0;
    while (validPanel(node) && depth < 40) {
      var id = panelId(node);
      var watchRoot = !!config.watchRootId && id === config.watchRootId;
      var watchClass = hasClass(node, config.watchClass);
      var labelClass = hasClass(node, config.watchLabelClass);
      var surfaceId = !!config.surfaceId && id === config.surfaceId;
      var surfaceClass = hasClass(node, config.surfaceClass);
      trace.push({
        id: id,
        watchRoot: watchRoot,
        watchClass: watchClass,
        watchLabelClass: labelClass,
        surfaceId: surfaceId,
        surfaceClass: surfaceClass
      });

      var stock = watchRoot || (watchClass && labelClass);
      var dedicated = surfaceId || surfaceClass;
      if (config.mode === "stock-watch" && stock) {
        return {allowed: true, mode: "stock-watch", owner: node, trace: trace};
      }
      if (config.mode === "dedicated-surface" && dedicated) {
        return {allowed: true, mode: "dedicated-surface", owner: node, trace: trace};
      }
      if (config.mode === "auto" && dedicated) {
        return {allowed: true, mode: "dedicated-surface", owner: node, trace: trace};
      }
      if (config.mode === "auto" && stock) {
        return {allowed: true, mode: "stock-watch", owner: node, trace: trace};
      }
      node = parentOf(node);
      depth += 1;
    }
    return {
      allowed: false,
      mode: "",
      owner: null,
      trace: trace,
      reason: config.mode === "dedicated-surface" ?
        "dedicated_surface_gate_missing" : "watch_gate_missing"
    };
  }

  function createController() {
    var config = normalizeConfig(host && host.DeadlockDoomProjectorConfig);
    var context = null;
    try {
      context = host && typeof host.GetContextPanel === "function" ?
        host.GetContextPanel() : null;
    } catch (error) { context = null; }

    var state = {
      version: VERSION,
      status: "initializing",
      reason: "",
      mode: "",
      contextId: panelId(context),
      ownerId: "",
      htmlPanelId: config.htmlPanelId,
      nativePatternId: config.nativePatternId,
      activationId: config.activationId,
      pageUrlConfigured: !!config.pageUrl,
      pageUrlError: httpsError(config.pageUrl),
      pageReady: false,
      active: false,
      inputCaptured: false,
      inputBridge: config.inputBridge,
      generation: 0,
      openedAtMs: 0,
      lastTitle: "",
      gateTrace: []
    };
    var gate = null;
    var activePanel = null;
    var activationPanel = null;
    var closePanel = null;
    var disposed = false;
    var monitorScheduled = false;
    var titleRegisteredFor = null;
    var eventsRegistered = false;
    var shortcutRegistered = false;
    var bridgeKeysRegistered = false;
    var previewOpened = false;
    var lastToggleAt = -Infinity;
    var freeCursorRequested = false;
    var bridgeStarted = false;
    var bridgeSequence = 0;
    var lastBridgeAction = "";
    var lastBridgeInputAt = -Infinity;
    var armRetries = 0;
    var armScheduled = false;

    function updateGate() {
      gate = inspectGate(context, config);
      state.gateTrace = gate.trace;
      state.mode = gate.mode;
      state.ownerId = panelId(gate.owner);
      if (!gate.allowed && !state.active) {
        state.status = config.enabled ? "blocked" : "disabled";
        state.reason = config.enabled ? gate.reason : "disabled_by_config";
      }
      return gate;
    }

    function searchRoot() {
      return gate && gate.owner ? gate.owner : context;
    }

    function findConfigured(id) {
      if (!id) return null;
      var owner = searchRoot();
      return findById(owner, id) || findById(context, id);
    }

    function consumeTitle(panel, title) {
      if (activePanel !== panel || typeof title !== "string" || !title) return;
      if (title.length > 256) title = title.slice(0, 256);
      if (state.lastTitle === title || title === "about:blank") return;
      state.lastTitle = title;
      if (title === "DOOM_PROJECTOR|READY") {
        state.pageReady = true;
        safeMessage("page_ready", {mode: state.mode, panelId: panelId(panel)});
        startBridge();
      } else if (title === "DOOM_PROJECTOR|EXIT") {
        if (state.pageReady) close("page_exit");
      } else {
        safeMessage("page_title", {title: title});
        if (config.inputBridge && title === "DOOM_PROJECTOR|DOOM_READY") {
          state.pageReady = true;
          startBridge();
        }
      }
    }

    function registerTitleHandlers(panel) {
      if (!validPanel(panel) || titleRegisteredFor === panel || !host) return;
      titleRegisteredFor = panel;
      function eventHandler() {
        var index;
        for (index = 0; index < arguments.length; index += 1) {
          var arg = arguments[index];
          if (typeof arg === "string") consumeTitle(panel, arg);
          else if (arg && typeof arg.title === "string") consumeTitle(panel, arg.title);
        }
      }
      try {
        if (typeof host.RegisterEventHandler === "function") {
          host.RegisterEventHandler("HTMLTitle", panel, eventHandler);
        }
      } catch (error) {}
      try {
        if (typeof host.RegisterForUnhandledEvent === "function") {
          host.RegisterForUnhandledEvent("HTMLTitle", function (panelArg, title) {
            if (panelArg === panel) consumeTitle(panel, title);
          });
        }
      } catch (error) {}
    }

    function bindActivate(panel, callback) {
      if (!validPanel(panel)) return false;
      try {
        if (typeof panel.SetPanelEvent === "function") {
          panel.SetPanelEvent("onactivate", callback);
          return true;
        }
      } catch (error) {}
      try {
        if (host && typeof host.RegisterEventHandler === "function") {
          host.RegisterEventHandler("Activated", panel, callback);
          return true;
        }
      } catch (error) {}
      return false;
    }

    function wireControls() {
      if (!gate || !gate.allowed) return;
      var foundActivation = findConfigured(config.activationId);
      if (foundActivation && foundActivation !== activationPanel &&
          bindActivate(foundActivation, function () { activate("button"); })) {
        activationPanel = foundActivation;
      }
      var foundClose = findConfigured(config.closeId);
      if (foundClose && foundClose !== closePanel &&
          bindActivate(foundClose, function () { close("button"); })) {
        closePanel = foundClose;
      }
    }

    function setControlVisible(panel, visible) {
      if (!validPanel(panel)) return;
      try { panel.visible = !!visible; } catch (error) {}
      safeStyle(panel, "visibility", visible ? "visible" : "collapse");
    }

    function setAcceptsFocus(panel, enabled) {
      try {
        if (typeof panel.SetAcceptsFocus === "function") panel.SetAcceptsFocus(enabled);
        else panel.acceptsfocus = enabled;
      } catch (error) {}
    }

    function setIgnoreCursor(panel, ignore) {
      try {
        if (typeof panel.SetIgnoreCursor === "function") panel.SetIgnoreCursor(ignore);
      } catch (error) {}
    }

    function requestInputFocus(panel, generation) {
      function focus() {
        if (!state.active || state.generation !== generation || !validPanel(panel)) return;
        try {
          if (typeof panel.SetFocus === "function") panel.SetFocus();
          if (typeof host.DispatchEvent === "function") host.DispatchEvent("SetInputFocus", panel);
          safeMessage("focus_requested", {panelId: panelId(panel)});
        } catch (error) {
          safeMessage("focus_error", {message: String(error)});
        }
      }
      if (typeof host.Schedule === "function") host.Schedule(0.05, focus);
      else focus();
    }

    function dropInputFocus(panel) {
      try {
        if (typeof host.DispatchEvent === "function") host.DispatchEvent("DropInputFocus");
        else if (typeof panel.DropInputFocus === "function") panel.DropInputFocus();
      } catch (error) {
        safeMessage("focus_error", {message: String(error)});
      }
    }

    function setFreeCursor(enabled) {
      if (typeof host.DispatchEvent !== "function" ||
          (enabled ? state.mode !== "dedicated-surface" : !freeCursorRequested)) return;
      freeCursorRequested = enabled;
      try {
        host.DispatchEvent("CitadelConCommand", enabled ? "hud_free_cursor 1" : "hud_free_cursor -1");
      } catch (error) {
        safeMessage("cursor_error", {message: String(error)});
      }
    }

    function captureInput(panel) {
      if (!config.focusOnOpen || !config.pageUrl || state.inputCaptured) return;
      state.inputCaptured = true;
      panel.hittest = true;
      setIgnoreCursor(panel, false);
      setFreeCursor(true);
      var owner = searchRoot();
      safeMessage("input_capture", {
        bridge: config.inputBridge,
        panelId: panelId(panel),
        ownerHitTest: owner.hittest,
        ownerHitTestChildren: owner.hittestchildren,
        width: panel.actuallayoutwidth,
        height: panel.actuallayoutheight,
        ignoreCursorApi: typeof panel.SetIgnoreCursor === "function"
      });
      if (config.inputBridge) {
        registerBridgeShortcuts();
        startBridge();
      } else {
        setAcceptsFocus(panel, true);
        requestInputFocus(panel, state.generation);
      }
    }

    function showPanel(panel) {
      panel.visible = true;
      safeStyle(panel, "visibility", "visible");
      safeStyle(panel, "opacity", config.opacity);
      safeStyle(panel, "width", config.width);
      safeStyle(panel, "height", config.height);
      try { panel.hittest = false; } catch (error) {}
      if (config.pageUrl) setIgnoreCursor(panel, true);
    }

    function hidePanel(panel) {
      if (!validPanel(panel)) return;
      try { panel.hittest = false; } catch (error) {}
      if (config.pageUrl) setIgnoreCursor(panel, true);
      setAcceptsFocus(panel, false);
      try { panel.visible = false; } catch (error) {}
      safeStyle(panel, "visibility", "collapse");
      if (config.clearOnClose) {
        try { if (typeof panel.SetURL === "function") panel.SetURL("about:blank"); }
        catch (error) {}
      }
    }

    function pageUrl() {
      var params = {};
      var key;
      for (key in config.pageParams) params[key] = config.pageParams[key];
      if (params.projector == null) params.projector = "deadlock-doom";
      if (params.panel_id == null) params.panel_id = config.htmlPanelId;
      return appendQuery(config.pageUrl, params);
    }

    function sendBridgeAction(action) {
      if (!config.inputBridge || !state.active || !state.inputCaptured || !state.pageReady ||
          !validPanel(activePanel) || !ownerIsVisible(searchRoot())) return false;
      if (action === "start") {
        if (bridgeStarted) return false;
        bridgeStarted = true;
      } else if (!bridgeStarted || !/^(forward|back|left|right|fire|use|strafe-left|strafe-right)$/.test(action)) {
        return false;
      }
      var seq = ++bridgeSequence;
      try {
        activePanel.SetURL(pageUrl().split("#")[0] + "#dp=" + seq + "," + action);
        safeMessage("bridge_send", {sequence: seq, action: action});
        return true;
      } catch (error) {
        if (action === "start") bridgeStarted = false;
        safeMessage("bridge_error", {sequence: seq, action: action, message: String(error)});
        return false;
      }
    }

    function startBridge() {
      if (!bridgeStarted) sendBridgeAction("start");
    }

    function ownerIsVisible(owner) {
      var node = owner;
      for (var depth = 0; validPanel(node) && depth < 40; depth += 1) {
        if (node.visible === false) return false;
        node = parentOf(node);
      }
      return validPanel(owner);
    }

    function bindShortcut(key, callback) {
      for (var i = 0; i < 2; i += 1) {
        try { host.RegisterKeyBind(i === 0 ? context : "", key, callback); }
        catch (error) { safeMessage("shortcut_error", {key: key, message: String(error)}); }
      }
    }

    function registerBridgeShortcuts() {
      if (bridgeKeysRegistered || typeof host.RegisterKeyBind !== "function") return;
      bridgeKeysRegistered = true;
      function bridgeKeyHandler(action) {
        return function () {
          if (disposed || !state.inputCaptured) return false;
          var now = Date.now();
          if (lastBridgeAction === action && now - lastBridgeInputAt < 24) return true;
          if (!sendBridgeAction(action)) return false;
          lastBridgeAction = action;
          lastBridgeInputAt = now;
          return true;
        };
      }
      for (var key in BRIDGE_KEYS) bindShortcut(key, bridgeKeyHandler(BRIDGE_KEYS[key]));
    }

    function registerShortcut() {
      if (shortcutRegistered || state.mode !== "dedicated-surface" || typeof host.RegisterKeyBind !== "function") return;
      shortcutRegistered = true;
      function onToggle() {
        if (disposed) return;
        var current = inspectGate(context, config);
        if (!current.allowed || !ownerIsVisible(current.owner)) return;
        var now = Date.now();
        if (now - lastToggleAt < 200) return;
        lastToggleAt = now;
        if (state.active && (state.inputCaptured || !config.pageUrl)) close("shortcut");
        else activate("shortcut");
      }
      bindShortcut("key_f8", onToggle);
      if (typeof host.RegisterForUnhandledEvent === "function") {
        try {
          host.RegisterForUnhandledEvent("CitadelActiveHideoutConnectionChanged", function () {
            if (state.active) close("hideout_connection_changed");
          });
        } catch (error) {}
      }
    }

    function scheduleMonitor() {
      if (monitorScheduled || disposed || !host || typeof host.Schedule !== "function") return;
      if (!state.active) return;
      monitorScheduled = true;
      try {
        host.Schedule(config.monitorMs / 1000, function () {
          monitorScheduled = false;
          if (disposed) return;
          if (state.active) {
            var current = updateGate();
            if (!current.allowed) {
              close("gate_lost");
            } else if (!validPanel(activePanel)) {
              close("active_panel_lost");
            } else {
              try {
                if (!ownerIsVisible(current.owner)) close("owner_hidden");
                else if (config.pageUrl) consumeTitle(activePanel, activePanel.title);
              } catch (error) {}
            }
          }
          if (state.active) scheduleMonitor();
        });
      } catch (error) {
        monitorScheduled = false;
      }
    }

    function activate(cause, shouldCapture) {
      if (disposed) return false;
      var current = updateGate();
      wireControls();
      if (!config.enabled) {
        state.status = "disabled";
        state.reason = "disabled_by_config";
        safeMessage("blocked", {reason: state.reason});
        return false;
      }
      if (!current.allowed) {
        state.status = "blocked";
        state.reason = current.reason;
        safeMessage("blocked", {reason: state.reason, trace: current.trace});
        return false;
      }
      if (state.pageUrlError) {
        state.status = "blocked";
        state.reason = state.pageUrlError;
        safeMessage("blocked", {reason: state.reason});
        return false;
      }
      if (state.active && validPanel(activePanel)) {
        if (shouldCapture !== false) captureInput(activePanel);
        return true;
      }
      var panel = config.pageUrl ? findConfigured(config.htmlPanelId) :
        findConfigured(config.nativePatternId);
      var panelName = config.pageUrl ? config.htmlPanelId : config.nativePatternId;
      if (!validPanel(panel)) {
        state.status = "blocked";
        state.reason = config.pageUrl ? "declared_html_panel_missing" :
          "native_pattern_panel_missing";
        safeMessage("blocked", {reason: state.reason, panelId: panelName});
        return false;
      }
      if (config.pageUrl && typeof panel.SetURL !== "function") {
        state.status = "blocked";
        state.reason = "html_panel_not_navigable";
        safeMessage("blocked", {reason: state.reason, panelId: panelName});
        return false;
      }
      if (config.pageUrl) registerTitleHandlers(panel);
      activePanel = panel;
      state.active = true;
      state.status = "active";
      state.reason = text(cause, "manual");
      state.pageReady = false;
      state.lastTitle = "";
      bridgeStarted = false;
      state.generation += 1;
      state.openedAtMs = new Date().getTime();
      try {
        showPanel(panel);
        if (config.pageUrl) {
          if (typeof panel.SetPanelEvent === "function") {
            panel.SetPanelEvent("oncancel", function () { close("cancel"); });
          }
          panel.SetURL(pageUrl());
        }
      } catch (error) {
        activePanel = null;
        state.active = false;
        hidePanel(panel);
        setControlVisible(activationPanel, true);
        setControlVisible(closePanel, false);
        state.status = "error";
        state.reason = "html_navigation_failed";
        safeMessage("error", {reason: state.reason, message: String(error)});
        return false;
      }
      if (activePanel === panel && state.active) {
        setControlVisible(activationPanel, false);
        setControlVisible(closePanel, true);
        if (shouldCapture !== false) captureInput(panel);
      }
      safeMessage("opened", {
        mode: state.mode,
        panelId: panelId(panel),
        generation: state.generation,
        cause: state.reason,
        capture: state.inputCaptured,
        navigation: config.pageUrl ? "https" : "native_pattern"
      });
      scheduleMonitor();
      return true;
    }

    function close(reason) {
      if (disposed) return false;
      var panel = activePanel;
      activePanel = null;
      state.active = false;
      if (state.inputCaptured) {
        if (!config.inputBridge) dropInputFocus(panel);
        setFreeCursor(false);
        state.inputCaptured = false;
      }
      if (panel) {
        hidePanel(panel);
      }
      setControlVisible(activationPanel, true);
      setControlVisible(closePanel, false);
      updateGate();
      state.status = gate && gate.allowed ? "armed" : "blocked";
      state.reason = text(reason, "manual");
      state.pageReady = false;
      safeMessage("closed", {reason: state.reason});
      return true;
    }

    function arm() {
      if (disposed) return false;
      if (state.active) return true;
      updateGate();
      if (!config.enabled) {
        state.status = "disabled";
        state.reason = "disabled_by_config";
        return false;
      }
      wireControls();
      if (!gate.allowed || !activationPanel || !closePanel) {
        // A compiled include may execute before its controls have been realized.
        // Retry briefly for a dedicated layout or a matching Watch instance.
        if (!armScheduled && armRetries < 10 && host && typeof host.Schedule === "function") {
          armRetries += 1;
          armScheduled = true;
          host.Schedule(0.1, function () { armScheduled = false; arm(); });
        } else if (!armScheduled && (gate.allowed || config.mode === "dedicated-surface")) {
          state.status = "blocked";
          if (gate.allowed) state.reason = "projector_controls_missing";
          safeMessage("blocked", {reason: state.reason, contextId: state.contextId, trace: gate.trace});
        }
        return false;
      }
      setControlVisible(activationPanel, true);
      setControlVisible(closePanel, false);
      if (state.pageUrlError) {
        state.status = "blocked";
        state.reason = state.pageUrlError;
      } else {
        state.status = "armed";
        state.reason = "manual_activation_required";
      }
      if (!eventsRegistered && host && typeof host.RegisterForUnhandledEvent === "function") {
        if (config.activateEvent) {
          try {
            host.RegisterForUnhandledEvent(config.activateEvent, function () { activate("test_event"); });
          } catch (error) {}
        }
        if (config.closeEvent) {
          try {
            host.RegisterForUnhandledEvent(config.closeEvent, function () { close("test_event"); });
          } catch (error) {}
        }
        eventsRegistered = true;
      }
      safeMessage("armed", {
        mode: state.mode,
        contextId: state.contextId,
        ownerId: state.ownerId,
        panelId: config.htmlPanelId,
        activationId: config.activationId,
        shortcut: state.mode === "dedicated-surface" ? "F8" : "",
        previewOnLoad: config.previewOnLoad,
        inputBridge: config.inputBridge
      });
      registerShortcut();
      if (state.mode === "dedicated-surface" && config.previewOnLoad &&
          config.pageUrl && !previewOpened && !state.pageUrlError) {
        previewOpened = true;
        activate("preview", false);
      }
      return true;
    }

    function snapshot() {
      var copy = {};
      var key;
      for (key in state) copy[key] = state[key];
      copy.gateTrace = state.gateTrace.slice();
      copy.config = {
        mode: config.mode,
        htmlPanelId: config.htmlPanelId,
        nativePatternId: config.nativePatternId,
        activationId: config.activationId,
        closeId: config.closeId,
        surfaceId: config.surfaceId,
        surfaceClass: config.surfaceClass,
        watchRootId: config.watchRootId,
        watchClass: config.watchClass,
        watchLabelClass: config.watchLabelClass,
        width: config.width,
        height: config.height,
        clearOnClose: config.clearOnClose
      };
      return copy;
    }

    function dispose() {
      if (disposed) return;
      close("disposed");
      disposed = true;
      state.status = "disposed";
      state.reason = "disposed";
    }

    return {
      version: VERSION,
      arm: arm,
      activate: activate,
      close: close,
      state: snapshot,
      diagnostics: snapshot,
      sendBridgeAction: sendBridgeAction,
      dispose: dispose,
      _context: context
    };
  }

  if (!host) return;
  var api = createController();
  try {
    if (host.DeadlockDoomProjector && host.DeadlockDoomProjector._context === api._context &&
        typeof host.DeadlockDoomProjector.dispose === "function") {
      host.DeadlockDoomProjector.dispose();
    }
  } catch (error) {}
  host.DeadlockDoomProjector = api;
  api.arm();
})();
