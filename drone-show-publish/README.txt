DRONE SHOW — LOCAL WEBSITE

Files:
- index.html
- style.css
- drone-show.js
- photo.js

Open:
1. Double-click index.html.
2. Choose a photo in the welcome panel (or press U).
3. Enter an optional name beneath the portrait.
4. Use the bottom controls: photo, name, replay, save, sound.

Privacy:
The page does all image processing in your browser. Choosing a photo uses FileReader
locally; it is not uploaded. To embed a photo permanently into photo.js, run:
  python embed-photo.py /path/to/your-photo.jpg
Then reopen index.html. The generated photo.js contains the base64 image.

URL options:
  index.html?photo=https%3A%2F%2Fexample.com%2Fphoto.jpg&name=YOUR%20NAME
The photo URL must permit browser image loading (CORS can limit pixel processing).

Notes:
No photo was present alongside the request text when this project was generated, so
photo.js starts empty and the welcome screen is shown until a photo is chosen.
