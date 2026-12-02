DILSHAN DRONE SHOW — GitHub Pages

Files in this folder:
- index.html
- style.css
- drone-show.js
- photo.js (contains the selected portrait as a local base64 data URL)
- dilshan-photo.jpg (original photo; not required for the site to run)
- embed-photo.py (helper used to generate photo.js)

Publish steps:
1. On GitHub, create a NEW PUBLIC repository named dilshan-drone-show.
2. Upload all files in this folder to the repository root (not inside another folder).
3. Open the repository's Settings > Pages.
4. Under Build and deployment, choose Deploy from a branch.
5. Select branch main and folder /(root), then Save.
6. Wait for GitHub Pages to finish publishing. The public address will be:
   https://YOUR-GITHUB-USERNAME.github.io/dilshan-drone-show/

The site uses plain HTML/CSS/JavaScript and runs without libraries or API calls.
The portrait is embedded in photo.js so the site can render it directly. The image is
publicly accessible if this repository is public. If you do not want the portrait public,
do not publish this repository publicly.
