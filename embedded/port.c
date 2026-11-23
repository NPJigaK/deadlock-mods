// SPDX-License-Identifier: GPL-2.0-or-later
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "doomgeneric.h"
#include "doomkeys.h"
#include "doomstat.h"
#include "i_video.h"
#include "w_file.h"

static const char iwad_name[] = "freedoom1.wad";
static byte *iwad;
static unsigned int iwad_size;
static uint32_t milliseconds = 1;
static uint32_t ticks;
static byte framebuffer[DOOMGENERIC_RESX * DOOMGENERIC_RESY * 3];
static uint16_t packed_framebuffer[(DOOMGENERIC_RESX / 2) * (DOOMGENERIC_RESY / 2)];
static struct color frame_palette[256];
static uint32_t packed_palette[256];
static boolean has_drawn_frame;
static boolean packed_frame_current;
static boolean rgb_frame_live;

typedef struct {
    unsigned char key;
    unsigned char pressed;
} key_event;

static key_event events[128];
static unsigned int event_read;
static unsigned int event_write;

// The producer embeds the complete IWAD in the mod. All WAD reads use
// this memory and the engine sees the same lump directory as on disk.
extern wad_file_class_t stdc_wad_file;

static wad_file_t *open_wad(char *name)
{
    if (strcmp(name, iwad_name) || !iwad)
        return NULL;
    wad_file_t *file = malloc(sizeof(*file));
    if (!file)
        return NULL;
    file->file_class = &stdc_wad_file;
    file->mapped = iwad;
    file->length = iwad_size;
    return file;
}

static void close_wad(wad_file_t *file)
{
    free(file);
}

static size_t read_wad(wad_file_t *file, unsigned int offset, void *dest, size_t count)
{
    if (offset >= file->length)
        return 0;
    if (count > file->length - offset)
        count = file->length - offset;
    memcpy(dest, file->mapped + offset, count);
    return count;
}

wad_file_class_t stdc_wad_file = {open_wad, close_wad, read_wad};

boolean __wrap_M_FileExists(char *name)
{
    return iwad != NULL && strcmp(name, iwad_name) == 0;
}

// The upstream Linux error dialog tests for Zenity through system().
// The embedded engine reports errors to the host through its log.
int __wrap_system(const char *command)
{
    (void)command;
    return -1;
}

void DG_Init(void) {}
void DG_SetWindowTitle(const char *title) { (void)title; }
void DG_SleepMs(uint32_t ms) { milliseconds += ms; }
uint32_t DG_GetTicksMs(void) { return milliseconds; }

static void update_rgb_frame(void)
{
    byte *pixel = framebuffer;
    for (unsigned int i = 0; i < DOOMGENERIC_RESX * DOOMGENERIC_RESY; i++) {
        struct color color = frame_palette[DG_ScreenBuffer[i]];
        *pixel++ = color.r;
        *pixel++ = color.g;
        *pixel++ = color.b;
    }
}

void DG_DrawFrame(void)
{
    if (palette_changed) {
        memcpy(frame_palette, colors, sizeof(frame_palette));
        for (unsigned int i = 0; i < 256; i++) {
            struct color color = frame_palette[i];
            // Leave ten bits per channel so four palette entries can be added at once.
            packed_palette[i] = ((uint32_t)color.r << 20) | ((uint32_t)color.g << 10) | color.b;
        }
        palette_changed = false;
    }
    has_drawn_frame = true;
    packed_frame_current = false;
    if (rgb_frame_live)
        update_rgb_frame();
}

int DG_GetKey(int *pressed, unsigned char *key)
{
    if (event_read == event_write)
        return 0;
    key_event event = events[event_read++ % 128];
    *pressed = event.pressed;
    *key = event.key;
    return 1;
}

uintptr_t doom_wad_alloc(unsigned int bytes)
{
    if (iwad || bytes < 12)
        return 0;
    iwad = malloc(bytes);
    iwad_size = iwad ? bytes : 0;
    return (uintptr_t)iwad;
}

int doom_create(void)
{
    if (!iwad || memcmp(iwad, "IWAD", 4))
        return 0;
    static char *args[] = {
        "deadlock-doom", "-iwad", (char *)iwad_name, "-warp", "1", "1",
        "-nojoy", "-noend", "-nomouse", NULL,
    };
    doomgeneric_Create(sizeof(args) / sizeof(args[0]) - 1, args);
    return 1;
}

void doom_tick(int render)
{
    ticks++;
    milliseconds += ticks % 7 < 4 ? 29 : 28;
    // DoomGeneric advances the game before checking whether to draw.
    boolean visible = screenvisible;
    screenvisible = visible && render;
    doomgeneric_Tick();
    screenvisible = visible;
}

void doom_key(unsigned int action, int pressed)
{
    static const unsigned char keys[] = {
        KEY_UPARROW, KEY_DOWNARROW, KEY_LEFTARROW, KEY_RIGHTARROW,
        KEY_STRAFE_L, KEY_STRAFE_R, KEY_FIRE, KEY_USE,
    };
    if (action >= sizeof(keys) || event_write - event_read >= 128)
        return;
    events[event_write++ % 128] = (key_event){keys[action], pressed != 0};
}

uintptr_t doom_frame(void)
{
    // Once a caller asks for RGB, keep its returned memory view live across draws.
    if (!rgb_frame_live) {
        rgb_frame_live = true;
        if (has_drawn_frame)
            update_rgb_frame();
    }
    return (uintptr_t)framebuffer;
}

uintptr_t doom_packed_frame(void)
{
    if (has_drawn_frame && !packed_frame_current) {
        uint16_t *dest = packed_framebuffer;
        for (unsigned int y = 0; y < DOOMGENERIC_RESY; y += 2) {
            const byte *top = DG_ScreenBuffer + y * DOOMGENERIC_RESX;
            const byte *bottom = top + DOOMGENERIC_RESX;
            for (unsigned int x = 0; x < DOOMGENERIC_RESX; x += 2) {
                uint32_t sum = packed_palette[top[x]] + packed_palette[top[x + 1]]
                    + packed_palette[bottom[x]] + packed_palette[bottom[x + 1]];
                // Average the 2x2 sample and return the high four bits of each channel.
                *dest++ = ((sum >> 18) & 0xf00) | ((sum >> 12) & 0x0f0) | ((sum >> 6) & 0x00f);
            }
        }
        packed_frame_current = true;
    }
    return (uintptr_t)packed_framebuffer;
}

unsigned int doom_ammo(void)
{
    return players[consoleplayer].ammo[am_clip];
}
