import { useEffect, useState } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { ArrowForwardRounded } from '@mui/icons-material'
import { Badge, Box, Button, Chip, Grid, Paper, Stack, Typography } from '@mui/material'
import { useAuth } from '../../../auth/useAuth'
import { getSidebarNavigation } from '../../../components/sidebarNavigation'
import type { SidebarIconName } from '../../../components/sidebarNavigation'
import { NAVIGATION_ICONS } from '../../../components/navigationIcons'
import PageHeader from '../../../components/ui/PageHeader'
import { getDashboardSummary } from '../../../services/dashboardService'
import type { DashboardSummary } from '../../../services/dashboardService'
import { AUDIT_PATH } from '../../../services/auditLogs'
import { FINES_PATH } from '../../../fines/fineTypes'
import { VEHICLE_DOCUMENTS_PATH } from '../../../vehicleDocuments/vehicleDocumentTypes'
import { TRIP_AGENDA_PATH } from '../../../trips/tripAgendaTypes'
import { TRIP_CONFIRMATION_PATH } from '../../../trips/tripConfirmationTypes'
import { TRIP_SCHEDULING_PATH } from '../../../trips/tripSchedulingAccess'
import { REQUEST_ANALYSIS_PATH } from '../../../requests/requestAccess'
import { SVO_OCCURRENCES_PATH } from '../../../svo/svoOccurrenceTypes'
import { SVO_ORDERS_PATH, SVO_TEAM_ORDERS_PATH } from '../../../svo/svoOrderTypes'
import { SVO_TEAMS_PATH } from '../../../svo/svoTeamTypes'
import { VEHICLES_PATH } from '../../../vehicles/vehicleAccess'
import { DRIVERS_PATH } from '../../../drivers/driverAccess'
import { SERVICE_TYPES_PATH } from '../../../services/fleetServicesAccess'
import { MAINTENANCE_PATH } from '../../../maintenance/maintenanceTypes'
import { FUELINGS_PATH } from '../../../fuelings/fuelingAccess'
import { REPORTS_PATH } from '../../../reports/reportTypes'
import { GESTOR_DASHBOARD_PATH, PROFILE_HOMES } from '../../../auth/profiles'
import { DEMO_DASHBOARD_METRICS, DEMO_FLEET_STATUS, DEMO_PENDING_ACTIONS, DEMO_TODAY_TRIPS, formatDemoCurrency } from './gestorDashboardData'
import { useManagerNotifications } from '../../../hooks/useManagerNotifications'

interface ModuleMetric {
  label: string
  value: string | number
}

function moduleMetrics(path: string, summary: DashboardSummary | null, demoPreview: boolean): ModuleMetric[] {
  if (summary) {
    const liveMetrics: Record<string, ModuleMetric[]> = {
      [REQUEST_ANALYSIS_PATH]: [{ label: 'Aguardando análise', value: summary.pendingRequests }],
      [TRIP_AGENDA_PATH]: [{ label: 'Em andamento', value: summary.tripsInProgress }, { label: 'Veículos em viagem', value: summary.vehiclesInTrip }],
      [TRIP_CONFIRMATION_PATH]: [{ label: 'Aguardando conferência', value: summary.tripsToConfirm }],
      [GESTOR_DASHBOARD_PATH]: [{ label: 'Viagens em andamento', value: summary.tripsInProgress }, { label: 'Veículos disponíveis', value: summary.fleet.available }],
      [VEHICLES_PATH]: [{ label: 'Disponíveis', value: summary.fleet.available }, { label: 'Na frota', value: summary.fleet.total }],
      [VEHICLE_DOCUMENTS_PATH]: [{ label: 'Vencidos', value: summary.documents.expired }, { label: 'A vencer', value: summary.documents.expiring }],
      [FINES_PATH]: [{ label: 'Pendentes', value: summary.fines.pending }, { label: 'Pagas', value: summary.fines.paid }],
      [DRIVERS_PATH]: [{ label: 'Ativos', value: summary.drivers.active }, { label: 'Cadastrados', value: summary.drivers.total }],
    }
    if (path === SVO_ORDERS_PATH && summary.svo) return [{ label: 'Em andamento', value: summary.svo.ordersInProgress }]
    return liveMetrics[path] ?? []
  }

  if (!demoPreview) return []
  const demoMetrics: Record<string, ModuleMetric[]> = {
    [REQUEST_ANALYSIS_PATH]: [{ label: 'Aguardando análise', value: DEMO_PENDING_ACTIONS[0].count }, { label: 'Para hoje', value: 2 }],
    [TRIP_AGENDA_PATH]: [{ label: 'Viagens de hoje', value: DEMO_TODAY_TRIPS.length }, { label: 'Aguardando conferência', value: DEMO_PENDING_ACTIONS[2].count }],
    [TRIP_CONFIRMATION_PATH]: [{ label: 'Aguardando conferência', value: DEMO_PENDING_ACTIONS[2].count }],
    [GESTOR_DASHBOARD_PATH]: [{ label: 'Viagens no período', value: DEMO_DASHBOARD_METRICS.trips }, { label: 'Utilização da frota', value: `${DEMO_DASHBOARD_METRICS.utilization}%` }],
    [VEHICLES_PATH]: [
      { label: 'Disponíveis', value: DEMO_FLEET_STATUS.find(item => item.key === 'available')?.count ?? 0 },
      { label: 'Na frota', value: DEMO_FLEET_STATUS.reduce((total, item) => total + item.count, 0) },
    ],
    [VEHICLE_DOCUMENTS_PATH]: [{ label: 'A vencer', value: DEMO_PENDING_ACTIONS[1].count }],
    [MAINTENANCE_PATH]: [{ label: 'Ordens abertas', value: DEMO_DASHBOARD_METRICS.maintenance }, { label: 'Preventivas', value: DEMO_DASHBOARD_METRICS.preventiveMaintenance }],
    [FUELINGS_PATH]: [{ label: 'No período', value: formatDemoCurrency(DEMO_DASHBOARD_METRICS.fuelCost) }, { label: 'Volume', value: `${DEMO_DASHBOARD_METRICS.fuelVolume.toLocaleString('pt-BR')} L` }],
  }
  return demoMetrics[path] ?? []
}

const MODULE_SUMMARIES: Record<string, string> = {
  [REQUEST_ANALYSIS_PATH]: 'Revise pedidos de viagem e acompanhe o que aguarda análise.',
  [TRIP_AGENDA_PATH]: 'Consulte viagens programadas, em andamento e concluídas.',
  [TRIP_CONFIRMATION_PATH]: 'Confira os dados das viagens finalizadas pelos motoristas.',
  [TRIP_SCHEDULING_PATH]: 'Organize a alocação de veículos e motoristas para as viagens.',
  [SVO_OCCURRENCES_PATH]: 'Acompanhe as solicitações recebidas pelo atendimento SVO.',
  [SVO_ORDERS_PATH]: 'Consulte e gerencie as ordens de atendimento SVO.',
  [SVO_TEAM_ORDERS_PATH]: 'Acompanhe as ordens encaminhadas às equipes SVO.',
  [SVO_TEAMS_PATH]: 'Consulte equipes, integrantes e plantões do SVO.',
  [VEHICLES_PATH]: 'Consulte a frota, disponibilidade e dados dos veículos.',
  [VEHICLE_DOCUMENTS_PATH]: 'Acompanhe documentos e prazos de regularização.',
  [FINES_PATH]: 'Consulte multas e acompanhe o tratamento das infrações.',
  [DRIVERS_PATH]: 'Consulte os motoristas cadastrados e seus dados operacionais.',
  [SERVICE_TYPES_PATH]: 'Gerencie os tipos de serviço usados nas viagens.',
  [MAINTENANCE_PATH]: 'Acompanhe ordens de manutenção e veículos em serviço.',
  [FUELINGS_PATH]: 'Consulte abastecimentos e seus valores registrados.',
  [GESTOR_DASHBOARD_PATH]: 'Veja indicadores e tendências da operação da frota.',
  [REPORTS_PATH]: 'Gere relatórios de viagens, frota, manutenção e SVO.',
  [AUDIT_PATH]: 'Consulte operações registradas e o histórico das alterações.',
}

interface ModuleCard {
  label: string
  path: string
  section: string
  icon: SidebarIconName
}

export default function GestorPage() {
  const { api, session } = useAuth()
  const firstName = session?.nome.trim().split(/\s+/)[0] || 'Gestor'
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const navigation = getSidebarNavigation('GESTOR', session?.permissions)
  const demoPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'gestor'
  const notifications = useManagerNotifications(api, !demoPreview && Boolean(session))
  const cards: ModuleCard[] = navigation.sections
    .flatMap(section => section.items.map(item => ({ ...item, section: section.label })))
    .filter((item): item is typeof item & { path: string } => Boolean(item.path) && item.path !== PROFILE_HOMES.GESTOR.path)
    .filter((item, index, all) => all.findIndex(candidate => candidate.path === item.path) === index)
    .map(item => ({ label: item.label, path: item.path, section: item.section, icon: item.icon }))

  useEffect(() => {
    document.title = 'Início — Aratu'
    if (demoPreview) return
    const controller = new AbortController()
    void getDashboardSummary(api)
      .then(data => { if (!controller.signal.aborted) setSummary(data) })
      .catch(() => { if (!controller.signal.aborted) setSummary(null) })
    return () => controller.abort()
  }, [api, demoPreview])

  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        title={`Olá, ${firstName}`}
        description="Acompanhe os principais dados e acesse rapidamente cada área da operação."
      />
      {demoPreview && <Chip label="Dados demonstrativos" size="small" sx={{ mb: 2, bgcolor: '#FF6B00', color: '#111827', fontWeight: 700 }} />}
      <Box component="section" aria-label="Módulos do Aratu">
        <Grid container spacing={2}>
          {cards.map(card => {
            const Icon = NAVIGATION_ICONS[card.icon]
            const titleId = `home-module-${card.path.replaceAll(/[^a-zA-Z0-9]+/g, '-')}`
            const metrics = moduleMetrics(card.path, summary, demoPreview)
            return (
              <Grid key={card.path} size={{ xs: 12, sm: 6, lg: 4, xl: 3 }}>
                <Paper
                  component="article"
                  variant="outlined"
                  aria-labelledby={titleId}
                  sx={{
                    height: '100%',
                    minHeight: 252,
                    p: 2,
                    display: 'flex',
                    flexDirection: 'column',
                    borderRadius: 2,
                    borderColor: '#dbe3ee',
                    transition: 'transform 150ms ease, box-shadow 150ms ease, border-color 150ms ease',
                    '&:hover': { transform: 'translateY(-2px)', borderColor: 'primary.main', boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)' },
                  }}
                >
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.25 }}>
                    <Box aria-hidden="true" sx={{ width: 40, height: 40, display: 'grid', placeItems: 'center', borderRadius: 1.5, bgcolor: 'rgba(255, 107, 0, 0.10)', color: 'primary.dark', flexShrink: 0 }}>
                      <Badge badgeContent={notifications.unreadByHref[card.path] ?? 0} max={99} color="error" overlap="circular">
                        <Icon fontSize="small" />
                      </Badge>
                    </Box>
                    <Typography variant="caption" sx={{ color: 'primary.dark', fontWeight: 700, letterSpacing: 0.4 }}>
                      {card.section}
                    </Typography>
                  </Stack>
                  <Typography id={titleId} component="h2" variant="h6" sx={{ fontWeight: 700, mb: 0.75 }}>
                    {card.label}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                    {MODULE_SUMMARIES[card.path] ?? `Consulte e acompanhe informações de ${card.label.toLocaleLowerCase('pt-BR')}.`}
                  </Typography>
                  {metrics.length > 0 && (
                    <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                      {metrics.map(metric => (
                        <Box key={metric.label} sx={{ flex: 1, minWidth: 0, px: 1.25, py: 1, borderRadius: 1.5, bgcolor: '#f8fafc' }}>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.25 }}>{metric.label}</Typography>
                          <Typography variant="subtitle1" sx={{ mt: 0.25, fontWeight: 700, color: 'text.primary', overflowWrap: 'anywhere' }}>{metric.value}</Typography>
                        </Box>
                      ))}
                    </Stack>
                  )}
                  <Button
                    component={RouterLink}
                    to={card.path}
                    variant="outlined"
                    endIcon={<ArrowForwardRounded aria-hidden="true" />}
                    sx={{ mt: 1.5, alignSelf: 'flex-start' }}
                  >
                    Ver mais
                  </Button>
                </Paper>
              </Grid>
            )
          })}
        </Grid>
      </Box>
    </Box>
  )
}
