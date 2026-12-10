import { Box, Card, CardContent, Skeleton, Typography } from '@mui/material'
import type { ReactNode } from 'react'

export type StatCardTone = 'primary' | 'neutral' | 'info' | 'success' | 'warning' | 'error'

/** Propriedades de um indicador resumido do painel. */
export interface StatCardProps {
  /** Rótulo em português do indicador. */
  title: string
  /** Valor resumido exibido em destaque. */
  value: string | number
  /** Complemento que contextualiza o valor. */
  description?: string
  /** Ícone decorativo; o texto do indicador permanece disponível sem depender dele. */
  icon?: ReactNode
  /** Cor semântica do indicador; usa a cor principal do sistema por padrão. */
  tone?: StatCardTone
  /** Mantém o carregamento independente dos demais cards do painel. */
  loading?: boolean
}

/** Card de métrica visual que conserva o rótulo e o valor durante o carregamento. */
const ICON_TONES: Readonly<Record<StatCardTone, { background: string; color: string }>> = {
  primary: { background: 'primary.light', color: 'primary.dark' },
  neutral: { background: 'background.default', color: 'text.secondary' },
  info: { background: 'info.light', color: 'info.dark' },
  success: { background: 'success.light', color: 'success.dark' },
  warning: { background: 'warning.light', color: 'warning.dark' },
  error: { background: 'error.light', color: 'error.dark' },
}

export default function StatCard({ title, value, description, icon, tone = 'primary', loading = false }: StatCardProps) {
  return (
    <Card
      variant="outlined"
      aria-busy={loading}
      sx={{
        p: 0,
        border: 0,
        borderRadius: 2,
        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
        height: '100%',
      }}
    >
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h2" variant="body2" color="text.secondary" sx={{ fontSize: '0.85rem' }}>
              {title}
            </Typography>
            {loading
              ? <Skeleton aria-label={`Carregando ${title.toLocaleLowerCase('pt-BR')}`} width={76} height={40} />
              : <Typography variant="h4" color="text.primary" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                  {value}
                </Typography>}
            {!loading && description && (
              <Typography variant="caption" color="text.secondary">{description}</Typography>
            )}
          </Box>
          {icon && (
            <Box aria-hidden="true" sx={{
              bgcolor: ICON_TONES[tone].background,
              borderRadius: 2,
              color: ICON_TONES[tone].color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 44,
              minHeight: 44,
              flexShrink: 0,
            }}>
              {icon}
            </Box>
          )}
        </Box>
      </CardContent>
    </Card>
  )
}
