// Native Panorama presentation for the bundled Doom engine.
(function () {
  "use strict";

  var context = $.GetContextPanel();
  var config = $.DeadlockDoomProjectorConfig || {};
  var tickMs = 1000 / 35;
  var drawMs = 1000 / 18;
  var bindings = {
    up: "forward", down: "back", left: "left", right: "right",
    i: "forward", k: "back", j: "strafe-left", l: "strafe-right",
    u: "left", o: "right",
    h: "fire", p: "use"
  };

  var owner, poster, title, pauseGuide, close, canvas, renderer, engine, inputBridge;
  var capabilities;
  var active = false;
  var showCloseButton = false;
  var generation = 0;
  var keybindsReady = false;
  var retries = 0;
  var lastKey = {};
  var lastGameKey = {};
  var lastTick = 0;
  var lastDraw = 0;
  var accrued = 0;
  var frames = 0;
  var lastAction = "";
  var lastAmmo;
  var paintMs = 0;
  var colorWrites = 0;
  var gradientEdges = [];
  var soundChannels = [];
  var musicHandle = 0;
  var musicSequence = -1;
  var nextMusicCheck = 0;
  var audioFailed = false;
  var loggedSounds = {};

  function log(event, details) {
    $.Msg("[DOOM_EMBEDDED] " + JSON.stringify({event: event, data: details || {}}));
  }

  function playSound(name, suffix) {
    var event = "DoomProjector." + name.toLowerCase() + suffix;
    var handle = PlayUISoundEvent(event);
    if (!loggedSounds[event]) {
      loggedSounds[event] = true;
      log("audio_start", {event: event, handle: handle});
    }
    return handle;
  }

  function stopChannel(channel) {
    if (soundChannels[channel]) StopUISoundEvent(soundChannels[channel]);
    soundChannels[channel] = 0;
  }

  function startChannel(name, volume, separation, channel) {
    stopChannel(channel);
    var gain = volume <= 20 ? "_far" : volume <= 44 ? "_mid" : "";
    soundChannels[channel] = playSound(name, gain);
  }

  function stopAudio() {
    for (var i = 0; i < soundChannels.length; i++) stopChannel(i);
    if (musicHandle) StopUISoundEvent(musicHandle);
    musicHandle = 0;
    musicSequence = -1;
  }

  function updateAudio(now) {
    if (audioFailed) return;
    try {
      engine.drainSounds(startChannel, stopChannel);
      var track = engine.music();
      var sequence = track ? track.sequence : -1;
      if (sequence !== musicSequence) {
        if (musicHandle) StopUISoundEvent(musicHandle);
        musicHandle = track ? playSound(track.name, "") : 0;
        musicSequence = sequence;
        nextMusicCheck = now + 500;
      } else if (track && track.looping && musicHandle && now >= nextMusicCheck) {
        nextMusicCheck = now + 250;
        if (!IsUISoundEventPlaying(musicHandle)) musicHandle = playSound(track.name, "");
      }
    } catch (error) {
      audioFailed = true;
      log("audio_error", {message: String(error)});
    }
  }

  function valid(panel) {
    return !!panel && panel.IsValid();
  }

  function descendant(panel, id) {
    if (!valid(panel)) return null;
    return panel.id === id ? panel : panel.FindChildTraverse(id);
  }

  function visible(panel, value) {
    if (!valid(panel)) return;
    panel.visible = value;
    panel.style.visibility = value ? "visible" : "collapse";
  }

  function ownerVisible() {
    if (!valid(owner)) return false;
    for (var node = owner; valid(node); node = node.GetParent()) {
      if (node.visible === false) return false;
    }
    return true;
  }

  function makePanel(parent, id, width, height) {
    var panel = $.CreatePanel("Panel", parent, id);
    panel.hittest = false;
    panel.hittestchildren = false;
    panel.style.width = width;
    panel.style.height = height;
    return panel;
  }

  function gradientLine(colors) {
    var edges = gradientEdges[colors.length];
    if (!edges) {
      edges = new Array(colors.length);
      for (var i = 1; i < colors.length; i += 1) {
        var edge = i / colors.length;
        edges[i] = [
          ", color-stop( " + (edge - 0.0001).toFixed(5) + ", ",
          " ), color-stop( " + edge.toFixed(5) + ", "
        ];
      }
      gradientEdges[colors.length] = edges;
    }
    var result = "gradient( linear, 0% 0%, 100% 0%, from( " + colors[0] + " )";
    for (var x = 1; x < colors.length; x += 1) {
      if (colors[x - 1] === colors[x]) continue;
      result += edges[x][0] + colors[x - 1] + edges[x][1] + colors[x] + " )";
    }
    return result + ", to( " + colors[colors.length - 1] + " ) )";
  }

  function probeCapabilities(show) {
    var result = {
      wasm: typeof WebAssembly,
      document: typeof document,
      navigatorGpu: typeof navigator === "object" && navigator !== null ? typeof navigator.gpu : "undefined",
      offscreenCanvas: typeof OffscreenCanvas,
      canvas2d: typeof CanvasRenderingContext2D,
      webgl2: typeof WebGL2RenderingContext,
      typedArrays: typeof Uint8Array,
      dataView: typeof DataView,
      imul: typeof Math.imul,
      schedule: typeof $.Schedule,
      createPanel: typeof $.CreatePanel,
      gradientPixels: 0
    };
    if (!valid(owner)) return result;
    var imageProbe;
    try {
      imageProbe = $.CreatePanel("Image", owner, "");
      result.imageMethods = {};
      ["SetImage", "SetImageDataR8G8B8A8", "SetImageDataFromSvg", "LoadImageFromMemory",
        "SetImageFromPanel", "SetImageFromFile"].forEach(function (name) {
        result.imageMethods[name] = typeof imageProbe[name];
      });
    } catch (error) {
      result.imageError = String(error);
    } finally {
      if (valid(imageProbe)) imageProbe.DeleteAsync(0);
    }
    var sample = makePanel(owner, "DeadlockDoomEmbeddedProbe", "100%", "100%");
    [16, 8, 4, 2].some(function (pixels) {
      try {
        var colors = [];
        for (var x = 0; x < pixels; x += 1) colors.push(x % 2 === 0 ? "#ff1824" : "#2139ff");
        sample.style.backgroundColor = "#000000";
        sample.style.backgroundColor = gradientLine(colors);
        var value = String(sample.style.backgroundColor || "");
        var stops = (value.match(/(?:from|to|color-stop)\s*\(/gi) || []).length;
        if (stops < pixels * 2) return false;
        result.gradientPixels = pixels;
        result.gradientStops = stops;
        return true;
      } catch (error) {
        result.styleError = String(error);
        return false;
      }
    });
    if (show) {
      sample.style.zIndex = "50";
      sample.style.backgroundColor = result.gradientPixels ? gradientLine(["#ff1824", "#2139ff"]) : "#ff1824";
    }
    if (!show) sample.DeleteAsync(0);
    return result;
  }

  function colorCss(color) {
    var packed = ((color >> 8) * 17 << 16) | ((color >> 4 & 15) * 17 << 8) | (color & 15) * 17;
    return "#" + (0x1000000 | packed).toString(16).slice(1);
  }

  function createRenderer(parent, columns, rows, segmentWidth, complete) {
    var cells = [];
    var colors = new Array(4096);
    var previous = new Uint16Array(columns * rows);
    var sampleOffsets = new Uint32Array(columns * rows);
    var sampledColors;
    var gradientColors = new Array(segmentWidth);
    var groups = Math.ceil(columns / segmentWidth);
    var rowsPerBatch = Math.max(1, Math.floor(600 / groups));
    var frameWidth = 0, frameHeight = 0;
    var nextRow = 0;
    var result = {
      mode: segmentWidth === 1 ? "grid" : "segments", columns: columns, rows: rows,
      segmentWidth: segmentWidth, init: init, paint: paint, ready: false
    };
    parent.style.flowChildren = "down";
    parent.style.backgroundColor = "#000000";

    function init() {
      if (!valid(parent)) return;
      try {
        var end = Math.min(nextRow + rowsPerBatch, rows);
        for (; nextRow < end; nextRow += 1) {
          var row = makePanel(parent, "", "100%", (100 / rows) + "%");
          row.style.flowChildren = "right";
          for (var x = 0; x < columns; x += segmentWidth) {
            var span = Math.min(segmentWidth, columns - x);
            cells.push(makePanel(row, "", (100 * span / columns) + "%", "100%"));
          }
        }
        if (nextRow < rows) $.Schedule(0.001, init);
        else {
          result.ready = true;
          complete();
        }
      } catch (error) {
        stop("renderer_error");
        log("error", {message: String(error)});
      }
    }

    function sampleRgb(frame) {
      if (!frame || !frame.rgb || frame.width < 1 || frame.height < 1 ||
          frame.rgb.length !== frame.width * frame.height * 3) throw new Error("Invalid Doom RGB frame");
      if (frameWidth !== frame.width || frameHeight !== frame.height) {
        frameWidth = frame.width;
        frameHeight = frame.height;
        for (var y = 0; y < rows; y += 1) {
          var rowStart = Math.min(frameHeight - 1, Math.floor((y + 0.5) * frameHeight / rows)) * frameWidth;
          for (var x = 0; x < columns; x += 1) {
            sampleOffsets[y * columns + x] = 3 * (rowStart + Math.min(frameWidth - 1, Math.floor((x + 0.5) * frameWidth / columns)));
          }
        }
      }
      var rgb = frame.rgb;
      var sampleStride = frameWidth * 3;
      var average = frameWidth >= columns * 2 && frameHeight >= rows * 2;
      if (!sampledColors) sampledColors = new Uint16Array(columns * rows);
      for (var index = 0; index < sampledColors.length; index += 1) {
        var source = sampleOffsets[index];
        var r = rgb[source], g = rgb[source + 1], b = rgb[source + 2];
        var shift = 4;
        if (average) {
          var up = source - sampleStride;
          r += rgb[source - 3] + rgb[up] + rgb[up - 3];
          g += rgb[source - 2] + rgb[up + 1] + rgb[up - 2];
          b += rgb[source - 1] + rgb[up + 2] + rgb[up - 1];
          shift = 6;
        }
        sampledColors[index] = (r >> shift << 8) | (g >> shift << 4) | (b >> shift);
      }
      return sampledColors;
    }

    function paint(frame) {
      var pixels = frame.colors || sampleRgb(frame);
      if (pixels.length !== columns * rows) throw new Error("Invalid packed Doom frame");
      var updates = 0;
      var cellIndex = 0;
      for (var rowIndex = 0; rowIndex < rows; rowIndex += 1) {
        var rowStartIndex = rowIndex * columns;
        for (var start = 0; start < columns; start += segmentWidth, cellIndex += 1) {
          var changed = false;
          var span = Math.min(segmentWidth, columns - start);
          var segmentStart = rowStartIndex + start;
          var segmentEnd = segmentStart + span;
          for (var index = segmentStart; index < segmentEnd; index += 1) {
            var color = 1 + pixels[index];
            if (previous[index] !== color) {
              previous[index] = color;
              changed = true;
            }
          }
          if (!changed) continue;

          var solid = true;
          var firstColor = previous[segmentStart];
          gradientColors.length = span;
          for (var offset = 0; offset < span; offset += 1) {
            var sample = previous[segmentStart + offset];
            var paletteIndex = sample - 1;
            if (sample !== firstColor) solid = false;
            gradientColors[offset] = colors[paletteIndex] || (colors[paletteIndex] = colorCss(paletteIndex));
          }
          cells[cellIndex].style.backgroundColor = solid ? gradientColors[0] : gradientLine(gradientColors);
          updates += 1;
        }
      }
      return updates;
    }

    return result;
  }

  function paint() {
    var started = Date.now();
    var usePacked = renderer.columns === 160 && renderer.rows === 100 && typeof engine.readPackedFrame === "function";
    var frame = usePacked ? engine.readPackedFrame() : engine.readFrame();
    colorWrites += renderer.paint(frame);
    paintMs += Date.now() - started;
    frames += 1;
    if (typeof engine.ammo === "function") {
      var ammo = engine.ammo();
      if (typeof ammo === "number" && ammo >= 0) {
        if (lastAmmo !== undefined && lastAmmo !== ammo) log("ammo_changed", {from: lastAmmo, to: ammo, lastAction: lastAction});
        lastAmmo = ammo;
      }
    }
    if (frames === 1 || frames === 120) {
      log(frames === 1 ? "first_frame" : "paint_sample", {
        frame: frames, source: [frame.width, frame.height], output: [renderer.columns, renderer.rows],
        renderer: renderer.mode, packed: usePacked, segmentWidth: renderer.segmentWidth, ammo: lastAmmo,
        averageMs: paintMs / frames, styleWrites: colorWrites
      });
    }
  }

  function draw(epoch) {
    if (!active || epoch !== generation) return;
    if (!ownerVisible()) { stop("surface_hidden"); return; }
    try {
      var now = Date.now();
      accrued = Math.min(accrued + now - lastTick, tickMs * 4);
      lastTick = now;
      var refresh = accrued >= tickMs && now - lastDraw >= drawMs;
      for (; accrued >= tickMs; accrued -= tickMs) engine.tick(refresh && accrued < tickMs * 2);
      updateAudio(now);
      if (refresh) {
        lastDraw = now;
        paint();
      }
      $.Schedule(1 / 35, function () { draw(epoch); });
    } catch (error) {
      stop("engine_error");
      log("error", {message: String(error)});
    }
  }

  function play(epoch) {
    if (!active || epoch !== generation) return;
    try {
      engine.tick(true);
      updateAudio(Date.now());
      paint();
      lastTick = lastDraw = Date.now();
      accrued = 0;
      visible(poster, false);
      visible(canvas, true);
      visible(close, showCloseButton);
      signalHudInput(true);
      log("playing");
      $.Schedule(1 / 35, function () { draw(epoch); });
    } catch (error) {
      stop("engine_error");
      log("error", {message: String(error)});
    }
  }

  function stop(reason) {
    if (!active) return;
    active = false;
    generation += 1;
    stopAudio();
    signalHudInput(false);
    visible(canvas, false);
    visible(title, frames === 0);
    visible(pauseGuide, frames > 0);
    visible(poster, true);
    visible(close, false);
    log("closed", {reason: reason});
  }

  function start(fromKeyboard) {
    if (active || !ownerVisible()) return false;
    active = true;
    showCloseButton = !fromKeyboard;
    generation += 1;
    var epoch = generation;
    try {
      if (!engine) {
        if (!$.DeadlockDoomEngine) throw new Error("Bundled Doom engine missing");
        engine = $.DeadlockDoomEngine.create();
      }
      registerGameKeys();
      if (!renderer) {
        var segmentWidth = config.embeddedRenderMode === "grid" ? 0 : capabilities.gradientPixels;
        var width = segmentWidth ? config.embeddedGradientColumns || 160 : config.embeddedColumns || 96;
        var height = segmentWidth ? config.embeddedGradientRows || 100 : config.embeddedRows || 60;
        renderer = createRenderer(canvas, width, height, segmentWidth || 1, function () { play(generation); });
        renderer.init();
      } else if (renderer.ready) play(epoch);
      return true;
    } catch (error) {
      stop("startup_error");
      log("error", {message: String(error)});
      return false;
    }
  }

  function registerKey(key, callback, scopes) {
    scopes.forEach(function (scope) {
      try { $.RegisterKeyBind(scope, "key_" + key, callback); }
      catch (error) { log("binding_error", {key: key, message: String(error)}); }
    });
  }

  function toggle() {
    if (!ownerVisible()) return false;
    var now = Date.now();
    if (now - (lastKey.f8 || 0) < 200) return false;
    lastKey.f8 = now;
    try {
      if (!active) return start(true);
      stop("shortcut");
      return true;
    } finally {
      // The two key handlers may run in sequence around the first engine load.
      lastKey.f8 = Date.now();
    }
  }

  function gameKey(key, source) {
    if (!active || !engine || !ownerVisible() || !bindings[key]) return false;
    var now = Date.now();
    if (now - (lastGameKey[key] || 0) < 40) return true;
    lastGameKey[key] = now;
    lastAction = bindings[key];
    engine.input(lastAction);
    log("input", {key: key, action: lastAction, source: source});
    return true;
  }

  function signalHudInput(active) {
    if (!valid(inputBridge)) return;
    try {
      inputBridge.SetAttributeInt("doom_active", active ? 1 : 0);
      $.DispatchEvent("TextEntryChanged", inputBridge);
    } catch (error) {
      log("input_bridge_error", {message: String(error)});
    }
  }

  function createHudBridge() {
    try {
      inputBridge = $.CreatePanel("TextEntry", owner, "DeadlockDoomInputBridge");
      visible(inputBridge, false);
      $.RegisterForUnhandledEvent("TextEntryChanged", function (panel) {
        if (!active || !panel || panel.id !== "DeadlockDoomHudKeys") return;
        var keys = panel.GetAttributeString("doom_keys", "");
        if (!keys) return;
        panel.SetAttributeString("doom_keys", "");
        if (keys === "f8") toggle();
        else for (var i = 0; i < keys.length; i += 1) gameKey(keys.charAt(i), "hud");
      });
    } catch (error) {
      log("input_bridge_error", {message: String(error)});
    }
  }

  function registerGameKeys() {
    if (keybindsReady) return;
    keybindsReady = true;
    Object.keys(bindings).forEach(function (key) {
      registerKey(key, function () { return gameKey(key, "keybind"); }, [context, ""]);
    });
  }

  function arm() {
    // A point_clientui_world_panel gives the top XML panel its entity's ID.
    // The child button retains its authored ID in both world and atlas layouts.
    poster = descendant(context, "DeadlockDoomProjectorActivate");
    owner = valid(poster) ? poster.GetParent() : null;
    close = descendant(owner, "DeadlockDoomProjectorClose");
    if (!valid(owner) || !valid(poster) || !valid(close)) {
      if (++retries <= 10) $.Schedule(0.1, arm);
      else log("layout_missing");
      return;
    }
    canvas = descendant(owner, "DeadlockDoomEmbeddedFrame");
    if (!valid(canvas)) canvas = makePanel(owner, "DeadlockDoomEmbeddedFrame", "100%", "100%");
    visible(canvas, false);
    title = descendant(poster, "DeadlockDoomTitle");
    pauseGuide = descendant(poster, "DeadlockDoomPauseGuide");
    visible(title, true);
    visible(pauseGuide, false);
    createHudBridge();
    registerKey("f8", toggle, [context, ""]);
    poster.SetPanelEvent("onactivate", function () { return start(false); });
    close.SetPanelEvent("onactivate", function () { stop("button"); });
    $.RegisterForUnhandledEvent("CitadelActiveHideoutConnectionChanged", function () { stop("hideout_connection_changed"); });
    capabilities = probeCapabilities(config.embeddedProbe === true);
    log("armed", capabilities);
  }

  $.DeadlockDoomEmbedded = {
    start: start,
    stop: stop,
    probeCapabilities: probeCapabilities,
    status: function () {
      return {active: active, frames: frames, lastAction: lastAction, ammo: lastAmmo,
        renderer: renderer && renderer.mode, segmentWidth: renderer && renderer.segmentWidth};
    }
  };
  arm();
})();
