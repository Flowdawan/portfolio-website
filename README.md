# deflow.at

Florian's portfolio: [deflow.at](https://deflow.at).

It opens as a homepage from 2001, complete with marquee, visitor counter and a button that says CLICK HERE!!!. Click it, or just wait, and the page bursts into hundreds of cubes. Below it lies a pop-up book.

![A pop-up card with the name Florian in front of the Giant Ferris Wheel in Vienna](public/og.jpg)

## What is in the book

A paper scene folds up from every page as you scroll to it. Swipe or drag sideways to turn it, and touch what stands on it:

| Page | What happens |
| --- | --- |
| Front page | FLORIAN in front of the skyline of Vienna. The letters jump, the Ferris wheel turns, and the sky shows the real position of the sun over the city. |
| Sherl | A round of the estimation quiz: guess the sweets in the jar, then watch them being counted. |
| Perceptron Playground | One artificial neuron learns live. Every point you add contradicts what it believes. |
| Marble Machine | A marble run made of paper. |
| Fluid Ink | Marbled paper: tap for a drop, swipe to comb it. |
| From Switch to Thought | Eight paper flaps make one byte, one byte makes one letter. |
| Tools | Strips of paper that fold down. |
| About | A phone, a web page and a neural network. |
| Contact | An envelope with a letter in it, and a paper plane. |

Typing `2001` brings the old page back.

## How it works

- **No framework and no 3D library in the browser.** [Astro](https://astro.build) renders the page to static HTML. The cards are SVG and HTML, folded with CSS 3D transforms.
- **Springs, and only when needed.** `src/book/card.ts` moves every layer of paper on a spring. The scroll position decides how far a card is open. When everything has come to rest, the animation loop stops.
- **Phone first.** Text stands still on plain colour. Swiping up and down over a card always scrolls the page, only sideways swipes turn it.
- **Motion blur instead of flicker.** While the cubes fly, every picture keeps a part of the ones before. Together with larger cubes that shrink in flight, this keeps nearly all of the screen below the three flashes per second of WCAG 2.3.1.
- **The 2001 page is drawn on a canvas** and printed onto cubes in WebGL2 (`src/intro/shatter.ts`), so the very pixels you clicked are the ones that fly away. The vertex shader calculates every cube from the time since the click. Backwards, the same function puts the page together again.

## When less is better

- With reduced motion there is no 2001 page, and all cards are open from the start.
- Without WebGL2, or on a graphics driver that cannot draw the cubes, the old page simply falls off.
- Without JavaScript the cards are open, and all texts and links are there.

## Development

```bash
npm ci
npm run dev      # http://localhost:4321
npm run lint
npm run check    # types, including the .astro files
npm run build    # writes dist/
```

2001 plays once per browser session. Add `?intro` to see it again, and `?force` to see the cubes on a graphics driver it does not trust.

| Path | What is in it |
| --- | --- |
| `src/content/` | All copy, links and skills |
| `src/pages/`, `src/components/`, `src/layouts/` | The markup |
| `src/components/scenes/` | The paper: one file per card |
| `src/book/` | The mechanics of the cards, and what each one can do |
| `src/intro/` | The 2001 page and its end |

A new card needs a component made of `Layer`s in `src/components/scenes/` and, if it should react, a function in `src/book/scenes/` that returns a `Scene`. One unit is a hundredth of the width of the card. `About` is the simplest one to start with.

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

[Gasoek One](https://github.com/JAMO-TYPEFACE/Gasoek), [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and [Comic Relief](https://github.com/loudifier/Comic-Relief) are self-hosted under the SIL Open Font License, see `src/fonts/`.
