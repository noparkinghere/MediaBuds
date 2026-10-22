#include "mediabuds_decoder.h"

#include <cstdio>
#include <cstdlib>

int main(int argc, char **argv) {
    if (argc != 2) {
        std::fprintf(stderr, "usage: mediabuds_probe <media-file>\n");
        return 2;
    }
    char error[512] = {};
    MbDecoder *decoder = mb_decoder_open(argv[1], error, sizeof(error));
    if (!decoder) { std::fprintf(stderr, "open: %s\n", error); return 1; }
    const long long duration = static_cast<long long>(mb_decoder_duration_ms(decoder));
    std::printf("duration_ms=%lld video=%dx%d\n", duration,
                mb_decoder_video_width(decoder), mb_decoder_video_height(decoder));
    int video = 0;
    int audio = 0;
    for (int i = 0; i < 1000 && (video < 20 || audio < 20); ++i) {
        MbFrame frame = {};
        const int result = mb_decoder_next(decoder, &frame, error, sizeof(error));
        if (result < 0) { std::fprintf(stderr, "decode: %s\n", error); mb_decoder_close(decoder); return 1; }
        if (result == 0) break;
        if (frame.kind == MB_FRAME_VIDEO) ++video;
        if (frame.kind == MB_FRAME_AUDIO) ++audio;
        mb_frame_free(&frame);
    }
    std::printf("decoded_video=%d decoded_audio=%d\n", video, audio);
    if (!video && !audio) { mb_decoder_close(decoder); return 1; }
    if (duration > 0 && mb_decoder_seek(decoder, duration / 2, error, sizeof(error)) < 0) {
        std::fprintf(stderr, "seek: %s\n", error); mb_decoder_close(decoder); return 1;
    }
    MbFrame after_seek = {};
    const int result = mb_decoder_next(decoder, &after_seek, error, sizeof(error));
    if (result < 0) std::fprintf(stderr, "decode after seek: %s\n", error);
    else if (result > 0) std::printf("after_seek_kind=%d pts_ms=%lld\n", static_cast<int>(after_seek.kind),
                                     static_cast<long long>(after_seek.pts_ms));
    mb_frame_free(&after_seek);
    mb_decoder_close(decoder);
    return result < 0 ? 1 : 0;
}
