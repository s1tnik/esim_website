'use client';

import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { isContentLink, plainTextHtml, sanitizeContentHtml } from '@/lib/content/rich-text';
import { Button } from '@/components/ui/button';

const extensions = [StarterKit.configure({
  heading: { levels: [2, 3, 4] },
  codeBlock: false,
  horizontalRule: false,
  link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: isContentLink },
})];

export function RichTextEditor({ id, label, html, text, disabled, onChange }: {
  id: string;
  label: string;
  html?: string;
  text: string;
  disabled?: boolean;
  onChange: (text: string, html?: string) => void;
}) {
  const editor = useEditor({
    extensions,
    content: html ? sanitizeContentHtml(html) : plainTextHtml(text),
    editable: !disabled,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: { attributes: { id, role: 'textbox', 'aria-label': label, 'aria-multiline': 'true', class: 'rich-content' } },
    onUpdate: ({ editor }) => {
      const next = editor.getText({ blockSeparator: '\n\n' });
      onChange(next, next.trim() ? sanitizeContentHtml(editor.getHTML()) : undefined);
    },
  });
  const latest = useRef({ html, text });
  useEffect(() => {
    if (!editor) return;
    if (latest.current.html === html && latest.current.text === text) return;
    latest.current = { html, text };
    if (html && sanitizeContentHtml(editor.getHTML()) === html) return;
    if (!html && !text.trim() && editor.isEmpty) return;
    editor.commands.setContent(html ? sanitizeContentHtml(html) : plainTextHtml(text), { emitUpdate: false });
  }, [editor, html, text]);
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);
  if (!editor) return <div className="editor-textarea" aria-hidden="true" />;

  function setLink() {
    if (!editor) return;
    const entered = window.prompt('Адрес ссылки', editor.getAttributes('link').href ?? 'https://');
    if (entered === null) return;
    const href = entered.trim();
    if (!href) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else if (isContentLink(href)) editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    else window.alert('Введите HTTPS-ссылку, внутренний адрес, email или телефон в формате ссылки.');
  }

  const controls = [
    { label: 'Жирный', text: 'Жирный', active: editor.isActive('bold'), apply: () => editor.chain().focus().toggleBold().run() },
    { label: 'Курсив', text: 'Курсив', active: editor.isActive('italic'), apply: () => editor.chain().focus().toggleItalic().run() },
    { label: 'Подчёркнутый', text: 'Подчёркнутый', active: editor.isActive('underline'), apply: () => editor.chain().focus().toggleUnderline().run() },
    { label: 'Подзаголовок', text: 'Подзаголовок', active: editor.isActive('heading', { level: 2 }), apply: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: 'Маркированный список', text: 'Список', active: editor.isActive('bulletList'), apply: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Нумерованный список', text: 'Нумерация', active: editor.isActive('orderedList'), apply: () => editor.chain().focus().toggleOrderedList().run() },
    { label: 'Цитата', text: 'Цитата', active: editor.isActive('blockquote'), apply: () => editor.chain().focus().toggleBlockquote().run() },
    { label: 'Ссылка', text: 'Ссылка', active: editor.isActive('link'), apply: setLink },
  ];
  return <div className="rich-editor">
    <div role="group" aria-label={`Форматирование: ${label}`} className="rich-editor-toolbar">
      {controls.map(control => <Button key={control.label} type="button" size="sm"
        variant={control.active ? 'secondary' : 'ghost'} aria-label={control.label} aria-pressed={control.active}
        disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={control.apply}>
        {control.text}
      </Button>)}
    </div>
    <EditorContent editor={editor} className="editor-textarea rich-editor-input" />
  </div>;
}
