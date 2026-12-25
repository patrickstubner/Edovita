import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { foodName, getFood } from '../catalog/index.ts';
import type { ShareSheetProps } from '../components/ShareSheet.tsx';
import {
  buildListShare,
  encodeShareImport,
  entryStatus,
  formatMealShareText,
  matchingShareEntry,
  otherRecipientLabels,
  payloadForShare,
  prefillRecipient,
  recordShare,
  shareActionFor,
  shareDisplayName,
  shareHistoryFor,
  sharePageUrl,
  type ShareHistoryStore,
  type ShoppingItem,
} from '../domain/index.ts';
import type { UiKey } from '../i18n/index.ts';
import { buildShareQrMatrix, shoppingItemsToListShare } from '../shopping/index.ts';
import { useI18n } from './useI18n.ts';
import { useShareHistory } from './useShareHistory.ts';

interface Session {
  readonly view: 'compose' | 'result';
  readonly label: string;
  readonly from: string;
  readonly error: '' | 'label' | 'encode';
  readonly busy: boolean;
  readonly status: string;
  readonly showUrl: boolean;
  readonly result: null | {
    readonly url: string;
    readonly from: string;
    readonly rev: number;
    readonly label: string;
    readonly qr: { readonly size: number; readonly path: string } | null;
  };
}

const EMPTY: Session = {
  view: 'compose',
  label: '',
  from: '',
  error: '',
  busy: false,
  status: '',
  showUrl: false,
  result: null,
};

function isKnownFood(id: string): boolean {
  return getFood(id) !== undefined;
}

/**
 * Sender sheet for a shopping-list `#/geteilt` share.
 * The `#/einkauf#import=` QR stays a separate route.
 */
export function useListShare(items: readonly ShoppingItem[]) {
  const { store, commit } = useShareHistory();
  const { lang, t, fmtAmount, fmtDate } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(session);
  const storeRef = useRef<ShareHistoryStore>(store);
  const itemsRef = useRef(items);
  const textRef = useRef('');

  useLayoutEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useLayoutEffect(() => {
    storeRef.current = store;
  }, [store]);

  useLayoutEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const builtNow = useCallback(() => {
    return buildListShare(shoppingItemsToListShare(itemsRef.current, isKnownFood));
  }, []);

  const built = buildListShare(shoppingItemsToListShare(items, isKnownFood));

  const stamp = useCallback(
    (at: number): string =>
      fmtDate(new Date(at), { day: 'numeric', month: 'numeric', year: 'numeric' }),
    [fmtDate],
  );

  const close = useCallback(() => {
    setSession(null);
  }, []);

  const openList = useCallback(() => {
    if (!builtNow()) {
      return;
    }
    setSession({
      ...EMPTY,
      label: prefillRecipient(storeRef.current, 'list', 'list'),
      from: storeRef.current.from,
    });
  }, [builtNow]);

  const submit = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || current.busy || current.view === 'result') {
      return;
    }
    const built = builtNow();
    const label = shareDisplayName(current.label);
    if (!built || !label) {
      setSession((prev) => (prev ? { ...prev, error: 'label' } : prev));
      return;
    }
    const from = shareDisplayName(current.from);
    setSession((prev) => (prev ? { ...prev, busy: true, error: '' } : prev));
    const planned = recordShare(storeRef.current, {
      kind: 'list',
      tk: built.draft.tk,
      label,
      from,
      h: built.draft.hash,
      now: Date.now(),
    });
    if (!planned.entry) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'label' } : prev));
      return;
    }
    const encoded = encodeShareImport(payloadForShare(built.draft, planned.entry, from));
    if (!encoded.ok) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'encode' } : prev));
      return;
    }
    const saved = await commit(planned.store);
    if (!saved) {
      setSession((prev) => (prev ? { ...prev, busy: false, error: 'encode' } : prev));
      return;
    }
    const href =
      typeof window === 'undefined'
        ? encoded.value.fragment
        : sharePageUrl(window.location.href, encoded.value.fragment);
    const qr = buildShareQrMatrix(href);
    const mealLines =
      built.draft.kind === 'list'
        ? built.draft.spec.items.map((item) => {
            const name = foodName(item.i, lang) ?? item.i;
            return `${name} · ${fmtAmount(item.a, item.u)}`;
          })
        : [];
    textRef.current = formatMealShareText({
      heading: t('sh.text.list'),
      fromLine: from ? t('sh.rx.from', { name: from }) : '',
      mealLines,
      openLabel: t('sh.text.open'),
      url: href,
    });
    setSession((prev) =>
      prev
        ? {
            ...prev,
            busy: false,
            view: 'result',
            error: '',
            status: '',
            showUrl: false,
            result: {
              url: href,
              from,
              rev: planned.entry?.rev ?? 1,
              label: planned.entry?.label ?? label,
              qr: qr ? { size: qr.matrix.size, path: qr.matrix.path } : null,
            },
          }
        : prev,
    );
  }, [builtNow, commit, fmtAmount, lang, t]);

  const onCopy = useCallback(async () => {
    const url = sessionRef.current?.result?.url ?? '';
    if (!url) {
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    setSession((prev) =>
      prev
        ? {
            ...prev,
            status: copied ? t('sh.res.copied') : t('sh.res.copyfail'),
            showUrl: copied ? prev.showUrl : true,
          }
        : prev,
    );
  }, [t]);

  const onSystemShare = useCallback(async () => {
    if (!sessionRef.current?.result) {
      return;
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t('sh.title.list'), text: textRef.current });
        setSession((prev) => (prev ? { ...prev, status: t('sh.res.shared') } : prev));
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }
    await onCopy();
  }, [onCopy, t]);

  const sheet: ShareSheetProps | null = (() => {
    if (!session) {
      return null;
    }
    const hash = built?.draft.hash ?? '';
    const cleaned = shareDisplayName(session.label);
    const action = shareActionFor(matchingShareEntry(store, 'list', 'list', cleaned), hash);
    const primaryKey: UiKey =
      action === 'update' ? 'sh.btn.update' : action === 'again' ? 'sh.btn.again' : 'sh.btn.share';
    const history = shareHistoryFor(store, 'list', 'list').map((entry) => {
      const changed = entryStatus(entry, hash) === 'changed';
      return {
        key: `${entry.sid}:${entry.rev}`,
        label: entry.label,
        changed,
        text: t(changed ? 'sh.cap.changed' : 'sh.cap.shared', {
          label: entry.label,
          date: stamp(entry.at),
        }),
      };
    });
    return {
      title: t(session.view === 'result' ? 'sh.res.title' : 'sh.title.list'),
      summary: t('sh.sum.list', {
        n: built?.draft.kind === 'list' ? built.draft.spec.items.length : 0,
      }),
      closeLabel: t('sh.close'),
      onClose: close,
      portions: null,
      portionsLabel: t('sh.portions.label'),
      portionsText: t('sh.plan.portions', { n: 1 }),
      portionsMinusLabel: t('sh.portions.minus'),
      portionsPlusLabel: t('sh.portions.plus'),
      onPortions: () => undefined,
      omittedHint: '',
      historyTitle: t('sh.hist.title'),
      history,
      onPickHistory: (label: string) => {
        setSession((prev) => (prev ? { ...prev, label, error: '' } : prev));
      },
      labelHeading: t('sh.label.label'),
      labelPlaceholder: t('sh.label.ph'),
      labelHint: t('sh.label.hint'),
      label: session.label,
      onLabel: (value: string) => {
        setSession((prev) => (prev ? { ...prev, label: value, error: '' } : prev));
      },
      chips: [...otherRecipientLabels(store, 'list', 'list')],
      onPickChip: (label: string) => {
        setSession((prev) => (prev ? { ...prev, label, error: '' } : prev));
      },
      fromHeading: t('sh.from.label.list'),
      fromHint: t('sh.from.hint'),
      from: session.from,
      onFrom: (value: string) => {
        setSession((prev) => (prev ? { ...prev, from: value } : prev));
      },
      unverified: t('sh.rx.unverified'),
      error:
        session.error === 'label'
          ? t('sh.err.label')
          : session.error === 'encode'
            ? t('sh.err.encode')
            : '',
      primaryLabel: t(primaryKey),
      cancelLabel: t('sh.btn.cancel'),
      busy: session.busy,
      onSubmit: () => {
        void submit();
      },
      view: session.view,
      resultTo: session.result ? t('sh.res.to', { label: session.result.label }) : '',
      resultVersion:
        session.result && session.result.rev > 1
          ? t('sh.res.version', { n: session.result.rev })
          : '',
      fromLine: session.result?.from ? t('sh.rx.from', { name: session.result.from }) : '',
      qr: session.result?.qr ?? null,
      qrLabel: t('sh.res.alt'),
      noQr: t('sh.res.noqr'),
      url: session.result?.url ?? '',
      showUrl: session.showUrl,
      copyLabel: t('sh.res.copy'),
      systemLabel: t('sh.res.system'),
      status: session.status,
      note: t('sh.res.note'),
      doneLabel: t('sh.btn.done'),
      onCopy: () => {
        void onCopy();
      },
      onSystemShare: () => {
        void onSystemShare();
      },
    };
  })();

  return {
    openList,
    canShareList: built !== null,
    sheet,
  };
}
