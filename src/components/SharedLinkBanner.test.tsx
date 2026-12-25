import { describe, expect, it } from '@rstest/core';
import { render, screen } from '@testing-library/react';
import { SharedLinkBanner } from './SharedLinkBanner.tsx';

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'e.landing.title': 'Opened from a shared link',
    'e.landing.active.rezepte': `Only the filter “${vars?.name ?? ''}” is on`,
    'e.landing.paused.rezepte': `The filter “${vars?.name ?? ''}” is paused`,
    'e.landing.active.plan': 'plan active',
    'e.landing.paused.plan': 'plan paused',
    'e.landing.active.einkauf': 'shop active',
    'e.landing.paused.einkauf': 'shop paused',
    'sh.rx.unverified': 'This name is not verified.',
  };
  return table[key] ?? key;
};

describe('SharedLinkBanner', () => {
  it('shows active copy, the unverified line, and a pause icon when paused', () => {
    const { rerender } = render(
      <SharedLinkBanner
        screen="rezepte"
        paused={false}
        senderLabel="From Kitchen"
        t={t}
      />,
    );
    const banner = screen.getByTestId('shared-link-banner');
    expect(banner).toHaveTextContent('Opened from a shared link');
    expect(banner).toHaveTextContent('From Kitchen');
    expect(screen.getByTestId('shared-link-unverified')).toHaveTextContent(
      'This name is not verified.',
    );
    expect(banner.querySelector('use')?.getAttribute('href')).toBe('#i-qr');

    rerender(
      <SharedLinkBanner
        screen="rezepte"
        paused
        senderLabel="From Kitchen"
        t={t}
      />,
    );
    expect(screen.getByTestId('shared-link-banner')).toHaveAttribute(
      'data-landing-paused',
      'true',
    );
    expect(screen.getByTestId('shared-link-banner')).toHaveTextContent('is paused');
    expect(
      screen.getByTestId('shared-link-banner').querySelector('use')?.getAttribute('href'),
    ).toBe('#i-pause');
  });
});
