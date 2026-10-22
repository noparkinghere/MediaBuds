#ifndef MEDIABUDS_DECODER_H
#define MEDIABUDS_DECODER_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct MbDecoder MbDecoder;

typedef enum MbFrameKind {
    MB_FRAME_VIDEO = 1,
    MB_FRAME_AUDIO = 2
} MbFrameKind;

/* Ownership of data passes to the caller. Release it with mb_frame_free. */
typedef struct MbFrame {
    MbFrameKind kind;
    uint8_t *data;
    int data_size;
    int64_t pts_ms;
    int width;
    int height;
    int stride;
    int sample_rate;
    int channels;
    int samples;
} MbFrame;

/* A decoder is single-threaded: serialize all calls for one instance. */
MbDecoder *mb_decoder_open(const char *utf8_path, char *error, int error_capacity);
void mb_decoder_close(MbDecoder *decoder);
int64_t mb_decoder_duration_ms(const MbDecoder *decoder);
int mb_decoder_video_width(const MbDecoder *decoder);
int mb_decoder_video_height(const MbDecoder *decoder);
/* Returns 1 for a frame, 0 for end of file, -1 for error. */
int mb_decoder_next(MbDecoder *decoder, MbFrame *output, char *error, int error_capacity);
int mb_decoder_seek(MbDecoder *decoder, int64_t position_ms, char *error, int error_capacity);
void mb_frame_free(MbFrame *frame);

#ifdef __cplusplus
}
#endif
#endif
