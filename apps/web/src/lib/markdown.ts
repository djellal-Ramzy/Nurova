/**
 * The small Markdown subset product descriptions use: headings (## and ###),
 * paragraphs, bulleted and numbered lists, **bold**, *italic* and links.
 * The result is plain data rendered as React elements: no HTML is ever
 * produced from the text, so a description cannot inject markup or scripts.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'em'; text: string }
  | { type: 'link'; text: string; href: string };

export type HeadingLevel = 'h2' | 'h3';

export type Block =
  | { type: 'heading'; level: HeadingLevel; inlines: Inline[] }
  | { type: 'paragraph'; lines: Inline[][] }
  | { type: 'list'; ordered: boolean; items: Inline[][] };

// A heading line: "## " or "### " then the text. Matches "## Matière"; rejects "#Titre", "#### x".
// https://regex101.com/?flavor=javascript&regex=%5E%28%23%7B2%2C3%7D%29%5Cs%2B%28.%2B%29%24&flags=gm&testString=%23%23%20Mati%C3%A8re%0A%23Titre%0A%23%23%23%23%20x
const HEADING = /^(#{2,3})\s+(.+)$/;

// A bulleted item: "-" or "*" then a space. Matches "- un", "* deux"; rejects "-un".
// https://regex101.com/?flavor=javascript&regex=%5E%5B-*%5D%5Cs%2B%28.%2B%29%24&flags=gm&testString=-%20un%0A*%20deux%0A-un
const BULLET = /^[-*]\s+(.+)$/;

// A numbered item: digits, a dot, a space. Matches "1. premier"; rejects "1premier", "a. x".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%5C.%5Cs%2B%28.%2B%29%24&flags=gm&testString=1.%20premier%0A1premier%0Aa.%20x
const NUMBERED = /^\d+\.\s+(.+)$/;

// Inline marks: **bold**, *italic* or _italic_, [text](url). In "**a** *b* [c](https://d)" it finds the three marks; "plain" has none.
// https://regex101.com/?flavor=javascript&regex=%5C*%5C*%28%5B%5E*%5D%2B%29%5C*%5C*%7C%5C*%28%5B%5E*%5D%2B%29%5C*%7C_%28%5B%5E_%5D%2B%29_%7C%5C%5B%28%5B%5E%5C%5D%5D%2B%29%5C%5D%5C%28%28%5B%5E%29%5Cs%5D%2B%29%5C%29&flags=g&testString=**a**%20*b*%20%5Bc%5D%28https%3A%2F%2Fd%29%0Aplain
const INLINE_MARK = /\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|\[([^\]]+)\]\(([^)\s]+)\)/g;

// Link targets that are safe to follow: http(s) and mailto. Matches "https://nuvora.dz", "mailto:a@b.dz"; rejects "javascript:alert(1)".
// https://regex101.com/?flavor=javascript&regex=%5E%28https%3F%3A%5C%2F%5C%2F%7Cmailto%3A%29&flags=i&testString=https%3A%2F%2Fnuvora.dz%0Amailto%3Aa%40b.dz%0Ajavascript%3Aalert%281%29
const SAFE_HREF = /^(https?:\/\/|mailto:)/i;

// A line break, Windows or Unix. Splits "a\r\nb" and "a\nb" into two lines.
// https://regex101.com/?flavor=javascript&regex=%5Cr%3F%5Cn&flags=g&testString=a%0D%0Ab%0Aa%0Ab
const LINE_BREAK = /\r?\n/;

const HEADING_LEVELS: Readonly<Record<string, HeadingLevel>> = { '##': 'h2', '###': 'h3' };

/** Appends text, joining it to a preceding text run. */
const withText = (inlines: readonly Inline[], text: string): Inline[] => {
  if (!text) return [...inlines];
  const last = inlines.at(-1);
  return last?.type === 'text' ? [...inlines.slice(0, -1), { type: 'text', text: last.text + text }] : [...inlines, { type: 'text', text }];
};

const markOf = (match: RegExpMatchArray): Inline | string => {
  const [whole, strong, star, underscore, linkText, href] = match;
  if (strong) return { type: 'strong', text: strong };
  const italic = star ?? underscore;
  if (italic) return { type: 'em', text: italic };
  if (linkText && href && SAFE_HREF.test(href)) return { type: 'link', text: linkText, href };
  // An unsafe link keeps only its words.
  return linkText ?? whole;
};

export const parseInline = (source: string): Inline[] => {
  const { inlines, cursor } = [...source.matchAll(INLINE_MARK)].reduce<{ inlines: Inline[]; cursor: number }>(
    (state, match) => {
      const start = match.index ?? 0;
      const before = withText(state.inlines, source.slice(state.cursor, start));
      const mark = markOf(match);
      return { inlines: typeof mark === 'string' ? withText(before, mark) : [...before, mark], cursor: start + match[0].length };
    },
    { inlines: [], cursor: 0 },
  );
  return withText(inlines, source.slice(cursor));
};

type Line = { kind: 'heading'; level: HeadingLevel; text: string } | { kind: 'bullet' | 'numbered' | 'text'; text: string } | { kind: 'blank' };

const classify = (line: string): Line => {
  const trimmed = line.trim();
  if (!trimmed) return { kind: 'blank' };
  const heading = HEADING.exec(trimmed);
  const level = heading ? HEADING_LEVELS[heading[1]] : undefined;
  if (heading && level) return { kind: 'heading', level, text: heading[2] };
  const bullet = BULLET.exec(trimmed);
  if (bullet) return { kind: 'bullet', text: bullet[1] };
  const numbered = NUMBERED.exec(trimmed);
  if (numbered) return { kind: 'numbered', text: numbered[1] };
  return { kind: 'text', text: trimmed };
};

type State = { blocks: Block[]; afterBlank: boolean };

const addLine = (state: State, line: Line): State => {
  if (line.kind === 'blank') return { ...state, afterBlank: true };
  const last = state.blocks.at(-1);
  const continues = !state.afterBlank;
  if (line.kind === 'heading') return { blocks: [...state.blocks, { type: 'heading', level: line.level, inlines: parseInline(line.text) }], afterBlank: false };
  if (line.kind === 'bullet' || line.kind === 'numbered') {
    const ordered = line.kind === 'numbered';
    const item = parseInline(line.text);
    const blocks: Block[] =
      continues && last?.type === 'list' && last.ordered === ordered
        ? [...state.blocks.slice(0, -1), { ...last, items: [...last.items, item] }]
        : [...state.blocks, { type: 'list', ordered, items: [item] }];
    return { blocks, afterBlank: false };
  }
  const text = parseInline(line.text);
  const blocks: Block[] =
    continues && last?.type === 'paragraph'
      ? [...state.blocks.slice(0, -1), { ...last, lines: [...last.lines, text] }]
      : [...state.blocks, { type: 'paragraph', lines: [text] }];
  return { blocks, afterBlank: false };
};

export const parseMarkdown = (source: string): Block[] =>
  source.split(LINE_BREAK).map(classify).reduce<State>(addLine, { blocks: [], afterBlank: false }).blocks;
