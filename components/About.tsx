import type { CSSProperties } from "react";

const statement: Array<{ text: string; em?: boolean }> = [
  { text: "I started with native Android apps, moved on to full web systems — interfaces, APIs, servers, delivery — and today most of my work is" },
  { text: "putting language models into products people actually use,", em: true },
  { text: "with the pipelines and security they need to keep running." },
];

// Each principle points at something on this page that shows it.
const principles = [
  {
    verb: "Build",
    title: "No library unless it earns its place.",
    text: "Marble Machine is plain Canvas and Web Audio. The fire on this site is raw WebGL, without a 3D framework.",
  },
  {
    verb: "Explain",
    title: "Let people touch the idea.",
    text: "Perceptron Playground teaches a single neuron by hand — you drag the weights instead of reading a diagram.",
  },
  {
    verb: "Ship",
    title: "Release it, then keep it running.",
    text: "This site lints, type-checks, builds and deploys itself on every release, and checks the live server afterwards.",
  },
];

const timeline = [
  {
    label: "Foundation",
    title: "Computer Science × Digital Communication",
    text: "Studying both shaped how I work: how systems behave, and how people understand them.",
  },
  {
    label: "Practice",
    title: "Android first, then the web",
    text: "Native apps in Kotlin and Java, then web products end to end — frontend, APIs, infrastructure and CI/CD.",
  },
  {
    label: "Now",
    title: "LLMs inside real products",
    text: "Agents, RAG and automation, built into working software instead of demos.",
  },
];

const vars = (values: Record<string, number>) => values as CSSProperties;

export function About() {
  let wordIndex = 0;
  const segments = statement.map((segment) => ({
    em: segment.em,
    words: segment.text.split(" ").map((word) => ({ word, index: wordIndex++ })),
  }));
  const total = wordIndex;

  return (
    <section className="section about" id="about" aria-labelledby="about-title">
      <div className="container">
        <header className="section-head">
          <p className="kicker" data-reveal>
            <span>02</span>About
          </p>
          <h2 className="section-title" id="about-title" data-reveal="lines">
            <span className="line">
              <span>Android first.</span>
            </span>
            <span className="line">
              <span>Then web.</span>
            </span>
            <span className="line">
              <span>
                <em>Now AI.</em>
              </span>
            </span>
          </h2>
        </header>

        <div className="about__statement">
          <p className="statement" data-scroll-lit style={vars({ "--n": total })}>
            {segments.map((segment, segmentIndex) => {
              const words = segment.words.map(({ word, index }) => (
                <span key={index}>
                  <span className="lit" style={vars({ "--i": index })}>
                    {word}
                  </span>{" "}
                </span>
              ));
              // One underline for the whole phrase, so it doesn't break at the spaces.
              return segment.em ? (
                <span className="statement__em" key={segmentIndex}>
                  {words}
                </span>
              ) : (
                words
              );
            })}
          </p>
        </div>

        <div className="principles">
          <p className="principles__label label">(How I work)</p>
          {principles.map((principle, index) => (
            <article
              className="principle"
              data-reveal
              data-spotlight
              style={vars({ "--delay": index })}
              key={principle.verb}
            >
              <p className="principle__index">
                0{index + 1} — {principle.verb}
              </p>
              <h3>{principle.title}</h3>
              <p className="principle__text">{principle.text}</p>
              <span className="principle__glow" aria-hidden="true" />
            </article>
          ))}
        </div>

        <div className="journey">
          <p className="kicker kicker--quiet" data-reveal>
            So far
          </p>
          <div className="fuse" data-fuse>
            <div className="fuse__track" aria-hidden="true">
              <span className="fuse__burn" />
              <span className="fuse__spark" />
            </div>
            <ol className="fuse__list">
              {timeline.map((step, index) => (
                <li className="fuse__item" data-fuse-item key={step.label}>
                  <span className="fuse__node" aria-hidden="true" />
                  <p className="fuse__label">
                    <span>0{index + 1}</span> {step.label}
                  </p>
                  <h3>{step.title}</h3>
                  <p className="fuse__text">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
