import { Box } from '@mui/material'
import NotificationsNone from '@mui/icons-material/NotificationsNone'
import PageHeader from '../../components/ui/PageHeader'
import StateFeedback from '../../components/ui/StateFeedback'

export default function SvoNotificationsPage() {
  return (
    <Box>
      <PageHeader title="Notificações" description="Acompanhe atualizações das ordens encaminhadas à equipe SVO." />
      <StateFeedback
        kind="empty"
        title="Nenhuma notificação por enquanto"
        description="Quando houver atualizações disponíveis para sua equipe, elas aparecerão aqui."
        icon={<NotificationsNone aria-hidden="true" />}
      />
    </Box>
  )
}
