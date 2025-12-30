cmake_minimum_required(VERSION 3.16)
project(h265-decoder-wasm)

include(FetchContent)

# Require Emscripten
if(NOT EMSCRIPTEN)
    message(FATAL_ERROR "This project must be built with Emscripten. Use: emcmake cmake ..")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_C_STANDARD 11)

# Build options
option(ENABLE_SIMD "Enable WASM SIMD" ON)
option(ENABLE_LTO "Enable link-time optimization" ON)

# Optimization flags
set(OPT_FLAGS "-O3")
if(ENABLE_LTO)
    set(OPT_FLAGS "${OPT_FLAGS} -flto")
endif()
if(ENABLE_SIMD)
    set(OPT_FLAGS "${OPT_FLAGS} -msimd128 -msse -msse2 -mssse3 -msse4.1")
endif()

# Fetch libde265
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(ENABLE_SDL OFF CACHE BOOL "" FORCE)
set(ENABLE_DECODER ON CACHE BOOL "" FORCE)
set(ENABLE_ENCODER OFF CACHE BOOL "" FORCE)

FetchContent_Declare(
    libde265
    GIT_REPOSITORY https://github.com/strukturag/libde265.git
    GIT_TAG        v1.0.15
    GIT_SHALLOW    TRUE
)
FetchContent_MakeAvailable(libde265)

set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} ${OPT_FLAGS}")
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} ${OPT_FLAGS} -fno-rtti")

# Build decoder WASM module
add_executable(h265-decoder src/decoder.c)
target_link_libraries(h265-decoder de265)
target_include_directories(h265-decoder PRIVATE
    ${libde265_SOURCE_DIR}
    ${libde265_BINARY_DIR}
)

# Emscripten linker flags
set(EXPORTED_FUNCTIONS
    "_decoder_init"
    "_decoder_free"
    "_decoder_push_data"
    "_decoder_push_end_of_frame"
    "_decoder_decode"
    "_decoder_get_next_picture"
    "_decoder_get_width"
    "_decoder_get_height"
    "_decoder_get_chroma_width"
    "_decoder_get_chroma_height"
    "_decoder_get_bits_per_pixel"
    "_decoder_get_chroma_format"
    "_decoder_get_full_range_flag"
    "_decoder_get_y_plane"
    "_decoder_get_u_plane"
    "_decoder_get_v_plane"
    "_decoder_get_y_stride"
    "_decoder_get_u_stride"
    "_decoder_get_v_stride"
    "_decoder_get_plane_8bit"
    "_decoder_flush"
    "_decoder_reset"
    "_decoder_get_version"
    "_decoder_alloc_input"
    "_decoder_free_input"
    "_malloc"
    "_free"
)
list(JOIN EXPORTED_FUNCTIONS "','" EXPORTED_FUNCTIONS_STR)

set_target_properties(h265-decoder PROPERTIES
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/dist"
)

target_link_options(h265-decoder PRIVATE
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_NAME=createDecoder"
    "SHELL:-s EXPORTED_FUNCTIONS=['${EXPORTED_FUNCTIONS_STR}']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','getValue','setValue','UTF8ToString','HEAPU8']"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=33554432"
    "SHELL:-s MAXIMUM_MEMORY=536870912"
    "SHELL:-s STACK_SIZE=1048576"
    "SHELL:-s NO_EXIT_RUNTIME=1"
)
