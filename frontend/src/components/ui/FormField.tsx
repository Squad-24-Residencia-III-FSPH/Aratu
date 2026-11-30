import { useId } from 'react'
import type { ReactNode, Ref } from 'react'
import { MenuItem, TextField } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'

export interface FormFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  helperText?: string
  required?: boolean
  disabled?: boolean
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'time' | 'datetime-local'
  multiline?: boolean
  minRows?: number
  autoComplete?: string
  placeholder?: string
  inputMode?: 'text' | 'numeric'
  maxLength?: number
  autoFocus?: boolean
  /** Permite ao fluxo focar o controle nativo após a abertura do diálogo ou uma validação. */
  inputRef?: Ref<HTMLInputElement | HTMLTextAreaElement>
  sx?: SxProps<Theme>
  hideLabel?: boolean
  startAdornment?: ReactNode
}

const visuallyHiddenLabel = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

const baseFieldSx = {
  '& .MuiOutlinedInput-root': {
    minHeight: 44,
    scrollMarginTop: '80px',
  },
  '& .MuiOutlinedInput-input, & .MuiSelect-select': {
    minHeight: 44,
    boxSizing: 'border-box',
    scrollMarginTop: '80px',
  },
  '& .MuiSelect-select': {
    display: 'flex',
    alignItems: 'center',
  },
  '& .MuiOutlinedInput-root:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline': {
    borderColor: '#6b7280',
  },
  '& .MuiOutlinedInput-root.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': {
    borderColor: '#b94700',
    borderWidth: 2,
  },
  '& .MuiInputLabel-root:not(.Mui-error):not(.Mui-disabled)': {
    color: '#374151',
  },
  '& .MuiInputLabel-root.Mui-focused:not(.Mui-error)': {
    color: '#b94700',
  },
  '& .MuiFormHelperText-root:not(.Mui-error)': {
    color: '#4b5563',
  },
  '& [role="combobox"]:focus-visible, & [role="combobox"].Mui-focusVisible': {
    outline: '3px solid #b94700',
    outlineOffset: 2,
  },
} as const

function mergeFieldSx(sx?: SxProps<Theme>): SxProps<Theme> {
  if (!sx) return baseFieldSx
  return [baseFieldSx, ...(Array.isArray(sx) ? sx : [sx])]
}

interface FeedbackIds {
  describedBy: string | undefined
  helperContent: ReactNode
}

/** Liga erro/ajuda ao controle por `aria-describedby` e anuncia o erro. */
function useFeedbackIds(error?: string, helperText?: string): FeedbackIds {
  const baseId = useId()
  const errorId = `${baseId}-error`
  const helperId = `${baseId}-help`
  const describedBy = [error ? errorId : null, helperText ? helperId : null].filter(Boolean).join(' ') || undefined
  const helperContent = error || helperText
    ? (
        <>
          {error && <span id={errorId} role="alert">{error}</span>}
          {helperText && <span id={helperId} style={{ display: 'block' }}>{helperText}</span>}
        </>
      )
    : undefined
  return { describedBy, helperContent }
}

/** Campo de texto acessível com rótulo persistente, alvo mínimo de 44px e erro associado. */
export function FormField({
  label,
  value,
  onChange,
  error,
  helperText,
  required,
  disabled,
  type = 'text',
  multiline,
  minRows,
  autoComplete,
  placeholder,
  inputMode,
  maxLength,
  autoFocus,
  inputRef,
  sx,
  hideLabel = false,
  startAdornment,
}: FormFieldProps) {
  const id = useId()
  const { describedBy, helperContent } = useFeedbackIds(error, helperText)

  return (
    <TextField
      id={id}
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={Boolean(error)}
      helperText={helperContent}
      required={required}
      disabled={disabled}
      fullWidth
      size="small"
      type={type}
      multiline={multiline}
      minRows={minRows}
      autoComplete={autoComplete}
      placeholder={placeholder}
      autoFocus={autoFocus}
      inputRef={inputRef}
      sx={mergeFieldSx(sx)}
      slotProps={{
        ...(startAdornment ? { input: { startAdornment } } : {}),
        htmlInput: {
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy,
          ...(maxLength ? { maxLength } : {}),
          ...(inputMode ? { inputMode } : {}),
        },
        inputLabel: {
          shrink: !hideLabel,
          ...(hideLabel ? { sx: visuallyHiddenLabel } : {}),
        },
      }}
    />
  )
}

export interface FormSelectOption {
  value: string
  label: string
}

interface FormSelectBaseProps {
  label: string
  options: readonly FormSelectOption[]
  error?: string
  helperText?: string
  required?: boolean
  disabled?: boolean
  /** Quando informado, acrescenta uma opção vazia (uso em filtros). */
  emptyLabel?: string
  autoFocus?: boolean
  sx?: SxProps<Theme>
  hideLabel?: boolean
  displayEmpty?: boolean
  emptyOptionDisabled?: boolean
}

interface SingleSelectProps extends FormSelectBaseProps {
  multiple?: false
  value: string
  onChange: (value: string) => void
}

interface MultipleSelectProps extends FormSelectBaseProps {
  multiple: true
  value: readonly string[]
  onChange: (value: string[]) => void
}

export type FormSelectProps = SingleSelectProps | MultipleSelectProps

/** Select acessível com rótulo, alvo mínimo de 44px, erro e suporte a múltipla seleção. */
export function FormSelect(props: FormSelectProps) {
  const id = useId()
  const { describedBy, helperContent } = useFeedbackIds(props.error, props.helperText)
  const multiple = props.multiple === true

  return (
    <TextField
      select
      id={id}
      label={props.label}
      value={props.value}
      onChange={(event) => {
        const value = event.target.value
        if (props.multiple) props.onChange(Array.isArray(value) ? value : [value])
        else props.onChange(Array.isArray(value) ? (value[0] ?? '') : value)
      }}
      error={Boolean(props.error)}
      helperText={helperContent}
      required={props.required}
      disabled={props.disabled}
      fullWidth
      size="small"
      autoFocus={props.autoFocus}
      sx={mergeFieldSx(props.sx)}
      slotProps={{
        select: {
          multiple,
          displayEmpty: props.displayEmpty ?? false,
          inputProps: {
            'aria-invalid': props.error ? true : undefined,
            'aria-describedby': describedBy,
          },
        },
        inputLabel: {
          shrink: !props.hideLabel,
          ...(props.hideLabel ? { sx: visuallyHiddenLabel } : {}),
        },
      }}
    >
      {!multiple && props.emptyLabel !== undefined && (
        <MenuItem value="" disabled={props.emptyOptionDisabled ?? false}>
          {props.emptyLabel}
        </MenuItem>
      )}
      {props.options.map((option) => (
        <MenuItem key={option.value} value={option.value}>
          {option.label}
        </MenuItem>
      ))}
    </TextField>
  )
}
