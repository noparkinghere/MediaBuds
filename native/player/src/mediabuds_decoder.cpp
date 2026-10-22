#include "mediabuds_decoder.h"

#include <cstdio>
#include <cstring>
#include <climits>
#include <vector>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/imgutils.h>
#include <libavutil/opt.h>
#include <libavutil/samplefmt.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>
}

struct MbDecoder {
    AVFormatContext *format = nullptr;
    AVCodecContext *video = nullptr;
    AVCodecContext *audio = nullptr;
    AVPacket *packet = nullptr;
    AVFrame *frame = nullptr;
    SwsContext *scale = nullptr;
    SwrContext *resample = nullptr;
    int video_stream = -1;
    int audio_stream = -1;
    int active_stream = -1;
    int drain_step = 0;
    int64_t seek_target_ms = -1;
};

static void set_error(char *target, int capacity, int code, const char *fallback) {
    if (!target || capacity <= 0) return;
    if (code < 0) av_strerror(code, target, static_cast<size_t>(capacity));
    else std::snprintf(target, static_cast<size_t>(capacity), "%s", fallback);
}

static AVCodecContext *open_stream(AVFormatContext *format, int stream_index, char *error, int capacity) {
    const AVCodecParameters *parameters = format->streams[stream_index]->codecpar;
    const AVCodec *codec = avcodec_find_decoder(parameters->codec_id);
    if (!codec) { set_error(error, capacity, 0, "Decoder unavailable in this FFmpeg build"); return nullptr; }
    AVCodecContext *context = avcodec_alloc_context3(codec);
    if (!context) { set_error(error, capacity, AVERROR(ENOMEM), "Out of memory"); return nullptr; }
    int result = avcodec_parameters_to_context(context, parameters);
    if (result >= 0) result = avcodec_open2(context, codec, nullptr);
    if (result < 0) { set_error(error, capacity, result, "Cannot open decoder"); avcodec_free_context(&context); }
    return context;
}

extern "C" MbDecoder *mb_decoder_open(const char *path, char *error, int capacity) {
    if (!path || !*path) { set_error(error, capacity, 0, "Empty media path"); return nullptr; }
    MbDecoder *decoder = new MbDecoder();
    int result = avformat_open_input(&decoder->format, path, nullptr, nullptr);
    if (result < 0) { set_error(error, capacity, result, "Cannot open media"); mb_decoder_close(decoder); return nullptr; }
    result = avformat_find_stream_info(decoder->format, nullptr);
    if (result < 0) { set_error(error, capacity, result, "Cannot inspect media"); mb_decoder_close(decoder); return nullptr; }
    decoder->video_stream = av_find_best_stream(decoder->format, AVMEDIA_TYPE_VIDEO, -1, -1, nullptr, 0);
    decoder->audio_stream = av_find_best_stream(decoder->format, AVMEDIA_TYPE_AUDIO, -1, -1, nullptr, 0);
    if (decoder->video_stream < 0 && decoder->audio_stream < 0) {
        set_error(error, capacity, 0, "No playable audio or video stream"); mb_decoder_close(decoder); return nullptr;
    }
    if (decoder->video_stream >= 0) decoder->video = open_stream(decoder->format, decoder->video_stream, error, capacity);
    if (decoder->video_stream >= 0 && !decoder->video) { mb_decoder_close(decoder); return nullptr; }
    if (decoder->audio_stream >= 0) decoder->audio = open_stream(decoder->format, decoder->audio_stream, error, capacity);
    if (decoder->audio_stream >= 0 && !decoder->audio) { mb_decoder_close(decoder); return nullptr; }
    decoder->packet = av_packet_alloc();
    decoder->frame = av_frame_alloc();
    if (!decoder->packet || !decoder->frame) { set_error(error, capacity, AVERROR(ENOMEM), "Out of memory"); mb_decoder_close(decoder); return nullptr; }
    if (error && capacity > 0) error[0] = 0;
    return decoder;
}

extern "C" void mb_decoder_close(MbDecoder *decoder) {
    if (!decoder) return;
    sws_freeContext(decoder->scale);
    swr_free(&decoder->resample);
    av_frame_free(&decoder->frame);
    av_packet_free(&decoder->packet);
    avcodec_free_context(&decoder->audio);
    avcodec_free_context(&decoder->video);
    avformat_close_input(&decoder->format);
    delete decoder;
}

extern "C" int64_t mb_decoder_duration_ms(const MbDecoder *decoder) {
    if (!decoder || !decoder->format || decoder->format->duration == AV_NOPTS_VALUE) return -1;
    return av_rescale_q(decoder->format->duration, AV_TIME_BASE_Q, AVRational{1, 1000});
}

extern "C" int mb_decoder_video_width(const MbDecoder *decoder) { return decoder && decoder->video ? decoder->video->width : 0; }
extern "C" int mb_decoder_video_height(const MbDecoder *decoder) { return decoder && decoder->video ? decoder->video->height : 0; }

extern "C" void mb_frame_free(MbFrame *frame) {
    if (!frame) return;
    av_freep(&frame->data);
    std::memset(frame, 0, sizeof(*frame));
}

static int output_video(MbDecoder *decoder, MbFrame *out) {
    AVFrame *frame = decoder->frame;
    const int width = frame->width;
    const int height = frame->height;
    if (width <= 0 || height <= 0 || width > 16384 || height > 16384 || width > INT_MAX / 4 / height) return AVERROR(EINVAL);
    decoder->scale = sws_getCachedContext(decoder->scale, width, height, static_cast<AVPixelFormat>(frame->format),
                                           width, height, AV_PIX_FMT_RGBA, SWS_BILINEAR, nullptr, nullptr, nullptr);
    if (!decoder->scale) return AVERROR(ENOMEM);
    out->data_size = width * height * 4;
    out->data = static_cast<uint8_t *>(av_malloc(static_cast<size_t>(out->data_size)));
    if (!out->data) return AVERROR(ENOMEM);
    uint8_t *planes[4] = { out->data, nullptr, nullptr, nullptr };
    int strides[4] = { width * 4, 0, 0, 0 };
    sws_scale(decoder->scale, frame->data, frame->linesize, 0, height, planes, strides);
    out->kind = MB_FRAME_VIDEO;
    out->width = width;
    out->height = height;
    out->stride = strides[0];
    return 0;
}

static int output_audio(MbDecoder *decoder, MbFrame *out) {
    constexpr int rate = 48000;
    constexpr int channels = 2;
    AVChannelLayout stereo = AV_CHANNEL_LAYOUT_STEREO;
    AVFrame *frame = decoder->frame;
    if (!decoder->resample) {
        int result = swr_alloc_set_opts2(&decoder->resample, &stereo, AV_SAMPLE_FMT_S16, rate,
                                         &frame->ch_layout, static_cast<AVSampleFormat>(frame->format), frame->sample_rate, 0, nullptr);
        if (result < 0 || !decoder->resample) return result < 0 ? result : AVERROR(ENOMEM);
        result = swr_init(decoder->resample);
        if (result < 0) return result;
    }
    const int capacity = swr_get_out_samples(decoder->resample, frame->nb_samples);
    if (capacity <= 0 || capacity > INT_MAX / (channels * 2)) return AVERROR(EINVAL);
    out->data_size = capacity * channels * 2;
    out->data = static_cast<uint8_t *>(av_malloc(static_cast<size_t>(out->data_size)));
    if (!out->data) return AVERROR(ENOMEM);
    uint8_t *planes[1] = { out->data };
    const int input_planes = av_sample_fmt_is_planar(static_cast<AVSampleFormat>(frame->format)) ? frame->ch_layout.nb_channels : 1;
    std::vector<const uint8_t *> input(static_cast<size_t>(input_planes));
    for (int i = 0; i < input_planes; ++i) input[static_cast<size_t>(i)] = frame->extended_data[i];
    const int samples = swr_convert(decoder->resample, planes, capacity, input.data(), frame->nb_samples);
    if (samples < 0) return samples;
    out->kind = MB_FRAME_AUDIO;
    out->sample_rate = rate;
    out->channels = channels;
    out->samples = samples;
    out->data_size = samples * channels * 2;
    return 0;
}

extern "C" int mb_decoder_next(MbDecoder *decoder, MbFrame *output, char *error, int capacity) {
    if (!decoder || !output) { set_error(error, capacity, AVERROR(EINVAL), "Invalid decoder"); return -1; }
    std::memset(output, 0, sizeof(*output));
    while (true) {
        if (decoder->active_stream >= 0) {
            AVCodecContext *context = decoder->active_stream == decoder->video_stream ? decoder->video : decoder->audio;
            int result = avcodec_receive_frame(context, decoder->frame);
            if (result >= 0) {
                const int stream = decoder->active_stream;
                const int64_t pts = decoder->frame->best_effort_timestamp;
                const int64_t start = decoder->format->start_time == AV_NOPTS_VALUE ? 0 : decoder->format->start_time;
                const int64_t pts_us = pts == AV_NOPTS_VALUE ? AV_NOPTS_VALUE :
                    av_rescale_q(pts, decoder->format->streams[stream]->time_base, AV_TIME_BASE_Q);
                output->pts_ms = pts_us == AV_NOPTS_VALUE ? -1 :
                    av_rescale_q(pts_us - start, AV_TIME_BASE_Q, AVRational{1, 1000});
                if (decoder->seek_target_ms >= 0 && output->pts_ms >= 0 &&
                    output->pts_ms < decoder->seek_target_ms) {
                    av_frame_unref(decoder->frame);
                    continue;
                }
                result = stream == decoder->video_stream ? output_video(decoder, output) : output_audio(decoder, output);
                av_frame_unref(decoder->frame);
                if (result < 0) { mb_frame_free(output); set_error(error, capacity, result, "Cannot convert frame"); return -1; }
                return 1;
            }
            if (result != AVERROR(EAGAIN) && result != AVERROR_EOF) {
                set_error(error, capacity, result, "Cannot decode frame"); return -1;
            }
            decoder->active_stream = -1;
        }
        int result = av_read_frame(decoder->format, decoder->packet);
        if (result == AVERROR_EOF) {
            if (decoder->drain_step == 0 && decoder->video) {
                decoder->drain_step = 1;
                result = avcodec_send_packet(decoder->video, nullptr);
                if (result >= 0 || result == AVERROR(EAGAIN)) { decoder->active_stream = decoder->video_stream; continue; }
            }
            if (decoder->drain_step <= 1 && decoder->audio) {
                decoder->drain_step = 2;
                result = avcodec_send_packet(decoder->audio, nullptr);
                if (result >= 0 || result == AVERROR(EAGAIN)) { decoder->active_stream = decoder->audio_stream; continue; }
            }
            return 0;
        }
        if (result < 0) { set_error(error, capacity, result, "Cannot read media"); return -1; }
        const int stream = decoder->packet->stream_index;
        AVCodecContext *context = stream == decoder->video_stream ? decoder->video : stream == decoder->audio_stream ? decoder->audio : nullptr;
        if (context) result = avcodec_send_packet(context, decoder->packet);
        av_packet_unref(decoder->packet);
        if (!context) continue;
        if (result < 0) { set_error(error, capacity, result, "Cannot send packet to decoder"); return -1; }
        decoder->active_stream = stream;
    }
}

extern "C" int mb_decoder_seek(MbDecoder *decoder, int64_t ms, char *error, int capacity) {
    if (!decoder || ms < 0 || ms > INT64_MAX / 1000) { set_error(error, capacity, AVERROR(EINVAL), "Invalid seek position"); return -1; }
    const int64_t start = decoder->format->start_time == AV_NOPTS_VALUE ? 0 : decoder->format->start_time;
    const int64_t offset = av_rescale_q(ms, AVRational{1, 1000}, AV_TIME_BASE_Q);
    if (start > 0 && offset > INT64_MAX - start) { set_error(error, capacity, AVERROR(EINVAL), "Invalid seek position"); return -1; }
    const int64_t timestamp = start + offset;
    const int result = avformat_seek_file(decoder->format, -1, INT64_MIN, timestamp, INT64_MAX, 0);
    if (result < 0) { set_error(error, capacity, result, "Seek failed"); return -1; }
    if (decoder->video) avcodec_flush_buffers(decoder->video);
    if (decoder->audio) avcodec_flush_buffers(decoder->audio);
    swr_free(&decoder->resample);
    decoder->active_stream = -1;
    decoder->drain_step = 0;
    decoder->seek_target_ms = ms;
    return 0;
}
