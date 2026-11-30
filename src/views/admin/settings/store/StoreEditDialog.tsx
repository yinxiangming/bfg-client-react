'use client'

// i18n Imports
import { useMemo } from 'react'
import { useTranslations } from 'next-intl'

import Dialog from '@mui/material/Dialog'
import DialogContent from '@mui/material/DialogContent'

import SchemaForm from '@/components/schema/SchemaForm'
import type { FormSchema } from '@/types/schema'
import type { Store, StorePayload } from '@/services/store'
import { bfgApi } from '@/utils/api'

type StoreEditDialogProps = {
  open: boolean
  store: Store | null
  onClose: () => void
  onSave: (data: StorePayload) => Promise<void> | void
}

type StoreFormData = Omit<Partial<StorePayload>, 'cancellation_reasons'> & {
  cancellation_reasons?: string
}

const buildStoreFormSchema = (t: any): FormSchema => ({
  title: t('settings.store.stores.editDialog.title'),
  fields: [
    { field: 'name', label: t('settings.store.stores.editDialog.fields.name'), type: 'string', required: true },
    { field: 'code', label: t('settings.store.stores.editDialog.fields.code'), type: 'string', required: true },
    { field: 'description', label: t('settings.store.stores.editDialog.fields.description'), type: 'textarea', rows: 3 },
    {
      field: 'warehouses',
      label: t('settings.store.stores.editDialog.fields.warehouses'),
      type: 'multiselect',
      optionsSource: 'api',
      optionsApi: bfgApi.warehouses(),
      optionLabelTemplate: '{{name}}',
      searchable: true,
      searchParam: 'q'
    },
    {
      field: 'cancellation_reasons',
      label: t('settings.store.stores.editDialog.fields.cancellationReasons'),
      type: 'textarea',
      rows: 5,
      helperText: t('settings.store.stores.editDialog.fields.cancellationReasonsHelp')
    },
    { field: 'is_active', label: t('settings.store.stores.editDialog.fields.active'), type: 'boolean', defaultValue: true }
  ]
})

const StoreEditDialog = ({ open, store, onClose, onSave }: StoreEditDialogProps) => {
  const t = useTranslations('admin')
  const storeFormSchema = useMemo(() => buildStoreFormSchema(t), [t])

  const initialData: StoreFormData = store
    ? {
        name: store.name,
        code: store.code || '',
        description: store.description || '',
        warehouses: store.warehouses?.map(w => w.id) || [],
        cancellation_reasons: Array.isArray(store.cancellation_reasons)
          ? store.cancellation_reasons.join('\n')
          : '',
        is_active: store.is_active
      }
    : {
        name: '',
        code: '',
        description: '',
        warehouses: [],
        cancellation_reasons: '',
        is_active: true
      }

  const handleSubmit = async (data: StoreFormData) => {
    const cancellationReasons = (data.cancellation_reasons || '')
      .split('\n')
      .map(reason => reason.trim())
      .filter((reason, index, rows) => reason && rows.indexOf(reason) === index)
    const payload: StorePayload = {
      name: data.name || '',
      code: data.code || '',
      description: data.description,
      warehouses: data.warehouses,
      cancellation_reasons: cancellationReasons,
      is_active: Boolean(data.is_active)
    }
    await onSave(payload)
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth='md' fullWidth>
      <DialogContent sx={{ p: 0 }}>
        <SchemaForm schema={storeFormSchema} initialData={initialData} onSubmit={handleSubmit} onCancel={onClose} />
      </DialogContent>
    </Dialog>
  )
}

export default StoreEditDialog

