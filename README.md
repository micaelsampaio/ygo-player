# YGO Player

## Build the Docker Image

To build the Docker image, use the following command:

```bash
docker build -t player .
```

This will create the player image by building player, __tests__ and serving dist in nginx

## Run the Docker Container

Once the image is built, you can run the container with:

```bash
docker run -p 8081:80 --rm -d --name player player
```

This will start the HTTP server and bind port 8081 on your host to port 80 inside the container. The --rm flag ensures that the container is removed when stopped. You can access the card data at http://localhost:8081.


## Local Developement

Build the web component:

```bash
yarn dev
```

Run web app to test the web component:

```bash
cd __tests__
yarn dev
```
## Duel settings: Visuals (Full / Reduced animations / Slim)

One setting, `visuals` in the player settings (`localStorage` key `ygo_player_settings`), picks
how much the duel draws: `full` (everything on), `reduced` (no attack arrow, shakes, flashes,
sparks or coin flips; effects fade) or `slim` (the lightest; includes reduced animations). A
user with no saved setting starts on `reduced` when the OS asks for less motion
(`prefers-reduced-motion: reduce`), else `full`. Settings saved before `visuals` existed are
migrated on load: `slimMode` on → `slim`, else `reduceAnimations` on → `reduced`, else `full`.

`src/YGOPlayer/core/slim-mode.ts` maps the level to the two flags every effect reads
(`visualsFlags`: `reduceAnimations`, `slimMode`), and holds everything slim changes:

- the 3D field draws at most 30 frames a second instead of every display frame (the render
  loop was the biggest main-thread cost in a profiled bot duel: about 750 WebGL draw calls a
  frame at 60 fps, even on a still board);
- no shadow pass and no bloom/vignette post-processing;
- the reduced-animation effects, and no command timeline bar (root class `ygo-slim`).

Rules, duel state and input handling do not change.

## Support / debug: `?render=always`

The field is drawn on demand: only when something on it changed (`core/render-on-demand.ts`).
If a player reports a stuck or half-drawn board, open the duel page with `?render=always` in the
URL: the old loop comes back, drawing a frame every display tick (more CPU/GPU). It confirms
whether render on demand is at fault, and works around it until fixed. `?render=auto` (or no
parameter) is the normal on-demand drawing. There is no setting for it in the UI; `renderMode()`
is the only place it is read, and an `alwaysRender` value stored by older versions is ignored.
