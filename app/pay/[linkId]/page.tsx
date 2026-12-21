'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { getOnboardingState } from '@/lib/storage';
import { OnboardingState } from '@/types/onboarding';
import { generateQRSvg } from '@/lib/qr';
import { truncateAddress } from '@/lib/stellar';
import { findStrictReceiveQuote, StrictReceiveQuote } from '@/lib/stellar/horizon';
import { formatTaxLabel, toAssetAmountString } from '@/lib/tax';

const AVAILABLE_PAY_ASSETS = ['USDC', 'XLM', 'EURC'] as const;

const CHECKOUT_LOCALES = ['en', 'es', 'fr', 'de', 'pt'] as const;
type CheckoutLocale = (typeof CHECKOUT_LOCALES)[number];

const LOCALE_LABELS: Record<CheckoutLocale, string> = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português',
};

const CHECKOUT_STRINGS: Record<CheckoutLocale, Record<string, string>> = {
  en: {
    pay: 'Pay',
    paying: 'Processing payment…',
    paid: 'Payment complete',
    language: 'Language',
    emailLabel: 'Email address',
    phoneLabel: 'Phone number',
    emailRequired: 'Email address is required',
    phoneRequired: 'Phone number is required',
    invalidEmail: 'Enter a valid email address',
    invalidPhone: 'Enter a valid phone number',
    couponExpired: 'This coupon has expired.',
    couponNotFound: 'Coupon code not found.',
  },
  es: {
    pay: 'Pagar',
    paying: 'Procesando pago…',
    paid: 'Pago completado',
    language: 'Idioma',
    emailLabel: 'Correo electrónico',
    phoneLabel: 'Teléfono',
    emailRequired: 'El correo electrónico es obligatorio',
    phoneRequired: 'El teléfono es obligatorio',
    invalidEmail: 'Introduce un correo electrónico válido',
    invalidPhone: 'Introduce un número de teléfono válido',
    couponExpired: 'Este cupón ha caducado.',
    couponNotFound: 'Código de cupón no encontrado.',
  },
  fr: {
    pay: 'Payer',
    paying: 'Traitement du paiement…',
    paid: 'Paiement terminé',
    language: 'Langue',
    emailLabel: 'Adresse e-mail',
    phoneLabel: 'Numéro de téléphone',
    emailRequired: "L'adresse e-mail est requise",
    phoneRequired: 'Le numéro de téléphone est requis',
    invalidEmail: 'Saisissez une adresse e-mail valide',
    invalidPhone: 'Saisissez un numéro de téléphone valide',
    couponExpired: 'Ce coupon a expiré.',
    couponNotFound: 'Code promo introuvable.',
  },
  de: {
    pay: 'Bezahlen',
    paying: 'Zahlung wird verarbeitet…',
    paid: 'Zahlung abgeschlossen',
    language: 'Sprache',
    emailLabel: 'E-Mail-Adresse',
    phoneLabel: 'Telefonnummer',
    emailRequired: 'E-Mail-Adresse ist erforderlich',
    phoneRequired: 'Telefonnummer ist erforderlich',
    invalidEmail: 'Geben Sie eine gültige E-Mail-Adresse ein',
    invalidPhone: 'Geben Sie eine gültige Telefonnummer ein',
    couponExpired: 'Dieser Gutschein ist abgelaufen.',
    couponNotFound: 'Gutscheincode nicht gefunden.',
  },
  pt: {
    pay: 'Pagar',
    paying: 'Processando pagamento…',
    paid: 'Pagamento concluído',
    language: 'Idioma',
    emailLabel: 'Endereço de e-mail',
    phoneLabel: 'Número de telefone',
    emailRequired: 'O endereço de e-mail é obrigatório',
    phoneRequired: 'O número de telefone é obrigatório',
    invalidEmail: 'Insira um endereço de e-mail válido',
    invalidPhone: 'Insira um número de telefone válido',
    couponExpired: 'Este cupom expirou.',
    couponNotFound: 'Código de cupom não encontrado.',
  },
};

function normalizeLocale(value?: string | null): CheckoutLocale | null {
  if (!value) return null;
  const base = value.toLowerCase().split('-')[0];
  return (CHECKOUT_LOCALES as readonly string[]).includes(base) ? (base as CheckoutLocale) : null;
}

function detectBrowserLocale(): CheckoutLocale {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const candidate of candidates) {
    const match = normalizeLocale(candidate);
    if (match) return match;
  }
  return 'en';
}

/** Returns true if the link has passed its expiry date. */
function isExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() <= Date.now();
}

/** Returns true if the link has reached its usage cap. */
function isSoldOut(maxUses?: number | null, useCount?: number): boolean {
  if (maxUses == null) return false;
  return (useCount ?? 0) >= maxUses;
}

export default function HostedPayPage() {
  const params = useParams();
  const linkId = params?.linkId as string;

  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [isPaid, setIsPaid] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [txHash, setTxHash] = useState<string>('');

  // Checkout language (#199)
  const [locale, setLocale] = useState<CheckoutLocale>('en');
  const [localeInitialized, setLocaleInitialized] = useState(false);

  // Path payments state
  const [selectedAsset, setSelectedAsset] = useState<string>('USDC');
  const [quote, setQuote] = useState<StrictReceiveQuote | null>(null);
  const [isLoadingQuote, setIsLoadingQuote] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(30);
  const [quoteExpired, setQuoteExpired] = useState<boolean>(false);

  // Coupon / discount state (#110)
  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number; finalAmount: number } | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);

  // Custom checkout fields (#125)
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const t = CHECKOUT_STRINGS[locale];

  // Configured fields — in a full implementation these would come from the API
  const customFields = [
    { id: 'field_email', type: 'email' as const, label: t.emailLabel, placeholder: 'you@example.com', required: true },
    { id: 'field_phone', type: 'phone' as const, label: t.phoneLabel, placeholder: '+1 555 000 0000', required: false },
  ];

  const business = onboarding?.business;
  const branding = onboarding?.branding;
  const paymentLink = onboarding?.paymentLink;
  const settlement = onboarding?.settlement;

  const brandColor = branding?.brandColor || '#55C2FF';
  const logoUrl = branding?.logoUrl;
  const title = paymentLink?.title || 'Test Payment';
  const targetAmount = paymentLink?.amount || '10.00';
  const settlementCurrency = paymentLink?.currency || 'USDC';
  // Links created without a tax rate have no `tax` and render as before.
  const tax = paymentLink?.tax;

  const isPathPayment = selectedAsset !== settlementCurrency;

  // Derived link-access guards (#109)
  const linkExpired = isExpired(paymentLink?.expiresAt);
  const linkSoldOut = isSoldOut(paymentLink?.maxUses, paymentLink?.useCount);
  const isBlocked = linkExpired || linkSoldOut;
  const usesRemaining =
    paymentLink?.maxUses != null
      ? paymentLink.maxUses - (paymentLink.useCount ?? 0)
      : null;

  const fetchQuote = useCallback(async () => {
    if (!isPathPayment) {
      setQuote(null);
      setQuoteExpired(false);
      return;
    }

    setIsLoadingQuote(true);
    setQuoteExpired(false);
    try {
      const q = await findStrictReceiveQuote({
        sourceAsset: selectedAsset,
        destinationAsset: settlementCurrency,
        destinationAmount: targetAmount,
        slippagePercent: 1.0,
      });
      setQuote(q);
      setSecondsRemaining(30);
    } catch {
      // ignore
    } finally {
      setIsLoadingQuote(false);
    }
  }, [isPathPayment, selectedAsset, settlementCurrency, targetAmount]);

  useEffect(() => {
    const data = getOnboardingState();
    setOnboarding(data);

    if (typeof window !== 'undefined') {
      const svg = generateQRSvg(window.location.href, {
        size: 160,
        margin: 2,
        fgColor: '#000000',
        bgColor: '#ffffff',
      });
      setQrSvg(svg);
    }
  }, []);

  // Resolve initial checkout locale: explicit selection > merchant default > browser language (#199)
  useEffect(() => {
    if (localeInitialized) return;
    let stored: string | null = null;
    try {
      stored = typeof window !== 'undefined' ? window.localStorage.getItem('checkout_locale') : null;
    } catch {
      stored = null;
    }
    const explicit = normalizeLocale(stored);
    const merchantDefault = normalizeLocale(
      (onboarding?.branding as { defaultCheckoutLanguage?: string } | undefined)?.defaultCheckoutLanguage
    );
    setLocale(explicit ?? merchantDefault ?? detectBrowserLocale());
    setLocaleInitialized(true);
  }, [onboarding, localeInitialized]);

  const handleLocaleChange = (next: CheckoutLocale) => {
    setLocale(next);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('checkout_locale', next);
      }
    } catch {
      // ignore storage failures
    }
  };

  const formattedAmount = useMemo(() => {
    const numeric = parseFloat(targetAmount);
    if (Number.isNaN(numeric)) return targetAmount;
    try {
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numeric);
    } catch {
      return targetAmount;
    }
  }, [targetAmount, locale]);

  // Fetch quote whenever selected asset changes
  useEffect(() => {
    fetchQuote();
  }, [fetchQuote]);

  // Countdown timer for quote expiry (30s refresh)
  useEffect(() => {
    if (!isPathPayment || !quote) return;

    const timer = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          setQuoteExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isPathPayment, quote]);

  // Apply coupon code (#110)
  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    setIsValidatingCoupon(true);
    setCouponError('');
    // Simulate API call to POST /coupons/validate
    await new Promise((r) => setTimeout(r, 400));
    const code = couponCode.trim().toUpperCase();
    const amount = parseFloat(targetAmount);
    // Hardcoded fixture validation matching MSW handlers
    if (code === 'LAUNCH20') {
      const discount = Math.round(amount * 0.2 * 100) / 100;
      setAppliedCoupon({ code, discountAmount: discount, finalAmount: Math.round((amount - discount) * 100) / 100 });
    } else if (code === 'SAVE5') {
      const discount = Math.min(amount, 5);
      setAppliedCoupon({ code, discountAmount: discount, finalAmount: Math.round((amount - discount) * 100) / 100 });
    } else if (code === 'OLDPROMO') {
      setCouponError(t.couponExpired);
    } else {
      setCouponError(t.couponNotFound);
    }
    setIsValidatingCoupon(false);
  };

  const handlePay = () => {
    // Validate required custom fields (#125)
    const errs: Record<string, string> = {};
    for (const f of customFields) {
      if (f.required && !fieldValues[f.id]?.trim()) {
        errs[f.id] = `${f.label} is required`;
      } else if (f.type === 'email' && fieldValues[f.id] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fieldValues[f.id])) {
        errs[f.id] = t.invalidEmail;
      } else if (f.type === 'phone' && fieldValues[f.id] && !/^\+?[\d\s\-().]{7,}$/.test(fieldValues[f.id])) {
        errs[f.id] = t.invalidPhone;
      }
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    if (isPathPayment && quoteExpired) {
      // Expired quotes cannot be submitted
      fetchQuote();
      return;
    }

    setIsPaying(true);
    setTimeout(() => {
      const hash = Array.from({ length: 64 }, () =>
        Math.floor(Math.random() * 16).toString(16)
      ).join('');
      setTxHash(hash);
      setIsPaying(false);
      setIsPaid(true);
    }, 1200);
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 font-sans text-zinc-900 dark:text-zinc-100 flex flex-col items-center justify-center p-4">
      {/* Checkout Card */}
      <div className="w-full max-w-md rounded-3xl border border-zinc-200/80 bg-white/95 p-6 sm:p-8 shadow-2xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-950 space-y-6">
        {/* Language Switcher (#199) */}
        <div className="flex items-center justify-end gap-2">
          <label htmlFor="checkout-language" className="sr-only">
            {t.language}
          </label>
          <select
            id="checkout-language"
            aria-label={t.language}
            value={locale}
            onChange={(e) => handleLocaleChange(e.target.value as CheckoutLocale)}
            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            {CHECKOUT_LOCALES.map((code) => (
              <option key={code} value={code}>
                {LOCALE_LABELS[code]}
              </option>
            ))}
          </select>
        </div>

        {/* Merchant Header */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white font-bold text-sm shadow-sm overflow-hidden"
              style={{ backgroundColor: brandColor }}
            >
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt={business?.name || 'Merchant'} className="h-full w-full object-cover" />
              ) : (
                (business?.name || 'M').slice(0, 1).toUpperCase()
              )}
            </div>
            <div>
              <p className="text-sm font-semibold">{business?.name || 'Merchant'}</p>
              <p className="text-xs text-zinc-500">{title}</p>
            </div>
          </div>
        </div>

        {/* Amount */}
        <div className="text-center space-y-1">
          <p className="text-3xl font-bold tracking-tight">
            {formattedAmount} {settlementCurrency}
          </p>
          {tax && (
            <p className="text-xs text-zinc-500">{formatTaxLabel(tax)}</p>
          )}
        </div>

        {/* Pay Button */}
        <button
          type="button"
          onClick={handlePay}
          disabled={isPaying || isBlocked}
          className="w-full rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60"
          style={{ backgroundColor: brandColor }}
        >
          {isPaid ? t.paid : isPaying ? t.paying : t.pay}
        </button>
      </div>
    </div>
  );
}
