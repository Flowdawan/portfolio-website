import { ArrowUpRight } from "lucide-react";
import { contact, projects } from "@/data/portfolio";
import { GitHubMark } from "./GitHubMark";
import { LabStack } from "./LabStack";
import { SherlMock } from "./SherlMock";

const host = (url?: string) => (url ? url.replace(/^https?:\/\//, "").replace(/\/$/, "") : "");

export function Projects() {
  const featured = projects.find((project) => project.featured) ?? projects[0];
  const lab = projects.filter((project) => project !== featured);

  return (
    <section className="section work" id="projects" aria-labelledby="work-title">
      <div className="container">
        <header className="section-head section-head--split">
          <div>
            <p className="kicker" data-reveal>
              <span>01</span>Selected work
            </p>
            <h2 className="section-title" id="work-title" data-reveal="lines">
              <span className="line">
                <span>One product.</span>
              </span>
              <span className="line">
                <span>
                  <em>Four experiments.</em>
                </span>
              </span>
            </h2>
          </div>
          <p className="section-lede" data-reveal>
            Sherl is a live multiplayer game. The lab is where I try ideas in public — every plate below runs in your
            browser, right now.
          </p>
        </header>

        <article className="feature" data-reveal>
          <figure className="feature__visual">
            <figcaption className="plate-caption">
              <span>Plate 01 — {featured.title}, round 4 of 8</span>
              <span>{host(featured.live)}</span>
            </figcaption>
            <SherlMock />
          </figure>
          <div className="feature__copy">
            <p className="feature__index">
              <span>01</span>
              <i aria-hidden="true" />
              Featured
            </p>
            <p className="eyebrow">{featured.eyebrow}</p>
            <h3>{featured.title}</h3>
            <p className="feature__desc">{featured.description}</p>
            <ul className="tags" aria-label="Tags">
              {featured.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
            {featured.live && (
              <a className="button button--primary" href={featured.live} target="_blank" rel="noopener noreferrer" data-magnetic>
                <span className="roll">
                  <span>{featured.actionLabel}</span>
                </span>
                <ArrowUpRight size={18} strokeWidth={1.8} aria-hidden="true" />
              </a>
            )}
          </div>
        </article>

        <div className="lab-head" data-reveal>
          <p className="kicker kicker--quiet">The lab</p>
        </div>
        <LabStack projects={lab} firstNumber={2} />

        <div className="work__more" data-reveal>
          <p>More experiments live on GitHub.</p>
          <a href={contact.repositories} target="_blank" rel="noopener noreferrer" className="link-arrow">
            <GitHubMark width={17} height={17} />
            All repositories
            <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
