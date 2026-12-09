import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getVoiceCallCosts, reconcileVoiceCallCost } from '@/services/api';
import { useTenantKey } from '@/hooks/useTenantKey';
import { useRestaurant } from '@/contexts/RestaurantContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function VoiceCallCosts() {
  const { t } = useTranslation('dashboard');
  const { selectedRestaurant } = useRestaurant();
  const key = useTenantKey(['voice-call-costs']);
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: getVoiceCallCosts, enabled: !!selectedRestaurant });
  const reconcile = useMutation({ mutationFn: reconcileVoiceCallCost,
    onSuccess: () => client.invalidateQueries({ queryKey: key }) });
  return <Card>
    <CardHeader><CardTitle>{t('voiceCosts.title')}</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('voiceCosts.explanation')}</p>
      <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>{t('voiceCosts.refresh')}</Button>
      {(query.error || reconcile.error) && <p role="alert">{(query.error || reconcile.error)?.message}</p>}
      {query.isLoading && <p>{t('voiceCosts.loading')}</p>}
      {query.data?.length === 0 && <p>{t('voiceCosts.empty')}</p>}
      {query.data?.map(call => <details key={call.call_sid} className="border rounded p-3">
        <summary className="cursor-pointer">
          {new Date(call.started_at).toLocaleString()} · {call.call_sid} · {t(call.reconciled ? 'voiceCosts.confirmed' : 'voiceCosts.provisional')}
        </summary>
        <p className="py-2">{t('voiceCosts.subtotal')}: {Object.entries(call.known_subtotals).map(([currency, value]) => `${value} ${currency}`).join(' + ') || '—'}</p>
        {!call.complete && <p>{t('voiceCosts.incomplete')}</p>}
        <div className="overflow-x-auto"><table className="w-full text-sm my-3">
          <thead><tr><th>{t('voiceCosts.component')}</th><th>{t('voiceCosts.amount')}</th><th>{t('voiceCosts.state')}</th></tr></thead>
          <tbody>{call.entries.filter(entry => entry.provider !== 'internal').map(entry => <tr key={entry.id}>
            <td>{entry.provider} · {entry.kind}</td>
            <td>{entry.amount === null ? t('voiceCosts.pending') : `${entry.amount} ${entry.currency}`}</td>
            <td>{t(`voiceCosts.${entry.status === 'incomplete' ? 'incompleteStatus' : entry.status}`)}</td>
          </tr>)}</tbody>
        </table></div>
        <Button variant="outline" disabled={reconcile.isPending || call.status === 'active'}
          onClick={() => reconcile.mutate(call.call_sid)}>{t('voiceCosts.reconcile')}</Button>
      </details>)}
    </CardContent>
  </Card>;
}
