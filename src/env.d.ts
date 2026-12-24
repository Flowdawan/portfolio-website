/// <reference types="astro/client" />

interface Window {
  /** The running wall, or "flat" while the page does without it. */
  __wall?: import("./wall/wall").Wall | "flat";
}
