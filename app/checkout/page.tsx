"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher";
import { useLocale } from "next-intl";

export default function CheckoutPage() {
  const t = useTranslations("checkout");
  const locale = useLocale();
  const router = useRouter();
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem("checkout-locale");
    if (stored && stored !== locale) {
      router.replace(`/${stored}/checkout`);
    }
  }, [locale, router]);

  const formattedAmount = useMemo(() => {
    if (amount === null) return "";
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "USD",
    }).format(amount);
  }, [amount, locale]);

  const formattedDate = useMemo(() => {
    if (!dueDate) return "";
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
    }).format(new Date(dueDate));
  }, [dueDate, locale]);

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <LanguageSwitcher />
      </div>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      {formattedAmount && (
        <p className="mt-4 text-lg font-medium">{formattedAmount}</p>
      )}
      {formattedDate && (
        <p className="mt-1 text-sm text-muted-foreground">{formattedDate}</p>
      )}
    </main>
  );
}
