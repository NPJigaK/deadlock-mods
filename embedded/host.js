(function () {
    "use strict";

    var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var digits = new Uint8Array(128);
    var actions = ["forward", "back", "left", "right", "strafe-left", "strafe-right", "fire", "use"];
    var pulseTics = [5, 5, 4, 4, 5, 5, 4, 3];
    var width = 320;
    var height = 200;
    for (var i = 0; i < alphabet.length; i++) digits[alphabet.charCodeAt(i)] = i;

    function fromBase64(text) {
        var padding = text.charAt(text.length - 2) === "=" ? 2 :
            (text.charAt(text.length - 1) === "=" ? 1 : 0);
        var result = new Uint8Array(text.length / 4 * 3 - padding);
        var to = 0;
        for (var from = 0; from < text.length; from += 4) {
            var n = (digits[text.charCodeAt(from)] << 18) |
                (digits[text.charCodeAt(from + 1)] << 12) |
                (digits[text.charCodeAt(from + 2)] << 6) |
                digits[text.charCodeAt(from + 3)];
            result[to++] = n >>> 16;
            if (to < result.length) result[to++] = n >>> 8;
            if (to < result.length) result[to++] = n;
        }
        return result;
    }

    function decompress(input, output) {
        var from = 0;
        var to = 0;

        function length(initial) {
            if (initial !== 15) return initial;
            var next;
            do {
                if (from >= input.length) throw new Error("Truncated LZ4 length");
                next = input[from++];
                initial += next;
            } while (next === 255);
            return initial;
        }

        while (from < input.length) {
            var token = input[from++];
            var literals = length(token >>> 4);
            if (from + literals > input.length || to + literals > output.length) {
                throw new Error("Invalid LZ4 literal range");
            }
            output.set(input.subarray(from, from + literals), to);
            from += literals;
            to += literals;
            if (from === input.length) break;
            var offset = input[from++] | (input[from++] << 8);
            var count = length(token & 15) + 4;
            if (!offset || offset > to || to + count > output.length) {
                throw new Error("Invalid LZ4 match");
            }
            // LZ4 matches can refer to bytes emitted earlier in the same match.
            for (var end = to + count; to < end; to++) output[to] = output[to - offset];
        }
        if (to !== output.length) throw new Error("Incomplete Freedoom WAD block");
    }

    function create() {
        var assets = $.DeadlockDoomEngineAssets;
        var runtime;
        var lastLog = "";
        function noFile() { return 44; } // __WASI_ERRNO_NOENT
        function badFd() { return 8; } // __WASI_ERRNO_BADF

        function write(fd, iov, count, result) {
            if (fd !== 1 && fd !== 2) return badFd();
            var memory = runtime.memory.buffer;
            var view = new DataView(memory);
            var bytes = new Uint8Array(memory);
            var written = 0;
            for (var i = 0; i < count; i++) {
                var offset = view.getUint32(iov + i * 8, true);
                var length = view.getUint32(iov + i * 8 + 4, true);
                written += length;
                for (var j = Math.max(0, length - 400); j < length; j++) {
                    lastLog += String.fromCharCode(bytes[offset + j]);
                }
                lastLog = lastLog.slice(-400);
            }
            view.setUint32(result, written, true);
            return 0;
        }

        runtime = assets.instantiate({
            wasi_snapshot_preview1: {
                fd_close: badFd,
                fd_fdstat_get: badFd,
                fd_fdstat_set_flags: badFd,
                fd_prestat_get: badFd,
                fd_prestat_dir_name: badFd,
                fd_read: badFd,
                fd_seek: badFd,
                fd_write: write,
                path_create_directory: noFile,
                path_open: noFile,
                path_remove_directory: noFile,
                path_rename: noFile,
                path_unlink_file: noFile,
                proc_exit: function (code) {
                    throw new Error("Doom engine exited (" + code + ") " + lastLog);
                }
            }
        });
        runtime._initialize();
        var length = 0;
        for (var i = 0; i < assets.blocks.length; i++) length += assets.blocks[i][0];
        var pointer = runtime.doom_wad_alloc(length);
        if (!pointer) throw new Error("Unable to allocate Freedoom IWAD (" + length + " bytes)");
        for (var index = 0; index < assets.blocks.length; index++) {
            var block = assets.blocks[index];
            decompress(fromBase64(block[1]), new Uint8Array(runtime.memory.buffer, pointer, block[0]));
            pointer += block[0];
        }
        if (!runtime.doom_create()) throw new Error("Unable to initialize Freedoom");

        var gameTic = 0;
        var pressed = new Uint8Array(actions.length);
        var held = new Uint8Array(actions.length);
        var release = new Uint32Array(actions.length);
        var soundBytes = new Uint8Array(runtime.memory.buffer);
        var soundWords = new Uint32Array(runtime.memory.buffer);
        var musicState = runtime.doom_music_state() >>> 2;
        var lumpNames = {};
        var musicSequence = 0;
        var track = null;

        function updateKey(index) {
            var down = held[index] || Number(release[index] > gameTic);
            if (pressed[index] !== down) {
                runtime.doom_key(index, down);
                pressed[index] = down;
            }
        }

        function lumpName(pointer) {
            if (lumpNames[pointer]) return lumpNames[pointer];
            var name = "";
            for (var i = 0; i < 8 && soundBytes[pointer + i]; i++) {
                name += String.fromCharCode(soundBytes[pointer + i]);
            }
            return lumpNames[pointer] = name.toUpperCase();
        }

        return {
            tick: function (render) {
                for (var i = 0; i < actions.length; i++) updateKey(i);
                runtime.doom_tick(render === false ? 0 : 1);
                gameTic++;
            },
            readFrame: function () {
                return {
                    width: width,
                    height: height,
                    rgb: new Uint8Array(runtime.memory.buffer, runtime.doom_frame(), width * height * 3)
                };
            },
            readPackedFrame: function () {
                return {
                    width: width / 2,
                    height: height / 2,
                    colors: new Uint16Array(runtime.memory.buffer, runtime.doom_packed_frame(), width * height / 4)
                };
            },
            setKey: function (action, down) {
                var index = actions.indexOf(action);
                if (index !== -1) held[index] = down ? 1 : 0;
            },
            input: function (action) {
                var index = actions.indexOf(action);
                if (index !== -1) release[index] = gameTic + pulseTics[index];
            },
            drainSounds: function (start, stop) {
                for (var event = runtime.doom_read_sound(); event; event = runtime.doom_read_sound()) {
                    var offset = event >>> 2;
                    var name = soundWords[offset];
                    var channel = soundWords[offset + 3];
                    if (name) start(lumpName(name), soundWords[offset + 1], soundWords[offset + 2], channel);
                    else if (stop) stop(channel);
                }
            },
            music: function () {
                var sequence = soundWords[musicState + 2];
                if (musicSequence !== sequence) {
                    musicSequence = sequence;
                    var name = soundWords[musicState];
                    track = name ? {
                        name: lumpName(name),
                        looping: !!soundWords[musicState + 1],
                        sequence: sequence
                    } : null;
                }
                return track;
            },
            ammo: function () { return runtime.doom_ammo(); }
        };
    }

    $.DeadlockDoomEngine = { create: create };
})();
