import { useAuth } from '../../auth/useAuth'
import { hasAnyPermission, hasPermission } from '../../auth/access'
import SvoOrderList from '../../components/svo/SvoOrderList'

/** Consulta de leitura para central SVO, gestor e administrador, sem comandos de alteração. */
export default function SvoOrdersPage() {
  const { api, session } = useAuth()
  if (!session) return null
  const operational = hasAnyPermission(session, ['svo:orders:update:assigned', 'svo:orders:result:assigned'])
  const canFilterTeams = hasPermission(session, 'svo:orders:read:all')
    && !hasPermission(session, 'svo:orders:read:assigned')
  return <SvoOrderList key={`${session.token}:${session.perfil}`} api={api} operational={operational} canFilterTeams={canFilterTeams} />
}
