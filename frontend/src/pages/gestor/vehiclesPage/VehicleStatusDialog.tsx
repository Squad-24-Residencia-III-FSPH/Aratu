import { useEffect, useRef, useState } from 'react'
import { Alert } from '@mui/material'
import type { ApiRequest } from '../../../api/client'
import { accessibleControls } from '../../../components/ui/accessibleControls'
import ConfirmDialog from '../../../components/ui/ConfirmDialog'
import { FormField, FormSelect } from '../../../components/ui/FormField'
import { changeVehicleStatus, VehicleRequestError } from '../../../services/vehiclesService'
import {
  VEHICLE_STATUS_LABELS,
  VEHICLE_STATUS_TRANSITIONS,
  statusActionLabel,
} from '../../../vehicles/vehicleTypes'
import type { Vehicle, VehicleStatus } from '../../../vehicles/vehicleTypes'

interface VehicleStatusDialogProps {
  api: ApiRequest
  vehicle: Vehicle
  reportedBy: string
  onSaved: (vehicle: Vehicle) => void
  onCancel: () => void
  onConflict: (message: string) => void
  mode?: 'change' | 'archive' | 'restore'
}

/** Confirma a transição de situação permitida pela máquina de estados. */
export default function VehicleStatusDialog({
  api,
  vehicle,
  reportedBy,
  onSaved,
  onCancel,
  onConflict,
  mode = 'change',
}: VehicleStatusDialogProps) {
  const allowedTargets = VEHICLE_STATUS_TRANSITIONS[vehicle.status]
  const operationalTargets = allowedTargets.filter((status) => status !== 'INACTIVE')
  const targetStatus: VehicleStatus | undefined = mode === 'archive'
    ? 'INACTIVE'
    : mode === 'restore'
      ? 'AVAILABLE'
      : undefined
  const availableTargets: VehicleStatus[] = targetStatus
    ? allowedTargets.includes(targetStatus) ? [targetStatus] : []
    : operationalTargets
  const [target, setTarget] = useState<VehicleStatus | ''>(targetStatus ?? availableTargets[0] ?? '')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string>()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [focusReasonSeq, setFocusReasonSeq] = useState(0)
  const reasonRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)

  useEffect(() => {
    if (focusReasonSeq === 0) return
    const input = reasonRef.current
    if (!input) return
    input.focus()
    if (typeof input.scrollIntoView === 'function') {
      input.scrollIntoView({ block: 'nearest' })
    }
  }, [focusReasonSeq])

  const targetOptions = availableTargets.map((status) => ({
    value: status,
    label: VEHICLE_STATUS_LABELS[status],
  }))

  async function handleConfirm() {
    if (!target) return
    if (!reason.trim()) {
      setReasonError('Informe a justificativa da mudança de situação.')
      setFocusReasonSeq((current) => current + 1)
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const saved = await changeVehicleStatus(api, vehicle.id, {
        status: target,
        expectedRevision: vehicle.revision,
        reportedBy,
        reason: reason.trim(),
      })
      onSaved(saved)
    } catch (error) {
      if (error instanceof VehicleRequestError) {
        if (error.kind === 'conflict-revision') {
          onConflict(error.message)
          return
        }
        setSubmitError(
          error.kind === 'forbidden'
            ? 'Seu perfil não tem permissão para alterar a situação do veículo.'
            : error.message,
        )
        return
      }
      setSubmitError('Não foi possível alterar a situação do veículo. Tente novamente.')
    } finally {
      setSubmitting(false)
    }
  }

  const confirmLabel = mode === 'archive' ? 'Arquivar veículo'
    : mode === 'restore' ? 'Restaurar veículo'
      : target ? statusActionLabel(target) : 'Confirmar'

  return (
    <ConfirmDialog
      open
      title={mode === 'archive' ? 'Arquivar veículo' : mode === 'restore' ? 'Restaurar veículo' : 'Alterar situação do veículo'}
      description={mode === 'archive'
        ? `O veículo ${vehicle.licensePlate} será retirado da consulta operacional. Viagens e vínculos históricos serão preservados.`
        : mode === 'restore'
          ? `O veículo ${vehicle.licensePlate} retornará à situação disponível se não houver manutenção impeditiva.`
          : `Situação atual: ${VEHICLE_STATUS_LABELS[vehicle.status]}. Placa ${vehicle.licensePlate}.`}
      confirmLabel={confirmLabel}
      onConfirm={handleConfirm}
      onCancel={onCancel}
      loading={submitting}
      confirmDisabled={!target || availableTargets.length === 0}
      sx={accessibleControls}
    >
      {availableTargets.length === 0 ? (
        <Alert severity="info" sx={{ mt: 2 }}>
          Nenhuma mudança de situação está disponível para este veículo.
        </Alert>
      ) : (
        <>
          {submitError && <Alert severity="error" role="alert" sx={{ mt: 2 }}>{submitError}</Alert>}
          {mode === 'change' && <FormSelect
              label="Nova situação"
              value={target}
              onChange={(value) => setTarget(value as VehicleStatus | '')}
              options={targetOptions}
              required
            />}
          <FormField
            label="Justificativa"
            value={reason}
            onChange={(value) => {
              setReason(value)
              setReasonError(undefined)
            }}
            error={reasonError}
            helperText="Registrada na história do veículo e na auditoria."
            required
            multiline
            minRows={2}
            inputRef={reasonRef}
          />
        </>
      )}
    </ConfirmDialog>
  )
}
