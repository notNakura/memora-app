// Descartar un reporte (29): the answer being written and its request.
import { useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import type { ReportedCard, Reports } from '../../services/api/reports';
import { errorReason } from '../teacher/texts';

type Options = {
  dismiss: (card: ReportedCard, response: string) => Promise<void>;
  data: Reports;
  onChange: (data: Reports) => void;
  /** Loads the list again without losing what is shown. */
  onRefresh: () => void;
};

/** What stays open of a dismissed card: the inappropriate content, which belongs to the administrator. */
const without = (data: Reports, { cardId }: ReportedCard): Reports => ({
  ...data,
  reports: data.reports.flatMap((card) => {
    if (card.cardId !== cardId) return [card];
    const reports = card.reports.filter((r) => r.reason === 'inappropriate');
    return reports.length > 0 ? [{ ...card, reports, reporterCount: Math.min(card.reporterCount, reports.length), canDismiss: false }] : [];
  }),
});

export function useDismiss({ dismiss, data, onChange, onRefresh }: Options) {
  /** The card as the person read it: later reports stay open. */
  const [asking, setAsking] = useState<ReportedCard | null>(null);
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  /** Changes at once, unlike `busy`: a double tap must not send it twice. */
  const working = useRef(false);

  const ask = (card: ReportedCard) => {
    setMessage(null);
    setResponse('');
    setAsking(card);
  };
  const close = () => {
    if (working.current) return;
    setMessage(null);
    setAsking(null);
  };
  const confirm = async () => {
    if (working.current || !asking) return;
    working.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await dismiss(asking, response.trim());
      setMessage({ tone: 'info', text: 'Descartaste el reporte. Le avisaremos a quien lo envió.' });
      onChange(without(data, asking));
      setAsking(null);
      onRefresh();
    } catch (err) {
      setMessage({ tone: 'error', text: errorReason(err) });
      // Nothing left to dismiss there: the list is old. Otherwise what was written stays, to try again.
      if (err instanceof ApiError && [403, 404, 409].includes(err.status)) {
        setAsking(null);
        onRefresh();
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return { asking, response, busy, message, ask, close, setResponse, confirm, clearMessage: () => setMessage(null) };
}
