import { LinearProgress, Stack, Typography } from '@mui/material';
import { fileSize, progressPercent, safeNumber } from '../partials/core';

export interface ProgStatProps {
  bytescompleted?: number;
  length?: number;
  offset?: number;
}

export default function ProgStat({ bytescompleted, length, offset }: ProgStatProps) {
  const progress = progressPercent(bytescompleted, length);

  return (
    <Stack spacing={0.75} sx={{ mt: 1 }}>
      <LinearProgress
        variant="determinate"
        value={progress}
        aria-label="File progress"
        sx={{ height: 6, borderRadius: 999 }}
      />
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}
      >
        <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
          {fileSize(bytescompleted)} / {fileSize(length)} (Off. {safeNumber(offset)})
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
          {progress.toLocaleString('en-US', {
            maximumFractionDigits: 2,
            minimumFractionDigits: 2
          })}{' '}
          %
        </Typography>
      </Stack>
    </Stack>
  );
}
