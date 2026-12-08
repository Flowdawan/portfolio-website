"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Swiper as SwiperInstance } from "swiper";
import "swiper/css";
import "swiper/css/effect-creative";
import type { Project } from "@/data/portfolio";
import { LivePreview } from "./LivePreview";

// The lab as a stack of printed plates. The top sheet can be flicked aside
// (drag, swipe, trackpad, arrow keys or the buttons); it slides off with a
// slight turn and is tucked under the stack again. The panel beside it shows
// the plate on top. Only that plate's sketch runs; the sheets underneath keep
// their last frame.
//
// The plates are rendered twice: Swiper's loop only re-orders slides at the
// edges, and with four slides the stack would run out of sheets underneath.
// The stack itself is decorative (aria-hidden); the panel carries the content,
// the controls and a live announcement for assistive technology.
//
// Without JavaScript the first plate is shown and every experiment is still
// linked from the index.

type Props = {
  projects: Project[];
  /** Plate number of the first experiment (the featured project is 01). */
  firstNumber: number;
};

const pad = (value: number) => String(value).padStart(2, "0");
const hostOf = (url?: string) => {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return "";
  }
};

export function LabStack({ projects, firstNumber }: Props) {
  const swiperRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SwiperInstance | null>(null);
  // Index into the doubled list of plates (which sheet is on top).
  const [top, setTop] = useState(0);
  const active = top % projects.length;
  const total = firstNumber + projects.length - 1;
  const plates = [...projects, ...projects];

  useEffect(() => {
    const element = swiperRef.current;
    if (!element) return;
    let disposed = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Swiper is only fetched once the page has settled.
    void Promise.all([import("swiper"), import("swiper/modules")]).then(([{ default: Swiper }, modules]) => {
      if (disposed) return;
      const instance = new Swiper(element, {
        modules: [modules.EffectCreative, modules.Keyboard, modules.Mousewheel],
        effect: "creative",
        loop: true,
        loopAdditionalSlides: 2,
        speed: reduced ? 0 : 680,
        threshold: 6,
        resistanceRatio: 0.6,
        grabCursor: true,
        creativeEffect: {
          limitProgress: 3,
          perspective: true,
          // The top sheet leaves to the side with a turn, as if flicked off a desk…
          prev: { translate: ["-118%", "7%", 0], rotate: [0, 0, -13], opacity: 0, origin: "left bottom" },
          // …and the sheets underneath sit slightly askew, each a little further down.
          next: { translate: ["3.2%", "4.2%", 0], rotate: [0, 0, 2.2], origin: "center" },
        },
        // Page Up/Down keep scrolling the page.
        keyboard: { enabled: true, onlyInViewport: true, pageUpDown: false },
        mousewheel: { forceToAxis: true, thresholdDelta: 24 },
        on: {
          slideChange(swiper) {
            setTop(swiper.realIndex);
          },
        },
      });
      instanceRef.current = instance;
    });

    return () => {
      disposed = true;
      instanceRef.current?.destroy(true, true);
      instanceRef.current = null;
    };
  }, []);

  // Jump to the nearer copy of the requested plate.
  const go = (index: number) => {
    const instance = instanceRef.current;
    if (!instance) return;
    const candidates = [index, index + projects.length];
    const size = plates.length;
    const distance = (target: number) => Math.min((target - top + size) % size, (top - target + size) % size);
    instance.slideToLoop(candidates.sort((a, b) => distance(a) - distance(b))[0]);
  };
  const step = (direction: 1 | -1) =>
    direction > 0 ? instanceRef.current?.slideNext() : instanceRef.current?.slidePrev();
  const current = projects[active];

  return (
    <div className="lab" data-reveal>
      <div className="lab__stage" data-cursor="Drag" aria-hidden="true">
        <div className="swiper lab__swiper" ref={swiperRef}>
          <div className="swiper-wrapper">
            {plates.map((project, slide) => {
              const index = slide % projects.length;
              return (
                <div
                  className="swiper-slide lab-plate"
                  data-preview-host
                  data-inactive={slide === top ? undefined : ""}
                  key={`${project.title}-${slide}`}
                >
                  <div className="lab-plate__sheet">
                    <p className="lab-plate__head">
                      <span>
                        Plate {pad(firstNumber + index)} — {project.title}
                      </span>
                      <span>{hostOf(project.live)}</span>
                    </p>
                    <div className="lab-plate__preview">
                      {project.preview && <LivePreview kind={project.preview} />}
                    </div>
                    <p className="lab-plate__foot">
                      <span className="lab-plate__hint">{project.previewHint}</span>
                      <span className="lab-plate__swipe">Swipe for the next plate</span>
                      <span>
                        {pad(firstNumber + index)} / {pad(total)}
                      </span>
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="lab__panel">
        <div className="lab__controls">
          <p className="lab__count" aria-hidden="true">
            <b>{pad(firstNumber + active)}</b> / {pad(total)}
          </p>
          <span className="lab__progress" aria-hidden="true">
            <i style={{ transform: `scaleX(${(active + 1) / projects.length})` }} />
          </span>
          <button type="button" className="lab__step" onClick={() => step(-1)} aria-label="Previous plate">
            <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button type="button" className="lab__step" onClick={() => step(1)} aria-label="Next plate">
            <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <p className="sr-only" aria-live="polite">
          Plate {pad(firstNumber + active)} of {pad(total)}: {current.title}
        </p>
        <div className="lab__detail" key={active}>
          <p className="eyebrow">{current.eyebrow}</p>
          <h3>{current.title}</h3>
          <p className="lab__desc">{current.description}</p>
          <ul className="tags" aria-label="Tags">
            {current.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
          {current.live && (
            <a
              className="button button--primary lab__open"
              href={current.live}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="roll">
                <span>{current.actionLabel ?? "Open"}</span>
              </span>
              <ArrowUpRight size={18} strokeWidth={1.8} aria-hidden="true" />
            </a>
          )}
        </div>

        <ol className="lab__index" aria-label="All experiments">
          {projects.map((project, index) => (
            <li key={project.title} data-active={index === active ? "" : undefined}>
              <button type="button" onClick={() => go(index)} aria-current={index === active ? "true" : undefined}>
                <span className="lab__index-num">{pad(firstNumber + index)}</span>
                <span className="lab__index-title">{project.title}</span>
                <span className="lab__index-kind">{project.eyebrow}</span>
              </button>
              {project.live && (
                <a href={project.live} target="_blank" rel="noopener noreferrer" aria-label={`Open ${project.title}`}>
                  <ArrowUpRight size={15} strokeWidth={1.8} aria-hidden="true" />
                </a>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
