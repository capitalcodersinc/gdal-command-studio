#!/bin/bash
# Renders promo.html to launch.mp4 (and stills). Needs Google Chrome and ffmpeg.
set -e
cd "$(dirname "$0")"
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS=${FPS:-30}; DUR=${DUR:-16.5}
shot() { "$C" --headless --disable-gpu --hide-scrollbars --allow-file-access-from-files --force-device-scale-factor=1 --window-size=1080,1350 --virtual-time-budget=3000 --screenshot="$2" "file://$PWD/promo.html?$1" 2>/dev/null; }
if [ "$1" = "test" ]; then for t in ${@:2}; do shot "t=$t" "test-$t.png"; done; exit; fi
shot "still=command" launch-image.png
shot "still=ui" launch-image-app.png
rm -rf frames && mkdir frames
N=$(python3 -c "print(int($FPS*$DUR))")
export -f shot; export C
seq 0 $((N-1)) | xargs -P 8 -I{} bash -c 'f={}; t=$(python3 -c "print(round($f/'"$FPS"',4))"); shot "t=$t" "frames/$(printf %05d $f).png"'
ffmpeg -y -loglevel error -framerate $FPS -i frames/%05d.png -c:v libx264 -pix_fmt yuv420p -crf 18 -preset slow -movflags +faststart launch.mp4
echo "launch.mp4: $(du -h launch.mp4 | cut -f1), $N frames"
