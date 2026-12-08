import { ArrowDown, ArrowUpRight } from "lucide-react";
import type { CSSProperties } from "react";
import { contact, projects } from "@/data/portfolio";
import { ForgeLine } from "./Forge";
import { LocalTime } from "./LocalTime";

const late = (order: number) => ({ "--late": order }) as CSSProperties;

export function Hero() {
  const current = projects.find((project) => project.featured);

  return (
    <section className="hero" id="home" aria-labelledby="hero-title">
      <div className="container hero__inner">
        <div className="hero__meta" data-late style={late(0)}>
          <p className="label hero__who">
            <span className="status-dot" aria-hidden="true" />
            Florian — Software &amp; AI engineer
          </p>
          {current?.live && (
            <a className="label hero__current" href={current.live} target="_blank" rel="noopener noreferrer">
              Currently building {current.title}
              <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          )}
          <p className="label hero__place">Austria · CET</p>
          <p className="label hero__time">
            Local time <LocalTime />
          </p>
        </div>

        <h1 className="hero__title" id="hero-title">
          <span className="sr-only">Android, web, and the AI inside them.</span>
          <ForgeLine className="hero__line" text="Android, web," />
          <ForgeLine className="hero__line" text="and the AI" />
          <span className="hero__line hero__line--last" aria-hidden="true">
            <ForgeLine text="inside them" />
            <span className="hero__mark" data-late style={late(2)} />
          </span>
        </h1>

        <div className="hero__bottom">
          <p className="hero__index label" data-late style={late(1)}>
            (00) — Intro
          </p>
          <p className="hero__intro" data-late style={late(1)}>
            Android and web developer from Austria. I studied Computer Science and Digital Communication, and now I
            mostly build LLM features, agents and RAG into real products — plus the pipelines and security around them.
          </p>
          <div className="hero__actions" data-late style={late(2)}>
            <a href="#projects" className="button button--primary" data-magnetic>
              <span className="roll">
                <span>See the work</span>
              </span>
              <ArrowDown size={17} strokeWidth={1.8} aria-hidden="true" />
            </a>
            <a href={`mailto:${contact.email}`} className="button button--ghost" data-magnetic>
              <span className="roll">
                <span>{contact.email}</span>
              </span>
              <ArrowUpRight size={18} strokeWidth={1.8} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="hero__foot" data-late style={late(3)}>
          <p className="label">Available for select projects</p>
          <a href="#projects" className="scroll-cue" aria-label="Scroll to the selected work">
            Scroll <i aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
