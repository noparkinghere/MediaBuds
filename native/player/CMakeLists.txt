cmake_minimum_required(VERSION 3.16)
project(mediabuds_decoder LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT DEFINED FFMPEG_ROOT)
  message(FATAL_ERROR "Set FFMPEG_ROOT to the target FFmpeg install prefix")
endif()

add_library(mediabuds_decoder SHARED src/mediabuds_decoder.cpp)
target_include_directories(mediabuds_decoder PUBLIC include PRIVATE "${FFMPEG_ROOT}/include")
target_link_directories(mediabuds_decoder PRIVATE "${FFMPEG_ROOT}/lib")
target_link_libraries(mediabuds_decoder PRIVATE avformat avcodec avutil swresample swscale)

option(MEDIABUDS_BUILD_PROBE "Build a local decoder smoke probe" OFF)
if(MEDIABUDS_BUILD_PROBE)
  add_executable(mediabuds_probe tools/mbprobe.cpp)
  target_link_libraries(mediabuds_probe PRIVATE mediabuds_decoder)
endif()
