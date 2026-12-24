# deflow.at

Florian's portfolio: [deflow.at](https://deflow.at).

It opens as a homepage from 2001, complete with marquee, visitor counter and a button that says CLICK HERE!!!. Click it, or just wait, and the page turns out to be printed on thousands of mechanical cubes. A shock wave throws them out of the wall, they tumble and land as the new site. The colour of the pixel you clicked decides the colour of the wall.

![The 2001 page bursting into cubes](public/og.jpg)

## What the wall can do

The whole page is one wall of cubes. Titles, text panels and buttons are slabs of it, and every section runs its own small program on the free part:

| Section | What happens |
| --- | --- |
| Hero | FLORIAN in relief. Type anything and your letters take its place. Hold the wall to wind it up, let go to release it. Leave it alone and it tells the time in Vienna. |
| Sherl | A real round of the estimation quiz: guess how many cubes the wall has, then watch it count itself. |
| Perceptron Playground | One artificial neuron learns live. Every point you add contradicts what it believes. |
| Marble Machine | Marbles run over a track of raised cubes and play it. Drop your own. Now and then one is golden, and the machine pays out. |
| Fluid Ink | A fluid simulation with one cell per cube. Stir it, or click to drop more ink. |
| From Switch to Thought | Eight switches make one byte, one byte makes one letter. With all eight on, the next step overflows. |
| Tools | 35 keys you can play like a piano. Left alone, they play themselves. |
| About | A phone turns into a web page, the page into a neural network. All three can be used. |
| Contact | SERVUS, the time in Vienna down to the second, and fireworks where you click. |

There are more things to find. Typing `2001` is one of them.

## How it works

- **No framework and no 3D library in the browser.** [Astro](https://astro.build) renders the page to static HTML, everything that moves is plain TypeScript and WebGL2.
- **One draw call for all cubes.** The state of the wall lives in typed arrays (`src/wall/grid.ts`), moves with springs on the CPU and is uploaded as five small textures. The vertex shader builds the cubes, the fragment shader walks through the height map for the shadows.
- **Motion blur instead of flicker.** When many cubes fly or turn at once, every frame keeps a part of the one before. Without it, some scenes flashed more often than WCAG 2.3.1 allows, which can hurt people with photosensitive epilepsy.
- **The page stays a page.** Text, links and buttons are ordinary HTML. Elements with `data-block` tell the wall where to form a slab, and the label then rides on it (`src/wall/blocks.ts`).
- **The 2001 page is drawn on a canvas** and printed onto the front of the cubes, so the very pixels you clicked are the ones that fly away.
- **All sounds are synthesised** and stay off until you switch them on.

## When less is better

- With reduced motion, without WebGL2 or with a graphics driver that cannot draw the wall, the same page appears as flat blocks of colour. There is also a switch for it in the navigation.
- Slow devices get a lower resolution and shorter shadows until the frame rate is steady (`src/wall/quality.ts`). In a background tab nothing runs.
- Everything works with the keyboard, and all pairs of text and background colour meet WCAG AA.

## Development

```bash
npm ci
npm run dev      # http://localhost:4321
npm run lint
npm run check    # types, including the .astro files
npm run build    # writes dist/
```

2001 plays once per browser session. Add `?intro` to see it again, and `?force` to try the wall on a graphics driver it does not trust.

| Path | What is in it |
| --- | --- |
| `src/content/` | All copy, links and colours |
| `src/pages/`, `src/components/`, `src/layouts/` | The markup |
| `src/wall/` | The wall: simulation, renderer, camera, sound |
| `src/wall/scenes/` | One file per section |
| `src/ui/` | Intro, controls and surprises |

A scene implements `Scene` from `src/wall/scene.ts`: it gets the free area of its section and writes a colour and a height for every cube, once per frame. `src/wall/scenes/hero.ts` is a good one to start with.

## Deployment

Pull requests into `main` or `prod` are linted, type-checked and built. A push to `prod` also uploads `dist/` to Hetzner with [`scripts/deploy-hetzner.sh`](scripts/deploy-hetzner.sh) and then checks the live site. New assets go up first, then the pages, and each step is read back and compared. Only then old assets are removed. Other projects live on the same server, so nothing outside `_app/` is deleted, except for the files the previous version of this site has left behind.

The workflow needs three repository secrets:

| Secret | Value |
| --- | --- |
| `HETZNER_HOST` | FTP server from konsoleH, for example `wwwNNN.your-server.de`. Not `deflow.at`, which goes through Cloudflare. |
| `HETZNER_USER` | FTP user name |
| `HETZNER_PASSWORD` | FTP password |

`HETZNER_PROTOCOL` (`ftps` or `sftp`, default `ftps`) and `HETZNER_PATH` (default `public_html`) are optional. `npm run check:live` runs the checks of the live site by hand.

## Fonts

[Gasoek One](https://github.com/JAMO-TYPEFACE/Gasoek), [Anybody](https://github.com/Etcetera-Type-Co/Anybody) and [Comic Relief](https://github.com/loudifier/Comic-Relief) are self-hosted under the SIL Open Font License, see `src/fonts/`.
