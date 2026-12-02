'use client';

import { BoldIcon, Heading2Icon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, type LucideIcon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { MarkdownView } from '@/components/shared/markdown-view';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/i18n-provider';

type Edit = { before: string; after: string; linePrefix?: string };

type MarkdownEditorProps = { id: string; value: string; dir: 'rtl' | 'ltr'; onChange: (value: string) => void };

const ROWS = 10;

/** Wraps the selection (or prefixes each selected line) and keeps the selection on the edited text. */
const applyEdit = (value: string, start: number, end: number, edit: Edit): { value: string; start: number; end: number } => {
  const selected = value.slice(start, end);
  if (edit.linePrefix) {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const block = value.slice(lineStart, end);
    const prefixed = block
      .split('\n')
      .map((line) => `${edit.linePrefix}${line}`)
      .join('\n');
    return { value: value.slice(0, lineStart) + prefixed + value.slice(end), start: lineStart, end: lineStart + prefixed.length };
  }
  const wrapped = `${edit.before}${selected}${edit.after}`;
  return { value: value.slice(0, start) + wrapped + value.slice(end), start: start + edit.before.length, end: start + edit.before.length + selected.length };
};

/** Markdown with a toolbar and a preview, so merchants never type the syntax by hand. */
export const MarkdownEditor = ({ id, value, dir, onChange }: MarkdownEditorProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.markdown;
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);

  const run = (edit: Edit): void => {
    const element = area.current;
    if (!element) return;
    const next = applyEdit(value, element.selectionStart, element.selectionEnd, edit);
    onChange(next.value);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(next.start, next.end);
    });
  };

  const link = (): void => {
    const href = window.prompt(copy.linkPrompt, 'https://');
    if (href) run({ before: '[', after: `](${href})` });
  };

  /** Each tool is plain data; the click handler applies it (refs are read on click only). */
  const tools: readonly { label: string; icon: LucideIcon; edit: Edit | 'link' }[] = [
    { label: copy.bold, icon: BoldIcon, edit: { before: '**', after: '**' } },
    { label: copy.italic, icon: ItalicIcon, edit: { before: '*', after: '*' } },
    { label: copy.heading, icon: Heading2Icon, edit: { before: '', after: '', linePrefix: '## ' } },
    { label: copy.bullets, icon: ListIcon, edit: { before: '', after: '', linePrefix: '- ' } },
    { label: copy.numbers, icon: ListOrderedIcon, edit: { before: '', after: '', linePrefix: '1. ' } },
    { label: copy.link, icon: LinkIcon, edit: 'link' },
  ];

  const onTool = (edit: Edit | 'link'): void => {
    if (edit === 'link') link();
    else run(edit);
  };

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 p-1">
        {tools.map(({ label, icon: Icon, edit }) => (
          <Button key={label} type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={preview} onClick={() => onTool(edit)}>
            <Icon />
          </Button>
        ))}
        <span className="ms-auto flex gap-1">
          <Button type="button" size="sm" variant={preview ? 'ghost' : 'secondary'} onClick={() => setPreview(false)}>{copy.write}</Button>
          <Button type="button" size="sm" variant={preview ? 'secondary' : 'ghost'} onClick={() => setPreview(true)}>{copy.preview}</Button>
        </span>
      </div>
      {preview ? (
        <div dir={dir} className="min-h-48 p-3 text-sm">
          {value.trim() ? <MarkdownView source={value} /> : <p className="text-muted-foreground">{copy.empty}</p>}
        </div>
      ) : (
        <Textarea id={id} ref={area} dir={dir} rows={ROWS} value={value} onChange={(event) => onChange(event.target.value)} className="rounded-none border-0 shadow-none focus-visible:ring-0" />
      )}
    </div>
  );
};
