import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Box, Typography } from '@mui/material';
import { useTranslation } from '../i18n';

export default function MarkdownContent({ content, empty }: { content: string; empty?: string }) {
  const { t } = useTranslation();
  if (!content.trim()) {
    return empty ? (
      <Typography variant="body2" color="text.secondary">
        {t(empty)}
      </Typography>
    ) : null;
  }
  return (
    <Box
      sx={{
        overflowWrap: 'anywhere',
        '& h1, & h2, & h3, & h4, & h5, & h6': {
          fontWeight: 700,
          lineHeight: 1.3,
          mt: 1.5,
          mb: 0.75
        },
        '& h1': { fontSize: '1.5rem' },
        '& h2': { fontSize: '1.25rem' },
        '& h3': { fontSize: '1.1rem' },
        '& h4, & h5, & h6': { fontSize: '1rem' },
        '& p': { my: 0.75, lineHeight: 1.6 },
        '& ul, & ol': { pl: 3, my: 0.75 },
        '& li': { my: 0.25 },
        '& li > p': { my: 0.25 },
        '& a': { color: 'primary.main' },
        '& code': {
          px: 0.5,
          py: 0.25,
          borderRadius: 0.5,
          bgcolor: 'action.hover',
          fontFamily: 'monospace',
          fontSize: '0.875em'
        },
        '& pre': {
          p: 1.5,
          my: 1,
          borderRadius: 1,
          overflowX: 'auto',
          bgcolor: 'action.hover',
          '& code': { p: 0, bgcolor: 'transparent' }
        },
        '& blockquote': {
          m: 1,
          pl: 2,
          py: 0.25,
          borderLeft: 4,
          borderColor: 'divider',
          color: 'text.secondary'
        },
        '& img': { maxWidth: '100%', height: 'auto', borderRadius: 1, display: 'block', my: 1 },
        '& table': { borderCollapse: 'collapse', width: '100%', my: 1, display: 'block', overflowX: 'auto' },
        '& th, & td': { border: 1, borderColor: 'divider', px: 1, py: 0.5, textAlign: 'left' },
        '& hr': { my: 2, border: 0, borderTop: 1, borderColor: 'divider' }
      }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          img: ({ src, alt }) => <img src={src} alt={alt ?? ''} loading="lazy" style={{ maxWidth: '100%', height: 'auto' }} />
        }}>
        {content}
      </ReactMarkdown>
    </Box>
  );
}
