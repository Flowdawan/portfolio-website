// All copy, links and skills. Every project statement was checked against the
// live project on 2026-12-24.

export const site = {
  url: "https://deflow.at",
  title: "Florian, software and AI engineer",
  description:
    "Florian builds Android and web apps, the AI inside them and the servers they run on. Based in Austria. This page starts as a homepage from 2001 and turns into a pop-up book.",
  email: "vc@deflow.at",
  github: "https://github.com/Flowdawan",
  repositories: "https://github.com/Flowdawan?tab=repositories",
  publicKey: "/publickey_deflow.asc",
};

export type Project = {
  id: "sherl" | "neuron" | "marble" | "ink" | "bits";
  title: string;
  /** One line for the table of contents. */
  short: string;
  text: string;
  /** What to do with the pop-up. `touch` is the same for fingers. */
  hint: string;
  touch?: string;
  url: string;
  action: string;
  /** Set when the project itself speaks another language than this page. */
  language?: string;
};

export const projects: Project[] = [
  {
    id: "sherl",
    title: "Sherl",
    short: "An estimation quiz for one table",
    text: "An estimation quiz for 2 to 10 people around one table. Everybody guesses in secret on their own phone, and the closest guess gets the point.",
    hint: "Try a round: how many sweets are in the jar?",
    url: "https://sherl.at",
    action: "Play at sherl.at",
    language: "in German",
  },
  {
    id: "neuron",
    title: "Perceptron Playground",
    short: "Teach a single artificial neuron",
    text: "A single artificial neuron you can teach by hand. Set down points of two classes and watch it learn where the line belongs.",
    hint: "Click the board to add a point. The neuron moves its line.",
    touch: "Tap the board to add a point. The neuron moves its line.",
    url: "https://neuron.deflow.at",
    action: "Teach the neuron",
    language: "in German",
  },
  {
    id: "marble",
    title: "Marble Machine",
    short: "A marble run that makes music",
    text: "Put pegs, ramps, bumpers and funnels on a grid, drop a marble, and the track becomes an instrument.",
    hint: "Click the track to drop a marble.",
    touch: "Tap the track to drop a marble.",
    url: "https://marble.deflow.at",
    action: "Build a track",
    language: "in German",
  },
  {
    id: "ink",
    title: "Fluid Ink",
    short: "Ink you can stir",
    text: "Ink you can stir. The whole simulation runs in WebGL shaders on your graphics card.",
    hint: "This one is marbled paper. Click for a drop, drag to comb it.",
    touch: "This one is marbled paper. Tap for a drop, swipe sideways to comb it.",
    url: "https://ink.deflow.at",
    action: "Stir the real one",
  },
  {
    id: "bits",
    title: "From Switch to Thought",
    short: "The history of computers in six chapters",
    text: "Scroll through the history of computers in six chapters: tube, transistor, chip, PC, network, thinking machine.",
    hint: "Eight switches make one letter. Flip them.",
    url: "https://bits.deflow.at",
    action: "Read the story",
    language: "in German",
  },
];

export const toolGroups = [
  {
    title: "AI in products",
    tools: ["LLM integration", "AI agents", "RAG", "MCP", "Prompt engineering", "Claude", "OpenAI", "Workflow automation"],
  },
  {
    title: "Apps and web",
    tools: ["Kotlin", "Jetpack Compose", "Java", "TypeScript", "React", "Next.js", "Node.js", "Python", "Laravel", "REST APIs", "System design", "C / C++", "Unity"],
  },
  {
    title: "Servers and shipping",
    tools: ["Linux", "Docker", "Kubernetes", "CI/CD", "GitHub Actions", "Bitrise", "Cloud deployment", "Networking"],
  },
  {
    title: "Security",
    tools: ["Authentication", "Authorisation", "OWASP", "API security", "Secure development", "PGP"],
  },
];

export const story = [
  {
    title: "Android first",
    text: "I started with native Android apps in Kotlin and Java.",
  },
  {
    title: "Then the web",
    text: "Web products end to end: interface, APIs, servers and the pipelines that ship them. I studied Computer Science and Digital Communication: how systems behave, and how people understand them.",
  },
  {
    title: "Now AI",
    text: "Today most of my work is putting language models into products: agents, retrieval and automation, with the pipelines and security they need to keep running.",
  },
];
