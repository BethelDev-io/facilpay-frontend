'use client';

import React, { useState, useEffect, useId } from 'react';
import { PaymentLinkData, BrandingDetails } from '@/types/onboarding';
import { generateQRSvg } from '@/lib/qr';
import { assetDecimals, roundTo, toDecimalString } from '@/lib/i18n/format';
import { calculateTax, enteredAmount, formatTaxLabel, toAssetAmountString } from '@/lib/tax';
import { useTaxRates } from '@/lib/tax-store';
import { useProducts } from '@/lib/api/hooks';
import type { Product } from '@/lib/types';

interface StepPaymentLinkProps {
  branding: BrandingDetails;
  initialData: PaymentLinkData;
  onNext: (data: PaymentLinkData) => void;
  onBack: () => void;
}

export default function StepPaymentLink({
  branding,
  initialData,
  onNext,
  onBack,
}: StepPaymentLinkProps) {
  const [title, setTitle] = useState(initialData.title || 'First Test Order');
  // For taxed links `amount` holds the total, so restore what was entered.
  const [amount, setAmount] = useState(
    initialData.tax
      ? toAssetAmountString(enteredAmount(initialData.tax), initialData.currency)
      : initialData.amount || '10.00'
  );
  const [currency, setCurrency] = useState<'USDC' | 'EURC' | 'XLM'>(
    initialData.currency || 'USDC'
  );
  const [description, setDescription] = useState(
    initialData.description || 'Test payment link created during FacilPay merchant onboarding'
  );
  const [maxUses, setMaxUses] = useState<string>(
    initialData.maxUses != null ? String(initialData.maxUses) : ''
  );
  const [expiresAt, setExpiresAt] = useState<string>(
    initialData.expiresAt ? initialData.expiresAt.slice(0, 16) : ''
  );
  const [dueDate, setDueDate] = useState<string>(initialData.dueDate?.slice(0, 10) ?? '');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>(
    initialData.productIds ?? []
  );
  const [productError, setProductError] = useState('');

  const taxRates = useTaxRates();
  const productsQuery = useProducts({ page: 1, pageSize: 100 });
  const products = productsQuery.data?.data ?? [];
  const [taxRateId, setTaxRateId] = useState<string>(initialData.tax?.rateId ?? '');
  const selectedTaxRate = taxRates.find((r) => r.id === taxRateId);
  const parsedAmount = parseFloat(amount);
  const taxPreview =
    selectedTaxRate && parsedAmount > 0 ? calculateTax(parsedAmount, selectedTaxRate, currency) : null;

  const [paymentData, setPaymentData] = useState<PaymentLinkData | null>(
    initialData.id ? initialData : null
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const fallbackId = useId();

  // Generate / update payment link
  const generateLink = (customId?: string) => {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = 'Payment title is required';
    if (!amount || parseFloat(amount) <= 0 || isNaN(parseFloat(amount))) {
      errs.amount = 'Please enter a valid amount greater than 0';
    }
    // Validate maxUses: must be a positive integer when provided
    if (maxUses !== '') {
      const parsed = parseInt(maxUses, 10);
      if (isNaN(parsed) || parsed < 1 || String(parsed) !== maxUses.trim()) {
        errs.maxUses = 'Usage limit must be a whole number greater than 0';
      }
    }
    // Validate expiresAt: must not be in the past when provided
    if (expiresAt !== '') {
      const expDate = new Date(expiresAt);
      if (isNaN(expDate.getTime())) {
        errs.expiresAt = 'Enter a valid expiry date and time';
      } else if (expDate.getTime() <= Date.now()) {
        errs.expiresAt = 'Expiry must be in the future';
      }
    }

    setErrors(errs);
    if (Object.keys(errs).length > 0) return null;

    const linkId = customId || `pl_test_${Date.now().toString(36)}${Math.random().toString(36).substring(2, 6)}`;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pay.facilpay.io';
    const payUrl = `${origin}/pay/${linkId}`;

    const tax = selectedTaxRate ? calculateTax(parseFloat(amount), selectedTaxRate, currency) : undefined;

    const newPaymentLink: PaymentLinkData = {
      id: linkId,
      title: title.trim(),
      // Always the amount the customer pays (tax included when a rate is applied)
      amount: tax
        ? toAssetAmountString(tax.total, currency)
        : toDecimalString(amount, assetDecimals(currency).maximumFractionDigits),
      currency,
      description: description.trim(),
      paymentUrl: payUrl,
      createdAt: new Date().toISOString(),
      status: 'active',
      ...(tax ? { tax } : {}),
      maxUses: maxUses !== '' ? parseInt(maxUses, 10) : null,
      useCount: 0,
      expiresAt: expiresAt !== '' ? new Date(expiresAt).toISOString() : null,
      dueDate: dueDate || null,
      ...(selectedProductIds.length > 0 ? { productIds: selectedProductIds } : {}),
    };

    setPaymentData(newPaymentLink);

    // Generate QR code SVG
    const svg = generateQRSvg(payUrl, {
      size: 180,
      margin: 2,
      fgColor: '#000000',
      bgColor: '#ffffff',
    });
    setQrSvg(svg);

    return newPaymentLink;
  };

  useEffect(() => {
    // Generate initial link if not generated
    if (!paymentData) {
      generateLink(`pl_test_init_${fallbackId.replace(/:/g, '')}`);
    } else {
      const svg = generateQRSvg(paymentData.paymentUrl, {
        size: 180,
        margin: 2,
        fgColor: '#000000',
        bgColor: '#ffffff',
      });
      setQrSvg(svg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopyLink = () => {
    if (!paymentData) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(paymentData.paymentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const link = generateLink(paymentData?.id);
    if (link) {
      onNext(link);
    }
  };

  const applyProducts = (productIds: string[]) => {
    const selected = productIds
      .map((id) => products.find((product) => product.id === id))
      .filter((product): product is Product => Boolean(product));
    if (selected.length === 0) return;

    const selectedAsset = selected[0].asset;
    const decimals = assetDecimals(selectedAsset).maximumFractionDigits;
    const total = roundTo(
      selected.reduce((sum, product) => sum + product.price, 0),
      decimals
    );
    setTitle(selected.map((product) => product.name).join(', '));
    setDescription(selected.map((product) => product.description).filter(Boolean).join('\n'));
    setAmount(toDecimalString(total, decimals));
    setCurrency(selectedAsset);
  };

  const toggleProduct = (product: Product) => {
    setProductError('');
    const isSelected = selectedProductIds.includes(product.id);
    if (isSelected) {
      const nextIds = selectedProductIds.filter((id) => id !== product.id);
      setSelectedProductIds(nextIds);
      applyProducts(nextIds);
      return;
    }
    if (product.status === 'archived') return;
    const selected = selectedProductIds
      .map((id) => products.find((item) => item.id === id))
      .filter((item): item is Product => Boolean(item));
    if (selected.some((item) => item.asset !== product.asset)) {
      setProductError('Selected products must use the same asset.');
      return;
    }
    const nextIds = [...selectedProductIds, product.id];
    setSelectedProductIds(nextIds);
    applyProducts(nextIds);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
          Create Your First Payment Link
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          Generate an instant test payment link and dynamic QR code to experience customer checkout firsthand.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form Details */}
        <div className="lg:col-span-7 space-y-4">
          {/* Product Catalog */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
              Products (Optional)
            </label>
            <div className="rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900">
              {productsQuery.isPending ? (
                <p className="text-xs text-zinc-500">Loading products…</p>
              ) : productsQuery.isError ? (
                <p className="text-xs text-rose-500">Could not load products.</p>
              ) : products.length === 0 ? (
                <p className="text-xs text-zinc-500">No products have been created yet.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {products.map((product) => {
                    const selected = selectedProductIds.includes(product.id);
                    const disabled = product.status === 'archived' && !selected;
                    return (
                      <label
                        key={product.id}
                        className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                          disabled
                            ? 'cursor-not-allowed border-zinc-200 opacity-60 dark:border-zinc-800'
                            : 'cursor-pointer border-zinc-200 hover:border-sky-300 dark:border-zinc-800'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={disabled}
                          onChange={() => toggleProduct(product)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-sky-600"
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold text-zinc-800 dark:text-zinc-200">
                            {product.name}
                            {product.status === 'archived' && ' (Archived)'}
                          </span>
                          <span className="block text-zinc-500">
                            {toDecimalString(
                              product.price,
                              assetDecimals(product.asset).maximumFractionDigits
                            )}{' '}
                            {product.asset}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
            {productError && <p className="mt-1 text-xs text-rose-500">{productError}</p>}
            <p className="mt-1 text-[11px] text-zinc-400">
              Select one or more active products with the same asset.
            </p>
          </div>

          {/* Link Title */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
              Payment Link Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Test Coffee & Pastry"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errors.title) setErrors((prev) => ({ ...prev, title: '' }));
              }}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm transition-all focus:outline-none dark:bg-zinc-900 dark:text-white ${
                errors.title
                  ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-200 dark:border-rose-600'
                  : 'border-zinc-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-zinc-700'
              }`}
            />
            {errors.title && <p className="mt-1 text-xs text-rose-500">{errors.title}</p>}
          </div>

          {/* Amount & Currency Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
                Amount <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  step={10 ** -assetDecimals(currency).maximumFractionDigits}
                  min={10 ** -assetDecimals(currency).maximumFractionDigits}
                  placeholder="10.00"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (errors.amount) setErrors((prev) => ({ ...prev, amount: '' }));
                  }}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-mono transition-all focus:outline-none dark:bg-zinc-900 dark:text-white ${
                    errors.amount
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-200 dark:border-rose-600'
                      : 'border-zinc-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-zinc-700'
                  }`}
                />
              </div>
              {errors.amount && <p className="mt-1 text-xs text-rose-500">{errors.amount}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
                Currency <span className="text-rose-500">*</span>
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'USDC' | 'EURC' | 'XLM')}
                className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm transition-all focus:border-sky-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              >
                <option value="USDC">USDC (USD Coin)</option>
                <option value="EURC">EURC (Euro Coin)</option>
                <option value="XLM">XLM (Stellar Lumens)</option>
              </select>
            </div>
          </div>

          {/* Tax Rate */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
              Tax Rate (Optional)
            </label>
            <select
              value={taxRateId}
              onChange={(e) => setTaxRateId(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm transition-all focus:border-sky-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
            >
              <option value="">No tax</option>
              {taxRates.map((rate) => (
                <option key={rate.id} value={rate.id}>
                  {formatTaxLabel(rate)}
                </option>
              ))}
            </select>
            {taxRates.length === 0 && (
              <p className="mt-1 text-xs text-zinc-500">Add tax rates under Settings → Tax.</p>
            )}
            {taxPreview && (
              <div className="mt-2 space-y-0.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <div className="flex justify-between"><span>Subtotal</span><span>{toAssetAmountString(taxPreview.subtotal, currency)} {currency}</span></div>
                <div className="flex justify-between"><span>{formatTaxLabel(taxPreview)}</span><span>{toAssetAmountString(taxPreview.taxAmount, currency)} {currency}</span></div>
                <div className="flex justify-between font-semibold text-zinc-900 dark:text-white"><span>Total</span><span>{toAssetAmountString(taxPreview.total, currency)} {currency}</span></div>
              </div>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
              Description (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="e.g. Thank you for your support!"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2 text-sm transition-all focus:border-sky-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
            />
          </div>

          {/* Usage Limit & Expiry */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
                Usage Limit (Optional)
              </label>
              <input
                type="number"
                min="1"
                step="1"
                placeholder="Unlimited"
                value={maxUses}
                onChange={(e) => {
                  setMaxUses(e.target.value);
                  if (errors.maxUses) setErrors((prev) => ({ ...prev, maxUses: '' }));
                }}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-mono transition-all focus:outline-none dark:bg-zinc-900 dark:text-white ${
                  errors.maxUses
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-200 dark:border-rose-600'
                    : 'border-zinc-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-zinc-700'
                }`}
              />
              {errors.maxUses && <p className="mt-1 text-xs text-rose-500">{errors.maxUses}</p>}
              <p className="mt-1 text-[11px] text-zinc-400">Leave blank for unlimited uses</p>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
                Expiry Date &amp; Time (Optional)
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => {
                  setExpiresAt(e.target.value);
                  if (errors.expiresAt) setErrors((prev) => ({ ...prev, expiresAt: '' }));
                }}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm transition-all focus:outline-none dark:bg-zinc-900 dark:text-white ${
                  errors.expiresAt
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-200 dark:border-rose-600'
                    : 'border-zinc-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-zinc-700'
                }`}
              />
              {errors.expiresAt && <p className="mt-1 text-xs text-rose-500">{errors.expiresAt}</p>}
              <p className="mt-1 text-[11px] text-zinc-400">Leave blank for no expiry</p>
            </div>
          </div>
          <div>
            <label htmlFor="invoice-due-date" className="block text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5">
              Invoice Due Date (Optional)
            </label>
            <input
              id="invoice-due-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-sky-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
            />
            <p className="mt-1 text-[11px] text-zinc-400">Customers can still pay after the due date.</p>
          </div>

          {/* Refresh / Update Link Button */}
          <button
            type="button"
            onClick={() => generateLink()}
            className="flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400 cursor-pointer"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            <span>Update Payment Link & QR</span>
          </button>
        </div>

        {/* Right Column: Live Payment Link Card & QR Code */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-zinc-200/90 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40 space-y-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 block">
              Generated Checkout Link & QR
            </span>

            {/* QR Code Container */}
            <div className="flex flex-col items-center justify-center p-4 bg-white rounded-xl border border-zinc-200 dark:border-zinc-800 dark:bg-zinc-950 shadow-sm">
              {qrSvg ? (
                <div
                  className="rounded-lg overflow-hidden border border-zinc-100 dark:border-zinc-800"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                <div className="h-44 w-44 flex items-center justify-center bg-zinc-100 rounded-lg text-xs text-zinc-400">
                  Generating QR...
                </div>
              )}

              <span className="text-[11px] text-zinc-400 mt-2 font-mono">
                Scan with any Stellar / QR wallet
              </span>
            </div>

            {/* Payment URL Pill */}
            {paymentData && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <input
                    type="text"
                    readOnly
                    value={paymentData.paymentUrl}
                    className="w-full bg-transparent font-mono text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none truncate"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="shrink-0 rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 transition-colors cursor-pointer"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-zinc-500 px-1">
                  <span>Price: <strong className="text-zinc-800 dark:text-zinc-200">${paymentData.amount} {paymentData.currency}</strong>{paymentData.tax && <> · {formatTaxLabel(paymentData.tax)}</>}</span>
                  <span className="inline-flex items-center gap-1 text-emerald-600">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Ready to Test
                  </span>
                </div>
                {(maxUses !== '' || expiresAt !== '') && (
                  <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-zinc-500">
                    {maxUses !== '' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-700 border border-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900">
                        Max {maxUses} use{parseInt(maxUses) !== 1 ? 's' : ''}
                      </span>
                    )}
                    {expiresAt !== '' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-amber-700 border border-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900">
                        Expires {new Date(expiresAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-4 border-t border-zinc-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Back</span>
        </button>

        <button
          type="submit"
          className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#55C2FF] to-[#0066FF] px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/20 hover:opacity-95 active:scale-95 transition-all cursor-pointer"
        >
          <span>Next: Review & Summary</span>
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </button>
      </div>
    </form>
  );
}
