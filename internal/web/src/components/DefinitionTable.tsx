import type { ReactNode } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  Typography
} from '@mui/material';

export interface DefinitionRow {
  label: string;
  value: ReactNode;
  /** Optional stable key when the label repeats or is not unique. */
  key?: string;
}

interface DefinitionTableProps {
  rows: DefinitionRow[];
  /** Accessible caption rendered visually hidden. */
  caption?: string;
}

/**
 * Two-column label/value table used for torrent, machine and account
 * statistics. Renders real MUI table markup so headers, row hover and
 * dividers all come from the shared theme.
 */
export default function DefinitionTable({ rows, caption }: DefinitionTableProps) {
  return (
    <TableContainer>
      <Table size="small" aria-label={caption}>
        {caption ? <caption className="visually-hidden">{caption}</caption> : null}
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key ?? row.label} hover>
              <TableCell component="th" scope="row" sx={{ width: '40%', borderBottomColor: 'divider' }}>
                <Typography variant="body2" component="span" color="text.secondary">
                  {row.label}
                </Typography>
              </TableCell>
              <TableCell align="right" sx={{ wordBreak: 'break-word' }}>
                {typeof row.value === 'string' || typeof row.value === 'number' ? (
                  <Typography variant="body2" component="span" sx={{ fontWeight: 500 }}>
                    {row.value}
                  </Typography>
                ) : (
                  row.value
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
