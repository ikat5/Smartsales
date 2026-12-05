import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { useWorkload } from '../api'
import { WorkloadChart } from './WorkloadChart'

export function WorkloadPage() {
  const { t } = useTranslation('beats')
  const { planVersionId } = useSelection()
  return (
    <>
      <PageHeader title={t('workloadTitle')} description={t('workloadDescription')} />
      <QueryView query={useWorkload(planVersionId)}>
        {(rows) => <WorkloadChart rows={rows} />}
      </QueryView>
    </>
  )
}
