import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material'
import type { ApiRequest } from '../../api/client'
import { FormField, FormSelect } from '../../components/ui/FormField'
import StateFeedback from '../../components/ui/StateFeedback'
import { createUserSector, listUserSectors } from '../../services/usersService'
import type { SectorOption } from '../../users/userTypes'

interface UserSectorFieldProps {
  api: ApiRequest
  value: string
  disabled: boolean
  canCreate: boolean
  onChange: (id: string) => void
}

/** Permite vincular um setor ao usuário e cadastrar uma opção sem perder o formulário aberto. */
export default function UserSectorField({ api, value, disabled, canCreate, onChange }: UserSectorFieldProps) {
  const titleId = useId()
  const [catalog, setCatalog] = useState<{ sectors: SectorOption[]; error?: string } | null>(null)
  const [reload, setReload] = useState(0)
  const [draft, setDraft] = useState<{ code: string; name: string } | null>(null)
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)
  const savingRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void listUserSectors(api, controller.signal).then(
      (sectors) => { if (!controller.signal.aborted) setCatalog({ sectors }) },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setCatalog({ sectors: [], error: error instanceof Error ? error.message : 'Não foi possível consultar os setores.' })
        }
      },
    )
    return () => controller.abort()
  }, [api, reload])

  async function saveSector(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    event.stopPropagation()
    if (!draft || !canCreate || savingRef.current) return
    savingRef.current = true
    setCreating(true)
    setCreateError('')
    try {
      const sector = await createUserSector(api, { code: draft.code.trim(), name: draft.name.trim() })
      onChange(sector.id)
      setCatalog((current) => ({ sectors: [...(current?.sectors ?? []), sector] }))
      setReload((count) => count + 1)
      setDraft(null)
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Não foi possível cadastrar o setor.')
    } finally {
      savingRef.current = false
      setCreating(false)
    }
  }

  const options = (catalog?.sectors ?? []).map(({ id, name, code }) => ({ value: id, label: name + ' · ' + code }))
  if (value && !options.some((option) => option.value === value)) {
    options.push({ value, label: 'Setor vinculado #' + value })
  }

  return (
    <Stack spacing={1}>
      <FormSelect label="Setor" value={value} options={options} emptyLabel="Sem setor vinculado"
        disabled={disabled || !catalog || Boolean(catalog.error)} onChange={onChange} />
      {!catalog && <StateFeedback kind="loading" title="Carregando setores..." />}
      {catalog?.error && (
        <StateFeedback kind="partial" title={catalog.error} actionLabel="Tentar novamente" onAction={() => {
          setCatalog(null)
          setReload((count) => count + 1)
        }} />
      )}
      {canCreate && <Button type="button" disabled={disabled || !catalog || Boolean(catalog.error)}
        onClick={() => { setCreateError(''); setDraft({ code: '', name: '' }) }} sx={{ alignSelf: 'flex-start', minHeight: 44 }}>
        Cadastrar setor
      </Button>}
      {canCreate && draft && (
        <Dialog open fullWidth maxWidth="sm" onClose={creating ? undefined : () => setDraft(null)} aria-labelledby={titleId}>
          <Box component="form" onSubmit={(event: FormEvent<HTMLFormElement>) => { void saveSector(event) }}>
            <DialogTitle id={titleId}>Cadastrar setor</DialogTitle>
            <DialogContent dividers>
              <Stack spacing={2}>
                <FormField label="Código do setor" value={draft.code} onChange={(code) => setDraft({ ...draft, code })}
                  required autoFocus maxLength={40} disabled={creating} helperText="Use letras, números, pontos, hífens ou sublinhados." />
                <FormField label="Nome do setor" value={draft.name} onChange={(name) => setDraft({ ...draft, name })}
                  required maxLength={120} disabled={creating} />
                {createError && <StateFeedback kind="error" title={createError} />}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button type="button" onClick={() => setDraft(null)} disabled={creating} sx={{ minHeight: 44 }}>Cancelar</Button>
              <Button type="submit" variant="contained" disabled={creating || !draft.code.trim() || !draft.name.trim()}
                aria-busy={creating || undefined} sx={{ minHeight: 44 }}>
                {creating ? 'Cadastrando...' : 'Salvar setor'}
              </Button>
            </DialogActions>
          </Box>
        </Dialog>
      )}
    </Stack>
  )
}
