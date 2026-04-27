# `video_to_spritesheet.js`

Node.js CLI utility for converting video to **1-bit monochrome BMP spritesheet**, ideal for display on Ableton Move. You can also output a single debug frame to make sure everything looks good.

* Output resolution per frame: **128 × 64**
* Output format: **1-bit (black/white) BMP**
* Frames are stacked **vertically** in the spritesheet
* Uses **FFmpeg** for decoding and preprocessing

## Requirements

* Node.js (ESM support required)
* `ffmpeg` and `ffprobe` installed and available in PATH


## Basic Usage

```bash
./video_to_spritesheet.js input.mp4 output.bmp
```

## Debug Single Frame

To generate a single frame instead of a full spritesheet:

```bash
./video_to_spritesheet.js input.mp4 frame.bmp --debugFrame 0.5
```

* `--debugFrame` is a **normalized position (0–1)** in the video

## Common Options

### Frame Rate

```bash
--fps 10
```

Limits extracted frames to a fixed FPS.

### Thresholding

#### Otsu (default)

Adaptive per-frame thresholding:

```bash
--otsu        # enabled by default
--no-otsu     # disable
```

#### Fixed threshold

```bash
--no-otsu --threshold 140
```

### Dithering

Floyd–Steinberg dithering improves visual quality:

```bash
--dither        # default
--no-dither
```

### Preprocessing (FFmpeg)

Applies normalization, sharpening, and high-quality scaling:

```bash
--preprocess        # default
--no-preprocess
```

### Black / White Point

Adjust contrast before thresholding:

```bash
--blackPoint 20 --whitePoint 220
```

* Values below `blackPoint` → forced black
* Values above `whitePoint` → forced white