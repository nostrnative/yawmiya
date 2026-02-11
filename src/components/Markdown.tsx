import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import MDEditor, { MDEditorProps, commands } from '@uiw/react-md-editor';
import MarkdownPreview, {
  MarkdownPreviewProps,
} from '@uiw/react-markdown-preview';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';

/**
 * Shared Markdown Editor component.
 * Uses @uiw/react-md-editor for a full-featured editing experience.
 */
export function MarkdownEditor({
  value,
  onChange,
  disabled,
  fullMode = false,
  ...props
}: MDEditorProps & { disabled?: boolean; fullMode?: boolean }) {
  const { theme } = useAppStore();
  const colorMode = theme === 'system' ? 'auto' : theme;

  const compactCommands = [
    commands.bold,
    commands.italic,
    commands.divider,
    commands.link,
    commands.quote,
    commands.code,
    commands.divider,
    commands.unorderedListCommand,
    commands.orderedListCommand,
  ];

  return (
    <div
      className={cn('w-full', disabled && 'pointer-events-none opacity-50')}
      data-color-mode={colorMode}
    >
      <MDEditor
        value={value}
        onChange={onChange}
        preview='preview'
        commands={fullMode ? undefined : compactCommands}
        previewOptions={{
          remarkPlugins: [remarkGfm],
          rehypePlugins: [rehypeRaw],
        }}
        className='overflow-hidden rounded-md border'
        {...props}
      />
    </div>
  );
}

/**
 * Shared Markdown Preview component.
 * Uses @uiw/react-markdown-preview for high-quality rendering.
 */
export function MarkdownRenderer({ source, ...props }: MarkdownPreviewProps) {
  const { theme } = useAppStore();
  const colorMode = theme === 'system' ? 'auto' : theme;

  return (
    <div className='w-full' data-color-mode={colorMode}>
      <MarkdownPreview
        source={source}
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        style={{ background: 'transparent', ...props.style }}
        {...props}
      />
    </div>
  );
}
