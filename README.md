# Overdrive

A four-minute race rendered in real time with Three.js, WebGL 2 and Web Audio. Follow the DeLorean across the bridge, through traffic and under a pipe carrier, or switch to a free camera and explore the scene.

![DeLorean sliding beneath the pipe carrier](docs/screenshots/slide.jpg)

## Watch the film

[Play online](https://markldn.github.io/overdrive/) in a WebGL 2 browser, or [download the project](https://github.com/markldn/overdrive/archive/refs/heads/main.zip), extract it and open **overdrive.html**. Press **Play** to start the film and audio. The standalone pages run offline.

Use the timeline to jump to a shot. Try **Free cam** to orbit the action, then **Film cam** to return to the edit. For slower GPUs, append `?q=medium` to the page URL.

| Bridge approach · 0:19.8 | Motorcycle pursuit · 1:10.7 |
| --- | --- |
| ![Sunlight on the bridge](docs/screenshots/bridge.jpg) | ![Motorcycle among the cars](docs/screenshots/pursuit.jpg) |

![Rear tracking shot on the avenue at 1:54.3](docs/screenshots/avenue.jpg)

## Explore the garage

Open the [garage online](https://markldn.github.io/overdrive/garage.html) or open **garage.html** locally to inspect the vehicles. Select a model, drag to orbit and scroll to zoom. The DeLorean has working gullwing doors.

| Gullwings open | Rear details |
| --- | --- |
| ![DeLorean from the front](docs/screenshots/garage.jpg) | ![DeLorean from behind](docs/screenshots/rear.jpg) |

## Run from source

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open the [film](http://127.0.0.1:8000/) or [garage](http://127.0.0.1:8000/js/garage.html). To inspect a specific shot, use a time in seconds such as [107.2](http://127.0.0.1:8000/?t=107.2).

To rebuild the standalone pages with Node.js and esbuild, run

```sh
npm install --no-save --no-package-lock esbuild@0.25
node tools/standalone.mjs
node tools/standalone.mjs garage.html js/garage.html
```

The film and garage share the vehicle geometry in `js/vehicles.js`. The film builds the city in `js/world.js` and samples nearby structures for reflections in `js/reflections.js`. The audio engine synthesizes sound using timing and envelope data from `audio_analysis/audio_timeline.json`.

This fan project studies the [Big Race sequence from *Ready Player One* (2018)](https://www.youtube.com/watch?v=fbLP345xThk). The scene is an approximation. The screenshots above come from the browser renderer and are used only for documentation. The project includes no source video, movie stills or recorded soundtrack.

Three.js is bundled under its [MIT license](js/vendor/LICENSE).
