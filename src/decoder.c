/*
 * H.265 WASM Decoder Wrapper
 * Exposes libde265 decoder to JavaScript
 */

#include <libde265/de265.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>

static de265_decoder_context* decoder = NULL;
static const struct de265_image* current_image = NULL;

// Buffer for output frame info
static int frame_width = 0;
static int frame_height = 0;
static int frame_chroma_width = 0;
static int frame_chroma_height = 0;
static int frame_stride_y = 0;
static int frame_stride_u = 0;
static int frame_stride_v = 0;
static int frame_bits_per_pixel = 0;
static int frame_chroma_format = 0;
static const uint8_t* frame_plane_y = NULL;
static const uint8_t* frame_plane_u = NULL;
static const uint8_t* frame_plane_v = NULL;

EMSCRIPTEN_KEEPALIVE
int decoder_init(void) {
    if (decoder != NULL) {
        de265_free_decoder(decoder);
    }

    decoder = de265_new_decoder();
    if (decoder == NULL) {
        return -1;
    }

    // Set acceleration to SSE4 (which maps to WASM SIMD)
    de265_set_parameter_int(decoder, DE265_DECODER_PARAM_ACCELERATION_CODE, de265_acceleration_SSE4);

    return 0;
}

EMSCRIPTEN_KEEPALIVE
void decoder_free(void) {
    if (decoder != NULL) {
        de265_free_decoder(decoder);
        decoder = NULL;
    }
    current_image = NULL;
}

EMSCRIPTEN_KEEPALIVE
int decoder_push_data(const uint8_t* data, int length) {
    if (decoder == NULL) return -1;

    de265_error err = de265_push_data(decoder, data, length, 0, NULL);
    if (err != DE265_OK) {
        return (int)err;
    }
    return 0;
}

EMSCRIPTEN_KEEPALIVE
void decoder_push_end_of_frame(void) {
    if (decoder != NULL) {
        de265_push_end_of_frame(decoder);
    }
}

EMSCRIPTEN_KEEPALIVE
int decoder_decode(void) {
    if (decoder == NULL) return -1;

    int more = 1;
    de265_error err;

    // Keep decoding until we get an image or need more data
    while (more) {
        err = de265_decode(decoder, &more);

        if (err == DE265_ERROR_WAITING_FOR_INPUT_DATA) {
            return 1; // Need more data
        }

        if (err != DE265_OK && !de265_isOK(err)) {
            return (int)err;
        }

        // Check if we have an image
        const struct de265_image* img = de265_peek_next_picture(decoder);
        if (img != NULL) {
            return 0; // Image ready
        }
    }

    return 1; // Need more data
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_next_picture(void) {
    if (decoder == NULL) return -1;

    // Release previous image if any
    if (current_image != NULL) {
        de265_release_next_picture(decoder);
        current_image = NULL;
    }

    current_image = de265_get_next_picture(decoder);
    if (current_image == NULL) {
        return -1;
    }

    frame_width = de265_get_image_width(current_image, 0);
    frame_height = de265_get_image_height(current_image, 0);
    frame_chroma_width = de265_get_image_width(current_image, 1);
    frame_chroma_height = de265_get_image_height(current_image, 1);
    frame_bits_per_pixel = de265_get_bits_per_pixel(current_image, 0);
    frame_chroma_format = (int)de265_get_chroma_format(current_image);

    // Cache plane pointers and strides
    frame_plane_y = de265_get_image_plane(current_image, 0, &frame_stride_y);
    frame_plane_u = de265_get_image_plane(current_image, 1, &frame_stride_u);
    frame_plane_v = de265_get_image_plane(current_image, 2, &frame_stride_v);

    return 0;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_width(void) {
    return frame_width;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_height(void) {
    return frame_height;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_chroma_width(void) {
    return frame_chroma_width;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_chroma_height(void) {
    return frame_chroma_height;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_bits_per_pixel(void) {
    return frame_bits_per_pixel;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_chroma_format(void) {
    return frame_chroma_format;  // 0=mono, 1=420, 2=422, 3=444
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_full_range_flag(void) {
    if (current_image == NULL) return 0;
    return de265_get_image_full_range_flag(current_image);
}

EMSCRIPTEN_KEEPALIVE
const uint8_t* decoder_get_y_plane(void) {
    return frame_plane_y;
}

EMSCRIPTEN_KEEPALIVE
const uint8_t* decoder_get_u_plane(void) {
    return frame_plane_u;
}

EMSCRIPTEN_KEEPALIVE
const uint8_t* decoder_get_v_plane(void) {
    return frame_plane_v;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_y_stride(void) {
    return frame_stride_y;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_u_stride(void) {
    return frame_stride_u;
}

EMSCRIPTEN_KEEPALIVE
int decoder_get_v_stride(void) {
    return frame_stride_v;
}

EMSCRIPTEN_KEEPALIVE
int decoder_flush(void) {
    if (decoder == NULL) return -1;

    de265_error err = de265_flush_data(decoder);
    return (int)err;
}

EMSCRIPTEN_KEEPALIVE
void decoder_reset(void) {
    if (decoder != NULL) {
        de265_reset(decoder);
    }
    current_image = NULL;
}

EMSCRIPTEN_KEEPALIVE
const char* decoder_get_version(void) {
    return de265_get_version();
}

// Get plane data converted to 8-bit (handles 10-bit input)
// Caller must free the returned buffer with decoder_free_input
EMSCRIPTEN_KEEPALIVE
uint8_t* decoder_get_plane_8bit(int channel) {
    if (current_image == NULL) return NULL;

    int w = de265_get_image_width(current_image, channel);
    int h = de265_get_image_height(current_image, channel);
    int stride;
    const uint8_t* data = de265_get_image_plane(current_image, channel, &stride);
    int bits = de265_get_bits_per_pixel(current_image, channel);

    uint8_t* out = (uint8_t*)malloc(w * h);
    if (!out) return NULL;

    if (bits <= 8) {
        // 8-bit: copy with stride handling
        for (int y = 0; y < h; y++) {
            memcpy(out + y * w, data + y * stride, w);
        }
    } else {
        // 10-bit or higher: stored as 16-bit, convert to 8-bit
        const uint16_t* data16 = (const uint16_t*)data;
        int stride16 = stride / 2;  // stride is in bytes, convert to uint16 units
        int shift = bits - 8;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                out[y * w + x] = data16[y * stride16 + x] >> shift;
            }
        }
    }

    return out;
}

// Allocate memory for input buffer (accessible from JS)
EMSCRIPTEN_KEEPALIVE
uint8_t* decoder_alloc_input(int size) {
    return (uint8_t*)malloc(size);
}

EMSCRIPTEN_KEEPALIVE
void decoder_free_input(uint8_t* ptr) {
    free(ptr);
}
