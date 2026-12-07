import type { ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from '@/lib/markdown';
import { cn } from '@/lib/utils';

const renderInline = (inline: Inline, index: number): ReactNode => {
  if (inline.type === 'strong') return <strong key={index}>{inline.text}</strong>;
  if (inline.type === 'em') return <em key={index}>{inline.text}</em>;
  if (inline.type === 'link') {
    return (
      <a key={index} href={inline.href} rel="nofollow noopener noreferrer" target="_blank" className="underline underline-offset-4">
        {inline.text}
      </a>
    );
  }
  return <span key={index}>{inline.text}</span>;
};

/** Already parsed Markdown blocks, rendered as elements (never as HTML). */
export const MarkdownBlocks = ({ blocks, className }: { blocks: readonly Block[]; className?: string }): ReactNode => (
  <div className={cn('flex flex-col gap-3 text-pretty leading-relaxed', className)}>
    {blocks.map((block, index) => {
      if (block.type === 'heading') {
        const Heading = block.level;
        return (
          <Heading key={index} className={block.level === 'h2' ? 'text-lg font-semibold' : 'text-base font-semibold'}>
            {block.inlines.map(renderInline)}
          </Heading>
        );
      }
      if (block.type === 'list') {
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={index} className={cn('flex flex-col gap-1 ps-5', block.ordered ? 'list-decimal' : 'list-disc')}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{item.map(renderInline)}</li>
            ))}
          </List>
        );
      }
      return (
        <p key={index}>
          {block.lines.map((line, lineIndex) => (
            <span key={lineIndex}>
              {lineIndex > 0 ? <br /> : null}
              {line.map(renderInline)}
            </span>
          ))}
        </p>
      );
    })}
  </div>
);

/** A product description: the safe Markdown subset, rendered as elements (never as HTML). */
export const MarkdownView = ({ source, className }: { source: string; className?: string }): ReactNode => (
  <MarkdownBlocks blocks={parseMarkdown(source)} className={className} />
);
