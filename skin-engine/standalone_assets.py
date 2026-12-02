"""Keep the standalone animation clock and UI resources independent of the DSH fish artwork."""
import json
import shutil
from fractions import Fraction
from pathlib import Path

import av
import json5
from PIL import Image


def install_assets(source, target, icon):
    target.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source / 'fonts', target / 'fonts', dirs_exist_ok=True)
    with Image.open(icon) as portrait:
        portrait.convert('RGBA').save(target / 'logo.png')
    pictures = target / 'pic'
    pictures.mkdir(exist_ok=True)
    for cursor in (source / 'pic').glob('cursor-*.png'):
        shutil.copy2(cursor, pictures / cursor.name)
    for notification in (source / 'pic').glob('notify-*.png'):
        shutil.copy2(target / 'logo.png', pictures / notification.name)

    config = json5.loads((source / 'config.jsonc').read_text('utf8'))
    config['pets'][0].update(name='永雏小菲', display='desktop')
    config.update(memes={}, chatImageEnabled=False, whisperImageEnabled=False,
                  whisperPrompt='你是桌宠小菲。偶尔用简短、自然的一句话回应主人。')
    (target / 'config.jsonc').write_text(json.dumps(config, ensure_ascii=False, indent=2), 'utf8')

    # The engine uses native video end events to schedule actions. Keep the
    # original clip names and durations, while the wardrobe draws every pixel.
    clips = target / 'webm'
    clips.mkdir(exist_ok=True)
    durations = {}
    for original in sorted((source / 'webm').glob('*.webm')):
        with av.open(str(original)) as inp:
            fps = Fraction(inp.streams.video[0].average_rate)
            count = round(inp.duration * fps / av.time_base)
        key = fps, count
        output = clips / original.name
        if key in durations:
            shutil.copy2(durations[key], output)
            continue
        with av.open(str(output), 'w') as dest:
            stream = dest.add_stream('libvpx', rate=fps)
            stream.width = stream.height = 16
            stream.pix_fmt = 'yuv420p'
            for i in range(count):
                frame = av.VideoFrame.from_image(Image.new('RGB', (16,16)))
                frame.pts = i
                for packet in stream.encode(frame):
                    dest.mux(packet)
            for packet in stream.encode():
                dest.mux(packet)
        durations[key] = output
