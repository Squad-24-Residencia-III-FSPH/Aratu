import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Typography, useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import AddLocationAltOutlinedIcon from '@mui/icons-material/AddLocationAltOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import ZoomInOutlinedIcon from '@mui/icons-material/ZoomInOutlined'
import ZoomOutOutlinedIcon from '@mui/icons-material/ZoomOutOutlined'
import type * as Leaflet from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import { FormField } from './FormField'

const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org'
const MIN_GEOCODING_INTERVAL_MS = 1_100
const INITIAL_MAP_CENTER: Leaflet.LatLngExpression = [-14.235, -51.9253]
const INITIAL_MAP_ZOOM = 4
const DESTINATION_MARKER_ICON_OPTIONS: Leaflet.IconOptions = {
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
}

interface MapPoint {
  latitude: number
  longitude: number
}

interface GeocodingResult extends MapPoint {
  id: string
  address: string
}

let nominatimQueue: Promise<void> = Promise.resolve()
let lastNominatimRequestAt = 0

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseGeocodingResults(value: unknown): GeocodingResult[] {
  if (!Array.isArray(value)) throw new Error('A busca de endereços retornou um formato inválido.')
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.place_id !== 'number' || typeof item.display_name !== 'string'
      || typeof item.lat !== 'string' || typeof item.lon !== 'string') return []
    const latitude = Number(item.lat)
    const longitude = Number(item.lon)
    return Number.isFinite(latitude) && Number.isFinite(longitude)
      ? [{ id: String(item.place_id), address: item.display_name, latitude, longitude }]
      : []
  })
}

function parseReverseGeocodingResult(value: unknown): string {
  if (!isRecord(value) || typeof value.display_name !== 'string' || !value.display_name.trim()) {
    throw new Error('Não foi encontrado um endereço para esse ponto. Tente outro local no mapa.')
  }
  return value.display_name
}

async function requestNominatim<T>(url: string, parse: (value: unknown) => T, signal: AbortSignal): Promise<T> {
  let resolveResult: (value: T) => void = () => undefined
  let rejectResult: (reason: unknown) => void = () => undefined
  const result = new Promise<T>((resolve, reject) => {
    resolveResult = resolve
    rejectResult = reject
  })
  const request = nominatimQueue.then(async () => {
    try {
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError')
      const waitMs = Math.max(0, MIN_GEOCODING_INTERVAL_MS - (Date.now() - lastNominatimRequestAt))
      if (waitMs > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, waitMs))
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError')
      lastNominatimRequestAt = Date.now()
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal })
      if (!response.ok) throw new Error('O serviço de endereços está indisponível. Tente novamente mais tarde.')
      resolveResult(parse(await response.json()))
    } catch (error) {
      rejectResult(error)
    }
  })
  nominatimQueue = request.then(() => undefined, () => undefined)
  return result
}

export interface DestinationMapPickerProps {
  /** Nome do campo exibido ao usuário, como "Origem" ou "Destino". */
  label?: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

/** Campo de local digitável com opção acessível de escolher um endereço no mapa. */
export default function DestinationMapPicker({ label = 'Destino', value, onChange, disabled = false }: DestinationMapPickerProps) {
  const [open, setOpen] = useState(false)
  const lowercaseLabel = label.toLocaleLowerCase('pt-BR')
  const article = lowercaseLabel === 'origem' ? 'a' : 'o'
  const pronoun = lowercaseLabel === 'origem' ? 'la' : 'lo'

  return (
    <Stack spacing={1}>
      <FormField label={label} value={value} onChange={onChange} required disabled={disabled}
        placeholder="Digite ou selecione o endereço no mapa."
        helperText={`Você pode digitar ${article} ${lowercaseLabel} ou selecioná-${pronoun} no mapa.`} />
      <Button color="primary" variant="outlined" startIcon={<AddLocationAltOutlinedIcon aria-hidden="true" />}
        onClick={() => setOpen(true)} disabled={disabled} sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
        Selecionar {label.toLocaleLowerCase('pt-BR')} no mapa
      </Button>
      {open && <DestinationMapDialog label={lowercaseLabel} onCancel={() => setOpen(false)} onSelect={(address) => {
        onChange(address)
        setOpen(false)
      }} />}
    </Stack>
  )
}

interface DestinationMapDialogProps {
  label: string
  onCancel: () => void
  onSelect: (address: string) => void
}

function DestinationMapDialog({ label, onCancel, onSelect }: DestinationMapDialogProps) {
  const titleId = useId()
  const theme = useTheme()
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'))
  const [mapElement, setMapElement] = useState<HTMLDivElement | null>(null)
  const leafletRef = useRef<typeof import('leaflet') | null>(null)
  const mapRef = useRef<Leaflet.Map | null>(null)
  const markerRef = useRef<Leaflet.Marker | null>(null)
  const markerIconRef = useRef<Leaflet.Icon | null>(null)
  const requestControllerRef = useRef<AbortController | null>(null)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<GeocodingResult[]>([])
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null)
  const [selectedAddress, setSelectedAddress] = useState('')
  const [loading, setLoading] = useState(false)
  const [mapLoading, setMapLoading] = useState(true)
  const [mapLoadError, setMapLoadError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = mapElement
    if (!element) return
    const article = label === 'origem' ? 'a' : 'o'
    let disposed = false
    let frame: number | null = null
    let map: Leaflet.Map | null = null
    void import('leaflet').then(({ default: leaflet }) => {
      if (disposed) return
      leafletRef.current = leaflet
      try {
        markerIconRef.current = leaflet.icon(DESTINATION_MARKER_ICON_OPTIONS)
        map = leaflet.map(element, { zoomControl: false, keyboard: true }).setView(INITIAL_MAP_CENTER, INITIAL_MAP_ZOOM)
        mapRef.current = map
        leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
        }).addTo(map)
        element.setAttribute('aria-label', 'Mapa interativo. Use a busca por endereço ou selecione um ponto e obtenha seu endereço.')
        element.setAttribute('role', 'region')
        map.on('click', (event: Leaflet.LeafletMouseEvent) => {
          const point = { latitude: event.latlng.lat, longitude: event.latlng.lng }
          setSelectedPoint(point)
          setSelectedAddress('')
          setResults([])
          setError('')
          markerRef.current?.remove()
          markerRef.current = leaflet.marker(event.latlng, { icon: markerIconRef.current!, title: `${label} ${label === 'origem' ? 'selecionada' : 'selecionado'}` })
            .addTo(map!)
            .bindTooltip('Ponto selecionado')
        })
        frame = requestAnimationFrame(() => {
          if (disposed) return
          map?.invalidateSize()
          setMapLoading(false)
        })
      } catch {
        frame = requestAnimationFrame(() => {
          if (disposed) return
          setMapLoading(false)
          setMapLoadError(`Não foi possível carregar o mapa. Você ainda pode digitar ${article} ${label} no formulário.`)
        })
      }
    }).catch(() => {
      frame = requestAnimationFrame(() => {
        if (disposed) return
        setMapLoading(false)
        setMapLoadError(`Não foi possível carregar o mapa. Você ainda pode digitar ${article} ${label} no formulário.`)
      })
    })
    return () => {
      disposed = true
      if (frame !== null) cancelAnimationFrame(frame)
      requestControllerRef.current?.abort()
      map?.remove()
      leafletRef.current = null
      mapRef.current = null
      markerRef.current = null
      markerIconRef.current = null
    }
  }, [label, mapElement])

  function selectResult(result: GeocodingResult) {
    const point = { latitude: result.latitude, longitude: result.longitude }
    setSelectedPoint(point)
    setSelectedAddress(result.address)
    setError('')
    const map = mapRef.current
    const leaflet = leafletRef.current
    const icon = markerIconRef.current
    if (!map || !leaflet || !icon) return
    markerRef.current?.remove()
    markerRef.current = leaflet.marker([point.latitude, point.longitude], {
      icon,
      title: `${label} ${label === 'origem' ? 'selecionada' : 'selecionado'}`,
    }).addTo(map).bindTooltip('Ponto selecionado')
    map.setView([point.latitude, point.longitude], 16)
  }

  async function findAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedSearch = search.trim()
    if (!normalizedSearch || loading) return
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    const query = new URLSearchParams({ q: normalizedSearch, format: 'jsonv2', limit: '5', 'accept-language': 'pt-BR' })
    setLoading(true)
    setError('')
    setResults([])
    try {
      const found = await requestNominatim(`${NOMINATIM_BASE_URL}/search?${query}`, parseGeocodingResults, controller.signal)
      setResults(found)
      if (found.length === 0) setError('Nenhum endereço encontrado. Tente outra busca ou escolha um ponto no mapa.')
      else selectResult(found[0]!)
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível buscar esse endereço.')
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  async function resolvePointAddress() {
    if (!selectedPoint || loading) return
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    const query = new URLSearchParams({
      lat: String(selectedPoint.latitude),
      lon: String(selectedPoint.longitude),
      format: 'jsonv2',
      'accept-language': 'pt-BR',
    })
    setLoading(true)
    setError('')
    try {
      setSelectedAddress(await requestNominatim(`${NOMINATIM_BASE_URL}/reverse?${query}`, parseReverseGeocodingResult, controller.signal))
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível identificar o endereço desse ponto.')
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const addressOptions = results.map((result) => <Button key={result.id} color="inherit" variant="text"
    onClick={() => selectResult(result)} sx={{ minHeight: 44, justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal' }}>
    {result.address}
  </Button>)

  return (
    <Dialog open onClose={onCancel} fullScreen={fullScreen} fullWidth maxWidth="md" aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Selecionar {label} no mapa</DialogTitle>
      <DialogContent dividers>
        <Alert severity="info" sx={{ mb: 2 }}>
          A busca e o ponto escolhido são enviados ao OpenStreetMap/Nominatim. Use apenas locais públicos ou institucionais; não envie endereço pessoal ou informação confidencial.
        </Alert>
        <Stack component="form" direction={{ xs: 'column', sm: 'row' }} spacing={1} onSubmit={(event) => { void findAddress(event) }}>
          <Box sx={{ flex: 1 }}>
            <FormField label="Buscar endereço ou local" value={search} onChange={setSearch} disabled={loading}
              placeholder="Ex.: Aracaju, SE" />
          </Box>
          <Button type="submit" color="primary" variant="outlined" disabled={!search.trim() || loading || mapLoading || Boolean(mapLoadError)}
            startIcon={<SearchOutlinedIcon aria-hidden="true" />} sx={{ minHeight: 44, alignSelf: { sm: 'flex-start' } }}>
            {loading ? 'Buscando…' : 'Buscar endereço'}
          </Button>
        </Stack>
        {addressOptions.length > 1 && <Stack spacing={0.5} role="group" aria-label="Resultados da busca de endereço" sx={{ my: 1 }}>
          <Typography variant="subtitle2">Escolha um resultado:</Typography>
          {addressOptions}
        </Stack>}
        {error && <Alert severity="error" role="alert" sx={{ mt: 1 }}>{error}</Alert>}
        <Box sx={{ position: 'relative', mt: 2, height: { xs: 300, sm: 420 }, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'divider' }}>
          <Box ref={setMapElement} sx={{ width: '100%', height: '100%' }} />
          {mapLoading && <Box role="status" aria-live="polite" sx={{ position: 'absolute', inset: 0, zIndex: 900, display: 'grid', placeItems: 'center', bgcolor: 'background.paper' }}>
            <Typography>Carregando mapa…</Typography>
          </Box>}
          {mapLoadError && <Alert severity="warning" role="status" sx={{ position: 'absolute', inset: 8, height: 'fit-content', zIndex: 900 }}>{mapLoadError}</Alert>}
          <Stack direction="column" spacing={1} sx={{ position: 'absolute', top: 12, right: 12, zIndex: 1000 }}>
            <IconButton aria-label="Aumentar zoom do mapa" onClick={() => mapRef.current?.zoomIn()} disabled={mapLoading || Boolean(mapLoadError)} sx={{ bgcolor: 'background.paper', boxShadow: 1 }}>
              <ZoomInOutlinedIcon aria-hidden="true" />
            </IconButton>
            <IconButton aria-label="Diminuir zoom do mapa" onClick={() => mapRef.current?.zoomOut()} disabled={mapLoading || Boolean(mapLoadError)} sx={{ bgcolor: 'background.paper', boxShadow: 1 }}>
              <ZoomOutOutlinedIcon aria-hidden="true" />
            </IconButton>
          </Stack>
        </Box>
        <Stack spacing={1} sx={{ mt: 2 }}>
          {selectedPoint && !selectedAddress && <Button color="primary" variant="outlined" onClick={() => { void resolvePointAddress() }}
            disabled={loading || mapLoading || Boolean(mapLoadError)} sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
            {loading ? 'Identificando endereço…' : 'Obter endereço deste ponto'}
          </Button>}
          <Typography variant="body2" role="status" aria-live="polite">
            {selectedAddress ? `${label.charAt(0).toLocaleUpperCase('pt-BR')}${label.slice(1)} ${label === 'origem' ? 'selecionada' : 'selecionado'}: ${selectedAddress}` : selectedPoint
              ? `Ponto selecionado: ${selectedPoint.latitude.toFixed(5)}, ${selectedPoint.longitude.toFixed(5)}. Obtenha o endereço para continuar.`
              : 'Pesquise um endereço ou selecione um ponto no mapa.'}
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Mapa © OpenStreetMap contributors
        </Typography>
      </DialogContent>
      <DialogActions sx={{ p: 2, flexWrap: 'wrap', gap: 1 }}>
        <Button color="primary" variant="outlined" onClick={onCancel} sx={{ minHeight: 44, minWidth: { xs: '100%', sm: 140 } }}>Cancelar</Button>
        <Button color="primary" variant="contained" onClick={() => onSelect(selectedAddress)} disabled={!selectedAddress || loading}
          sx={{ minHeight: 44, minWidth: { xs: '100%', sm: 180 } }}>
          Usar este endereço
        </Button>
      </DialogActions>
    </Dialog>
  )
}
