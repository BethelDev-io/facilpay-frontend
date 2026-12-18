'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useBranding } from '@/lib/api/hooks/useSettings';
import { getOnboardingState } from '@/lib/storage';
import type { OnboardingState, PaymentLinkData } from '@/types/onboarding';
import { printCurrentDocument } from '@/lib/pdfReceipt';
import styles from './poster.module.css';

function subscribeToStorage(callback: () => void) {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
}

function getOnboardingSnapshot() {
  return JSON.stringify(getOnboardingState());
}

function isHexColor(value: string | undefined): value is string {
  return Boolean(value && /^#[\da-f]{6}$/i.test(value));
}

export default function PaymentLinkPosterPage() {
  const { linkId } = useParams<{ linkId: string }>();
  const { data: savedBranding, isError: brandingError } = useBranding();
  const onboardingJson = useSyncExternalStore(
    subscribeToStorage,
    getOnboardingSnapshot,
    () => '',
  );
  const onboarding = useMemo(
    () => onboardingJson ? JSON.parse(onboardingJson) as OnboardingState : null,
    [onboardingJson],
  );

  if (!onboarding) {
    return <main className={styles.loading}>Preparing your poster…</main>;
  }

  const paymentLink: PaymentLinkData | undefined =
    onboarding.paymentLink.id === linkId ? onboarding.paymentLink : undefined;

  if (!paymentLink?.paymentUrl) {
    return (
      <main className={styles.message}>
        <h1>Payment link not found</h1>
        <p>This poster is only available for a payment link saved to this merchant account.</p>
      </main>
    );
  }

  const brandColor = isHexColor(savedBranding?.brandColor)
    ? savedBranding.brandColor
    : isHexColor(onboarding.branding.brandColor)
      ? onboarding.branding.brandColor
      : '#20A7EE';
  const logoUrl = savedBranding?.logoUrl || onboarding.branding.logoUrl;
  const businessName = onboarding.business.name || 'Your business';

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <p>Print this poster or choose “Save as PDF” in your print dialog.</p>
        <button type="button" onClick={printCurrentDocument}>
          Print poster / Save as PDF
        </button>
      </div>

      {brandingError && (
        <p className={styles.brandingNotice} role="status">
          Could not load saved branding; using the branding saved with this payment link.
        </p>
      )}

      <article
        className={styles.poster}
        style={{ '--poster-brand': brandColor } as CSSProperties & { '--poster-brand': string }}
      >
        <header className={styles.header}>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.logo} src={logoUrl} alt={`${businessName} logo`} />
          ) : (
            <span className={styles.logoFallback} aria-hidden="true">
              {businessName.charAt(0).toUpperCase()}
            </span>
          )}
          <p className={styles.businessName}>{businessName}</p>
        </header>

        <section className={styles.details}>
          <p className={styles.eyebrow}>PAY SECURELY ONLINE</p>
          <h1>{paymentLink.title || 'Payment'}</h1>
          <p className={styles.amount}>
            {paymentLink.amount} <span>{paymentLink.currency}</span>
          </p>
          {paymentLink.description && (
            <p className={styles.description}>{paymentLink.description}</p>
          )}
        </section>

        <div className={styles.qrFrame}>
          <QRCodeSVG
            value={paymentLink.paymentUrl}
            size={320}
            level="H"
            marginSize={4}
            title={`QR code for ${paymentLink.title || 'payment'}`}
          />
        </div>

        <p className={styles.scanPrompt}>Scan the QR code with your phone camera to pay</p>
        <p className={styles.paymentUrl}>{paymentLink.paymentUrl}</p>
        <footer className={styles.footer}>Powered by FacilPay</footer>
      </article>
    </main>
  );
}
