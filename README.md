# video-on-move
Play a video with Ableton Move Takeover.

## Requirements

This project requires the [RNBO Move Templates](https://github.com/Cycling74/rnbo.move.templates) package.

## Installation

This project includes an exported RNBO graph at misc/graphs/graph-video-sequencer-rnbo-1.4.3.rnbopack. From the RNBO Graph Editor at move.local:3000/, you can import this .rnbopack directly and start playing the video right away.

You can also export the RNBO patch at projects/video-sequencer/video-sequencer.maxproj and rebuild the graph yourself, if you prefer.

## Files

### projects/video-sequencer

Max project demonstrating a very simple video sequencer. When you push play on the Move, the exported patch should start playing the audio file loaded into the buffer named `alicia_audio`. As the audio plays, the play position (normalized) indexes into a spritesheet, making it look like the video is playing on the Move screen. You can press any of the 32 pads on the Move to jump to the video at the corresponding position.

### misc/video-to-spritesheet

This is a Node.js script that can convert videos to bitmaps suitable for use with RNBO Move. The script requires `ffmpeg` and `ffprobe` to be installed on your system. See the [corresponding README](./misc/video-to-spritesheet/README.md) for details.

## Credits

The demo video included with this project is from [Alicia Creti | No One's Business](https://vimeo.com/1163339489)