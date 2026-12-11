// SPDX-License-Identifier: GPL-2.0-or-later
#include <stdint.h>
#include <stdio.h>

#include "deh_str.h"
#include "doomgeneric.h"
#include "i_sound.h"
#include "sounds.h"
#include "w_wad.h"
#include "z_zone.h"

enum { CHANNEL_COUNT = 8, QUEUE_CAPACITY = 64 };

// wasm32 layout shared with host.js. A null name marks a stopped channel.
typedef struct {
    const char *name;
    uint32_t volume;
    uint32_t separation;
    uint32_t channel;
} sound_event;

static sound_event queue[QUEUE_CAPACITY];
static unsigned int read_index;
static unsigned int write_index;
static uint32_t channel_ends[CHANNEL_COUNT];

static struct {
    const char *name;
    uint32_t looping;
    uint32_t sequence;
} music;

static void enqueue(const char *name, unsigned int volume,
                    unsigned int separation, unsigned int channel)
{
    // Keep the newest events if a caller stops draining while advancing Doom.
    if (write_index - read_index == QUEUE_CAPACITY)
        read_index++;
    queue[write_index++ % QUEUE_CAPACITY] = (sound_event){name, volume, separation, channel};
}

uintptr_t doom_read_sound(void)
{
    if (read_index == write_index)
        return 0;
    return (uintptr_t)&queue[read_index++ % QUEUE_CAPACITY];
}

uintptr_t doom_music_state(void)
{
    return (uintptr_t)&music;
}

// Implement Doom's low-level audio calls without the upstream SDL driver.
// S_StartSound keeps its own distance, priority and origin handling.
int __wrap_I_GetSfxLumpNum(sfxinfo_t *sfx)
{
    char name[9];
    if (sfx->link)
        sfx = sfx->link;
    snprintf(name, sizeof(name), "ds%.6s", DEH_String(sfx->name));
    return W_CheckNumForName(name);
}

int __wrap_I_StartSound(sfxinfo_t *sfx, int channel, int volume, int separation)
{
    int lump = sfx->lumpnum;
    if (channel < 0 || channel >= CHANNEL_COUNT || lump < 0 || volume <= 0)
        return -1;

    int size = W_LumpLength(lump);
    if (size < 8)
        return -1;

    const byte *sample = W_CacheLumpNum(lump, PU_STATIC);
    unsigned int rate = sample[2] | (sample[3] << 8);
    uint32_t count = sample[4] | (sample[5] << 8)
        | (sample[6] << 16) | ((uint32_t)sample[7] << 24);
    boolean dmx = sample[0] == 3 && sample[1] == 0;
    W_ReleaseLumpNum(lump);
    if (!dmx || !rate || count <= 48 || count > (uint32_t)(size - 8))
        return -1;

    // DMX drops sixteen padding samples from each end.
    uint32_t duration = (uint32_t)(((uint64_t)(count - 32) * 1000 + rate - 1) / rate);
    channel_ends[channel] = DG_GetTicksMs() + duration;
    if (volume > 127)
        volume = 127;
    if (separation < 0)
        separation = 0;
    if (separation > 254)
        separation = 254;
    enqueue(lumpinfo[lump].name, volume, separation, channel);
    return channel;
}

boolean __wrap_I_SoundIsPlaying(int channel)
{
    return channel >= 0 && channel < CHANNEL_COUNT
        && (int32_t)(channel_ends[channel] - DG_GetTicksMs()) > 0;
}

void __wrap_I_StopSound(int channel)
{
    if (channel < 0 || channel >= CHANNEL_COUNT)
        return;
    channel_ends[channel] = DG_GetTicksMs();
    enqueue(NULL, 0, 0, channel);
}

void *__wrap_I_RegisterSong(void *data, int length)
{
    (void)length;
    // S_ChangeMusic registers the cached lump before starting it.
    for (int i = 1; i < NUMMUSIC; i++) {
        if (S_music[i].data == data)
            return &S_music[i];
    }
    return NULL;
}

void __wrap_I_PlaySong(void *handle, boolean looping)
{
    const musicinfo_t *song = handle;
    if (!song)
        return;
    music.name = lumpinfo[song->lumpnum].name;
    music.looping = looping;
    music.sequence++;
}

void __wrap_I_StopSong(void)
{
    music.name = NULL;
    music.looping = false;
    music.sequence++;
}
