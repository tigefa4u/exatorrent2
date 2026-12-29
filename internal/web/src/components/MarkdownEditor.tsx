import { useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, ReactNode } from 'react';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import ChecklistRoundedIcon from '@mui/icons-material/ChecklistRounded';
import CodeRoundedIcon from '@mui/icons-material/CodeRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import FormatBoldRoundedIcon from '@mui/icons-material/FormatBoldRounded';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded';
import FormatListNumberedRoundedIcon from '@mui/icons-material/FormatListNumberedRounded';
import FormatQuoteRoundedIcon from '@mui/icons-material/FormatQuoteRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import StrikethroughSIcon from '@mui/icons-material/StrikethroughS';
import TitleRoundedIcon from '@mui/icons-material/TitleRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import { Box, ButtonBase, CircularProgress, IconButton, Stack, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import { useTranslation } from '../i18n';
import MarkdownContent from './Markdown';

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minRows?: number;
  onUpload?: (file: File) => Promise<string | undefined>;
}

function ToolButton({ title, onClick, disabled, children }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip title={title}>
      <span>
        <IconButton size="small" aria-label={title} disabled={disabled} onClick={onClick}>
          {children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

export default function MarkdownEditor({ value, onChange, placeholder = '', minRows = 6, onUpload }: MarkdownEditorProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [uploading, setUploading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applyWrap = (before: string, after: string, fallback: string) => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    const nextStart = start + before.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextStart, nextStart + selected.length);
    });
  };

  const applyLinePrefix = (prefix: string | ((index: number) => string)) => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    let lineEnd = value.indexOf('\n', end);
    if (lineEnd === -1) {
      lineEnd = value.length;
    }
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const prefixed = lines.map((line, index) => `${typeof prefix === 'function' ? prefix(index) : prefix}${line}`).join('\n');
    const next = value.slice(0, lineStart) + prefixed + value.slice(lineEnd);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + prefixed.length);
    });
  };

  const insertText = (text: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value ? `${value}\n${text}` : text);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + text + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const handleFiles = async (files: FileList | File[]) => {
    if (!onUpload) {
      return;
    }
    const list = Array.from(files);
    if (list.length === 0) {
      return;
    }
    setUploading(true);
    try {
      for (const file of list) {
        const markdown = await onUpload(file);
        if (markdown) {
          insertText(markdown);
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onUpload || event.clipboardData.files.length === 0) {
      return;
    }
    event.preventDefault();
    void handleFiles(event.clipboardData.files);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!onUpload || event.dataTransfer.files.length === 0) {
      return;
    }
    event.preventDefault();
    void handleFiles(event.dataTransfer.files);
  };

  const previewMinHeight = Math.max(140, minRows * 24);

  return (
    <Box
      onDragOver={(event) => {
        if (onUpload) {
          event.preventDefault();
        }
      }}
      onDrop={handleDrop}
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        bgcolor: 'background.paper',
        overflow: 'hidden'
      }}>
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: 1,
          borderColor: 'divider',
          px: 1,
          py: 0.25,
          flexWrap: 'wrap',
          gap: 0.5
        }}>
        <Tabs value={tab} onChange={(_, next) => setTab(next)} sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.5, px: 1.5 } }}>
          <Tab value="write" icon={<EditRoundedIcon fontSize="small" />} iconPosition="start" label={t('Write')} sx={{ minHeight: 32 }} />
          <Tab value="preview" icon={<VisibilityRoundedIcon fontSize="small" />} iconPosition="start" label={t('Preview')} sx={{ minHeight: 32 }} />
        </Tabs>
        <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <ToolButton title={t('Heading')} disabled={tab !== 'write'} onClick={() => applyLinePrefix('# ')}>
            <TitleRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Bold')} disabled={tab !== 'write'} onClick={() => applyWrap('**', '**', 'bold text')}>
            <FormatBoldRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Italic')} disabled={tab !== 'write'} onClick={() => applyWrap('*', '*', 'italic text')}>
            <FormatItalicRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Strikethrough')} disabled={tab !== 'write'} onClick={() => applyWrap('~~', '~~', 'strikethrough')}>
            <StrikethroughSIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Code')} disabled={tab !== 'write'} onClick={() => applyWrap('`', '`', 'code')}>
            <CodeRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Link')} disabled={tab !== 'write'} onClick={() => applyWrap('[', '](https://)', 'link text')}>
            <LinkRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Bullet list')} disabled={tab !== 'write'} onClick={() => applyLinePrefix('- ')}>
            <FormatListBulletedRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Numbered list')} disabled={tab !== 'write'} onClick={() => applyLinePrefix((index) => `${index + 1}. `)}>
            <FormatListNumberedRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Task list')} disabled={tab !== 'write'} onClick={() => applyLinePrefix('- [ ] ')}>
            <ChecklistRoundedIcon fontSize="small" />
          </ToolButton>
          <ToolButton title={t('Quote')} disabled={tab !== 'write'} onClick={() => applyLinePrefix('> ')}>
            <FormatQuoteRoundedIcon fontSize="small" />
          </ToolButton>
          {onUpload ? (
            <ToolButton title={t('Upload file')} disabled={tab !== 'write' || uploading} onClick={() => fileInputRef.current?.click()}>
              {uploading ? <CircularProgress size={16} /> : <AttachFileRoundedIcon fontSize="small" />}
            </ToolButton>
          ) : null}
        </Stack>
      </Stack>
      {tab === 'write' ? (
        <Box
          component="textarea"
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onPaste={handlePaste}
          placeholder={placeholder}
          rows={minRows}
          spellCheck
          sx={{
            width: '100%',
            border: 0,
            outline: 'none',
            resize: 'vertical',
            p: 1.5,
            bgcolor: 'transparent',
            color: 'text.primary',
            fontFamily: 'inherit',
            fontSize: '0.95rem',
            lineHeight: 1.6,
            minHeight: previewMinHeight,
            display: 'block',
            '&::placeholder': { color: 'text.secondary', opacity: 0.8 }
          }}
        />
      ) : (
        <Box sx={{ p: 2, minHeight: previewMinHeight }}>
          <MarkdownContent content={value} empty={placeholder} />
        </Box>
      )}
      {onUpload ? (
        <Box>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              if (event.target.files) {
                void handleFiles(event.target.files);
              }
              event.target.value = '';
            }}
          />
          <ButtonBase
            onClick={() => {
              if (!uploading) {
                fileInputRef.current?.click();
              }
            }}
            disabled={uploading}
            sx={{
              width: '100%',
              justifyContent: 'flex-start',
              gap: 1,
              px: 1.5,
              py: 1,
              borderTop: 1,
              borderColor: 'divider',
              color: 'text.secondary',
              textAlign: 'left'
            }}>
            {uploading ? <CircularProgress size={16} /> : <AttachFileRoundedIcon fontSize="small" />}
            <Typography variant="caption">{uploading ? t('Uploading…') : t('Paste, drop, or click to add files')}</Typography>
          </ButtonBase>
        </Box>
      ) : null}
    </Box>
  );
}
