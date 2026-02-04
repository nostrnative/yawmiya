import MDEditor, { MDEditorProps } from '@uiw/react-md-editor';
import MarkdownPreview, {
  MarkdownPreviewProps,
} from '@uiw/react-markdown-preview';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';

/**
 * Shared Markdown Editor component.
 * Uses @uiw/react-md-editor for a full-featured editing experience.
 */
export function MarkdownEditor({ value, onChange, ...props }: MDEditorProps) {
  return (
    <div className='w-full' data-color-mode='auto'>
      <MDEditor
        value={value}
        onChange={onChange}
        preview='preview'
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
  return (
    <div className='w-full' data-color-mode='auto'>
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
