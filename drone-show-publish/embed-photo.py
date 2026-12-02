#!/usr/bin/env python3
"""Embed a local image into photo.js as a base64 data URL."""
import base64, mimetypes, pathlib, sys
if len(sys.argv) != 2:
    raise SystemExit("Usage: python embed-photo.py path/to/photo.jpg")
source = pathlib.Path(sys.argv[1])
if not source.is_file():
    raise SystemExit(f"Image not found: {source}")
mime = mimetypes.guess_type(source.name)[0] or "image/jpeg"
data = base64.b64encode(source.read_bytes()).decode("ascii")
target = pathlib.Path(__file__).with_name("photo.js")
target.write_text(
    "// Generated locally by embed-photo.py. The image is embedded in this file.\\n"
    f'window.PHOTO_SRC = "data:{mime};base64,{data}";\\n',
    encoding="utf-8"
)
print(f"Embedded {source.name} into {target.name}")
