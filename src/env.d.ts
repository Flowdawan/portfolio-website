/// <reference types="astro/client" />

interface Window {
  /** Set once the script runs. The layout shows the plain page if it never does. */
  __book?: { open: boolean };
}
