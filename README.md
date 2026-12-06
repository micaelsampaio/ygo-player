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
## Duel settings: Slim mode

Slim mode (duel settings, off by default) is for slow computers and busy browsers. It is one
setting, `slimMode` in the player settings (`localStorage` key `ygo_player_settings`), and
`src/YGOPlayer/core/slim-mode.ts` holds everything it changes:

- the 3D field draws at most 30 frames a second instead of every display frame (the render
  loop was the biggest main-thread cost in a profiled bot duel: about 750 WebGL draw calls a
  frame at 60 fps, even on a still board);
- no shadow pass and no bloom/vignette post-processing;
- the "Reduce animations" effects, and no command timeline bar (root class `ygo-slim`).

Rules, duel state and input handling do not change. With it off, nothing changes.
