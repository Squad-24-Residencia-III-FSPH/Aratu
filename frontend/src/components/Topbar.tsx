import { useState } from 'react';
import { AppBar, Toolbar, Typography, Box, Button, IconButton, Menu, MenuItem, Divider, ListItemIcon, ListItemText, Badge } from '@mui/material';
import LogoutIcon from '@mui/icons-material/Logout';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MenuIcon from '@mui/icons-material/Menu';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import { useNavigate } from 'react-router-dom';
import logoAratu from '../assets/aratu-logo-black-white.png';
import { useAuth } from '../auth/useAuth';
import { profileLabel } from '../auth/profiles';
import { resolveProfile } from '../auth/profiles';
import { useManagerNotifications } from '../hooks/useManagerNotifications';
import { SVO_NOTIFICATIONS_PATH } from '../svo/svoNotificationTypes.ts';

interface TopbarProps {
  isCompactViewport: boolean
  navigationExpanded: boolean
  onMenuToggle: () => void
}

export default function Topbar({ isCompactViewport, navigationExpanded, onMenuToggle }: TopbarProps) {
  const { session, logout, api } = useAuth();
  const navigate = useNavigate();
  const nome = session?.nome ?? 'Usuário';
  const perfil = session ? profileLabel(session.perfil, session.profile?.displayName) : '';
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [notificationsAnchor, setNotificationsAnchor] = useState<HTMLElement | null>(null);
  const isMenuOpen = Boolean(menuAnchor);
  const isNotificationsOpen = Boolean(notificationsAnchor);
  const isManager = resolveProfile(session?.perfil ?? '') === 'GESTOR';
  const isSvoTeam = resolveProfile(session?.perfil ?? '') === 'EQUIPE_SVO';
  const localPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).has('preview')
  const notifications = useManagerNotifications(api, isManager && !localPreview);

  function closeAccountMenu() {
    setMenuAnchor(null);
  }

  function handleLogout() {
    closeAccountMenu();
    logout();
  }

  return (
    <AppBar position="fixed" sx={{ zIndex: (theme) => theme.zIndex.drawer + 1, backgroundColor: 'primary.main', color: 'primary.contrastText', boxShadow: 'none' }}>
      <Toolbar sx={{ justifyContent: 'space-between', minHeight: '64px !important', px: { xs: 1, sm: 3 }, gap: 1 }}>

        {/* Logo */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <IconButton
            type="button"
            aria-label={isCompactViewport
              ? navigationExpanded ? 'Fechar menu' : 'Abrir menu'
              : navigationExpanded ? 'Recolher menu' : 'Expandir menu'}
            aria-controls="primary-navigation"
            aria-expanded={navigationExpanded}
            onClick={onMenuToggle}
            sx={{
              color: '#111827',
              width: 44,
              height: 44,
              alignSelf: 'center',
              display: isCompactViewport ? 'none' : 'grid',
              placeItems: 'center',
              '&:hover': { backgroundColor: 'rgba(17, 24, 39, 0.08)' },
              '&.Mui-focusVisible': { outline: '2px solid #111827', outlineOffset: 2 },
            }}
          >
            <MenuIcon aria-hidden="true" />
          </IconButton>
          <Box
            component="img"
            src={logoAratu}
            alt="Aratu — Sistema de Gestão de Frota"
            sx={{ height: 32, width: 'auto', objectFit: 'contain' }}
          />
          <Typography variant="h6" noWrap component="div" sx={{ display: { xs: 'none', sm: 'block' }, fontWeight: 600, color: '#111827', fontSize: '1.1rem' }}>
            Aratu
          </Typography>
        </Box>

        {/* Acesso à conta */}
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          {isSvoTeam && <IconButton
            aria-label="Notificações"
            onClick={() => navigate(SVO_NOTIFICATIONS_PATH)}
            sx={{ color: '#111827', width: 44, height: 44, mr: 0.5, '&:hover': { backgroundColor: 'rgba(17, 24, 39, 0.08)' }, '&.Mui-focusVisible': { outline: '2px solid #111827', outlineOffset: 2 } }}
          >
            <NotificationsNoneIcon aria-hidden="true" />
          </IconButton>}
          {isManager && <>
            <IconButton
              aria-label={`Notificações${notifications.unreadCount ? `, ${notifications.unreadCount} não lidas` : ''}`}
              aria-controls={isNotificationsOpen ? 'manager-notifications-menu' : undefined}
              aria-expanded={isNotificationsOpen}
              aria-haspopup="menu"
              onClick={(event) => {
                const nextAnchor = isNotificationsOpen ? null : event.currentTarget
                setNotificationsAnchor(nextAnchor)
                setMenuAnchor(null)
                if (nextAnchor) void notifications.refresh()
              }}
              sx={{ color: '#111827', width: 44, height: 44, mr: 0.5, '&:hover': { backgroundColor: 'rgba(17, 24, 39, 0.08)' }, '&.Mui-focusVisible': { outline: '2px solid #111827', outlineOffset: 2 } }}
            >
              <Badge badgeContent={notifications.unreadCount} max={99} color="error" overlap="circular">
                <NotificationsNoneIcon aria-hidden="true" />
              </Badge>
            </IconButton>
            <Box role="status" aria-live="polite" sx={{ position: 'absolute', width: 1, height: 1, p: 0, m: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}>
              {notifications.unreadCount > 0 ? `${notifications.unreadCount} notificações não lidas.` : ''}
            </Box>
            <Menu
              id="manager-notifications-menu"
              anchorEl={notificationsAnchor}
              open={isNotificationsOpen}
              onClose={() => setNotificationsAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{ paper: { sx: { width: { xs: 'calc(100vw - 24px)', sm: 380 }, maxWidth: 'calc(100vw - 24px)', maxHeight: 'min(70vh, 560px)', mt: 1, borderRadius: 2 } } }}
            >
              <Box sx={{ px: 2, py: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Notificações</Typography>
                <Button size="small" startIcon={<DoneAllIcon aria-hidden="true" />} disabled={!notifications.unreadCount} onClick={() => void notifications.markAllRead()} sx={{ whiteSpace: 'nowrap' }}>
                  Marcar todas como lidas
                </Button>
              </Box>
              <Divider />
              {notifications.items.length === 0
                ? <Box sx={{ px: 2, py: 3, textAlign: 'center' }}><Typography variant="body2" color={notifications.error ? 'error.main' : 'text.secondary'}>{notifications.error ? 'Não foi possível carregar as notificações.' : 'Você está em dia. Novas solicitações e atualizações aparecerão aqui.'}</Typography>{notifications.error && <Button size="small" onClick={() => void notifications.refresh()} sx={{ mt: 1 }}>Tentar novamente</Button>}</Box>
                : notifications.items.map(item => <MenuItem
                    key={item.id}
                    onClick={() => { void notifications.markRead(item); setNotificationsAnchor(null); navigate(item.href) }}
                    sx={{ alignItems: 'flex-start', whiteSpace: 'normal', py: 1.25, gap: 1, bgcolor: item.readAt ? 'transparent' : 'rgba(255, 107, 0, 0.06)' }}
                  >
                    <Box aria-hidden="true" sx={{ width: 9, height: 9, mt: 0.8, flex: '0 0 auto', borderRadius: '50%', bgcolor: item.readAt ? 'transparent' : 'primary.main' }} />
                    <ListItemText
                      primary={<Typography variant="body2" sx={{ fontWeight: item.readAt ? 500 : 700 }}>{item.title}</Typography>}
                      secondary={<Typography component="span" variant="caption" sx={{ display: 'block', mt: 0.35, lineHeight: 1.4, whiteSpace: 'normal', color: 'text.secondary' }}>{item.message}<br />{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.createdAt))}</Typography>}
                    />
                  </MenuItem>)}
            </Menu>
          </>}
          <Button
            id="account-menu-button"
            type="button"
            aria-label={`Conta de ${nome}${perfil ? `, perfil ${perfil}` : ''}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            aria-controls={isMenuOpen ? 'account-menu' : undefined}
            onClick={(event) => { setNotificationsAnchor(null); setMenuAnchor(event.currentTarget) }}
            endIcon={<ExpandMoreIcon aria-hidden="true" />}
            sx={{
              color: 'primary.contrastText',
              minWidth: 44,
              minHeight: 44,
              px: { xs: 0.5, sm: 1.5 },
              gap: { xs: 0, sm: 1 },
              borderRadius: 2,
              borderColor: '#FF6B00',
              '& .MuiButton-endIcon': { ml: { xs: 0, sm: 0.5 } },
              '& .MuiButton-endIcon svg': {
                transition: 'transform 160ms ease',
                transform: isMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              },
              '&:hover': { backgroundColor: 'rgba(17, 24, 39, 0.08)', borderColor: '#FF6B00' },
              '&.Mui-focusVisible': { outline: '2px solid #111827', outlineOffset: 2 },
            }}
          >
            <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'right' }}>
              <Typography variant="body2" sx={{ fontWeight: 600, color: '#111827', lineHeight: 1.2 }}>
                {nome}
              </Typography>
              {perfil && <Typography variant="caption" sx={{ color: '#111827' }}>{perfil}</Typography>}
            </Box>
            <Typography component="span" variant="body2" sx={{ display: { xs: 'block', sm: 'none' }, color: '#111827' }}>
              Conta
            </Typography>
          </Button>
          <Menu
            id="account-menu"
            anchorEl={menuAnchor}
            open={isMenuOpen}
            onClose={closeAccountMenu}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{
              list: { 'aria-labelledby': 'account-menu-button' },
              paper: { sx: { minWidth: 240, mt: 1, borderRadius: 2 } },
            }}
          >
            <Box sx={{ px: 2, py: 1.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{nome}</Typography>
              {perfil && <Typography variant="caption" color="text.secondary">{perfil}</Typography>}
            </Box>
            <Divider />
            <MenuItem onClick={handleLogout} sx={{ minHeight: 48 }}>
              <ListItemIcon><LogoutIcon fontSize="small" aria-hidden="true" /></ListItemIcon>
              <ListItemText>Sair</ListItemText>
            </MenuItem>
          </Menu>
        </Box>
      </Toolbar>
    </AppBar>
  );
}
