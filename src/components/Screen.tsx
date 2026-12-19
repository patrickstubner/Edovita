import type { ReactNode, Ref, UIEventHandler } from 'react';
import { BottomActions } from './BottomActions.tsx';

export interface ScreenProps {
  header?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  actionsLabel?: string;
  bodyRef?: Ref<HTMLDivElement>;
  onBodyScroll?: UIEventHandler<HTMLDivElement>;
  overlay?: ReactNode;
}

/**
 * Base screen layout container: optional fixed header, scrollable body
 * (`.edo-screen-body`), and fixed bottom action bar.
 */
export function Screen({
  header,
  children,
  actions,
  actionsLabel,
  bodyRef,
  onBodyScroll,
  overlay,
}: ScreenProps) {
  return (
    <section className="edo-screen">
      {header ? <header className="edo-screen-header">{header}</header> : null}
      <div
        className="edo-screen-body"
        data-testid="screen-body"
        ref={bodyRef}
        onScroll={onBodyScroll}
      >
        {children}
      </div>
      {overlay}
      {actions ? (
        <BottomActions ariaLabel={actionsLabel}>{actions}</BottomActions>
      ) : null}
    </section>
  );
}
